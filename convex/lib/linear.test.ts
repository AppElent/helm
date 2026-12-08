import { afterEach, describe, expect, it, vi } from "vitest";
import { commentOnIssue, linearRequest, ProviderError } from "./linear";

afterEach(() => {
	vi.unstubAllGlobals();
});

const COMMENT_ID = "81fd8989-33f5-46f8-b1f4-b49c0b3246e2";

describe("commentOnIssue", () => {
	it("reconciles via CommentById when commentCreate returns success: false", async () => {
		const queries: string[] = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init: RequestInit) => {
				const { query } = JSON.parse(String(init.body)) as { query: string };
				queries.push(query);
				if (query.includes("commentCreate"))
					return Response.json({
						data: { commentCreate: { success: false, comment: null } },
					});
				return Response.json({
					data: {
						comment: {
							id: COMMENT_ID,
							issue: { id: "uuid-1", identifier: "ENG-1" },
						},
					},
				});
			}),
		);

		expect(await commentOnIssue("tok", "uuid-1", "hi", COMMENT_ID)).toBe(
			COMMENT_ID,
		);
		expect(queries).toHaveLength(2);
		expect(queries[1]).toContain("CommentById");
	});

	it("classifies Linear extensions.type 'invalid input' without code as invalidRule", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init: RequestInit) => {
				const { query } = JSON.parse(String(init.body)) as { query: string };
				if (query.includes("commentCreate"))
					return Response.json({
						errors: [
							{
								message: "Entity not found: Issue",
								extensions: { type: "invalid input" },
							},
						],
					});
				return Response.json({
					errors: [
						{
							message: "Entity not found: Comment",
							extensions: { type: "invalid input" },
						},
					],
				});
			}),
		);

		await expect(
			commentOnIssue("tok", "uuid-missing", "hi", COMMENT_ID),
		).rejects.toMatchObject({
			name: "ProviderError",
			failure: "invalidRule",
		});
	});
});

describe("linearRequest", () => {
	it("maps extensions.type 'authentication error' to ProviderError('revoked')", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				Response.json({
					errors: [
						{
							message: "Invalid token",
							extensions: { type: "authentication error" },
						},
					],
				}),
			),
		);

		await expect(
			linearRequest("tok", "query { viewer { id } }"),
		).rejects.toEqual(new ProviderError("revoked"));
	});
});
