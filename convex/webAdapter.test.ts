import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ConvexLike, createConvexHelm } from "../src/lib/helm/convex";
import {
	agent,
	clearEnv,
	ERIC,
	postAs,
	sessionToken,
	setup,
	setupEnv,
	stubClerkJwks,
	type T,
} from "../test/helm";
import { api } from "./_generated/api";

/**
 * The web app's Convex adapter (`src/lib/helm/convex.ts`) against the real
 * functions: an agent posts through the same action MCP uses, the web
 * snapshot shows it, the web answers it, and the agent lists the answer.
 */

const WRITE = agent("helm:read helm:write");
const HEAD = "dddddddddddddddddddddddddddddddddddddddd";

beforeEach(() => {
	setupEnv();
	stubClerkJwks();
});
afterEach(() => {
	clearEnv();
	vi.unstubAllGlobals();
});

/** A `ConvexReactClient` stand-in over convex-test; `refresh` re-runs every watch. */
function webClient(t: T) {
	type Call = (fn: unknown, args: unknown) => Promise<unknown>;
	const eric = t.withIdentity(ERIC) as unknown as {
		query: Call;
		mutation: Call;
		action: Call;
	};
	const watches: (() => Promise<void>)[] = [];
	const client = {
		watchQuery(query: unknown, args: unknown) {
			let value: unknown;
			const listeners = new Set<() => void>();
			watches.push(async () => {
				value = await eric.query(query, args);
				for (const listener of listeners) listener();
			});
			return {
				onUpdate(listener: () => void) {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
				localQueryResult: () => value,
			};
		},
		mutation: (fn: unknown, args: unknown) => eric.mutation(fn, args),
		action: (fn: unknown, args: unknown) => eric.action(fn, args),
	} as unknown as ConvexLike;
	return {
		client,
		refresh: async () => {
			for (const watch of watches) await watch();
		},
	};
}

function helm(t: T) {
	const { client, refresh } = webClient(t);
	const navigate = vi.fn();
	const api = createConvexHelm(client, { navigate });
	const stop = api.subscribe(() => undefined);
	return { api, refresh, stop, navigate };
}

describe("web data over Convex", () => {
	it("shows a posted item, answers it once, and the agent lists the answer", async () => {
		const t = setup();
		const web = helm(t);
		expect(web.api.getSnapshot()).toBeUndefined();
		const { item } = await postAs(t, WRITE);
		await web.refresh();
		const snapshot = web.api.getSnapshot();
		expect(snapshot?.items).toHaveLength(1);
		expect(snapshot?.items[0]).toMatchObject({
			id: item.id,
			title: "Pick a name",
			options: [
				{ id: "0", label: "Helm", consequence: "Keep it" },
				{ id: "1", label: "Rudder" },
			],
			recommended: "0",
			origin: { type: "mcp", client: "client_t3" },
		});

		// A second tab holds the same, now stale, snapshot.
		const other = helm(t);
		await other.refresh();

		await web.api.answer({ itemId: item.id, optionId: "1", note: " ok " });
		await web.refresh();
		const after = web.api.getSnapshot();
		expect(after?.items).toEqual([]);
		expect(after?.answers).toMatchObject([
			{ itemId: item.id, choice: "Rudder", note: "ok" },
		]);

		await expect(
			other.api.answer({ itemId: item.id, optionId: "0" }),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });

		const listed = await t.withIdentity(WRITE).query(api.answers.list, {});
		expect(listed.map((row) => row.answer.choice)).toEqual(["Rudder"]);
	});

	it("answers a merge only with a fresh session token, at the pinned head", async () => {
		const t = setup();
		const web = helm(t);
		const { item } = await postAs(t, WRITE, {
			kind: "merge",
			options: [{ label: "Mergen", merges: true }, { label: "Niet nu" }],
			refs: [
				{
					kind: "pr",
					provider: "github",
					externalId: "AppElent/helm#5",
					headSha: HEAD,
				},
			],
		});
		await web.refresh();
		expect(web.api.getSnapshot()?.items[0]?.options[0]).toMatchObject({
			id: "0",
			merges: true,
		});
		await expect(
			web.api.answer({ itemId: item.id, optionId: "0" }),
		).rejects.toMatchObject({ data: { code: "recentSignInRequired" } });
		await expect(
			web.api.answer({
				itemId: item.id,
				optionId: "0",
				sessionToken: await sessionToken({ fva: [12, -1] }),
			}),
		).rejects.toMatchObject({ data: { code: "recentSignInRequired" } });
		await web.api.answer({
			itemId: item.id,
			optionId: "0",
			sessionToken: await sessionToken({}),
		});
		await web.refresh();
		expect(web.api.getSnapshot()?.answers[0]).toMatchObject({
			choice: "Mergen",
			headSha: HEAD,
		});
	});

	it("refuses an answer to an item that changed after the user chose", async () => {
		const t = setup();
		const web = helm(t);
		const { item } = await postAs(t, WRITE);
		await web.refresh();
		const seen = web.api.getSnapshot()?.items[0];
		expect(seen?.version).toBe(item.updatedAt);
		// The agent swaps the options during the undo window.
		await t.withIdentity(WRITE).mutation(api.items.update, {
			itemId: item.id,
			patch: { options: [{ label: "Rudder" }, { label: "Helm" }] },
		});
		await web.refresh();
		await expect(
			web.api.answer({
				itemId: item.id,
				optionId: "0",
				itemVersion: seen?.version,
			}),
		).rejects.toMatchObject({ data: { code: "itemChanged" } });
	});

	it("shows more than one page of open items", async () => {
		const t = setup();
		const web = helm(t);
		const { item } = await postAs(t, WRITE);
		const row = await t.run(async (ctx) => ctx.db.get(item.id));
		await t.run(async (ctx) => {
			if (!row) throw new Error("missing");
			const { _id, _creationTime, ...rest } = row;
			for (let i = 1; i <= 100; i++)
				await ctx.db.insert("items", { ...rest, title: `Item ${i}` });
		});
		await web.refresh();
		expect(web.api.getSnapshot()?.items).toHaveLength(101);
	});

	it("shows a merge item in the merge section whatever section it names", async () => {
		const t = setup();
		const web = helm(t);
		await postAs(t, WRITE, {
			kind: "merge",
			section: "choice",
			options: [{ label: "Mergen", merges: true }, { label: "Niet nu" }],
			refs: [
				{
					kind: "pr",
					provider: "github",
					externalId: "AppElent/helm#7",
					headSha: HEAD,
				},
			],
		});
		await web.refresh();
		expect(web.api.getSnapshot()?.items[0]).toMatchObject({
			kind: "merge",
			section: "merge",
		});
	});

	it("maps settings, reopens an answer, and refuses what is not built yet", async () => {
		const t = setup();
		const web = helm(t);
		const { item } = await postAs(t, WRITE);
		await web.refresh();
		await web.api.setNotification("merge", true);
		await web.api.setNotification("unsure", true);
		await web.api.setSectionHidden("hands", true);
		const answerId = await web.api.answer({ itemId: item.id, optionId: "0" });
		await web.refresh();
		const snapshot = web.api.getSnapshot();
		expect(Object.keys(snapshot?.settings.notifications ?? {}).sort()).toEqual([
			"merge",
			"unsure",
		]);
		expect(snapshot?.settings.hiddenSections).toEqual(["hands"]);

		await web.api.reopen(answerId);
		await web.refresh();
		expect(web.api.getSnapshot()?.items.map((i) => i.id)).toEqual([item.id]);

		for (const call of [
			() => web.api.testRoute("choice"),
			() => web.api.revokeAgent("client_t3"),
			() => web.api.connect({ kind: "errors", provider: "sentry" }),
		])
			await expect(call()).rejects.toMatchObject({
				data: { code: "actionUnavailable" },
			});
		web.stop();
	});

	it("shows pulled rows as Nieuw and Triaged issues and answers one", async () => {
		const t = setup();
		const web = helm(t);
		const now = Date.now();
		const itemId = await t.run(async (ctx) => {
			const connectionId = await ctx.db.insert("connections", {
				owner: ERIC.subject,
				kind: "issues",
				provider: "linear",
				auth: "oauth",
				name: "Linear",
				status: "active",
				createdAt: now,
				updatedAt: now,
			});
			const sourceId = await ctx.db.insert("sources", {
				owner: ERIC.subject,
				connectionId,
				kind: "issueQuery",
				name: "Onlangs getriaged",
				enabled: true,
				section: "triaged",
				filter: {},
				lastError: "unreachable",
				createdAt: now,
				updatedAt: now,
			});
			return await ctx.db.insert("items", {
				owner: ERIC.subject,
				origin: { type: "pull", sourceId, externalId: "lin-1" },
				section: "triaged",
				kind: "triage",
				title: "Login breaks on iPad",
				app: "Helm",
				appKey: "helm",
				tier: "high",
				uncertainty: "missing:priority",
				issue: { type: "bug", state: "Todo" },
				options: [{ label: "Klopt" }],
				recommended: 0,
				links: [],
				refs: [
					{
						kind: "issue",
						provider: "linear",
						externalId: "ENG-7",
						url: "https://linear.app/x/issue/ENG-7",
					},
				],
				blocksWork: false,
				dedupeKey: "linear:lin-1",
				postHash: "pull",
				status: "open",
				sourceCreatedAt: now - 60_000,
				createdAt: now,
				updatedAt: now,
			});
		});
		await web.refresh();
		const snapshot = web.api.getSnapshot();
		expect(snapshot?.items).toEqual([]);
		expect(snapshot?.issues).toEqual([
			expect.objectContaining({
				id: itemId,
				externalId: "ENG-7",
				scope: "triaged",
				unsure: "noPriority",
				app: "Helm",
				risk: "high",
				type: "bug",
				reason: "Todo · Linear",
				waitsOnUser: false,
				appLocked: false,
			}),
		]);
		expect(snapshot?.sources).toMatchObject([
			{ name: "Onlangs getriaged", lastError: "unreachable", openCount: 1 },
		]);
		expect(snapshot?.connections[0]?.sources).toHaveLength(1);

		// Edits reach the server's action: this connection has no token left.
		await expect(
			web.api.editIssue({ issueId: itemId, field: "priority", value: "high" }),
		).rejects.toMatchObject({ data: { code: "providerRevoked" } });
		await expect(
			web.api.editIssue({ issueId: "x", field: "app", value: "Helm" }),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });

		await web.api.answerIssue({ issueId: itemId, action: "confirm" });
		await web.refresh();
		expect(web.api.getSnapshot()?.issues).toEqual([]);
		expect(web.api.getSnapshot()?.answers).toMatchObject([
			{ itemId, choice: "Klopt" },
		]);
		web.stop();
	});

	it("adds a callback route action and edits its template", async () => {
		const t = setup();
		const web = helm(t);
		await web.refresh();
		await expect(
			web.api.addRouteAction({ section: "choice", type: "callback.notify" }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		const { secret } = await web.api.addWebhook({
			name: "OpenBot",
			url: "https://hooks.example.com/helm",
		});
		expect(secret).toMatch(/^whsec_/);
		await web.refresh();
		await web.api.addRouteAction({
			section: "choice",
			type: "callback.notify",
		});
		await web.refresh();
		const [route] = web.api.getSnapshot()?.routes ?? [];
		expect(route).toMatchObject({
			section: "choice",
			actions: [{ type: "callback.notify", target: "OpenBot" }],
		});
		const actionId = route?.actions[0]?.id ?? "";
		await web.api.saveTemplate({
			section: "choice",
			actionId,
			template: { nl: "Klaar", en: "Done" },
		});
		await web.refresh();
		expect(web.api.getSnapshot()?.routes[0]?.actions[0]?.template).toEqual({
			nl: "Klaar",
			en: "Done",
		});
		await web.api.removeRouteAction({ section: "choice", actionId });
		await web.refresh();
		expect(web.api.getSnapshot()?.routes[0]?.actions).toEqual([]);
	});
});
