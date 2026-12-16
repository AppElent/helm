import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	loadEnvironmentManifest,
	validateEnvironmentManifest,
} from "./lib/env/index.mjs";

const manifest = await loadEnvironmentManifest(join(import.meta.dirname, ".."));

type Placement = {
	consumer: string;
	name: string;
	destination: { kind: string; environment?: string };
};

const easPlacements = (environment: string): Placement[] =>
	manifest
		.placementsFor(environment)
		.filter(({ destination }: Placement) => destination.kind === "eas");

const appPlacements = (environment: string) =>
	easPlacements(environment).filter(
		({ consumer }) => consumer === "expo-build",
	);

// Same lookup as manifestEnvironmentFor in developer-home/tools/builds.mjs: the
// first environment with an expo-build value on the profile's EAS environment.
const environmentFor = (eas: string): string | undefined =>
	manifest.ENVIRONMENTS.find((environment: string) =>
		appPlacements(environment).some(
			({ destination }) => destination.environment === eas,
		),
	);

describe("app build environments", () => {
	it.each([
		["development", "local", "dev"],
		["preview", "staging", "prod"],
		["production", "production", "prod"],
	])("loads EAS %s from %s", (eas, environment, tier) => {
		expect(environmentFor(eas)).toBe(environment);
		expect(manifest.ENV_CONFIG.source.environments[environment]).toBe(tier);
		expect(appPlacements(environment).map(({ name }) => name)).toEqual([
			"EXPO_PUBLIC_CONVEX_URL",
			"EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY",
		]);
	});

	it.each(["local", "dev"])(
		"keeps the Sentry upload token out of the %s build",
		(environment) => {
			expect(easPlacements(environment)).toEqual(appPlacements(environment));
		},
	);

	it("passes manifest validation", () => {
		expect(
			validateEnvironmentManifest(manifest).filter(
				({ level }: { level: string }) => level === "error",
			),
		).toEqual([]);
	});
});
