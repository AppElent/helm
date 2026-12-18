/**
 * The Helm plugin's own logic, free of the engine so it is unit tested with
 * Vitest (`core.spec.ts`): what a permission request becomes in Helm, what
 * an answer in Helm becomes for Claude Code, and how often to look.
 * Design: designs/item/plan-permission_final.md (APP-1170).
 */

/** Helm's `details` limit: a longer prompt stays in the terminal (choice 3A). */
export const MAX_BODY = 20000;

export type Locale = "nl" | "en";

/** The terminal lines, in the owner's Helm language. */
export const LINES = {
	nl: {
		asked: "Helm: ook gevraagd in Helm. Wie het eerst antwoordt, telt.",
		unreachable: "Helm: niet bereikbaar. Antwoord hier.",
		tooLong: "Helm: te lang voor Helm. Antwoord hier.",
		answered: "Helm: beantwoord in Helm ({choice}).",
		denied: "Geweigerd in Helm.",
	},
	en: {
		asked: "Helm: also asked in Helm. Whoever answers first counts.",
		unreachable: "Helm: unreachable. Answer here.",
		tooLong: "Helm: too long for Helm. Answer here.",
		answered: "Helm: answered in Helm ({choice}).",
		denied: "Denied in Helm.",
	},
} as const satisfies Record<Locale, Record<string, string>>;

export function localeOf(value: unknown): Locale {
	return value === "en" ? "en" : "nl";
}

/** What Claude Code asked, as `post_prompt` takes it. */
export type Prompt = {
	kind: "plan" | "permission";
	tool?: string;
	body: string;
};

export type PromptOf =
	| { type: "skip" }
	| { type: "tooLong" }
	| { type: "ask"; prompt: Prompt };

/**
 * Tools whose prompt stays in the terminal: the question tool, and Helm's
 * own tools (its plugin server or a `helm` server the person added).
 */
export function staysInTerminal(tool: string, server = "helm"): boolean {
	return (
		tool === "AskUserQuestion" ||
		/^mcp__helm__/.test(tool) ||
		/^mcp__plugin_helm_[^_]+__/.test(tool) ||
		tool.startsWith(`mcp__${server.replace(/[^A-Za-z0-9_-]/g, "_")}__`)
	);
}

/** The tool input as the terminal shows it: the command, the URL, or JSON. */
export function permissionBody(tool: string, input: unknown): string {
	const fields =
		input && typeof input === "object"
			? (input as Record<string, unknown>)
			: {};
	if (tool === "Bash" && typeof fields.command === "string")
		return fields.command;
	if (tool === "WebFetch" && typeof fields.url === "string") return fields.url;
	return JSON.stringify(input ?? {}, null, 2);
}

