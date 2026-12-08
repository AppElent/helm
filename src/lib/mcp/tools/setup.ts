import { plural } from "@helm/core/i18n";
import { MESSAGES } from "@helm/core/messages";
import {
	ITEM_KINDS,
	LIMITS,
	ROUTE_ACTION_TYPES,
	SECTIONS,
	TIERS,
} from "@helm/core/model";
import {
	SETUP_LIMITS,
	type SetupCounts,
	setupGroupCount,
} from "@helm/core/setup";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { defineTool } from "./define";
import { agentShape } from "./items";
import { viewerProfile } from "./profile";

/**
 * Setup proposals (APP-1176): an agent proposes callbacks and routes as one
 * item; the user approves it in the Helm app. Agents never write connections
 * or routes themselves.
 */

/**
 * The only keys a proposal may hold. Anything else (an OAuth connection, a
 * secret, a setting, a device, deleting a connection) is refused with
 * `setupNotAllowed` rather than silently dropped, so the agent learns it has
 * to send the user to Helm for that.
 */
const ALLOWED = {
	change: ["connections", "routes"],
	connection: ["ref", "name", "url"],
	add: ["op", "name", "match", "actions", "enabled"],
	change_: ["op", "routeId", "name", "match", "actions"],
	disable: ["op", "routeId"],
	action: ["type", "connection", "template", "value"],
	actionConnection: ["id", "ref"],
	match: ["section", "kind", "origin", "app"],
	template: ["nl", "en"],
} as const;

function only(value: unknown, keys: readonly string[]) {
	if (value === undefined) return;
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new ConvexError({ code: "setupNotAllowed" });
	for (const key of Object.keys(value))
		if (!keys.includes(key)) throw new ConvexError({ code: "setupNotAllowed" });
}

/** Throws `setupNotAllowed` for anything outside callbacks and routes. */
export function assertSetupShape(change: unknown) {
	only(change, ALLOWED.change);
	const { connections, routes } = change as {
		connections?: unknown[];
		routes?: unknown[];
	};
	for (const connection of connections ?? [])
		only(connection, ALLOWED.connection);
	for (const route of routes ?? []) {
		const op = (route as { op?: unknown }).op;
		only(
			route,
			op === "add"
				? ALLOWED.add
				: op === "change"
					? ALLOWED.change_
					: op === "disable"
						? ALLOWED.disable
						: [],
		);
		const { match, actions } = route as { match?: unknown; actions?: unknown };
		only(match, ALLOWED.match);
		for (const action of Array.isArray(actions) ? actions : []) {
			only(action, ALLOWED.action);
			const { connection, template } = action as {
				connection?: unknown;
				template?: unknown;
			};
			only(connection, ALLOWED.actionConnection);
			only(template, ALLOWED.template);
		}
	}
}

const match = z
	.looseObject({
		section: z.enum(SECTIONS).optional(),
		kind: z.enum(ITEM_KINDS).optional(),
		origin: z.enum(["mcp", "pull", "app"]).optional(),
		app: z.string().max(LIMITS.app).optional(),
	})
	.describe("Which answered items the route takes. Empty matches every item.");

const action = z.looseObject({
	type: z.enum(ROUTE_ACTION_TYPES),
	connection: z
		.looseObject({
			id: z
				.string()
				.optional()
				.describe("An existing connection's id, from show_connections."),
			ref: z
				.string()
				.optional()
				.describe(
					"The ref of a callback in this proposal's connections. Only for callback.notify.",
				),
		})
		.describe("Exactly one of id or ref."),
	template: z
		.looseObject({ nl: z.string().optional(), en: z.string().optional() })
		.optional()
		.describe("Per language, for an issue.comment."),
	value: z.string().optional().describe("The label for an issue.label."),
});

const route = z.union([
	z.looseObject({
		op: z.literal("add"),
		name: z.string().min(1).max(LIMITS.name),
		match,
		actions: z.array(action),
		enabled: z.boolean().optional(),
	}),
	z.looseObject({
		op: z.literal("change"),
		routeId: z.string().min(1).describe("A route id from list_routes."),
		name: z.string().min(1).max(LIMITS.name).optional(),
		match: match.optional(),
		actions: z
			.array(action)
			.optional()
			.describe("Replaces the route's whole action list."),
	}),
	z.looseObject({
		op: z.literal("disable"),
		routeId: z.string().min(1).describe("A route id from list_routes."),
	}),
]);

