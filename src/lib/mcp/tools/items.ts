import {
	ACK_OUTCOMES,
	DEFAULT_MAX_MINUTES,
	DEFAULT_MIN_MINUTES,
	ITEM_KINDS,
	type ItemKind,
	isPromptKind,
	LIMITS,
	PROMPT_KINDS,
	REF_KINDS,
	RESOLVE_OUTCOMES,
	SECTIONS,
	TIERS,
} from "@helm/core/model";
import { refUrl, storedUrl, t3ThreadUrl, webUrl } from "@helm/core/ref-url";
import { z } from "zod";
import { api } from "../../../../convex/_generated/api";
import { supportsTasks, taskResult } from "../tasks";
import { agentShape, canWrite, defineTool } from "./define";

const itemId = z
	.string()
	.min(1)
	.describe("An item id from post_item, list_open_items or list_answers.");

const option = z.object({
	label: z.string().min(1).max(LIMITS.optionLabel),
	consequence: z
		.string()
		.max(LIMITS.optionConsequence)
		.optional()
		.describe("What happens when the user picks this, in one line."),
	merges: z
		.boolean()
		.optional()
		.describe(
			"On a merge item, true on the one option that merges the PR. Required there, never elsewhere.",
		),
});

const ref = z
	.object({
		kind: z.enum(REF_KINDS),
		provider: z
			.string()
			.min(1)
			.max(LIMITS.refProvider)
			.describe("github, linear, sentry, t3, figma…"),
		externalId: z
			.string()
			.min(1)
			.max(LIMITS.refExternalId)
			.describe("Such as AppElent/helm#12 or APP-1048."),
		url: z
			.string()
			.max(LIMITS.url)
			.optional()
			.describe(
				"An http(s) link. On a thread ref from t3, send the thread's t3-thread://v2/<environment>/<threadId> link: without it the user sees the thread but cannot open it.",
			),
		headSha: z
			.string()
			.max(64)
			.optional()
			.describe(
				"For a pr ref: the commit the question is about. A merge answer is refused when it moved.",
			),
	})
	.refine((value) => value.url === undefined || refUrl(value, value.url), {
		message:
			"url must be http(s), or a t3-thread://v2/<environment>/<threadId> link on a t3 thread ref.",
		path: ["url"],
	});

const link = z.object({
	label: z.string().min(1).max(LIMITS.optionLabel),
	url: z.string().refine((value) => !!webUrl(value), {
		message: "Expected an HTTP(S) URL.",
	}),
});

/** What post_item and update_item both write. */
const content = {
	checks: z
		.array(
			z.object({
				id: z.string().min(1).max(80),
				scenario: z.string().min(1).max(1000),
				expected: z.string().min(1).max(1000),
			}),
		)
		.min(1)
		.max(50)
		.optional()
		.describe(
			"Test only. Unique stable IDs. Supply two options, success first and problem second. Omit numbered checks from details. Replaces the list on update.",
		),
	app: z
		.string()
		.max(LIMITS.app)
		.optional()
		.describe("The app this is about, such as Helm or Gather."),
	why: z
		.string()
		.max(LIMITS.why)
		.optional()
		.describe("Why the user, not the agent, has to decide this."),
	summary: z.string().max(LIMITS.summary).optional(),
	details: z
		.string()
		.max(LIMITS.details)
		.optional()
		.describe(
			"Markdown with the evidence: what changed, proof, risks. For a hands item, put the steps as numbered lines (`1. `), each one sentence with its values in place; mark only what the user pastes or types in backticks (it copies on tap), and write names, environments and menu paths as plain text. One command is one value: chain steps that always run together with `&&` or put them in one fenced block, rather than one copy row per line.",
		),
	question: z.string().max(LIMITS.question).optional(),
	options: z
		.array(option)
		.max(LIMITS.options)
		.optional()
		.describe(
			"The answers the user can tap, most likely first. Without options the item is informational.",
		),
	recommended: z
		.number()
		.int()
		.min(0)
		.optional()
		.describe("Index into options of the answer the agent recommends."),
	uncertainty: z
		.string()
		.max(LIMITS.uncertainty)
		.optional()
		.describe("What the agent is unsure about, if anything."),
	links: z.array(link).max(LIMITS.links).optional(),
	refs: z
		.array(ref)
		.max(LIMITS.refs)
		.optional()
		.describe(
			'The issue, PR, thread, design or error this is about. Give every ref its url; a T3 thread as { kind: "thread", provider: "t3", externalId: "<threadId>", url: "t3-thread://v2/<environment>/<threadId>" }.',
		),
	tier: z.enum(TIERS).optional().describe("The change's risk tier."),
	blocksWork: z
		.boolean()
		.optional()
		.describe("True when the agent cannot go on until the user answers."),
	estimateMinutes: z
		.number()
		.int()
		.min(1)
		.max(LIMITS.estimateMinutes)
		.optional()
		.describe("How long answering takes the user, in minutes."),
	defaultAfter: z
		.number()
		.int()
		.min(DEFAULT_MIN_MINUTES)
		.max(DEFAULT_MAX_MINUTES)
		.optional()
		.describe(
			"Minutes after which Helm may answer with your recommended option if the user has not. Applies only when one of the user's own rules allows it. Merge and release items are excluded. The longer of your wait and the rule's wait starts when the item last changed or the rule became applicable, whichever came later. Check defaultAnswer in get_item for the deadline or the reason Helm will not answer.",
		),
};