/** What a `PermissionRequest` becomes in Helm, if anything. */
export function promptOf(
	tool: string,
	input: unknown,
	server?: string,
): PromptOf {
	if (staysInTerminal(tool, server)) return { type: "skip" };
	if (tool === "ExitPlanMode") {
		const plan =
			input && typeof input === "object"
				? (input as Record<string, unknown>).plan
				: undefined;
		if (typeof plan !== "string" || !plan.trim()) return { type: "skip" };
		// Helm turns each `# ` heading into `## ` (`planDetails`): count that in.
		const growth = plan.match(/^\s*#\s/gm)?.length ?? 0;
		if (plan.length + growth > MAX_BODY) return { type: "tooLong" };
		return { type: "ask", prompt: { kind: "plan", body: plan } };
	}
	const body = permissionBody(tool, input);
	if (!body.trim()) return { type: "skip" };
	if (body.length > MAX_BODY) return { type: "tooLong" };
	return { type: "ask", prompt: { kind: "permission", tool, body } };
}

/** The answer in Helm, as `get_item` returns it. */
export type HelmAnswer = {
	id: string;
	choice: string;
	choiceIndex: number;
	comment?: string;
};

export type Decision =
	| { behavior: "allow"; updatedInput?: Record<string, unknown> }
	| { behavior: "deny"; message: string };

/**
 * What an answer in Helm tells Claude Code. A plan's approval carries the
 * plan's own input back, which Claude Code needs to leave plan mode.
 */
export function decisionOf(
	kind: Prompt["kind"],
	answer: Pick<HelmAnswer, "choiceIndex" | "comment">,
	toolInput: unknown,
	locale: Locale,
): Decision {
	const note = answer.comment?.trim();
	if (answer.choiceIndex === 0)
		return kind === "plan"
			? {
					behavior: "allow",
					updatedInput: (toolInput ?? {}) as Record<string, unknown>,
				}
			: { behavior: "allow" };
	if (kind === "plan")
		return {
			behavior: "deny",
			message:
				answer.choiceIndex === 1
					? `The user wants the plan changed (answered in Helm): ${note ?? ""}`
					: `The user has a question about the plan (answered in Helm): ${note ?? ""}`,
		};
	return { behavior: "deny", message: note || LINES[locale].denied };
}

/** Where a posted prompt stands, from `get_item`'s result. */
export type ItemState =
	| { type: "open" }
	| { type: "answered"; answer: HelmAnswer }
	| { type: "closed" };

export function itemStateOf(result: unknown): ItemState {
	const value = (result ?? {}) as {
		item?: { status?: string };
		answer?: Partial<HelmAnswer> | null;
	};
	const answer = value.answer;
	if (
		answer &&
		typeof answer.id === "string" &&
		typeof answer.choiceIndex === "number"
	)
		return {
			type: "answered",
			answer: {
				id: answer.id,
				choice: answer.choice ?? "",
				choiceIndex: answer.choiceIndex,
				comment: answer.comment,
			},
		};
	return value.item?.status === "open" || value.item?.status === undefined
		? { type: "open" }
		: { type: "closed" };
}

/**
 * Seconds between two looks at the item: every 2 seconds for the first
 * half minute, then slower, never more than 15. Each look is one short call.
 */
export function pollDelaySeconds(attempt: number): number {
	if (attempt < 15) return 2;
	return Math.min(15, 2 + Math.floor((attempt - 15) / 4) * 2);
}

/** A key that differs for every prompt: `claude:<session>:<random>`. */
export function dedupeKeyOf(sessionId: string, random: string): string {
	return `claude:${sessionId}:${random}`.slice(0, 200);
}

/** The repository folder's name: the item's app tag. */
export function appOf(cwd: string): string | undefined {
	const name = cwd
		.replace(/[\\/]+$/, "")
		.split(/[\\/]/)
		.pop();
	return name ? name.slice(0, 60) : undefined;
}

/** The folder as the card shows it, with the home folder as `~`. */
export function folderOf(cwd: string, home: string | undefined): string {
	return home && cwd.startsWith(`${home}/`)
		? `~${cwd.slice(home.length)}`
		: cwd;
}

/** Keys `tool.call` carries beside the tool's own arguments. */
const RESERVED = new Set([
	"tool",
	"tool_use_id",
	"agentId",
	"requestMeta",
	"consent",
]);

/** A tool call's arguments as one string, keys sorted, reserved keys left out. */
export function callKeyOf(tool: string, input: unknown): string {
	const sorted = (value: unknown): unknown =>
		Array.isArray(value)
			? value.map(sorted)
			: value && typeof value === "object"
				? Object.fromEntries(
						Object.keys(value)
							.sort()
							.map((key) => [
								key,
								sorted((value as Record<string, unknown>)[key]),
							]),
					)
				: value;
	const args =
		input && typeof input === "object" && !Array.isArray(input)
			? Object.fromEntries(
					Object.entries(input).filter(([key]) => !RESERVED.has(key)),
				)
			: input;
	return `${tool}\u0000${JSON.stringify(sorted(args))}`;
}

/**
 * The tool calls that are running, so a permission prompt knows when the
 * terminal settled it. A terminal "Yes" does not abort the permission hook:
 * the only sign is that the call itself goes on and ends (spike, Claude
 * Code 2.1.348). `tool.call` starts before the prompt and ends after it.
 */
export class Calls {
	private next = 0;
	private readonly running = new Map<number, { tool: string; key: string }>();

	start(tool: string, input: unknown): number {
		const id = this.next++;
		this.running.set(id, { tool, key: callKeyOf(tool, input) });
		return id;
	}

	end(id: number): void {
		this.running.delete(id);
	}

	/** The running call a prompt is about: the latest with the same arguments, else the only one of that tool. */
	find(tool: string, input: unknown): number | undefined {
		const key = callKeyOf(tool, input);
		const ids = [...this.running.keys()].reverse();
		const same = ids.find((id) => this.running.get(id)?.key === key);
		if (same !== undefined) return same;
		const ofTool = ids.filter((id) => this.running.get(id)?.tool === tool);
		return ofTool.length === 1 ? ofTool[0] : undefined;
	}

	isRunning(id: number | undefined): boolean {
		return id !== undefined && this.running.has(id);
	}
}

/** What the agent is told at the start of a session. */
export const SESSION_CONTEXT = [
	"The Helm plugin is on: when a plan review or a permission prompt waits in the terminal, it is also asked in the user's Helm inbox, and whoever answers first counts.",
	"When you need the user's decision while they may be away from the terminal, ask through Helm: post the question with the Helm MCP server's post_item (load its post-a-decision skill), then read the answer with get_item.",
].join(" ");

/** The parsed JSON of an MCP tool result: structured content, else its text. */
export function mcpJson(result: {
	structuredContent?: unknown;
	content?: readonly { type: string; text?: string }[];
	isError?: boolean;
}): unknown {
	if (result.isError) throw new Error(mcpText(result) || "Helm call failed");
	if (result.structuredContent !== undefined) return result.structuredContent;
	const text = mcpText(result);
	try {
		return text ? JSON.parse(text) : undefined;
	} catch {
		return undefined;
	}
}

function mcpText(result: {
	content?: readonly { type: string; text?: string }[];
}): string {
	return (result.content ?? [])
		.map((block) => (block.type === "text" ? (block.text ?? "") : ""))
		.join("");
}
