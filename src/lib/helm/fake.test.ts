import { describe, expect, it } from "vitest";
import { createFakeHelm } from "./fake";
import { demoState } from "./seed";

const NOW = Date.UTC(2026, 10, 30, 16);

function fake() {
	return createFakeHelm(demoState(NOW), {
		latencyMs: 0,
		deliveryMs: 0,
		now: () => NOW,
	});
}

const code = (promise: Promise<unknown>) =>
	promise.then(
		() => "ok",
		(caught: { data?: { code?: string } }) => caught.data?.code,
	);

describe("the in-memory Helm backend", () => {
	it("answers an item once and records what the route will do", async () => {
		const api = fake();
		const id = await api.answer({
			itemId: "app-505",
			optionId: "works",
			note: " Prima ",
		});
		const snapshot = api.getSnapshot();
		expect(snapshot?.items.some((i) => i.id === "app-505")).toBe(false);
		const answer = snapshot?.answers.find((a) => a.id === id);
		expect(answer).toMatchObject({ choice: "Werkt", note: "Prima" });
		expect(answer?.deliveries.length).toBeGreaterThan(0);
		expect(
			await code(api.answer({ itemId: "app-505", optionId: "works" })),
		).toBe("itemClosed");
	});

	it("refuses a merge without a sign-in from the last 5 minutes", async () => {
		const api = fake();
		expect(
			await code(api.answer({ itemId: "app-356", optionId: "merge" })),
		).toBe("recentSignInRequired");
		expect(
			await code(
				api.answer({
					itemId: "app-356",
					optionId: "merge",
					recentSignInAt: NOW - 6 * 60_000,
				}),
			),
		).toBe("recentSignInRequired");
		expect(
			await code(
				api.answer({
					itemId: "app-356",
					optionId: "merge",
					recentSignInAt: NOW - 60_000,
				}),
			),
		).toBe("ok");
	});

	it("refuses the merge when the PR head moved, but not the other answers", async () => {
		const api = fake();
		const recentSignInAt = NOW;
		expect(
			await code(
				api.answer({ itemId: "app-343", optionId: "merge", recentSignInAt }),
			),
		).toBe("headMoved");
		expect(
			await code(
				api.answer({ itemId: "app-343", optionId: "later", recentSignInAt }),
			),
		).toBe("ok");
	});

	it("reopens an answered item and takes the answer back", async () => {
		const api = fake();
		const id = await api.answer({ itemId: "app-505", optionId: "works" });
		await api.reopen(id);
		const snapshot = api.getSnapshot();
		expect(snapshot?.items.some((i) => i.id === "app-505")).toBe(true);
		expect(snapshot?.answers.some((a) => a.id === id)).toBe(false);
	});

	it("writes triage fields to the issue and clears the doubt on Klopt", async () => {
		const api = fake();
		await api.editIssue({
			issueId: "t-832",
			field: "priority",
			value: "urgent",
		});
		await api.answerIssue({ issueId: "t-832", action: "confirm" });
		const issue = api.getSnapshot()?.issues?.find((i) => i.id === "t-832");
		expect(issue).toMatchObject({
			priority: "urgent",
			unsure: undefined,
			scope: "triaged",
		});
	});

	it("fails every call while offline, as a network error would", async () => {
		const api = fake();
		api.setOffline(true);
		expect(await code(api.setLiveActivity(false))).toBe("network");
		expect(api.getSnapshot()?.settings.liveActivity).toBe(true);
	});

	it("applies an approved setup proposal and shows each new secret once (APP-1176)", async () => {
		const api = fake();
		await api.answer({ itemId: "setup-1", optionId: "approve" });
		const snapshot = api.getSnapshot();
		expect(snapshot?.setup["setup-1"]?.state).toBe("applied");
		const [secret] = snapshot?.setupSecrets ?? [];
		expect(secret).toMatchObject({
			name: "T3 factory",
			host: "t3.example.com",
		});
		expect(
			snapshot?.connections.find((c) => c.id === secret?.connectionId),
		).toMatchObject({ secretLast4: secret?.secret.slice(-4) });
		api.dismissSetupSecret(secret?.connectionId ?? "");
		expect(api.getSnapshot()?.setupSecrets).toEqual([]);
	});

	it("rejects a setup proposal without adding anything, and refuses a stale approval", async () => {
		const api = fake();
		const before = api.getSnapshot()?.connections.length;
		await api.answer({ itemId: "setup-1", optionId: "reject" });
		expect(api.getSnapshot()?.setup["setup-1"]?.state).toBe("rejected");
		expect(api.getSnapshot()?.connections.length).toBe(before);
		expect(api.getSnapshot()?.setupSecrets).toEqual([]);

		const state = demoState(NOW);
		const stale = createFakeHelm(
			{
				...state,
				setup: state.setup.map((p) => ({
					...p,
					stale: { reason: "routeChanged" as const, name: "Keuzes" },
				})),
			},
			{ latencyMs: 0, deliveryMs: 0, now: () => NOW },
		);
		expect(
			await code(stale.answer({ itemId: "setup-1", optionId: "approve" })),
		).toBe("setupStale");
	});

	it("shows a webhook secret once and keeps only its last four characters", async () => {
		const api = fake();
		const { secret } = await api.addWebhook({
			name: "Mijn agent",
			url: "https://example.com",
		});
		const hook = api
			.getSnapshot()
			?.connections.find((c) => c.account === "Mijn agent");
		expect(secret).toMatch(/^whsec_/);
		expect(hook?.secretLast4).toBe(secret.slice(-4));
		expect(JSON.stringify(api.getSnapshot())).not.toContain(secret);
	});

	it("does not resend a merge approval once the PR head moved", async () => {
		const api = fake();
		expect(await code(api.resend("ans-343"))).toBe("headMoved");
		const answer = api.getSnapshot()?.answers.find((a) => a.id === "ans-343");
		expect(answer?.deliveries.some((d) => d.state === "failed")).toBe(true);
	});

	it("pins only a merge approval to the PR head, so a declined merge can be resent", async () => {
		const api = fake();
		const id = await api.answer({
			itemId: "app-343",
			optionId: "later",
			recentSignInAt: NOW,
		});
		expect(
			api.getSnapshot()?.answers.find((a) => a.id === id)?.headSha,
		).toBeUndefined();
		expect(await code(api.resend(id))).toBe("ok");
	});
});
