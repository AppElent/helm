import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { modules } from "../test/convexModules";
import { api } from "./_generated/api";
import schema from "./schema";

const ERIC = { subject: "user_eric", issuer: "https://clerk.test" };
const ANNA = { subject: "user_anna", issuer: "https://clerk.test" };
const STRANGER = { subject: "user_stranger", issuer: "https://clerk.test" };

function setup() {
	return convexTest(schema, modules);
}

beforeEach(() => {
	process.env.HELM_ALLOWED_USER_IDS = "user_eric, user_anna";
});

afterEach(() => {
	delete process.env.HELM_ALLOWED_USER_IDS;
});

describe("profiles.viewer", () => {
	it("refuses a signed-out caller", async () => {
		const t = setup();
		await expect(t.query(api.profiles.viewer, {})).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
	});

	it("tells a signed-in stranger they are not invited, and nothing else", async () => {
		const t = setup();
		expect(
			await t.withIdentity(STRANGER).query(api.profiles.viewer, {}),
		).toEqual({ status: "notAllowed", userId: "user_stranger" });
	});

	it("admits nobody when the allowlist is unset", async () => {
		delete process.env.HELM_ALLOWED_USER_IDS;
		const t = setup();
		expect(await t.withIdentity(ERIC).query(api.profiles.viewer, {})).toEqual({
			status: "notAllowed",
			userId: "user_eric",
		});
	});

	it("returns no profile for an invited user before ensure", async () => {
		const t = setup();
		expect(await t.withIdentity(ERIC).query(api.profiles.viewer, {})).toEqual({
			status: "allowed",
			deleted: false,
			userId: "user_eric",
			profile: null,
		});
	});
});

describe("profiles.ensure", () => {
	it("refuses a signed-out caller", async () => {
		const t = setup();
		await expect(
			t.mutation(api.profiles.ensure, { locale: "nl" }),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
	});

	it("refuses a signed-in caller who is not invited, and writes nothing", async () => {
		const t = setup();
		await expect(
			t.withIdentity(STRANGER).mutation(api.profiles.ensure, { locale: "nl" }),
		).rejects.toMatchObject({ data: { code: "notAllowed" } });
		const rows = await t.run((ctx) => ctx.db.query("profiles").collect());
		expect(rows).toEqual([]);
	});

	it("creates the profile once, with the device language, and keeps a saved choice", async () => {
		const t = setup();
		const eric = t.withIdentity(ERIC);
		expect(
			await eric.mutation(api.profiles.ensure, {
				locale: "en",
				timezone: "Europe/Amsterdam",
				name: "  Eric  ",
			}),
		).toEqual({ locale: "en", timezone: "Europe/Amsterdam", name: "Eric" });

		await eric.mutation(api.profiles.setLocale, { locale: "nl" });
		// A later sign-in from an English device does not undo the choice.
		expect(await eric.mutation(api.profiles.ensure, { locale: "en" })).toEqual(
			expect.objectContaining({ locale: "nl" }),
		);
		const rows = await t.run((ctx) => ctx.db.query("profiles").collect());
		expect(rows).toHaveLength(1);
		expect(rows[0]?.clerkUserId).toBe("user_eric");
	});

	it("keeps each user's profile to its owner", async () => {
		const t = setup();
		await t.withIdentity(ERIC).mutation(api.profiles.ensure, { locale: "nl" });
		await t.withIdentity(ANNA).mutation(api.profiles.ensure, { locale: "en" });
		await t
			.withIdentity(ANNA)
			.mutation(api.profiles.setLocale, { locale: "nl" });

		expect(await t.withIdentity(ERIC).query(api.profiles.viewer, {})).toEqual({
			status: "allowed",
			deleted: false,
			userId: "user_eric",
			profile: { locale: "nl", name: undefined, timezone: undefined },
		});
		const rows = await t.run((ctx) => ctx.db.query("profiles").collect());
		expect(rows.map((row) => [row.clerkUserId, row.locale]).sort()).toEqual([
			["user_anna", "nl"],
			["user_eric", "nl"],
		]);
	});
});

describe("profiles.setLocale", () => {
	it("refuses a signed-out caller", async () => {
		const t = setup();
		await expect(
			t.mutation(api.profiles.setLocale, { locale: "en" }),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
	});

	it("refuses a caller who is not invited", async () => {
		const t = setup();
		await expect(
			t.withIdentity(STRANGER).mutation(api.profiles.setLocale, {
				locale: "en",
			}),
		).rejects.toMatchObject({ data: { code: "notAllowed" } });
	});

	it("refuses an invited caller without a profile", async () => {
		const t = setup();
		await expect(
			t.withIdentity(ERIC).mutation(api.profiles.setLocale, { locale: "en" }),
		).rejects.toMatchObject({ data: { code: "profileMissing" } });
	});

	it("rejects a language Helm does not have", async () => {
		const t = setup();
		await t.withIdentity(ERIC).mutation(api.profiles.ensure, { locale: "nl" });
		await expect(
			t.withIdentity(ERIC).mutation(api.profiles.setLocale, {
				// @ts-expect-error: the validator is the point of this test.
				locale: "de",
			}),
		).rejects.toThrow();
	});
});
