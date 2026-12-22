// Link previews of Linear issues and GitHub PRs (APP-1944), against fake APIs.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANNA, clearEnv, ERIC, STRANGER, setup, setupEnv } from "../test/helm";
import {
	clearLinearEnv,
	connectLinear,
	NOW,
	setupLinearEnv,
} from "../test/linear";
import { api, internal } from "./_generated/api";
import { encryptSecret } from "./lib/crypto";

const ISSUE = "https://linear.app/acme/issue/ENG-7/slug";
const PR = "https://github.com/acme/app/pull/12";

beforeEach(() => {
	setupEnv();
	setupLinearEnv();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	clearEnv();
	clearLinearEnv();
	delete process.env.HELM_TEST_USER_LINEAR_TEAM;
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});

function stubFetch(handler: (url: string, body: string) => Response) {
	const fetch = vi.fn(async (input: string | URL, init?: RequestInit) =>
		handler(String(input), String(init?.body ?? "")),
	);
	vi.stubGlobal("fetch", fetch);
	return fetch;
}

const linearIssue = {
	identifier: "ENG-7",
	title: "Fix the sign-in loop",
	url: ISSUE,
	priority: 2,
	state: { name: "In Progress", type: "started" },
	assignee: { name: "Anna" },
	project: { name: "Auth" },
	team: { id: "team-1" },
};

