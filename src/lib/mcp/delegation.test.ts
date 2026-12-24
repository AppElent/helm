// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../../../convex/_generated/api";
import {
	agent,
	clearEnv,
	decision,
	ERIC,
	setup,
	setupEnv,
} from "../../../test/helm";
import { READ_WRITE, result, rpc, type ToolResult } from "../../../test/mcp";
import { handleHelmMcpRequest } from "./handler";
import type { HelmBackend } from "./tools/define";

afterEach(() => {
	clearEnv();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("marks a delegated design answer and wakes only its asker across two MCP clients", async () => {
	setupEnv();
	vi.useFakeTimers();
	const webhook = vi.fn(
		async (_url: string, _init: RequestInit) => new Response("ok"),
	);
	vi.stubGlobal("fetch", webhook);
	const t = setup();
	const client =
		(clientId: string) =>
		async (name: string, args: Record<string, unknown>) => {
			const response = await handleHelmMcpRequest(
				rpc("tools/call", { name, arguments: args }, { token: clientId }),
				{
					issuer: ERIC.issuer,
					verifyToken: async (token) => ({
						userId: ERIC.subject,
						clientId: token,
						token,
						scopes: new Set(READ_WRITE),
					}),
					createBackend: (token) =>
						t.withIdentity(
							agent(READ_WRITE.join(" "), ERIC.subject, token),
						) as unknown as HelmBackend,
				},
			);
			const out = await result<ToolResult>(response);
			expect(out.isError, out.content[0]?.text).toBeFalsy();
			return out.structuredContent;
		};
	const ask = client("asker");
	const review = client("reviewer");
	await review(
		"post_item",
		decision({ agent: "Reviewer", dedupeKey: "intro" }),
	);
	const url = "https://hooks.example.com/asker";
	const posted = await ask(
		"post_item",
		decision({ kind: "design", tier: "low", callback: { url } }),
	);
	const {
		item: { id: itemId },
	} = posted as { item: { id: string } };
	const ruleId = await t.withIdentity(ERIC).action(api.delegation.save, {
		name: "Designs",
		answerer: { type: "agent", clientId: "reviewer", name: "Reviewer" },
		match: { sections: ["design"], maxTier: "low", askers: ["asker"] },
		allowHighMerge: false,
	});
	const reason = "The original name is clearer.";
	const reviewed = (await review("get_item", { itemId })) as {
		item: { updatedAt: string };
	};
	const saved = await review("answer_for_user", {
		itemVersion: reviewed.item.updatedAt,
		itemId,
		choiceIndex: 0,
		reason,
	});
	const mark = {
		via: "delegate",
		delegate: { name: "Reviewer", clientId: "reviewer" },
		rule: { id: ruleId, name: "Designs" },
		comment: reason,
	};
	expect(saved).toMatchObject({ answer: mark });
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	expect(webhook).toHaveBeenCalledTimes(1);
	expect(webhook.mock.calls[0]?.[0]).toBe(url);
	const body = webhook.mock.calls[0]?.[1].body;
	expect(JSON.parse(String(body))).toMatchObject({
		type: "helm.item.answered",
		itemId,
	});
	expect(String(body)).not.toContain(reason);
	expect(await ask("get_item", { itemId })).toMatchObject({
		answer: mark,
		deliveries: [{ state: "done" }],
	});
	expect(await ask("show_item", { itemId })).toMatchObject({ answer: mark });
	expect(await ask("list_answers", { mine: true })).toMatchObject({
		answers: [{ answer: mark }],
	});
	expect(await review("list_answers", { mine: true })).toEqual({
		answers: [],
		notes: [],
	});
	const audit = await t.run((ctx) => ctx.db.query("audit").collect());
	expect(audit).toContainEqual(
		expect.objectContaining({
			actor: "agent:reviewer",
			action: "answeredByDelegate",
			detail: ruleId,
			itemId,
		}),
	);
});
