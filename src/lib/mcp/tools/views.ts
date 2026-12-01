import { plural } from "@helm/core/i18n";
import { MESSAGES } from "@helm/core/messages";
import {
	isAppOnlyKind,
	SECTION_GROUPS,
	SECTIONS,
	type Section,
	waitLabel,
} from "@helm/core/model";
import type { FunctionReturnType } from "convex/server";
import { z } from "zod";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type {
	ConnectionsResult,
	InboxResult,
	InboxSection,
	ItemCardResult,
	ViewItem,
} from "../views/types";
import { canWrite, defineTool, type ToolContext } from "./define";
import { helmUrl, viewerProfile } from "./profile";

type PublicItem = FunctionReturnType<typeof api.items.listOpen>[number];
type ItemWithAnswer = FunctionReturnType<typeof api.items.get>;

/** The most open items `show_inbox` reads; Convex caps a page at this too. */
const INBOX_READ = 500;
const SECTION_PREVIEW = 3;

export const itemIdInput = z
	.string()
	.min(1)
	.describe("An item id from list_open_items, show_inbox or post_item.");

/** The id rows show: the issue ref's, else the item id. */
export function displayIdOf(item: Pick<PublicItem, "refs" | "id">): string {
	return item.refs.find((ref) => ref.kind === "issue")?.externalId ?? item.id;
}

/** Only web links reach a view; it opens them through the host. */
function webUrl(value: string | undefined): string | undefined {
	if (!value) return undefined;
	try {
		const url = new URL(value);
		return url.protocol === "https:" || url.protocol === "http:"
			? url.href
			: undefined;
	} catch {
		return undefined;
	}
}

export function viewItem(item: PublicItem): ViewItem {
	return {
		id: item.id,
		displayId: displayIdOf(item),
		section: item.section,
		kind: item.kind,
		status: item.status,
		title: item.title,
		app: item.app,
		why: item.why,
		question: item.question,
		options: item.options.map(({ label, consequence }) => ({
			label,
			consequence,
		})),
		recommended: item.recommended,
		refs: item.refs.map((ref) => ({
			kind: ref.kind,
			provider: ref.provider,
			externalId: ref.externalId,
			url: webUrl(ref.url),
			headSha: ref.headSha,
		})),
		links: item.links.flatMap((link) => {
			const url = webUrl(link.url);
			return url ? [{ label: link.label, url }] : [];
		}),
		blocksWork: item.blocksWork,
		estimateMinutes: item.estimateMinutes,
		agent:
			item.origin.type === "mcp"
				? (item.origin.agent ?? item.origin.clientId)
				: undefined,
		waitingSince: item.waitingSince,
		updatedAt: item.updatedAt,
		appOnly: isAppOnlyKind(item.kind),
		outcome: item.outcome?.type,
	};
}

async function viewBase(context: ToolContext) {
	const profile = await viewerProfile(context);
	return {
		locale: profile.locale,
		helmUrl: helmUrl(context),
		canWrite: canWrite(context.access),
		userName: profile.name,
		now: context.now().getTime(),
	};
}

export async function itemCard(
	context: ToolContext,
	{ item, answer, deliveries }: ItemWithAnswer,
): Promise<ItemCardResult> {
	return {
		view: "item",
		...(await viewBase(context)),
		item: viewItem(item),
		answer: answer
			? {
					choice: answer.choice,
					choiceIndex: answer.choiceIndex,
					comment: answer.comment,
					at: answer.at,
					via: answer.via,
					actions: [...new Set(deliveries.map((d) => d.action))],
				}
			: undefined,
	};
}

/** The plain-text card for hosts without views (design "Text fallback"). */
export function itemCardText(
	result: Pick<ItemCardResult, "item" | "answer" | "locale">,
	url: string,
): string {
	const { item, answer } = result;
	const m = MESSAGES[result.locale];
	const lines = [
		`${item.title} (${m.sections[item.section]} · ${item.displayId})`,
	];
	if (item.question) lines.push(item.question);
	if (item.why) lines.push(`${m.item.whyYou}: ${item.why}`);
	item.options.forEach((option, index) => {
		const advice = index === item.recommended ? ` [${m.item.recommended}]` : "";
		const consequence = option.consequence ? ` — ${option.consequence}` : "";
		lines.push(`${index + 1}. ${option.label}${advice}${consequence}`);
	});
	if (answer) lines.push(`${m.item.answer}: ${answer.choice}`);
	else if (item.status !== "open")
		lines.push(
			item.status === "withdrawn" ? m.mcpViews.withdrawn : m.mcpViews.closed,
		);
	lines.push(`Helm: ${url}`);
	return lines.join("\n");
}

function inboxSections(items: PublicItem[]): InboxSection[] {
	const bySection = new Map<Section, PublicItem[]>();
	for (const item of items) {
		const list = bySection.get(item.section) ?? [];
		list.push(item);
		bySection.set(item.section, list);
	}
	const order = Object.values(SECTION_GROUPS).flat() as Section[];
	return order.flatMap((key) => {
		const rows = (bySection.get(key) ?? []).sort(
			(a, b) => a.waitingSince - b.waitingSince,
		);
		if (rows.length === 0) return [];
		return [
			{
				key,
				open: rows.length,
				blocking: rows.filter((item) => item.blocksWork).length,
				unsure:
					key === "triaged" ? rows.filter((i) => i.uncertainty).length : 0,
				items: rows.slice(0, SECTION_PREVIEW).map((item) => ({
					id: item.id,
					displayId: displayIdOf(item),
					title: item.title,
					app: item.app,
					waitingSince: item.waitingSince,
					blocksWork: item.blocksWork,
				})),
			},
		];
	});
}