/**
 * Only Helm posts rule reviews. Setup goes through propose_setup, and Claude
 * Code prompts through post_prompt.
 */
type PostableKind = Exclude<
	ItemKind,
	"setup" | "ruleReview" | "plan" | "permission"
>;
const POSTABLE_KINDS = ITEM_KINDS.filter(
	(kind): kind is PostableKind =>
		kind !== "setup" && kind !== "ruleReview" && !isPromptKind(kind),
) as [PostableKind, ...PostableKind[]];

const limit = z.number().int().min(1).max(LIMITS.listPage).optional();

export const itemTools = [
	defineTool({
		name: "list_open_items",
		title: "List open items",
		description:
			"List the user's open items in Helm, oldest wait first: the decisions and hand-offs still waiting for them. Filter by section or app.",
		access: "read",
		input: {
			section: z.enum(SECTIONS).optional(),
			app: z.string().max(LIMITS.app).optional(),
			limit,
		},
		async run(args, { backend }) {
			const items = await backend.query(api.items.listOpen, args);
			return { items: agentShape(items) };
		},
	}),
	defineTool({
		name: "get_item",
		title: "Get item",
		description:
			"Read one item with its current answer, if any, how the answer's callbacks went, and the notes the user sent without an answer (waiting until you call ack_note).",
		access: "read",
		input: { itemId },
		async run({ itemId }, { backend, access }) {
			const read = await backend.query(api.items.get, { itemId });
			// Waiting notes read here count as read ("Gelezen door agent"), as in
			// list_answers: with a write grant only, and reading never fails for it.
			const unread = read.notes
				.filter((note) => note.waiting && !note.fetchedAt)
				.map((note) => note.id);
			if (canWrite(access) && unread.length > 0)
				await backend
					.mutation(api.notes.markFetched, { noteIds: unread })
					.catch((error: unknown) =>
						console.error("markFetched failed", error),
					);
			return agentShape(read) as Record<string, unknown>;
		},
	}),
	defineTool({
		name: "post_item",
		title: "Post item",
		description:
			"Put a decision or hand-off in the user's Helm inbox. Idempotent on dedupeKey: posting the same key with the same content returns the first item (created: false); the same key with other content is refused, so use update_item to change it. Never answer your own item. Propose callbacks and routes with propose_setup. With blocksWork and options and no callback, a client with MCP Tasks gets a task that completes with the answer. Load the post-a-decision skill first.",
		access: "write",
		annotations: { idempotentHint: true },
		input: {
			dedupeKey: z
				.string()
				.min(1)
				.max(200)
				.describe(
					"Your stable key for this question, such as merge:AppElent/helm#12.",
				),
			kind: z
				.enum(POSTABLE_KINDS)
				.describe("A setup item goes through propose_setup."),
			section: z
				.enum(SECTIONS)
				.optional()
				.describe("Leave out to use the kind's default section."),
			title: z.string().min(1).max(LIMITS.title),
			...content,
			agent: z
				.string()
				.max(80)
				.optional()
				.describe("Your name as the user knows it, such as OpenBot."),
			callback: z
				.object({
					url: z
						.string()
						.url()
						.optional()
						.describe(
							"An https URL Helm POSTs {type, itemId, answerId} to once answered.",
						),
					connectionId: z
						.string()
						.optional()
						.describe(
							"The id of one of the user's callback connections, instead of url. Take it from show_connections; never guess it.",
						),
				})
				.optional()
				.describe(
					"Wake you when the user answers. The body never carries the answer: read it with get_item.",
				),
		},
		async run(args, { backend }, request) {
			const { callback, ...rest } = args;
			// Only Convex can recognize an exact retry of a pre-limit post.
			const replayOnly =
				args.links?.some((link) => !storedUrl(link.url)) ||
				args.refs?.some(
					(ref) => ref.url !== undefined && !storedUrl(ref.url, ref),
				);
			const result = await backend.action(api.items.post, {
				...(replayOnly ? { replayOnly: true } : {}),
				...rest,
				callback: callback && {
					url: callback.url,
					connectionId: callback.connectionId,
				},
			});
			// Not with a callback: that agent chose its own wake-up, and needs the
			// item it posted. Not without options: nobody can answer those.
			if (
				args.blocksWork &&
				args.options?.length &&
				!callback &&
				supportsTasks(request)
			)
				return taskResult(result.item);
			return agentShape(result) as Record<string, unknown>;
		},
	}),
	defineTool({
		name: "post_prompt",
		title: "Post Claude Code prompt",
		description:
			"For the Helm plugin for Claude Code only: put a plan review or a permission prompt in the user's Helm inbox. Send what Claude Code asks about; Helm writes the title, question and options in the user's language. Idempotent on dedupeKey. Poll get_item for the answer, then ack_answer; when the terminal answered first, resolve_item with answeredElsewhere.",
		access: "write",
		annotations: { idempotentHint: true },
		input: {
			dedupeKey: z
				.string()
				.min(1)
				.max(LIMITS.dedupeKey)
				.describe("claude:<session id>:<random id>, new for each prompt."),
			kind: z.enum(PROMPT_KINDS),
			body: z
				.string()
				.min(1)
				.max(LIMITS.details)
				.describe(
					"The whole plan (Markdown), or the tool's input as the terminal shows it, such as a Bash command.",
				),
			tool: z
				.string()
				.min(1)
				.max(80)
				.optional()
				.describe("On a permission: the tool, such as Bash."),
			folder: z
				.string()
				.max(500)
				.optional()
				.describe("The session's working folder."),
			app: z
				.string()
				.max(LIMITS.app)
				.optional()
				.describe("The repository folder name."),
			sessionId: z.string().min(1).max(200),
			agent: z.string().max(80).optional(),
		},
		async run(args, { backend }) {
			const result = await backend.mutation(api.prompts.post, args);
			return agentShape(result) as Record<string, unknown>;
		},
	}),
	defineTool({
		name: "update_item",
		title: "Update item",
		description:
			"Change an open item: only the fields you pass change, and options replaces the whole list. After a push, pass the pr ref with its new headSha so a merge answer is about the right commit.",
		access: "write",
		annotations: { idempotentHint: true },
		input: {
			itemId,
			title: z.string().min(1).max(LIMITS.title).optional(),
			section: z.enum(SECTIONS).optional(),
			...content,
		},
		async run({ itemId, ...patch }, { backend }) {
			return {
				item: agentShape(
					await backend.mutation(api.items.update, {
						itemId,
						patch,
					}),
				),
			};
		},
	}),
	defineTool({
		name: "resolve_item",
		title: "Resolve item",
		description:
			"Close your open item without an answer in Helm. Use answeredElsewhere for a direct answer, obsolete or withdrawn. Only a configured operator can retire another agent’s obsolete request on its callback. Pass expectedUpdatedAt and evidence in note.",
		access: "write",
		annotations: { idempotentHint: true },
		input: {
			itemId,
			outcome: z.enum(RESOLVE_OUTCOMES),
			note: z.string().max(LIMITS.comment).optional(),
			expectedUpdatedAt: z
				.string()
				.datetime({ precision: 3 })
				.optional()
				.describe(
					"Copy updatedAt exactly from get_item. A change requires a fresh check.",
				),
		},
		async run({ itemId, expectedUpdatedAt, ...rest }, { backend }) {
			return {
				item: agentShape(
					await backend.mutation(api.items.resolve, {
						itemId,
						...(expectedUpdatedAt
							? { itemVersion: Date.parse(expectedUpdatedAt) }
							: {}),
						...rest,
					}),
				),
			};
		},
	}),
	defineTool({
		name: "attach_thread",
		title: "Attach thread",
		description:
			'For the T3 task that prepares a manual item ("Prepare in T3"): attach the idle T3 thread you created and the filled-in prompt. Pass the requestId from Helm\'s signed helm.item.start_thread webhook; read the item with get_item, never from the webhook body. Changes nothing else on the item. Never send the prompt to the thread: the user starts it.',
		access: "write",
		annotations: { idempotentHint: true },
		input: {
			itemId,
			requestId: z
				.string()
				.min(1)
				.max(256)
				.describe("The requestId from the helm.item.start_thread webhook."),
			thread: z.object({
				id: z.string().min(1).max(LIMITS.refExternalId),
				url: z
					.string()
					.max(LIMITS.url)
					.refine((value) => t3ThreadUrl(value) !== undefined, {
						message:
							"url must be a t3-thread://v2/<environment>/<threadId> link.",
					})
					.describe(
						"The thread's t3-thread://v2/<environment>/<threadId> link.",
					),
				title: z.string().max(LIMITS.title).optional(),
			}),
			prompt: z
				.string()
				.min(1)
				.max(LIMITS.prompt)
				.describe("The filled-in prompt, as the user will paste it."),
		},
		async run({ itemId, ...rest }, { backend }) {
			return {
				threadStart: agentShape(
					await backend.mutation(api.threadStarts.attach, {
						itemId,
						...rest,
					}),
				),
			};
		},
	}),
	defineTool({
		name: "answer_for_user",
		title: "Answer on behalf of the user",
		description:
			"Answer another agent's open item only under the user's delegation rule. Read get_item first, copy item.updatedAt into itemVersion and explain your choice. For a merge, pass the exact headSha you reviewed. Do not retry a refusal. Load the answer-on-behalf skill first.",
		access: "write",
		input: {
			itemId,
			itemVersion: z
				.string()
				.datetime({ precision: 3 })
				.describe(
					"Exact item.updatedAt from the get_item response you reviewed.",
				),
			choiceIndex: z
				.number()
				.int()
				.min(0)
				.describe("Zero-based index in the current options."),
			reason: z.string().trim().min(1).max(LIMITS.comment),
			headSha: z
				.string()
				.min(1)
				.max(64)
				.optional()
				.describe("Required for merge items."),
		},
		async run({ itemId, itemVersion, ...args }, { backend }) {
			const answer = await backend.action(api.delegation.answerForUser, {
				itemVersion: Date.parse(itemVersion),
				itemId,
				...args,
			});
			return { answer: agentShape(answer) };
		},
	}),
	defineTool({
		name: "list_answers",
		title: "List answers",
		description:
			"List the user's answers, oldest first, each with its item, and in notes the notes the user sent without choosing an answer (the item stays open). By default only what no agent has acknowledged yet; mine: true keeps those on items you posted. Act on each answer, then call ack_answer; act on each note (usually update_item), then call ack_note. Load the process-answers skill first.",
		access: "read",
		input: {
			state: z.enum(["unacknowledged", "all"]).optional(),
			since: z
				.string()
				.datetime({ offset: true })
				.optional()
				.describe("Only answers and notes at or after this ISO 8601 time."),
			mine: z.boolean().optional(),
			limit,
		},
		async run({ since, ...rest }, { backend, access }) {
			const args = { ...rest, since: since ? Date.parse(since) : undefined };
			const [rows, notes] = await Promise.all([
				backend.query(api.answers.list, args),
				backend.query(api.notes.list, args),
			]);
			// "Opgehaald via MCP": noted with a write grant; a read-only token
			// cannot write, and reading must not fail for that.
			if (canWrite(access) && rows.length > 0)
				await backend
					.mutation(api.answers.markFetched, {
						answerIds: rows.map((row) => row.answer.id),
					})
					.catch((error: unknown) =>
						console.error("markFetched failed", error),
					);
			if (canWrite(access) && notes.length > 0)
				await backend
					.mutation(api.notes.markFetched, {
						noteIds: notes.map((row) => row.note.id),
					})
					.catch((error: unknown) =>
						console.error("markFetched failed", error),
					);
			return { answers: agentShape(rows), notes: agentShape(notes) };
		},
	}),
	defineTool({
		name: "ack_answer",
		title: "Acknowledge answer",
		description:
			"Report what you did with an answer: done with a short result (such as 'Merged as abc123'), or failed with why. Once per answer; the user sees it in Helm. Only a configured operator can acknowledge another agent’s answer on its callback: done only, with evidence of the effect in result.",
		access: "write",
		input: {
			answerId: z.string().min(1).describe("An answer id from list_answers."),
			outcome: z.enum(ACK_OUTCOMES),
			result: z.string().max(LIMITS.result).optional(),
		},
		async run({ answerId, ...rest }, { backend }) {
			return {
				answer: agentShape(
					await backend.mutation(api.answers.ack, {
						answerId,
						...rest,
					}),
				),
			};
		},
	}),
	defineTool({
		name: "ack_note",
		title: "Acknowledge note",
		description:
			"Report that you acted on a note the user sent without an answer, once per note. Usually you first answer it by changing the item with update_item; put a one-line reply in result (the user reads it under the note). The item stays open. Only the app that posted the item can acknowledge.",
		access: "write",
		input: {
			noteId: z
				.string()
				.min(1)
				.describe("A note id from list_answers or get_item."),
			result: z.string().max(LIMITS.result).optional(),
		},
		async run({ noteId, result }, { backend }) {
			return {
				note: agentShape(
					await backend.mutation(api.notes.ack, { noteId, result }),
				),
			};
		},
	}),
];
