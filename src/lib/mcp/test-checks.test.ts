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

it("preserves individual results through both MCP reads", async () => {
	setupEnv();
	vi.useFakeTimers();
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

	const checks = [
		{ id: "a", scenario: "Open", expected: "Ready" },
		{ id: "b", scenario: "Save", expected: "Saved" },
	];
	const { item } = (await ask(
		"post_item",
		decision({ kind: "test", checks }),
	)) as { item: { id: string; updatedAt: string } };
	const itemId = item.id;
	const checkResults = [
		{ id: "a", result: "ok" as const },
		{ id: "b", result: "problem" as const, comment: "Timeout" },
	];
	const input = {
		itemId,
		itemVersion: Date.parse(item.updatedAt),
		choiceIndex: 1,
		checkResults,
	};
	const user = t.withIdentity(ERIC);
	for (const invalid of [
		{ ...input, choiceIndex: 0 },
		{ ...input, checkResults: checkResults.slice(1) },
		{ ...input, checkResults: [...checkResults].reverse() },
	])
		await expect(
			user.mutation(api.items.answer, invalid),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
	await user.mutation(api.items.answer, input);
	const answer = {
		choiceIndex: 1,
		checkResults: checkResults.map((r, i) => ({ ...checks[i], ...r })),
	};
	expect(await ask("get_item", { itemId })).toMatchObject({ answer });
	expect(await ask("list_answers", { mine: true })).toMatchObject({
		answers: [{ answer }],
	});
});
