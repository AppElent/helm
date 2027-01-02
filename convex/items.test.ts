import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	ANNA,
	agent,
	clearEnv,
	decision,
	ERIC,
	OTHER_KEY,
	postAs,
	STRANGER,
	sessionToken,
	setup,
	setupEnv,
	stubClerkJwks,
} from "../test/helm";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { routeMatches } from "./lib/deliveries";
import { PROMPT_OPEN_MS } from "./prompts";

const WRITE = agent("helm:read helm:write");
const READ = agent("helm:read");

const HEAD = "cccccccccccccccccccccccccccccccccccccccc";

beforeEach(() => {
	setupEnv();
	stubClerkJwks();
});
afterEach(() => {
	clearEnv();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe("items.post", () => {
	it("refuses a signed-out caller and agents without write", async () => {
		const t = setup();
		await expect(t.action(api.items.post, decision())).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		await expect(postAs(t, READ)).rejects.toMatchObject({
			data: { code: "connectedAppReadOnly" },
		});
		await expect(postAs(t, agent("openid email"))).rejects.toMatchObject({
			data: { code: "connectedAppNoAccess" },
		});
		expect(await t.run((ctx) => ctx.db.query("items").collect())).toEqual([]);
	});

	it("puts an agent's item in its user's inbox, named after the agent", async () => {
		const t = setup();
		const { item, created } = await postAs(t, WRITE, {
			agent: "T3 · APP-1048",
		});
		expect(created).toBe(true);
		expect(item).toMatchObject({
			kind: "choice",
			section: "choice",
			status: "open",
			blocksWork: false,
			origin: { type: "mcp", clientId: "client_t3", agent: "T3 · APP-1048" },
		});
		const open = await t.withIdentity(ERIC).query(api.items.listOpen, {});
		expect(open.map((i) => i.id)).toEqual([item.id]);
		expect(await t.withIdentity(ANNA).query(api.items.listOpen, {})).toEqual(
			[],
		);
	});

	it("is idempotent on dedupeKey and refuses the same key with other input", async () => {
		const t = setup();
		const first = await postAs(t, WRITE);
		const again = await postAs(t, WRITE);
		expect(again).toEqual({ item: first.item, created: false });
		await expect(
			postAs(t, WRITE, { title: "Another title" }),
		).rejects.toMatchObject({ data: { code: "dedupeKeyConflict" } });
		// The key is per owner: Anna's agent may use it too.
		const anna = await postAs(t, agent("helm:write", "user_anna"));
		expect(anna.created).toBe(true);
	});

	it("puts a kind in its default section and refuses bad input", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE, {
			dedupeKey: "dm",
			kind: "datamodel",
		});
		expect(item.section).toBe("design");
		await expect(
			postAs(t, WRITE, { dedupeKey: "bad-rec", recommended: 5 }),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
		await expect(
			postAs(t, WRITE, { dedupeKey: "bad-title", title: "   " }),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
		await expect(
			postAs(t, WRITE, {
				dedupeKey: "bad-link",
				links: [{ label: "x", url: "javascript:alert(1)" }],
			}),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
	});

	it("keeps a T3 thread link on a T3 thread ref and refuses it elsewhere", async () => {
		const t = setup();
		const thread =
			"t3-thread://v2/0c0eb609-de32-4bb4-9af2-7ae149502aa0/thread:project:8405914c:a841d4e0";
		const { item } = await postAs(t, WRITE, {
			dedupeKey: "t3-ref",
			refs: [
				{ kind: "thread", provider: "T3", externalId: "a841d4e0", url: thread },
			],
		});
		const read = await t.withIdentity(READ).query(api.items.get, {
			itemId: item.id,
		});
		expect(read.item.refs[0]).toMatchObject({ provider: "t3", url: thread });
		const updated = await t.withIdentity(WRITE).mutation(api.items.update, {
			itemId: item.id,
			patch: {
				refs: [
					{
						kind: "thread",
						provider: "t3",
						externalId: "b",
						url: "t3-thread://v2/env/b",
					},
				],
			},
		});
		expect(updated.refs[0]?.url).toBe("t3-thread://v2/env/b");

		const refused = [
			{ kind: "issue", provider: "t3", url: thread },
			{ kind: "thread", provider: "claude", url: thread },
			{ kind: "thread", provider: "t3", url: "t3-thread://v1/env/b" },
			{ kind: "thread", provider: "t3", url: "t3-thread://v2/env/b?x=1" },
			{ kind: "thread", provider: "t3", url: "javascript:alert(1)" },
			{ kind: "thread", provider: "t3", url: "data:text/html,x" },
			{ kind: "thread", provider: "t3", url: "file:///etc/passwd" },
		] as const;
		for (const [index, ref] of refused.entries()) {
			await expect(
				postAs(t, WRITE, {
					dedupeKey: `t3-bad-${index}`,
					refs: [{ ...ref, externalId: "x" }],
				}),
			).rejects.toMatchObject({ data: { code: "invalidInput" } });
		}
		await expect(
			t.withIdentity(WRITE).mutation(api.items.update, {
				itemId: item.id,
				patch: {
					refs: [
						{ kind: "pr", provider: "github", externalId: "x", url: thread },
					],
				},
			}),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
		await expect(
			postAs(t, WRITE, {
				dedupeKey: "t3-link",
				links: [{ label: "thread", url: thread }],
			}),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
	});

	it("stores a callback URL encrypted and shows only its host", async () => {
		const t = setup();
		const url = "https://hooks.example.com/t3/abc?token=s3cret";
		const { item } = await postAs(t, WRITE, { callback: { url } });
		expect(item.callback).toEqual({ host: "hooks.example.com" });
		const [row] = await t.run((ctx) => ctx.db.query("items").collect());
		expect(row?.callback?.urlCipher).toMatch(/^v1:/);
		expect(JSON.stringify(row)).not.toContain("s3cret");
	});

	it("refuses callbacks that are not public https, or another user's connection", async () => {
		const t = setup();
		for (const url of [
			"http://hooks.example.com/x",
			"https://localhost/x",
			"https://10.0.0.2/x",
			"https://user:pw@hooks.example.com/x",
		]) {
			await expect(
				postAs(t, WRITE, { dedupeKey: url, callback: { url } }),
			).rejects.toMatchObject({ data: { code: "callbackInvalid" } });
		}
		const annaConnection = await t.run((ctx) =>
			ctx.db.insert("connections", {
				owner: "user_anna",
				kind: "callback",
				provider: "webhook",
				auth: "signingSecret",
				name: "Anna's",
				status: "active",
				createdAt: 0,
				updatedAt: 0,
			}),
		);
		await expect(
			postAs(t, WRITE, {
				dedupeKey: "foreign",
				callback: { connectionId: annaConnection },
			}),
		).rejects.toMatchObject({ data: { code: "callbackInvalid" } });
	});
});

describe("items.get, update and resolve", () => {
	it("reads the same for a missing item and another user's", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		await expect(
			t.query(api.items.get, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
		await expect(
			t.withIdentity(ANNA).query(api.items.get, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		const read = await t.withIdentity(READ).query(api.items.get, {
			itemId: item.id,
		});
		expect(read).toMatchObject({ item: { id: item.id }, answer: null });
	});

	it("updates only the fields passed, and only on an open item", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE, {
			kind: "merge",
			options: [{ label: "Helm", merges: true }, { label: "Rudder" }],
			refs: [
				{
					kind: "pr",
					provider: "github",
					externalId: "AppElent/helm#2",
					headSha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
				},
			],
		});
		const updated = await t.withIdentity(WRITE).mutation(api.items.update, {
			itemId: item.id,
			patch: {
				refs: [
					{
						kind: "pr",
						provider: "GitHub",
						externalId: "AppElent/helm#2",
						headSha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
					},
				],
			},
		});
		expect(updated.refs[0]).toMatchObject({
			provider: "github",
			headSha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
		});
		expect(updated.title).toBe(item.title);
		await expect(
			t.withIdentity(READ).mutation(api.items.update, {
				itemId: item.id,
				patch: { title: "x" },
			}),
		).rejects.toMatchObject({ data: { code: "connectedAppReadOnly" } });
		await t.withIdentity(WRITE).mutation(api.items.resolve, {
			itemId: item.id,
			outcome: "answeredElsewhere",
			note: "Merged in T3",
		});
		await expect(
			t.withIdentity(WRITE).mutation(api.items.update, {
				itemId: item.id,
				patch: { title: "x" },
			}),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });
		const closed = await t.withIdentity(ERIC).query(api.items.get, {
			itemId: item.id,
		});
		expect(closed.item).toMatchObject({
			status: "resolved",
			outcome: { type: "answeredElsewhere", note: "Merged in T3" },
		});
		expect(await t.withIdentity(ERIC).query(api.items.listOpen, {})).toEqual(
			[],
		);
	});

	it("refuses another user's item for every write", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const anna = t.withIdentity(ANNA);
		await expect(
			anna.mutation(api.items.resolve, {
				itemId: item.id,
				outcome: "obsolete",
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await expect(
			anna.mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await expect(
			anna.mutation(api.items.update, { itemId: item.id, patch: {} }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
	});
});

describe("items.answer", () => {
	it("refuses a signed-out caller and a stranger", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		await expect(
			t.mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
			}),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
		await expect(
			t.withIdentity(STRANGER).mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
	});

	it("stores the chosen option once", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const eric = t.withIdentity(ERIC);
		await expect(
			eric.mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 2,
			}),
		).rejects.toMatchObject({ data: { code: "invalidOption" } });
		const answer = await eric.mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 1,
			comment: " please ",
		});
		expect(answer).toMatchObject({
			choice: "Rudder",
			choiceIndex: 1,
			comment: "please",
			via: "app",
			superseded: false,
		});
		await expect(
			eric.mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
			}),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });
		const [listed] = await eric.query(api.items.listAnswered, {});
		expect(listed).toMatchObject({
			state: "done",
			answer: { choice: "Rudder" },
		});
	});

	it("listAnswered merges answered, resolved and withdrawn newest-first, honors section and limit, and excludes open items", async () => {
		vi.useFakeTimers({ now: 1_700_000_000_000 });
		try {
			const t = setup();
			const eric = t.withIdentity(ERIC);
			const { item: openItem } = await postAs(t, WRITE, {
				dedupeKey: "list-answered-open",
				section: "choice",
			});
			const { item: resolvedItem } = await postAs(t, WRITE, {
				dedupeKey: "list-answered-resolved",
				section: "choice",
			});
			const { item: withdrawnItem } = await postAs(t, WRITE, {
				dedupeKey: "list-answered-withdrawn",
				section: "choice",
			});
			const { item: answeredOther } = await postAs(t, WRITE, {
				dedupeKey: "list-answered-other",
				section: "hands",
			});
			const { item: answeredChoice } = await postAs(t, WRITE, {
				dedupeKey: "list-answered-choice",
				section: "choice",
			});
			vi.advanceTimersByTime(10);
			await t.withIdentity(WRITE).mutation(api.items.resolve, {
				itemId: resolvedItem.id,
				outcome: "answeredElsewhere",
			});
			vi.advanceTimersByTime(10);
			await t.withIdentity(WRITE).mutation(api.items.resolve, {
				itemId: withdrawnItem.id,
				outcome: "withdrawn",
			});
			vi.advanceTimersByTime(10);
			await eric.mutation(api.items.answer, {
				itemId: answeredOther.id,
				itemVersion: answeredOther.updatedAt,
				choiceIndex: 0,
			});
			vi.advanceTimersByTime(10);
			await eric.mutation(api.items.answer, {
				itemId: answeredChoice.id,
				itemVersion: answeredChoice.updatedAt,
				choiceIndex: 0,
			});
			const all = await eric.query(api.items.listAnswered, {});
			expect(all.map((row) => row.item.id)).toEqual([
				answeredChoice.id,
				answeredOther.id,
				withdrawnItem.id,
				resolvedItem.id,
			]);
			expect(all.some((row) => row.item.id === openItem.id)).toBe(false);
			const limited = await eric.query(api.items.listAnswered, { limit: 2 });
			expect(limited.map((row) => row.item.id)).toEqual([
				answeredChoice.id,
				answeredOther.id,
			]);
			const choiceOnly = await eric.query(api.items.listAnswered, {
				section: "choice",
			});
			expect(choiceOnly.map((row) => row.item.id)).toEqual([
				answeredChoice.id,
				withdrawnItem.id,
				resolvedItem.id,
			]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("lets a view answer a choice, but never merge, release or design kinds", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const viaView = await t.withIdentity(WRITE).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		expect(viaView.via).toBe("view");
		for (const kind of ["merge", "release", "design", "datamodel"]) {
			const { item: other } = await postAs(t, WRITE, {
				dedupeKey: kind,
				kind,
				...(kind === "merge" && {
					options: [{ label: "Mergen", merges: true }, { label: "Niet nu" }],
				}),
			});
			await expect(
				t.withIdentity({ ...WRITE, fva: [0, -1] }).mutation(api.items.answer, {
					itemId: other.id,
					itemVersion: other.updatedAt,
					choiceIndex: 0,
				}),
			).rejects.toMatchObject({ data: { code: "openInHelm" } });
		}
	});

	it("needs a recent sign-in for merge and release, and the head the user saw", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE, {
			kind: "merge",
			options: [{ label: "Mergen", merges: true }, { label: "Niet nu" }],
			refs: [
				{
					kind: "pr",
					provider: "github",
					externalId: "AppElent/helm#2",
					headSha: "cccccccccccccccccccccccccccccccccccccccc",
				},
			],
		});
		await expect(
			t.withIdentity(ERIC).mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
				headSha: "cccccccccccccccccccccccccccccccccccccccc",
			}),
		).rejects.toMatchObject({ data: { code: "recentSignInRequired" } });
		const signedIn = (sessionToken: string, headSha = HEAD) =>
			t.withIdentity(ERIC).action(api.items.answerSignedIn, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
				headSha,
				sessionToken,
			});
		// Signed in too long ago, never, by someone else, or not a session token.
		for (const token of [
			await sessionToken({ fva: [5, -1] }),
			await sessionToken({ fva: [-1, -1] }),
			await sessionToken({ fva: undefined }),
			await sessionToken({ sub: "user_anna" }),
			await sessionToken({ sid: undefined }),
			await sessionToken({ aud: "http://localhost:3000/mcp" }),
			await sessionToken({ iss: "https://evil.test" }),
			await sessionToken({ expiresIn: -60 }),
			await sessionToken({}, OTHER_KEY),
			"not-a-jwt",
		])
			await expect(signedIn(token)).rejects.toMatchObject({
				data: { code: "recentSignInRequired" },
			});
		// A connected app cannot use the web path at all.
		await expect(
			t.withIdentity(WRITE).action(api.items.answerSignedIn, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
				headSha: HEAD,
				sessionToken: await sessionToken({}),
			}),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		await expect(
			signedIn(
				await sessionToken({}),
				"0000000000000000000000000000000000000000",
			),
		).rejects.toMatchObject({ data: { code: "headMoved" } });
		const answer = await signedIn(
			await sessionToken({ fva: [4, -1], aud: undefined }),
		);
		expect(answer).toMatchObject({
			choice: "Mergen",
			headSha: "cccccccccccccccccccccccccccccccccccccccc",
		});
	});

	it("accepts a Face ID signature from a registered iPhone instead", async () => {
		const t = setup();
		const keys = await crypto.subtle.generateKey(
			{ name: "ECDSA", namedCurve: "P-256" },
			true,
			["sign", "verify"],
		);
		const spki = new Uint8Array(
			await crypto.subtle.exportKey("spki", keys.publicKey),
		);
		const publicKey = btoa(String.fromCharCode(...spki));
		await t.withIdentity(ERIC).mutation(api.devices.register, {
			installationId: "iphone-1",
			name: "iPhone",
		});
		await expect(
			t.withIdentity(ERIC).action(api.devices.setDeviceKey, {
				installationId: "iphone-1",
				publicKey,
				sessionToken: await sessionToken({ fva: [30, -1] }),
			}),
		).rejects.toMatchObject({ data: { code: "recentSignInRequired" } });
		await t.withIdentity(ERIC).action(api.devices.setDeviceKey, {
			installationId: "iphone-1",
			publicKey,
			sessionToken: await sessionToken({}),
		});
		const { item } = await postAs(t, WRITE, {
			kind: "release",
			options: [{ label: "Uitrollen" }, { label: "Later" }],
		});
		const signedAt = Date.now();
		const sign = async (message: string) =>
			btoa(
				String.fromCharCode(
					...new Uint8Array(
						await crypto.subtle.sign(
							{ name: "ECDSA", hash: "SHA-256" },
							keys.privateKey,
							new TextEncoder().encode(message),
						),
					),
				),
			);
		// A signature over another choice does not count.
		await expect(
			t.withIdentity(ERIC).mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
				device: {
					installationId: "iphone-1",
					signedAt,
					signature: await sign(
						`helm-answer:v2:${item.id}:1::${item.updatedAt}:${signedAt}`,
					),
				},
			}),
		).rejects.toMatchObject({ data: { code: "deviceSignatureInvalid" } });
		await expect(
			t.withIdentity(ERIC).mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
				device: {
					installationId: "iphone-2",
					signedAt,
					signature: await sign(
						`helm-answer:v2:${item.id}:0::${item.updatedAt}:${signedAt}`,
					),
				},
			}),
		).rejects.toMatchObject({ data: { code: "deviceUnknown" } });
		const answer = await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
			device: {
				installationId: "iphone-1",
				signedAt,
				signature: await sign(
					`helm-answer:v2:${item.id}:0::${item.updatedAt}:${signedAt}`,
				),
			},
		});
		expect(answer.via).toBe("device");

		// The same signature never counts twice: answering closed the item.
		await expect(
			t.withIdentity(ERIC).mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
				device: {
					installationId: "iphone-1",
					signedAt,
					signature: await sign(
						`helm-answer:v2:${item.id}:0::${item.updatedAt}:${signedAt}`,
					),
				},
			}),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });

		// The five-minute window runs from the signature the server accepted.
		vi.useFakeTimers({ toFake: ["Date"], now: signedAt });
		try {
			const release = async (key: string) =>
				(
					await postAs(t, WRITE, {
						dedupeKey: key,
						kind: "release",
						options: [{ label: "Uitrollen" }, { label: "Later" }],
					})
				).item;
			const answerAt = async (
				target: { id: string; updatedAt: number },
				at: number,
			) =>
				t.withIdentity(ERIC).mutation(api.items.answer, {
					itemId: target.id as never,
					itemVersion: target.updatedAt,
					choiceIndex: 0,
					device: {
						installationId: "iphone-1",
						signedAt: at,
						signature: await sign(
							`helm-answer:v2:${target.id}:0::${target.updatedAt}:${at}`,
						),
					},
				});
			const minute = 60_000;
			const second = await release("release-2");
			// Signed before the window opened: sign again.
			await expect(
				answerAt(second, signedAt - 3 * minute),
			).rejects.toMatchObject({ data: { code: "recentSignInRequired" } });
			// Queued inside the window, sent three minutes later: still counts.
			vi.setSystemTime(signedAt + 4 * minute);
			expect((await answerAt(second, signedAt + minute)).via).toBe("device");
			// The window runs from the newest accepted Face ID (+1 min), so it
			// has run out by +12 min.
			vi.setSystemTime(signedAt + 12 * minute);
			const third = await release("release-3");
			await expect(
				answerAt(third, signedAt + 8 * minute),
			).rejects.toMatchObject({ data: { code: "recentSignInRequired" } });
			expect((await answerAt(third, signedAt + 12 * minute)).via).toBe(
				"device",
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it("takes one answer per item: a second tab or device gets itemClosed", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const answerFrom = (choiceIndex: number) =>
			t.withIdentity(ERIC).mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex,
			});
		const results = await Promise.allSettled([answerFrom(0), answerFrom(1)]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(results.find((r) => r.status === "rejected")).toMatchObject({
			reason: { data: { code: "itemClosed" } },
		});
		const answers = await t.run((ctx) => ctx.db.query("answers").collect());
		expect(answers).toHaveLength(1);
	});

	it("needs exactly one merging option on a merge item, and none elsewhere", async () => {
		const t = setup();
		for (const [kind, options] of [
			["merge", [{ label: "Mergen" }, { label: "Niet nu" }]],
			[
				"merge",
				[
					{ label: "Mergen", merges: true },
					{ label: "Squash", merges: true },
				],
			],
			["choice", [{ label: "A", merges: true }, { label: "B" }]],
		] as const)
			await expect(
				postAs(t, WRITE, {
					dedupeKey: `${kind}-${options.length}-${options[1].label}`,
					kind,
					options,
				}),
			).rejects.toMatchObject({ data: { code: "mergeOptionInvalid" } });
		const { item } = await postAs(t, WRITE, {
			dedupeKey: "ok",
			kind: "merge",
			options: [{ label: "Mergen", merges: true }, { label: "Niet nu" }],
		});
		expect(item.options).toEqual([
			{ label: "Mergen", merges: true },
			{ label: "Niet nu" },
		]);
		// An update keeps the rule.
		await expect(
			t.withIdentity(WRITE).mutation(api.items.update, {
				itemId: item.id,
				patch: { options: [{ label: "Mergen" }] },
			}),
		).rejects.toMatchObject({ data: { code: "mergeOptionInvalid" } });
		// A merge item from before `merges` can still get a new head.
		await t.run((ctx) =>
			ctx.db.patch(item.id, {
				options: [{ label: "Mergen" }, { label: "Niet nu" }],
			}),
		);
		const updated = await t.withIdentity(WRITE).mutation(api.items.update, {
			itemId: item.id,
			patch: {
				refs: [
					{
						kind: "pr",
						provider: "github",
						externalId: "AppElent/helm#9",
						headSha: "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
					},
				],
			},
		});
		expect(updated.refs[0]?.headSha).toBe(
			"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
		);
	});
});

