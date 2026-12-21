// @vitest-environment node
import { describe, expect, it } from "vitest";
import { handleLlmsTxtRequest } from "./llmsTxt";
import { INSTRUCTIONS } from "./server";

describe("llms.txt", () => {
	it.each(["https://helm.example", "https://preview.helm.example"])(
		"tells an agent how to connect to %s",
		async (origin) => {
			const response = await handleLlmsTxtRequest(
				new Request(`${origin}/llms.txt?from=test`),
			);
			expect(response.status).toBe(200);
			expect(response.headers.get("content-type")).toBe(
				"text/plain; charset=utf-8",
			);
			expect(response.headers.get("cache-control")).toBe("public, max-age=300");
			const text = await response.text();
			expect(text).toContain(`: ${origin}/mcp\n`);
			expect(text).toContain(
				`: ${origin}/.well-known/oauth-protected-resource/mcp\n`,
			);
			expect(new Set(text.match(/https:\/\/[^\s/]+/g))).toEqual(
				new Set([origin]),
			);
			expect(text).toContain(INSTRUCTIONS);
			// One skill that needs write access and one that does not.
			expect(text).toContain("- set-up-a-callback: ");
			expect(text).toContain("- whats-open: ");
			// A T3 thread ref carries the link that opens it (APP-1940).
			expect(text).toContain(
				'"url": "t3-thread://v2/<environment>/<threadId>"',
			);
		},
	);
});