describe("refPreviews.get", () => {
	it("reads a Linear issue with the caller's connection", async () => {
		const t = setup();
		await connectLinear(t);
		const fetch = stubFetch(() => json({ data: { issue: linearIssue } }));
		const preview = await t
			.withIdentity(ERIC)
			.action(api.refPreviews.get, { kind: "issue", url: ISSUE });
		expect(preview).toEqual({
			kind: "issue",
			url: ISSUE,
			key: "ENG-7",
			title: "Fix the sign-in loop",
			state: "In Progress",
			stateType: "started",
			assignee: "Anna",
			project: "Auth",
			priority: 2,
		});
		expect(String(fetch.mock.calls[0]?.[1]?.body)).toContain('"id":"ENG-7"');
	});

	it("is null without a connection, so the app opens the link", async () => {
		const t = setup();
		const fetch = stubFetch(() => json({ data: { issue: linearIssue } }));
		expect(
			await t
				.withIdentity(ERIC)
				.action(api.refPreviews.get, { kind: "issue", url: ISSUE }),
		).toBeNull();
		expect(fetch).not.toHaveBeenCalled();
	});

	it("never reads with another owner's connection", async () => {
		const t = setup();
		await connectLinear(t);
		const fetch = stubFetch(() => json({ data: { issue: linearIssue } }));
		// Every signed-in user has their own Helm (APP-1946): a stranger
		// simply has no connection.
		expect(
			await t
				.withIdentity(STRANGER)
				.action(api.refPreviews.get, { kind: "issue", url: ISSUE }),
		).toBeNull();
		expect(fetch).not.toHaveBeenCalled();
	});

	it("refuses a signed-out caller", async () => {
		const t = setup();
		await connectLinear(t);
		const fetch = stubFetch(() => json({ data: { issue: linearIssue } }));
		await expect(
			t.action(api.refPreviews.get, { kind: "issue", url: ISSUE }),
		).rejects.toThrow();
		expect(fetch).not.toHaveBeenCalled();
	});

	it("reads only with the caller's own connections, not another user's", async () => {
		const t = setup();
		await connectLinear(t, ERIC.subject);
		const fetch = stubFetch(() => json({ data: { issue: linearIssue } }));
		expect(
			await t
				.withIdentity(ANNA)
				.action(api.refPreviews.get, { kind: "issue", url: ISSUE }),
		).toBeNull();
		expect(fetch).not.toHaveBeenCalled();
	});

	it("keeps the confined test identity inside its test team", async () => {
		process.env.HELM_TEST_USER_LINEAR_TEAM = `${ERIC.subject}:00000000-0000-4000-8000-000000000001`;
		const t = setup();
		await connectLinear(t);
		stubFetch(() => json({ data: { issue: linearIssue } }));
		expect(
			await t
				.withIdentity(ERIC)
				.action(api.refPreviews.get, { kind: "issue", url: ISSUE }),
		).toBeNull();
	});

	it("is null when the key resolves in another workspace", async () => {
		const t = setup();
		await connectLinear(t);
		stubFetch(() => json({ data: { issue: linearIssue } }));
		expect(
			await t.withIdentity(ERIC).action(api.refPreviews.get, {
				kind: "issue",
				url: "https://linear.app/other/issue/ENG-7",
			}),
		).toBeNull();
	});

	it("is null when Linear cannot find it or refuses", async () => {
		const t = setup();
		await connectLinear(t);
		stubFetch(() => json({ data: { issue: null } }));
		expect(
			await t
				.withIdentity(ERIC)
				.action(api.refPreviews.get, { kind: "issue", url: ISSUE }),
		).toBeNull();
		stubFetch(() => json({}, 500));
		expect(
			await t
				.withIdentity(ERIC)
				.action(api.refPreviews.get, { kind: "issue", url: ISSUE }),
		).toBeNull();
	});

	it("previews nothing for links it cannot read", async () => {
		const t = setup();
		await connectLinear(t);
		const fetch = stubFetch(() => json({}));
		for (const ref of [
			{ kind: "pr", url: ISSUE },
			{ kind: "issue", url: "https://evil.example/acme/issue/ENG-7" },
			{ kind: "issue", url: "javascript:alert(1)" },
		])
			expect(
				await t.withIdentity(ERIC).action(api.refPreviews.get, ref),
			).toBeNull();
		expect(fetch).not.toHaveBeenCalled();
	});

	it("reads a GitHub PR with its checks and reviews", async () => {
		const t = setup();
		await t.mutation(internal.connections.upsertOAuth, {
			owner: ERIC.subject,
			provider: "github",
			kinds: ["issues", "code"],
			account: "acme",
			scopes: ["repo"],
			secretCipher: await encryptSecret("gh-token"),
		});
		stubFetch((url) => {
			if (url.endsWith("/pulls/12"))
				return json({
					html_url: PR,
					title: "Add retries",
					state: "open",
					draft: false,
					merged: false,
					head: { sha: "abc1234" },
					base: { repo: { full_name: "acme/app" } },
				});
			if (url.includes("/status?"))
				return json({ total_count: 0, statuses: [] });
			if (url.includes("/check-runs"))
				return json({
					total_count: 1,
					check_runs: [{ status: "completed", conclusion: "failure" }],
				});
			if (url.includes("/reviews"))
				return json([{ user: { login: "b" }, state: "APPROVED" }]);
			return json({}, 404);
		});
		expect(
			await t
				.withIdentity(ERIC)
				.action(api.refPreviews.get, { kind: "pr", url: PR }),
		).toEqual({
			kind: "pr",
			url: PR,
			repo: "acme/app",
			number: 12,
			title: "Add retries",
			state: "open",
			checks: "failing",
			review: "approved",
			headSha: "abc1234",
		});
	});

	it("says nothing about checks or reviews it could not read in full", async () => {
		const t = setup();
		await t.mutation(internal.connections.upsertOAuth, {
			owner: ERIC.subject,
			provider: "github",
			kinds: ["issues", "code"],
			account: "acme",
			scopes: ["repo"],
			secretCipher: await encryptSecret("gh-token"),
		});
		stubFetch((url) => {
			if (url.endsWith("/pulls/12"))
				return json({
					html_url: PR,
					title: "Add retries",
					state: "open",
					head: { sha: "abc1234" },
					base: { repo: { full_name: "acme/app" } },
				});
			if (url.includes("/status?"))
				return json({ total_count: 0, statuses: [] });
			if (url.includes("/check-runs"))
				return json({
					total_count: 150,
					check_runs: Array.from({ length: 100 }, () => ({
						status: "completed",
						conclusion: "success",
					})),
				});
			if (url.includes("/reviews"))
				return json(
					Array.from({ length: 100 }, (_, i) => ({
						user: { login: `r${i}` },
						state: "APPROVED",
					})),
				);
			return json({}, 404);
		});
		const preview = await t
			.withIdentity(ERIC)
			.action(api.refPreviews.get, { kind: "pr", url: PR });
		expect(preview).toMatchObject({ kind: "pr", number: 12 });
		expect(preview).not.toHaveProperty("checks");
		expect(preview).not.toHaveProperty("review");
	});

	it("counts a failing commit status as failing checks", async () => {
		const t = setup();
		await t.mutation(internal.connections.upsertOAuth, {
			owner: ERIC.subject,
			provider: "github",
			kinds: ["issues", "code"],
			account: "acme",
			scopes: ["repo"],
			secretCipher: await encryptSecret("gh-token"),
		});
		stubFetch((url) => {
			if (url.endsWith("/pulls/12"))
				return json({
					html_url: PR,
					title: "Add retries",
					state: "open",
					head: { sha: "abc1234" },
					base: { repo: { full_name: "acme/app" } },
				});
			if (url.includes("/status?"))
				return json({ total_count: 1, statuses: [{ state: "failure" }] });
			if (url.includes("/check-runs"))
				return json({
					total_count: 1,
					check_runs: [{ status: "completed", conclusion: "success" }],
				});
			if (url.includes("/reviews")) return json([]);
			return json({}, 404);
		});
		expect(
			await t
				.withIdentity(ERIC)
				.action(api.refPreviews.get, { kind: "pr", url: PR }),
		).toMatchObject({ checks: "failing" });
	});
});