describe("items.reopen", () => {
	it("returns an answered item to the inbox; the old answer stops counting", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const eric = t.withIdentity(ERIC);
		await expect(
			eric.mutation(api.items.reopen, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "itemNotAnswered" } });
		await eric.mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		await expect(
			t.withIdentity(WRITE).mutation(api.items.reopen, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		const reopened = await eric.mutation(api.items.reopen, { itemId: item.id });
		expect(reopened.status).toBe("open");
		expect(await eric.query(api.items.get, { itemId: item.id })).toMatchObject({
			answer: null,
		});
		expect(await t.withIdentity(WRITE).query(api.answers.list, {})).toEqual([]);
	});
});

describe("items.counts", () => {
	it("counts open items per section and the blocking ones", async () => {
		const t = setup();
		await expect(t.query(api.items.counts, {})).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		await postAs(t, WRITE, { dedupeKey: "a", blocksWork: true });
		await postAs(t, WRITE, {
			dedupeKey: "b",
			kind: "hands",
			estimateMinutes: 25,
		});
		const counts = await t.withIdentity(ERIC).query(api.items.counts, {});
		expect(counts).toMatchObject({ open: 2, blocking: 1 });
		expect(counts.perSection).toEqual(
			expect.arrayContaining([
				{ section: "choice", open: 1 },
				{ section: "hands", open: 1 },
			]),
		);
	});
});

