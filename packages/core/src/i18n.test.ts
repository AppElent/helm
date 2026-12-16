import { afterEach, describe, expect, it, vi } from "vitest";
import {
	FALLBACK_LOCALE,
	fmt,
	plural,
	resolveLocale,
	SUPPORTED_LOCALES,
	savedLocaleToApply,
} from "./i18n.ts";
import { MESSAGES, PHONE_MESSAGES } from "./messages.ts";

describe("resolveLocale", () => {
	it("prefers an explicit choice", () => {
		expect(resolveLocale(SUPPORTED_LOCALES, "nl", "en", "nl-NL")).toBe("en");
	});

	it("follows the browser or device language", () => {
		expect(
			resolveLocale(SUPPORTED_LOCALES, "nl", undefined, "en-GB,en;q=0.9"),
		).toBe("en");
		expect(
			resolveLocale(SUPPORTED_LOCALES, "nl", "fr", "de-DE,nl-BE;q=0.8"),
		).toBe("nl");
	});

	it("falls back to Dutch", () => {
		expect(FALLBACK_LOCALE).toBe("nl");
		expect(
			resolveLocale(SUPPORTED_LOCALES, FALLBACK_LOCALE, undefined, "fr"),
		).toBe("nl");
	});
});

describe("fmt", () => {
	it("fills placeholders and leaves unknown ones", () => {
		expect(fmt("{a} en {b}", { a: 1 })).toBe("1 en {b}");
	});
});

describe("plural", () => {
	const forms = { one: "{count} item", other: "{count} items" };
	afterEach(() => vi.unstubAllGlobals());

	it.each(SUPPORTED_LOCALES)("uses the one form only for 1 in %s", (locale) => {
		expect(
			[0, 1, 2, 11, 21].map((count) => plural(locale, count, forms)),
		).toEqual(["0 items", "1 item", "2 items", "11 items", "21 items"]);
	});

	it("works without Intl.PluralRules, as on the phone (Hermes)", () => {
		vi.stubGlobal("Intl", {});
		expect(plural("nl", 3, forms)).toBe("3 items");
	});
});

function leaves(value: unknown, path = ""): [string, unknown][] {
	if (typeof value !== "object" || value === null) return [[path, value]];
	return Object.entries(value).flatMap(([key, child]) =>
		leaves(child, path ? `${path}.${key}` : key),
	);
}

describe.each([
	["shared", MESSAGES],
	["phone", PHONE_MESSAGES],
] as const)("%s message catalog", (_name, catalog) => {
	it("has the same keys in Dutch and English, all non-empty strings", () => {
		const en = leaves(catalog.en);
		const nl = leaves(catalog.nl);
		expect(nl.map(([key]) => key)).toEqual(en.map(([key]) => key));
		for (const [key, text] of [...en, ...nl]) {
			expect(typeof text, key).toBe("string");
			expect((text as string).length, key).toBeGreaterThan(0);
		}
	});

	it("keeps the same placeholders in both languages", () => {
		const placeholders = (text: unknown) =>
			String(text)
				.match(/\{\w+\}/g)
				?.sort() ?? [];
		const nl = new Map(leaves(catalog.nl));
		for (const [key, text] of leaves(catalog.en)) {
			expect(placeholders(nl.get(key)), key).toEqual(placeholders(text));
		}
	});
});

describe("savedLocaleToApply", () => {
	it("applies the first saved language", () => {
		expect(savedLocaleToApply(undefined, "en")).toBe("en");
	});

	it("leaves a pending choice alone while the old value is still saved", () => {
		expect(savedLocaleToApply("nl", "nl")).toBeUndefined();
	});

	it("follows a choice saved on another device", () => {
		expect(savedLocaleToApply("nl", "en")).toBe("en");
	});

	it("waits while there is no profile", () => {
		expect(savedLocaleToApply("nl", undefined)).toBeUndefined();
	});
});
