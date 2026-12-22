import { describe, expect, it } from "vitest";
import { DEFAULT_NOTIFICATION_SETTINGS } from "./notification-settings.ts";
import {
	isExpoPushToken,
	localMinutes,
	type PushSettings,
	pushBody,
	pushKeyFor,
} from "./push.ts";

/** 13:00 in Amsterdam, 07:00 in New York. */
const NOW = Date.UTC(2026, 11, 22, 12, 0);

const settings = (patch: Partial<PushSettings> = {}): PushSettings => ({
	sections: ["choice"],
	unsure: false,
	quietHours: DEFAULT_NOTIFICATION_SETTINGS.quietHours,
	...patch,
});

describe("isExpoPushToken", () => {
	it("takes Expo tokens and refuses raw APNs tokens", () => {
		expect(isExpoPushToken("ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]")).toBe(
			true,
		);
		expect(isExpoPushToken("ExpoPushToken[abc]")).toBe(true);
		expect(isExpoPushToken("a1b2c3d4e5f6")).toBe(false);
		expect(isExpoPushToken("ExponentPushToken[]")).toBe(false);
	});
});

describe("localMinutes", () => {
	it("reads the clock in the owner's timezone, Amsterdam when unknown", () => {
		expect(localMinutes(NOW, "Europe/Amsterdam")).toBe(13 * 60);
		expect(localMinutes(NOW, "America/New_York")).toBe(7 * 60);
		expect(localMinutes(NOW, undefined)).toBe(13 * 60);
		expect(localMinutes(NOW, "Mars/Olympus")).toBe(13 * 60);
	});
});

describe("pushKeyFor", () => {
	it("follows the section toggles", () => {
		expect(pushKeyFor({ section: "choice" }, settings(), NOW, undefined)).toBe(
			"choice",
		);
		expect(
			pushKeyFor({ section: "merge" }, settings(), NOW, undefined),
		).toBeNull();
	});

	it("notifies a Triaged row only when it is unsure and Twijfel is on", () => {
		const unsure = { section: "triaged" as const, uncertainty: "no estimate" };
		expect(pushKeyFor(unsure, settings(), NOW, undefined)).toBeNull();
		expect(pushKeyFor(unsure, settings({ unsure: true }), NOW, undefined)).toBe(
			"triagedUnsure",
		);
		expect(
			pushKeyFor(
				{ section: "triaged" },
				settings({ unsure: true, sections: ["triaged"] }),
				NOW,
				undefined,
			),
		).toBeNull();
	});

	it("stays silent in quiet hours, across midnight too", () => {
		const quiet = settings({
			quietHours: { enabled: true, from: "22:00", to: "07:30" },
		});
		expect(
			pushKeyFor({ section: "choice" }, quiet, NOW, "America/New_York"),
		).toBeNull();
		expect(
			pushKeyFor({ section: "choice" }, quiet, NOW, "Europe/Amsterdam"),
		).toBe("choice");
	});
});

describe("pushBody", () => {
	it("keeps one line and cuts long titles", () => {
		expect(pushBody("  Pick\n a   name ")).toBe("Pick a name");
		const long = pushBody("x".repeat(400));
		expect(long).toHaveLength(180);
		expect(long.endsWith("…")).toBe(true);
		// An emoji at the cut is kept or dropped whole, never split in half.
		expect(pushBody(`${"x".repeat(178)}🚀!!`)).toBe(`${"x".repeat(178)}🚀…`);
		expect(pushBody(`${"x".repeat(179)}🚀!`)).toBe(`${"x".repeat(179)}…`);
	});
});