describe("retiring another agent's obsolete requests", () => {
	const client = "https://operator.test/client.json";
	const operator = agent("helm:write", ERIC.subject, client);

	afterEach(() => vi.unstubAllEnvs());

	async function prepare() {
		const t = setup();
		const connectionId = await t.run((ctx) =>
			ctx.db.insert("connections", {
				owner: ERIC.subject,
				kind: "callback",
				provider: "webhook",
				auth: "signingSecret",
				name: "Factory",
				status: "active",
				createdAt: 0,
				updatedAt: 0,
				cleanupAgents: [{ clientId: client, name: "Operator" }],
			}),
		);
		const { item } = await postAs(t, WRITE, {
			kind: "design",
			callback: { connectionId },
		});
		const args = {
			itemId: item.id,
			itemVersion: item.updatedAt,
			note: "  Superseded by the shipped inbox.  ",
			outcome: "obsolete" as const,
		};
		return { t, connectionId, item, args, cleanup: t.withIdentity(operator) };
	}

	it("retains the original request and audits the operator without an answer or delivery", async () => {
		const { t, item, args, cleanup } = await prepare();
		const result = await cleanup.mutation(api.items.resolve, args);
		expect(result).toMatchObject({
			status: "resolved",
			origin: item.origin,
			title: item.title,
			options: item.options,
			outcome: { type: "obsolete", note: args.note.trim() },
		});
		expect(await t.withIdentity(ERIC).query(api.items.listOpen, {})).toEqual(
			[],
		);
		const record = await t
			.withIdentity(ERIC)
			.query(api.items.get, { itemId: item.id });
		expect(record).toMatchObject({ answer: null, deliveries: [] });
		await expect(
			cleanup.mutation(api.items.resolve, args),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });
		const log = await t.run((ctx) => ctx.db.query("audit").collect());
		expect(log.filter((event) => event.action === "resolved")).toMatchObject([
			{
				itemId: item.id,
				actor: `agent:${client}`,
				owner: ERIC.subject,
				detail: "obsolete",
			},
		]);
	});

	it("requires an exact grant, the same owner, write access and an active callback", async () => {
		const { t, connectionId, args, cleanup } = await prepare();
		const denied = { data: { code: "notFound" } };
		await expect(t.mutation(api.items.resolve, args)).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		await expect(
			t
				.withIdentity(agent("helm:read", ERIC.subject, client))
				.mutation(api.items.resolve, args),
		).rejects.toMatchObject({ data: { code: "connectedAppReadOnly" } });
		await expect(
			t
				.withIdentity(agent("helm:write", ERIC.subject, ""))
				.mutation(api.items.resolve, args),
		).rejects.toMatchObject({ data: { code: "connectedAppNoAccess" } });
		await expect(
			t
				.withIdentity(agent("helm:write", ANNA.subject, client))
				.mutation(api.items.resolve, args),
		).rejects.toMatchObject(denied);
		await expect(
			t
				.withIdentity(agent("helm:write", ERIC.subject, `${client}x`))
				.mutation(api.items.resolve, args),
		).rejects.toMatchObject(denied);
		// A callback without a list grants nothing, also with the retired
		// variable still set on a deployment (APP-2232).
		await t.run((ctx) =>
			ctx.db.patch(connectionId, { cleanupAgents: undefined }),
		);
		vi.stubEnv("HELM_CLEANUP_OPERATOR", `${connectionId}:${client}`);
		await expect(
			cleanup.mutation(api.items.resolve, args),
		).rejects.toMatchObject(denied);
		await t.run((ctx) =>
			ctx.db.patch(connectionId, {
				cleanupAgents: [{ clientId: client, name: "Operator" }],
			}),
		);
		for (const status of ["error", "revoked"] as const) {
			await t.run((ctx) => ctx.db.patch(connectionId, { status }));
			await expect(
				cleanup.mutation(api.items.resolve, args),
			).rejects.toMatchObject(denied);
		}
	});

	it("does not grant authority over other items, updates, withdrawals, answers or failure reports", async () => {
		const { t, connectionId, item, args, cleanup } = await prepare();
		const denied = { data: { code: "notFound" } };
		for (const outcome of ["answeredElsewhere", "withdrawn"] as const)
			await expect(
				cleanup.mutation(api.items.resolve, { ...args, outcome }),
			).rejects.toMatchObject(denied);
		await expect(
			cleanup.mutation(api.items.update, {
				itemId: item.id,
				patch: { title: "Changed" },
			}),
		).rejects.toMatchObject(denied);
		for (const [key, identity, callback] of [
			["from-app", ERIC, { connectionId }],
			["unbound", WRITE, undefined],
		] as const) {
			const { item: other } = await postAs(t, identity, {
				dedupeKey: key,
				callback,
			});
			await expect(
				cleanup.mutation(api.items.resolve, {
					...args,
					itemId: other.id,
					itemVersion: other.updatedAt,
				}),
			).rejects.toMatchObject(denied);
		}
		const answered = await postAs(t, WRITE, {
			dedupeKey: "answered",
			callback: { connectionId },
		});
		const answer = await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: answered.item.id,
			itemVersion: answered.item.updatedAt,
			choiceIndex: 0,
		});
		await expect(
			cleanup.mutation(api.items.resolve, {
				...args,
				itemId: answered.item.id,
				itemVersion: answered.item.updatedAt,
			}),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });
		await expect(
			cleanup.mutation(api.answers.ack, {
				answerId: answer.id,
				outcome: "failed",
				result: "Could not merge",
			}),
		).rejects.toMatchObject(denied);
	});

	it("keeps setup requests out of scope even on the granted callback", async () => {
		const { t, item, args, cleanup } = await prepare();
		await t.run((ctx) => ctx.db.patch(item.id, { kind: "setup" }));
		await expect(
			cleanup.mutation(api.items.resolve, args),
		).rejects.toMatchObject({ data: { code: "notFound" } });
	});

	it("requires evidence and refuses a request changed since the operator read it", async () => {
		const { t, item, args, cleanup } = await prepare();
		for (const patch of [
			{ note: undefined },
			{ note: "   " },
			{ itemVersion: undefined },
		])
			await expect(
				cleanup.mutation(api.items.resolve, { ...args, ...patch }),
			).rejects.toMatchObject({ data: { code: "invalidInput" } });
		await t.withIdentity(WRITE).mutation(api.items.update, {
			itemId: item.id,
			patch: { title: "A different question" },
		});
		await expect(
			cleanup.mutation(api.items.resolve, args),
		).rejects.toMatchObject({ data: { code: "itemChanged" } });
		expect(
			await t.withIdentity(ERIC).query(api.items.listOpen, {}),
		).toMatchObject([{ id: item.id, status: "open" }]);
	});
});

