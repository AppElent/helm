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

/** `commentCreate` refuses the id because a comment has it already. */
const DUPLICATE_ID = Response.json({
	errors: [
		{
			message: "Argument Validation Error: id already exists",
			extensions: { code: "INVALID_INPUT" },
		},
	],
});

/** A fetch whose `commentCreate` refuses the id and whose lookup answers `lookup`. */
function duplicateThenLookup(lookup: () => Response) {
	const queries: string[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (_url: string, init: RequestInit) => {
			const { query } = JSON.parse(String(init.body)) as { query: string };
			queries.push(query);
			if (query.includes("commentCreate")) return DUPLICATE_ID.clone();
			return lookup();
		}),
	);
	return queries;
}

describe("commentOnIssue after a refused duplicate id", () => {
	it("rethrows the create's error when CommentById answers INVALID_INPUT", async () => {
		const queries = duplicateThenLookup(() =>
			Response.json({
				errors: [
					{
						message: "Entity not found: Comment",
						extensions: { code: "INVALID_INPUT" },
					},
				],
			}),
		);

		await expect(
			commentOnIssue("tok", "uuid-1", "hi", COMMENT_ID),
		).rejects.toMatchObject({ failure: "invalidRule", reason: "invalidInput" });
		expect(queries[1]).toContain("CommentById");
	});

	it("stays retryable when CommentById answers 403", async () => {
		duplicateThenLookup(() => new Response("Forbidden", { status: 403 }));

		await expect(
			commentOnIssue("tok", "uuid-1", "hi", COMMENT_ID),
		).rejects.toEqual(new ProviderError("unreachable"));
	});

	it.each([
		["code FORBIDDEN", { code: "FORBIDDEN" }],
		["extensions.type 'forbidden'", { type: "forbidden" }],
		["code GRAPHQL_VALIDATION_FAILED", { code: "GRAPHQL_VALIDATION_FAILED" }],
	])(
		"stays retryable when CommentById answers %s",
		async (_name, extensions) => {
			duplicateThenLookup(() =>
				Response.json({ errors: [{ message: "No", extensions }] }),
			);

			const error = await commentOnIssue(
				"tok",
				"uuid-1",
				"hi",
				COMMENT_ID,
			).catch((e: unknown) => e);
			expect(error).toBeInstanceOf(ProviderError);
			expect((error as ProviderError).failure).toBe("unreachable");
		},
	);

	it("throws revoked when CommentById answers 401", async () => {
		duplicateThenLookup(() => new Response("Unauthorized", { status: 401 }));

		await expect(
			commentOnIssue("tok", "uuid-1", "hi", COMMENT_ID),
		).rejects.toEqual(new ProviderError("revoked"));
	});

	it("throws revoked when CommentById answers AUTHENTICATION_ERROR", async () => {
		duplicateThenLookup(() =>
			Response.json({
				errors: [
					{
						message: "Authentication required",
						extensions: { code: "AUTHENTICATION_ERROR" },
					},
				],
			}),
		);

		await expect(
			commentOnIssue("tok", "uuid-1", "hi", COMMENT_ID),
		).rejects.toEqual(new ProviderError("revoked"));
	});
});

describe("linearRequest", () => {
	it.each([
		["HTTP 403", () => new Response("Forbidden", { status: 403 }), "forbidden"],
		[
			"FORBIDDEN",
			() =>
				Response.json({
					errors: [{ message: "No", extensions: { code: "FORBIDDEN" } }],
				}),
			"forbidden",
		],
		[
			"GRAPHQL_VALIDATION_FAILED",
			() =>
				Response.json({
					errors: [
						{
							message: "Bad query",
							extensions: { code: "GRAPHQL_VALIDATION_FAILED" },
						},
					],
				}),
			"validation",
		],
		[
			"INVALID_INPUT",
			() =>
				Response.json({
					errors: [
						{ message: "Bad id", extensions: { code: "INVALID_INPUT" } },
					],
				}),
			"invalidInput",
		],
		[
			"INVALID_INPUT next to FORBIDDEN",
			() =>
				Response.json({
					errors: [
						{ message: "Bad id", extensions: { code: "INVALID_INPUT" } },
						{ message: "No", extensions: { type: "forbidden" } },
					],
				}),
			"forbidden",
		],
	])(
		"keeps %s as invalidRule, with its reason",
		async (_name, answer, reason) => {
			vi.stubGlobal(
				"fetch",
				vi.fn(async () => answer()),
			);

			await expect(
				linearRequest("tok", "query { viewer { id } }"),
			).rejects.toMatchObject({ failure: "invalidRule", reason });
		},
	);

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