export const viewTools = [
	defineTool({
		name: "show_item",
		title: "Show item",
		description:
			'Show one Helm item as a decision card the user can answer in the chat: why them, the question, the options with their consequence and the recommendation. Merge, release, design and datamodel items show "Open in Helm" instead. Use it after posting, or when the user asks about an item. Hosts without views get the same card as text.',
		access: "read",
		view: "item",
		input: { itemId: itemIdInput },
		summary: (result: ItemCardResult) =>
			itemCardText(result, `${result.helmUrl}/i/${result.item.id}`),
		async run({ itemId }, context): Promise<ItemCardResult> {
			const found = await context.backend.query(api.items.get, {
				itemId: itemId as Id<"items">,
			});
			return itemCard(context, found);
		},
	}),
	defineTool({
		name: "show_inbox",
		title: "Show inbox",
		description:
			"Show what is waiting for the user in Helm, per section (Decide · Do · Review), with counts, what blocks work, and the three oldest items each. The user taps an item to open its card. Optional section narrows it to one.",
		access: "read",
		view: "inbox",
		input: { section: z.enum(SECTIONS).optional() },
		summary: (result: InboxResult) => {
			const m = MESSAGES[result.locale];
			if (result.open === 0) return m.mcpViews.inbox.empty;
			const lines = result.sections.map(
				(section) =>
					`${m.sections[section.key]}: ${section.open}${section.blocking ? ` (${section.blocking} ${m.mcpViews.blocksWork})` : ""}\n${section.items
						.map(
							(item) =>
								`- ${item.title} · ${item.displayId} · ${waitLabel(item.waitingSince, result.now, result.locale)}`,
						)
						.join("\n")}`,
			);
			return [
				`${plural(result.locale, result.open, m.inbox.waiting)} · ${result.helmUrl}`,
				...lines,
			].join("\n\n");
		},
		async run({ section }, context): Promise<InboxResult> {
			const items = await context.backend.query(api.items.listOpen, {
				section,
				limit: INBOX_READ,
			});
			return {
				view: "inbox",
				...(await viewBase(context)),
				open: items.length,
				blocking: items.filter((item) => item.blocksWork).length,
				oldest: items.reduce<number | undefined>(
					(oldest, item) =>
						oldest === undefined || item.waitingSince < oldest
							? item.waitingSince
							: oldest,
					undefined,
				),
				sections: inboxSections(items),
				section,
			};
		},
	}),
	defineTool({
		name: "show_connections",
		title: "Show connections",
		description:
			"Show whether the user's Helm connections work (issues, code, errors, callbacks) and which agents post through MCP. Status only: fixing a connection happens in Helm.",
		access: "read",
		view: "connections",
		input: {},
		summary: (result: ConnectionsResult) => {
			const v = MESSAGES[result.locale].mcpViews;
			const m = v.connections;
			const status = {
				active: m.connected,
				error: m.error,
				revoked: m.revoked,
			} as const;
			const head =
				result.needsAttention === 0
					? m.allConnected
					: plural(result.locale, result.needsAttention, m.attention);
			return [
				head,
				...result.connections.map(
					(c) =>
						`- ${v.kinds[c.kind]}: ${c.name} (${c.provider}) — ${status[c.status]}`,
				),
				...result.agents.map((a) => `- ${m.agents}: ${a.name}`),
			].join("\n");
		},
		async run(_, context): Promise<ConnectionsResult> {
			const status = await context.backend.query(api.connections.status, {});
			return {
				view: "connections",
				...(await viewBase(context)),
				needsAttention: status.connections.filter((c) => c.status !== "active")
					.length,
				connections: status.connections,
				agents: status.agents,
			};
		},
	}),
	defineTool({
		name: "answer_item",
		title: "Answer item",
		description:
			"For Helm's views only: sends the answer the user picked on a card. Agents never answer items; post them and wait.",
		access: "write",
		visibility: "app",
		input: {
			itemId: itemIdInput,
			choiceIndex: z.number().int().min(0),
			itemVersion: z
				.number()
				.describe("The item's updatedAt as the card showed it."),
			comment: z.string().max(4000).optional(),
		},
		summary: (result: ItemCardResult) =>
			itemCardText(result, `${result.helmUrl}/i/${result.item.id}`),
		async run(
			{ itemId, choiceIndex, itemVersion, comment },
			context,
		): Promise<ItemCardResult> {
			const id = itemId as Id<"items">;
			// The same Convex answer as the app: it refuses merge, release,
			// design and datamodel for a connected app, a closed or changed
			// item, and a second answer.
			await context.backend.mutation(api.items.answer, {
				itemId: id,
				choiceIndex,
				itemVersion,
				comment: comment?.trim() || undefined,
				via: "view",
			});
			return itemCard(
				context,
				await context.backend.query(api.items.get, { itemId: id }),
			);
		},
	}),
];