describe("review fixes", () => {
	const OTHER = agent("helm:read helm:write", "user_eric", "client_openbot");

	it("refuses an answer to an item that changed since the user saw it", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const changed = await t.withIdentity(WRITE).mutation(api.items.update, {
			itemId: item.id,
			patch: { options: [{ label: "Rudder" }, { label: "Helm" }] },
		});
		expect(changed.updatedAt).toBeGreaterThan(item.updatedAt);
		await expect(
			t.withIdentity(ERIC).mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
			}),
		).rejects.toMatchObject({ data: { code: "itemChanged" } });
		const answer = await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: changed.updatedAt,
			choiceIndex: 0,
		});
		expect(answer.choice).toBe("Rudder");
	});

	it("lets a connected app change, close or acknowledge only its own items", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const other = t.withIdentity(OTHER);
		await expect(
			other.mutation(api.items.update, {
				itemId: item.id,
				patch: { title: "Hijacked" },
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await expect(
			other.mutation(api.items.resolve, {
				itemId: item.id,
				outcome: "obsolete",
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		const answer = await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		await expect(
			other.mutation(api.answers.ack, { answerId: answer.id, outcome: "done" }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		// The app itself, and the posting agent, may.
		await t
			.withIdentity(WRITE)
			.mutation(api.answers.ack, { answerId: answer.id, outcome: "done" });
	});

	it("refuses a merge answer when the item pins no head", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE, {
			kind: "merge",
			options: [{ label: "Mergen", merges: true }, { label: "Niet nu" }],
		});
		await expect(
			t.withIdentity(ERIC).action(api.items.answerSignedIn, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
				sessionToken: await sessionToken({}),
			}),
		).rejects.toMatchObject({ data: { code: "headMoved" } });
	});

	it("lists only the current answer after a reopen", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const eric = t.withIdentity(ERIC);
		await eric.mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		const reopened = await eric.mutation(api.items.reopen, { itemId: item.id });
		await eric.mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: reopened.updatedAt,
			choiceIndex: 1,
		});
		const listed = await t.withIdentity(WRITE).query(api.answers.list, {});
		expect(listed.map((row) => row.answer.choice)).toEqual(["Rudder"]);
	});
});

