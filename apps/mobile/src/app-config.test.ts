import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExpoConfig } from "expo/config";
import { afterEach, describe, expect, it } from "vitest";
import appConfig, { appVariant } from "../app.config";

const mobile = join(__dirname, "..");
const json = (file: string) =>
	JSON.parse(readFileSync(join(mobile, file), "utf8"));
const base: ExpoConfig = json("app.json").expo;

const original = process.env.APP_VARIANT;
afterEach(() => {
	if (original === undefined) delete process.env.APP_VARIANT;
	else process.env.APP_VARIANT = original;
});

function resolve(variant: string | undefined) {
	if (variant === undefined) delete process.env.APP_VARIANT;
	else process.env.APP_VARIANT = variant;
	return appConfig({ config: structuredClone(base) } as never);
}

function widgets(config: ExpoConfig) {
	const entry = config.plugins?.find(
		(plugin) => Array.isArray(plugin) && plugin[0] === "expo-widgets",
	);
	return (entry as [string, Record<string, unknown>])[1];
}

describe("app.config.ts", () => {
	it.each([
		["production", "Helm", "helm", "com.appelent.helm", ""],
		[
			"preview",
			"Helm Preview",
			"helm-preview",
			"com.appelent.helm.preview",
			"-preview",
		],
		["development", "Helm Dev", "helm-dev", "com.appelent.helm.dev", "-dev"],
	])("%s is %s, scheme %s, %s", (variant, name, scheme, id, icon) => {
		const config = resolve(variant);
		expect(config).toMatchObject({ name, scheme, slug: "helm" });
		expect(config.ios?.bundleIdentifier).toBe(id);
		expect(config.icon).toBe(`./assets/images/icon${icon}.png`);
		expect(config.ios?.icon).toEqual({
			light: `./assets/images/icon${icon}.png`,
			dark: `./assets/images/icon-dark${icon}.png`,
			tinted: `./assets/images/icon-tinted${icon}.png`,
		});
		expect(widgets(config)).toEqual({
			bundleIdentifier: `${id}.widgets`,
			groupIdentifier: `group.${id}`,
			enablePushNotifications: true,
		});
		for (const locale of ["nl", "en"]) {
			expect(config.locales?.[locale]).toMatchObject({
				CFBundleDisplayName: name,
			});
		}
	});

	it("keeps production's widget IDs", () => {
		expect(widgets(resolve("production"))).toMatchObject({
			bundleIdentifier: "com.appelent.helm.widgets",
			groupIdentifier: "group.com.appelent.helm",
		});
	});

	it("keeps the other localized strings", () => {
		expect(resolve("preview").locales?.nl).toMatchObject({
			NSFaceIDUsageDescription: base.locales?.nl
				? (base.locales.nl as Record<string, string>).NSFaceIDUsageDescription
				: undefined,
		});
	});

	it("builds development when APP_VARIANT is unset or empty", () => {
		expect(resolve(undefined).ios?.bundleIdentifier).toBe(
			"com.appelent.helm.dev",
		);
		expect(appVariant("")).toBe("development");
	});

	it.each(["staging", "test", "Production", "toString"])(
		"stops on an unknown APP_VARIANT %s",
		(variant) => {
			expect(() => resolve(variant)).toThrow(
				`Unknown APP_VARIANT "${variant}"`,
			);
		},
	);
});

describe("eas.json", () => {
	const { build } = json("eas.json");

	it("has exactly development, preview-internal and production", () => {
		expect(Object.keys(build).sort()).toEqual([
			"development",
			"preview-internal",
			"production",
		]);
	});

	it("builds each variant from its own profile", () => {
		expect(build.development.env.APP_VARIANT).toBe("development");
		expect(build["preview-internal"].env.APP_VARIANT).toBe("preview");
		expect(build.production.env.APP_VARIANT).toBe("production");
	});

	it("makes preview-internal a self-contained ad hoc build on preview", () => {
		expect(build["preview-internal"]).toEqual({
			autoIncrement: true,
			channel: "preview",
			environment: "preview",
			distribution: "internal",
			env: { APP_VARIANT: "preview", SENTRY_ALLOW_FAILURE: "true" },
		});
	});

	it("keeps development and production otherwise as they were", () => {
		expect(build.development).toEqual({
			developmentClient: true,
			distribution: "internal",
			channel: "development",
			environment: "development",
			env: { APP_VARIANT: "development", SENTRY_DISABLE_AUTO_UPLOAD: "true" },
		});
		expect(build.production).toEqual({
			autoIncrement: true,
			channel: "production",
			environment: "production",
			env: { APP_VARIANT: "production", SENTRY_ALLOW_FAILURE: "true" },
		});
	});
});

describe("runMobile", () => {
	it("opens the development build", () => {
		expect(json("package.json").runMobile.bundleId).toBe(
			"com.appelent.helm.dev",
		);
	});
});
