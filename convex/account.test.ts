// Settings, devices, connections and routes: what stays in the Helm app.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	ANNA,
	agent,
	clearEnv,
	ERIC,
	STRANGER,
	setup,
	setupEnv,
} from "../test/helm";
import { api } from "./_generated/api";

const WRITE = agent("helm:read helm:write");

beforeEach(setupEnv);
afterEach(() => {
	clearEnv();
	vi.unstubAllGlobals();
});

describe("settings", () => {
	it("refuses signed-out callers and connected apps writing", async () => {
		const t = setup();
		await expect(t.query(api.settings.get, {})).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		// Another account writes its own settings (APP-1946).
		await t.withIdentity(STRANGER).mutation(api.settings.update, {});
		await expect(
			t
				.withIdentity(WRITE)
				.mutation(api.settings.update, { liveActivity: true }),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
	});

	it("starts with everything off and keeps the date a toggle went on", async () => {
		const t = setup();
		const eric = t.withIdentity(ERIC);
		expect(await eric.query(api.settings.get, {})).toEqual({
			notifications: [],
			notifyUnsure: null,
			liveActivity: false,
			quietHours: { enabled: false, from: "22:00", to: "07:30" },
			hiddenSections: [],
			t3Factory: false,
		});
		const on = await eric.mutation(api.settings.update, {
			notification: { section: "merge", enabled: true },
			hiddenSections: ["feedback", "feedback"],
		});
		const since = on.notifications[0]?.since;
		expect(on.hiddenSections).toEqual(["feedback"]);
		const again = await eric.mutation(api.settings.update, {
			notification: { section: "merge", enabled: true },
			notifyUnsure: true,
		});
		expect(again.notifications).toEqual([{ section: "merge", since }]);
		expect(again.notifyUnsure).toBeTypeOf("number");
		await expect(
			eric.mutation(api.settings.update, {
				quietHours: { enabled: true, from: "25:00", to: "07:00" },
			}),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
		expect(
			await t.withIdentity(ANNA).query(api.settings.get, {}),
		).toMatchObject({
			notifications: [],
		});
	});

	it("keeps the factory workflow per account and leaves the rest (APP-1960)", async () => {
		const t = setup();
		const eric = t.withIdentity(ERIC);
		await eric.mutation(api.settings.update, { liveActivity: true });
		// Other saves store no t3Factory, so a rollback finds none.
		const rows = await t.run((ctx) => ctx.db.query("settings").collect());
		expect(rows[0]).not.toHaveProperty("t3Factory");
		const on = await eric.mutation(api.settings.update, { t3Factory: true });
		expect(on).toMatchObject({ t3Factory: true, liveActivity: true });
		expect(
			await eric.mutation(api.settings.update, { liveActivity: false }),
		).toMatchObject({ t3Factory: true });
		expect(
			await t.withIdentity(ANNA).query(api.settings.get, {}),
		).toMatchObject({ t3Factory: false });
		await expect(
			t.withIdentity(WRITE).mutation(api.settings.update, { t3Factory: true }),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		expect(
			await eric.mutation(api.settings.update, { t3Factory: false }),
		).toMatchObject({ t3Factory: false });
	});
});

describe("devices", () => {
	it("registers per owner and refuses others", async () => {
		const t = setup();
		await expect(t.query(api.devices.list, {})).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		await expect(
			t
				.withIdentity(WRITE)
				.mutation(api.devices.register, { installationId: "x" }),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		const device = await t.withIdentity(ERIC).mutation(api.devices.register, {
			installationId: "iphone-1",
			pushToken: "ExponentPushToken[iphone-1]",
		});
		expect(device).toMatchObject({ hasPush: true, hasDeviceKey: false });
		await t.withIdentity(ERIC).mutation(api.devices.register, {
			installationId: "iphone-1",
			name: "iPhone",
		});
		expect(await t.withIdentity(ERIC).query(api.devices.list, {})).toEqual([
			expect.objectContaining({ name: "iPhone", hasPush: true }),
		]);
		await expect(
			t
				.withIdentity(ANNA)
				.mutation(api.devices.remove, { deviceId: device.id }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await t
			.withIdentity(ERIC)
			.mutation(api.devices.remove, { deviceId: device.id });
		expect(await t.withIdentity(ERIC).query(api.devices.list, {})).toEqual([]);
	});
});

describe("connections and routes", () => {
	it("refuses connected apps and strangers", async () => {
		const t = setup();
		await expect(t.query(api.connections.list, {})).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		await expect(
			t.withIdentity(WRITE).query(api.connections.list, {}),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		await expect(
			t.withIdentity(WRITE).action(api.connections.createCallback, {
				name: "x",
				url: "https://example.com/x",
			}),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		// Another account sees only its own (empty) routes.
		expect(await t.withIdentity(STRANGER).query(api.routes.list, {})).toEqual(
			[],
		);
	});

	it("shows a connected app the status only, of its own user", async () => {
		const t = setup();
		const eric = t.withIdentity(ERIC);
		await eric.action(api.connections.createCallback, {
			name: "OpenBot",
			url: "https://openbot.example.com/hook",
		});
		await t.withIdentity(WRITE).action(api.items.post, {
			dedupeKey: "k",
			kind: "choice",
			title: "Pick",
			agent: "T3",
		} as never);
		const read = await t
			.withIdentity(agent("helm:read"))
			.query(api.connections.status, {});
		expect(read.connections).toEqual([
			expect.objectContaining({
				kind: "callback",
				provider: "webhook",
				name: "OpenBot",
				status: "active",
			}),
		]);
		// The id, but no secret, URL or error text, whatever the row holds.
		expect(read.connections[0]?.id).toEqual(expect.any(String));
		const allowed = [
			"id",
			"kind",
			"provider",
			"name",
			"account",
			"status",
			"lastUsedAt",
		];
		for (const key of Object.keys(read.connections[0] ?? {}))
			expect(allowed).toContain(key);
		expect(JSON.stringify(read)).not.toMatch(/secret|urlCipher|lastError/i);
		expect(read.agents.map((a) => a.name)).toEqual(["T3"]);
		const anna = await t
			.withIdentity(agent("helm:read", "user_anna"))
			.query(api.connections.status, {});
		expect(anna).toEqual({ connections: [], agents: [] });
		expect(
			await t.withIdentity(STRANGER).query(api.connections.status, {}),
		).toEqual({ connections: [], agents: [] });
	});

	it("gives a connected app a callback id that post_item accepts", async () => {
		const t = setup();
		await t.withIdentity(ERIC).action(api.connections.createCallback, {
			name: "T3",
			url: "https://t3.example.com/hook",
		});
		const { connections } = await t
			.withIdentity(WRITE)
			.query(api.connections.status, {});
		const callback = connections.find((c) => c.kind === "callback");
		if (!callback) throw new Error("no callback connection");
		const { item } = await t.withIdentity(WRITE).action(api.items.post, {
			dedupeKey: "with-connection",
			kind: "choice",
			title: "Pick",
			callback: { connectionId: callback.id },
		} as never);
		const row = await t.run((ctx) => ctx.db.get(item.id));
		expect(row?.callback).toEqual({ connectionId: callback.id });
		// The id of another kind, or of a revoked callback, is refused.
		const insert = (row: {
			kind: "issues" | "callback";
			provider: string;
			auth: "oauth" | "signingSecret";
			name: string;
			status: "active" | "revoked";
		}) =>
			t.run((ctx) =>
				ctx.db.insert("connections", {
					owner: "user_eric",
					...row,
					createdAt: 0,
					updatedAt: 0,
				}),
			);
		const issues = await insert({
			kind: "issues",
			provider: "linear",
			auth: "oauth",
			name: "Linear",
			status: "active",
		});
		const revoked = await insert({
			kind: "callback",
			provider: "webhook",
			auth: "signingSecret",
			name: "Old",
			status: "revoked",
		});
		const seen = await t.withIdentity(WRITE).query(api.connections.status, {});
		expect(seen.connections.map((c) => c.id)).toEqual(
			expect.arrayContaining([issues, revoked]),
		);
		for (const connectionId of [issues, revoked])
			await expect(
				t.withIdentity(WRITE).action(api.items.post, {
					dedupeKey: `refused-${connectionId}`,
					kind: "choice",
					title: "Pick",
					callback: { connectionId },
				} as never),
			).rejects.toMatchObject({ data: { code: "callbackInvalid" } });
		// Another user's app reads none of Eric's ids.
		const anna = await t
			.withIdentity(agent("helm:read", "user_anna"))
			.query(api.connections.status, {});
		expect(anna.connections).toEqual([]);
	});

	it("keeps names unique per kind, rotates secrets, and guards removal", async () => {
		const t = setup();
		const eric = t.withIdentity(ERIC);
		const { connection, secret } = await eric.action(
			api.connections.createCallback,
			{ name: "OpenBot", url: "https://openbot.example.com/hook" },
		);
		await expect(
			eric.action(api.connections.createCallback, {
				name: "openbot",
				url: "https://openbot.example.com/other",
			}),
		).rejects.toMatchObject({ data: { code: "nameTaken" } });
		await expect(
			eric.action(api.connections.createCallback, {
				name: "Local",
				url: "https://127.0.0.1/hook",
			}),
		).rejects.toMatchObject({ data: { code: "callbackInvalid" } });
		const rotated = await eric.action(api.connections.rotateSecret, {
			connectionId: connection.id,
		});
		expect(rotated.secret).not.toBe(secret);
		await expect(
			t
				.withIdentity(ANNA)
				.action(api.connections.rotateSecret, { connectionId: connection.id }),
		).rejects.toMatchObject({ data: { code: "notFound" } });

		const routeId = await eric.mutation(api.routes.save, {
			name: "Mergen",
			match: { section: "merge" },
			actions: [{ type: "callback.notify", connectionId: connection.id }],
		});
		await expect(
			eric.mutation(api.connections.remove, { connectionId: connection.id }),
		).rejects.toMatchObject({ data: { code: "connectionInUse" } });
		await eric.mutation(api.routes.remove, { routeId });
		await eric.mutation(api.connections.remove, {
			connectionId: connection.id,
		});
		expect((await eric.query(api.connections.list, {})).connections).toEqual(
			[],
		);
	});

	it("refuses route actions Helm cannot deliver yet, or on another user's connection", async () => {
		const t = setup();
		const { connection } = await t
			.withIdentity(ERIC)
			.action(api.connections.createCallback, {
				name: "OpenBot",
				url: "https://openbot.example.com/hook",
			});
		await expect(
			t.withIdentity(ERIC).mutation(api.routes.save, {
				name: "Feedback",
				match: { section: "feedback" },
				actions: [{ type: "error.status", connectionId: connection.id }],
			}),
		).rejects.toMatchObject({ data: { code: "actionUnavailable" } });
		// A deliverable issue action still needs an issues connection.
		await expect(
			t.withIdentity(ERIC).mutation(api.routes.save, {
				name: "Feedback",
				match: { section: "feedback" },
				actions: [{ type: "issue.comment", connectionId: connection.id }],
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await expect(
			t.withIdentity(ANNA).mutation(api.routes.save, {
				name: "Steal",
				match: {},
				actions: [{ type: "callback.notify", connectionId: connection.id }],
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
	});

	it("builds an OAuth start URL only for the fixed callback paths", async () => {
		process.env.LINEAR_OAUTH_CLIENT_ID = "lin_client";
		process.env.LINEAR_OAUTH_CLIENT_SECRET = "lin_secret";
		try {
			const t = setup();
			const eric = t.withIdentity(ERIC);
			const { url } = await eric.action(api.connections.oauthStart, {
				provider: "linear",
				redirectUri: "http://localhost:3000/connections/linear/callback",
			});
			const parsed = new URL(url);
			expect(parsed.origin).toBe("https://linear.app");
			expect(parsed.searchParams.get("client_id")).toBe("lin_client");
			expect(parsed.searchParams.get("state")).toBeTruthy();
			await expect(
				eric.action(api.connections.oauthStart, {
					provider: "linear",
					redirectUri: "https://evil.example.com/connections/linear/callback",
				}),
			).rejects.toMatchObject({ data: { code: "invalidInput" } });

			vi.stubGlobal(
				"fetch",
				vi.fn(async (input: string) =>
					String(input).includes("oauth/token")
						? Response.json({
								access_token: "lin_token_1234",
								scope: "read write",
							})
						: Response.json({ data: { organization: { urlKey: "appelent" } } }),
				),
			);
			const state = parsed.searchParams.get("state") ?? "";
			await expect(
				t.withIdentity(ANNA).action(api.connections.oauthComplete, {
					provider: "linear",
					code: "c",
					state,
					redirectUri: "http://localhost:3000/connections/linear/callback",
				}),
			).rejects.toMatchObject({ data: { code: "invalidInput" } });
			const [connection] = await eric.action(api.connections.oauthComplete, {
				provider: "linear",
				code: "c",
				state,
				redirectUri: "http://localhost:3000/connections/linear/callback",
			});
			expect(connection).toMatchObject({
				kind: "issues",
				provider: "linear",
				auth: "oauth",
				account: "appelent",
				status: "active",
			});
			const rows = await t.run((ctx) => ctx.db.query("connections").collect());
			expect(JSON.stringify(rows)).not.toContain("lin_token_1234");
		} finally {
			delete process.env.LINEAR_OAUTH_CLIENT_ID;
			delete process.env.LINEAR_OAUTH_CLIENT_SECRET;
		}
	});
});

describe("guards", () => {
	const dir = join(import.meta.dirname, ".");
	const files = readdirSync(dir).filter(
		(name) =>
			name.endsWith(".ts") &&
			!name.endsWith(".test.ts") &&
			!name.endsWith(".config.ts"),
	);

	it("reads ctx.auth only in lib/auth.ts", () => {
		const offenders = [
			...files.map((f) => join(dir, f)),
			...readdirSync(join(dir, "lib")).map((f) => join(dir, "lib", f)),
		]
			.filter(
				(path) =>
					!path.endsWith(join("lib", "auth.ts")) && path.endsWith(".ts"),
			)
			.filter((path) =>
				/ctx\.auth|\.auth\.getUserIdentity/.test(readFileSync(path, "utf8")),
			);
		expect(offenders).toEqual([]);
	});

	// `testDataAllowed` resolves the caller in lib/auth.ts too, and answers a
	// signed-out caller with `false` (docs/standards/test-data.md).
	it("has every public function resolve its caller first", () => {
		const missing: string[] = [];
		for (const file of files) {
			const source = readFileSync(join(dir, file), "utf8");
			const pattern =
				/export const (\w+) = (query|mutation|action)\(\{[\s\S]*?handler: async \([^)]*\)[^{]*\{\s*([^\n]*)/g;
			for (const match of source.matchAll(pattern)) {
				const first = match[3] ?? "";
				if (
					!/require(Caller|AppCaller|AllowedUserId|UserId)\(ctx\)|testDataAllowed\(ctx\)/.test(
						first,
					)
				)
					missing.push(`${file}:${match[1]}`);
			}
		}
		expect(missing).toEqual([]);
	});
});