const change = z
	.looseObject({
		connections: z
			.array(
				z.looseObject({
					ref: z
						.string()
						.min(1)
						.max(40)
						.describe('Your local key for it, such as "c1".'),
					name: z.string().min(1).max(LIMITS.name),
					url: z
						.string()
						.url()
						.describe("The https URL Helm POSTs to when an item is answered."),
				}),
			)
			.max(SETUP_LIMITS.connections)
			.describe(
				"Callback connections to add. Helm makes their signing secrets.",
			),
		routes: z.array(route).max(SETUP_LIMITS.routes),
	})
	.describe(
		"Callbacks to add and routes to add, change or disable. Nothing else: OAuth connections, secrets, settings and devices are refused.",
	);

type ProposeResult = {
	itemId: string;
	created: boolean;
	counts: SetupCounts;
	summary: string;
};

export const setupTools = [
	defineTool({
		name: "list_routes",
		title: "List routes",
		description:
			"List the user's routes: what each does when an item is answered (wake a callback, comment or label an issue), with its id, name, match, actions with their connection's id and name, order and enabled. Read this and show_connections before propose_setup. No URLs or secrets.",
		access: "read",
		input: {},
		async run(_, { backend }) {
			return {
				routes: agentShape(await backend.query(api.routes.overview, {})),
			};
		},
	}),
	defineTool({
		name: "propose_setup",
		title: "Propose setup",
		description:
			"Propose callback connections and routes for Helm as one item the user approves in the Helm app. Helm applies the whole change as the user, or nothing when something changed since; it makes the signing secrets then and shows them only to the user. Idempotent on key, like post_item. Read list_routes and show_connections first; load the set-up-helm skill.",
		access: "write",
		annotations: { idempotentHint: true },
		input: {
			key: z
				.string()
				.min(1)
				.max(LIMITS.dedupeKey)
				.describe("Your stable key for this proposal, such as setup:factory."),
			title: z.string().min(1).max(LIMITS.title),
			app: z.string().max(LIMITS.app).optional(),
			why: z
				.string()
				.max(LIMITS.why)
				.optional()
				.describe("Why the user has to approve this."),
			summary: z
				.string()
				.max(LIMITS.summary)
				.optional()
				.describe("What the change does, in one or two sentences."),
			question: z.string().max(LIMITS.question).optional(),
			links: z
				.array(z.object({ label: z.string().min(1), url: z.string().url() }))
				.max(LIMITS.links)
				.optional(),
			tier: z.enum(TIERS).optional(),
			blocksWork: z.boolean().optional(),
			agent: z
				.string()
				.max(LIMITS.agent)
				.optional()
				.describe("Your name as the user knows it."),
			callback: z
				.object({
					url: z.string().url().optional(),
					connectionId: z.string().optional(),
				})
				.optional()
				.describe(
					"Wake you when the user approves or rejects, as on post_item.",
				),
			change,
		},
		summary: (result: ProposeResult) => result.summary,
		async run(args, context): Promise<ProposeResult> {
			assertSetupShape(args.change);
			const { callback, change: proposed, ...rest } = args;
			const result = await context.backend.action(api.setupProposals.propose, {
				...rest,
				callback: callback && {
					url: callback.url,
					connectionId: callback.connectionId as Id<"connections"> | undefined,
				},
				change: proposed as never,
			});
			const { locale } = await viewerProfile(context);
			const m = MESSAGES[locale];
			const { counts } = result;
			const lines = [
				`${result.item.title} · ${plural(locale, counts.total, m.setup.changes)}`,
			];
			if (counts.connectionsAdded)
				lines.push(
					`${m.setup.connections}: ${setupGroupCount(m, { added: counts.connectionsAdded })}`,
				);
			if (counts.routesAdded + counts.routesChanged + counts.routesDisabled)
				lines.push(
					`${m.setup.routes}: ${setupGroupCount(m, {
						added: counts.routesAdded,
						changed: counts.routesChanged,
						disabled: counts.routesDisabled,
					})}`,
				);
			lines.push(m.mcpViews.appOnly.setup, `id: ${result.item.id}`);
			return {
				itemId: result.item.id,
				created: result.created,
				counts,
				summary: lines.join("\n"),
			};
		},
	}),
];