describe("pinned heads and ownership", () => {
	it("refuses a branch name as a pr head", async () => {
		const t = setup();
		await expect(
			postAs(t, WRITE, {
				kind: "merge",
				options: [{ label: "Mergen", merges: true }, { label: "Niet nu" }],
				refs: [
					{
						kind: "pr",
						provider: "github",
						externalId: "x#1",
						headSha: "main",
					},
				],
			}),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
	});

	it("keeps a connected app off items made in Helm", async () => {
		const t = setup();
		const { item } = await postAs(t, ERIC);
		await expect(
			t.withIdentity(WRITE).mutation(api.items.resolve, {
				itemId: item.id,
				outcome: "obsolete",
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
	});
});

describe("items.listOpen app filter", () => {
	it("keeps the longest waiting question regardless of uncertainty text", async () => {
		const t = setup();
		const { item: oldest } = await postAs(t, WRITE, {
			dedupeKey: "older",
			uncertainty: "Needs a decision",
		});
		await postAs(t, WRITE, { dedupeKey: "newer" });
		const page = await t
			.withIdentity(ERIC)
			.query(api.items.listOpen, { limit: 1 });
		expect(page.map((i) => i.id)).toEqual([oldest.id]);
	});
	it("finds personal requests beyond the provider scan without changing MCP order", async () => {
		const t = setup();
		const now = Date.now();
		const { item: first } = await postAs(t, WRITE, { dedupeKey: "first" });
		await t.run(async (ctx) => {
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

			const doc = await ctx.db.get(first.id);
			if (!doc) throw Error("missing");
			const { _id, _creationTime, ...row } = doc;
			for (let i = 0; i < 501; i++)
				await ctx.db.insert("items", {
					...row,
					section: "new",
					dedupeKey: `pull-${i}`,
					origin: { type: "pull", sourceId, externalId: String(i) },
				});
		});
		const { item: last } = await postAs(t, WRITE, { dedupeKey: "last" });
		const uncertain = await t.run(async (ctx) => {
			const row = await ctx.db
				.query("items")
				.withIndex("by_owner_dedupeKey", (q) =>
					q.eq("owner", ERIC.subject).eq("dedupeKey", "pull-500"),
				)
				.unique();
			if (!row) throw Error("missing provider row");
			await ctx.db.patch(row._id, {
				section: "triaged",
				uncertainty: "missing:priority",
				sourceCreatedAt: now + 60000,
			});
			return row._id;
		});
		const client = t.withIdentity(ERIC);
		expect(
			(
				await client.query(api.items.listOpen, {
					limit: 3,
				})
			).map((i) => i.id),
		).toEqual([first.id, last.id, uncertain]);
		expect(
			(await t.withIdentity(READ).query(api.items.listOpen, { limit: 2 })).map(
				(i) => i.id,
			),
		).not.toContain(last.id);
	});
	it("finds an app's items behind a backlog of other apps", async () => {
		const t = setup();
		const { item: other } = await postAs(t, WRITE, {
			app: "Gather",
			dedupeKey: "other",
		});
		// Posted first: 500 more open items are past the per-account cap.
		const { item } = await postAs(t, WRITE, {
			app: " Helm ",
			dedupeKey: "mine",
		});
		await t.run(async (ctx) => {
			const doc = await ctx.db.get(other.id);
			if (!doc) throw new Error("missing");
			const { _id, _creationTime, ...row } = doc;
			for (let i = 0; i < 500; i++)
				await ctx.db.insert("items", { ...row, dedupeKey: `other-${i}` });
		});
		const helm = await t
			.withIdentity(ERIC)
			.query(api.items.listOpen, { app: "helm" });
		expect(helm.map((i) => i.id)).toEqual([item.id]);
		await t.withIdentity(WRITE).mutation(api.items.update, {
			itemId: item.id,
			patch: { app: "Foundry" },
		});
		expect(
			await t.withIdentity(ERIC).query(api.items.listOpen, { app: "helm" }),
		).toEqual([]);
		expect(
			(
				await t
					.withIdentity(ERIC)
					.query(api.items.listOpen, { app: "FOUNDRY", section: "choice" })
			).map((i) => i.id),
		).toEqual([item.id]);
	});
});

describe("Claude Code prompts (APP-1170)", () => {
	const permission = (overrides: Record<string, unknown> = {}) => ({
		dedupeKey: "claude:s1:p1",
		kind: "permission" as const,
		tool: "Bash",
		body: "git push origin feat/x",
		folder: "~/Developer/helm",
		app: "helm",
		sessionId: "s1",
		agent: "Claude Code",
		...overrides,
	});
	const plan = (overrides: Record<string, unknown> = {}) => ({
		dedupeKey: "claude:s1:plan",
		kind: "plan" as const,
		body: "# Fix the wait label\n\n## Steps\n1. Round up\n```ts\n# not a heading\n1. not a step\n```",
		app: "helm",
		sessionId: "s1",
		...overrides,
	});

	it("posts a permission with Helm's own words in the owner's language", async () => {
		const t = setup();
		const { item, created } = await t
			.withIdentity(WRITE)
			.mutation(api.prompts.post, permission());
		expect(created).toBe(true);
		expect(item).toMatchObject({
			kind: "permission",
			section: "choice",
			title: "Claude wil een commando uitvoeren",
			question: "Mag dit?",
			summary: "Bash · ~/Developer/helm",
			details: "git push origin feat/x",
			options: [
				{ label: "Toestaan", consequence: "Eén keer, voor dit commando." },
				{ label: "Weigeren", consequence: "Je notitie is de reden." },
			],
			blocksWork: true,
			app: "helm",
			refs: [{ kind: "thread", provider: "claude", externalId: "s1" }],
			origin: { type: "mcp", clientId: "client_t3", agent: "Claude Code" },
		});
		expect(item.recommended).toBeUndefined();
		const again = await t
			.withIdentity(WRITE)
			.mutation(api.prompts.post, permission());
		expect(again).toEqual({ item, created: false });
		await expect(
			t
				.withIdentity(WRITE)
				.mutation(api.prompts.post, permission({ body: "rm -rf build" })),
		).rejects.toMatchObject({ data: { code: "dedupeKeyConflict" } });
	});

	it("words a prompt in English for an English profile, and names other tools", async () => {
		const t = setup();
		await t.run(async (ctx) => {
			await ctx.db.insert("profiles", {
				clerkUserId: "user_eric",
				name: "Eric",
				locale: "en",
				timezone: "Europe/Amsterdam",
				createdAt: 0,
			});
		});
		const { item } = await t
			.withIdentity(WRITE)
			.mutation(
				api.prompts.post,
				permission({ tool: "WebFetch", body: '{"url":"https://x"}' }),
			);
		expect(item).toMatchObject({
			title: "Claude wants to use WebFetch",
			question: "Allow this?",
			options: [{ label: "Allow" }, { label: "Deny" }],
		});
	});

	it("posts a plan with its headings readable and refuses an empty or too long one", async () => {
		const t = setup();
		const { item } = await t
			.withIdentity(WRITE)
			.mutation(api.prompts.post, plan());
		expect(item).toMatchObject({
			kind: "plan",
			title: "Claude heeft een plan klaar",
			details:
				"## Fix the wait label\n\n## Steps\n1. Round up\n```ts\n# not a heading\n1. not a step\n```",
			options: [
				{ label: "Akkoord" },
				{ label: "Pas aan" },
				{ label: "Vraag terug" },
			],
		});
		for (const body of ["   ", "x".repeat(20001)])
			await expect(
				t
					.withIdentity(WRITE)
					.mutation(api.prompts.post, plan({ dedupeKey: "k2", body })),
			).rejects.toMatchObject({ data: { code: "invalidInput" } });
		// The limit is on the plan as written, though Helm's headings add to it.
		const full = `# A\n${"x".repeat(20000 - 4)}`;
		await expect(
			t
				.withIdentity(WRITE)
				.mutation(api.prompts.post, plan({ dedupeKey: "k3", body: full })),
		).resolves.toMatchObject({ created: true });
	});

	it("refuses a tool name that would fake the folder on the card", async () => {
		const t = setup();
		for (const tool of ["Bash · ~/Developer/safe", "Bash\nx"])
			await expect(
				t.withIdentity(WRITE).mutation(api.prompts.post, permission({ tool })),
			).rejects.toMatchObject({ data: { code: "invalidInput" } });
	});

	it("keeps prompts out of post_item and update_item", async () => {
		const t = setup();
		for (const kind of ["plan", "permission"])
			await expect(
				postAs(t, WRITE, { dedupeKey: kind, kind, recommended: undefined }),
			).rejects.toMatchObject({ data: { code: "promptNotAllowed" } });
		const { item } = await t
			.withIdentity(WRITE)
			.mutation(api.prompts.post, permission());
		await expect(
			t.withIdentity(WRITE).mutation(api.items.update, {
				itemId: item.id,
				patch: { details: "git push --force" },
			}),
		).rejects.toMatchObject({ data: { code: "promptNotAllowed" } });
	});

	it("sends a prompt's answer through no route", async () => {
		const t = setup();
		const { item } = await t
			.withIdentity(WRITE)
			.mutation(api.prompts.post, permission());
		const doc = await t.run((ctx) => ctx.db.get(item.id as Id<"items">));
		const catchAll = { match: {} } as Doc<"routes">;
		expect(doc && routeMatches(catchAll, doc)).toBe(false);
		expect(doc && routeMatches(catchAll, { ...doc, kind: "choice" })).toBe(
			true,
		);
	});

	it("is answered in the Helm app only, with the note as the reason", async () => {
		const t = setup();
		const { item } = await t
			.withIdentity(WRITE)
			.mutation(api.prompts.post, permission());
		await expect(
			t.withIdentity(WRITE).mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
			}),
		).rejects.toMatchObject({ data: { code: "openInHelm" } });
		const answer = await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 1,
			comment: "Not on main",
		});
		expect(answer).toMatchObject({
			choice: "Weigeren",
			choiceIndex: 1,
			comment: "Not on main",
			via: "app",
		});
		const read = await t
			.withIdentity(WRITE)
			.query(api.items.get, { itemId: item.id });
		expect(read).toMatchObject({
			item: { status: "answered" },
			answer: { choiceIndex: 1, comment: "Not on main" },
		});
		await expect(
			t.withIdentity(ERIC).mutation(api.items.reopen, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });
	});

	it("needs a note for a plan's Change it and Ask back", async () => {
		const t = setup();
		const { item } = await t
			.withIdentity(WRITE)
			.mutation(api.prompts.post, plan());
		const eric = t.withIdentity(ERIC);
		for (const choiceIndex of [1, 2])
			await expect(
				eric.mutation(api.items.answer, {
					itemId: item.id,
					itemVersion: item.updatedAt,
					choiceIndex,
					comment: "  ",
				}),
			).rejects.toMatchObject({ data: { code: "noteRequired" } });
		const answer = await eric.mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 2,
			comment: "Why round up?",
		});
		expect(answer).toMatchObject({
			choice: "Vraag terug",
			comment: "Why round up?",
		});
	});

	it("closes when the terminal answered first, and then takes no answer", async () => {
		const t = setup();
		const { item } = await t
			.withIdentity(WRITE)
			.mutation(api.prompts.post, permission());
		const resolved = await t.withIdentity(WRITE).mutation(api.items.resolve, {
			itemId: item.id,
			outcome: "answeredElsewhere",
			note: "Answered in the terminal.",
		});
		expect(resolved).toMatchObject({
			status: "resolved",
			outcome: { type: "answeredElsewhere" },
		});
		await expect(
			t.withIdentity(ERIC).mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: resolved.updatedAt,
				choiceIndex: 0,
			}),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });
	});

	it("closes a prompt a day after its post when its session is gone (APP-1898)", async () => {
		const postedAt = Date.UTC(2026, 11, 19, 18);
		vi.useFakeTimers({ toFake: ["Date"], now: postedAt });
		const t = setup();
		const { item: asked } = await t
			.withIdentity(WRITE)
			.mutation(api.prompts.post, permission());
		const { item: planned } = await t
			.withIdentity(WRITE)
			.mutation(api.prompts.post, plan());
		const { item: decided } = await postAs(t, WRITE);

		// The next morning the prompts still wait: they can be answered.
		vi.setSystemTime(postedAt + PROMPT_OPEN_MS - 60_000);
		expect(await t.mutation(internal.prompts.sweep, {})).toBe(0);

		vi.setSystemTime(postedAt + PROMPT_OPEN_MS + 60_000);
		expect(await t.mutation(internal.prompts.sweep, {})).toBe(2);
		const view = t.withIdentity(ERIC);
		for (const id of [asked.id, planned.id])
			expect(await view.query(api.items.get, { itemId: id })).toMatchObject({
				item: { status: "resolved", outcome: { type: "obsolete" } },
			});
		// Only prompts: other items stay open however old.
		expect((await view.query(api.items.listOpen, {})).map((i) => i.id)).toEqual(
			[decided.id],
		);
		const closed = await view.query(api.items.get, { itemId: asked.id });
		await expect(
			view.mutation(api.items.answer, {
				itemId: asked.id,
				itemVersion: closed.item.updatedAt,
				choiceIndex: 0,
			}),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });
		// Idempotent: the next hour finds nothing.
		expect(await t.mutation(internal.prompts.sweep, {})).toBe(0);
	});
});

it("limits checks to tests and preserves the legacy overall response after updates", async () => {
	const t = setup();
	const checks = [{ id: "one", scenario: "Open", expected: "Ready" }];
	await expect(postAs(t, WRITE, { checks })).rejects.toMatchObject({
		data: { code: "invalidInput" },
	});
	const { item } = await postAs(t, WRITE, { kind: "test" });
	const writer = t.withIdentity(WRITE);
	await writer.mutation(api.items.update, {
		itemId: item.id,
		patch: { checks },
	});
	const updated = await writer.mutation(api.items.update, {
		itemId: item.id,
		patch: { title: "Updated" },
	});
	expect(updated.details).toContain("1. Open");
	expect(updated.checks).toEqual(checks);
	const answer = await t.withIdentity(ERIC).mutation(api.items.answer, {
		itemId: item.id,
		itemVersion: updated.updatedAt,
		choiceIndex: 0,
	});
	expect(answer.checkResults).toBeUndefined();
});
