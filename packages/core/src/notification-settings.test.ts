import { describe, expect, it } from "vitest";
import {
	DEFAULT_NOTIFICATION_SETTINGS,
	isQuiet,
	notifyKeyFor,
	shiftTime,
	wantsPushPermission,
} from "./notification-settings.ts";

describe("notification settings", () => {
	it("are all off by default, quiet hours 22:00–07:30", () => {
		expect(DEFAULT_NOTIFICATION_SETTINGS.sections).toEqual({});
		expect(DEFAULT_NOTIFICATION_SETTINGS.liveActivity).toBe(false);
		expect(DEFAULT_NOTIFICATION_SETTINGS.quietHours).toEqual({
			enabled: false,
			from: "22:00",
			to: "07:30",
		});
		expect(wantsPushPermission(DEFAULT_NOTIFICATION_SETTINGS)).toBe(false);
		expect(
			wantsPushPermission({
				...DEFAULT_NOTIFICATION_SETTINGS,
				liveActivity: true,
			}),
		).toBe(true);
		expect(
			wantsPushPermission({
				...DEFAULT_NOTIFICATION_SETTINGS,
				sections: { merge: 1 },
			}),
		).toBe(true);
	});

	it("maps Triaged to its doubt toggle only", () => {
		expect(notifyKeyFor("triaged", false)).toBeNull();
		expect(notifyKeyFor("triaged", true)).toBe("triagedUnsure");
		expect(notifyKeyFor("merge", false)).toBe("merge");
	});

	it("handles quiet hours across midnight", () => {
		const quiet = { enabled: true, from: "22:00", to: "07:30" };
		expect(isQuiet(quiet, 23 * 60)).toBe(true);
		expect(isQuiet(quiet, 7 * 60 + 29)).toBe(true);
		expect(isQuiet(quiet, 7 * 60 + 30)).toBe(false);
		expect(isQuiet(quiet, 12 * 60)).toBe(false);
		expect(isQuiet({ ...quiet, enabled: false }, 23 * 60)).toBe(false);
		expect(
			isQuiet({ enabled: true, from: "09:00", to: "17:00" }, 10 * 60),
		).toBe(true);
		expect(isQuiet({ enabled: true, from: "bad", to: "17:00" }, 10 * 60)).toBe(
			false,
		);
	});

	it("shifts times with wrap-around", () => {
		expect(shiftTime("22:00", 30)).toBe("22:30");
		expect(shiftTime("23:45", 30)).toBe("00:15");
		expect(shiftTime("00:00", -30)).toBe("23:30");
	});
});
