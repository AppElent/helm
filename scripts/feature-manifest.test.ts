import path from "node:path";
import { fileURLToPath } from "node:url";
import { FEATURES } from "@helm/core/features";
import { expect, it } from "vitest";
import {
	checkFeatureManifest,
	findBroadPatterns,
	listRouteFiles,
} from "./feature-manifest-check";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

it("maps every route to a feature", () => {
	const routes = {
		web: listRouteFiles(path.join(repo, "src/routes"), "web"),
		mobile: listRouteFiles(path.join(repo, "apps/mobile/app"), "mobile"),
	};
	expect(checkFeatureManifest(FEATURES, routes)).toEqual([]);
	for (const warning of findBroadPatterns(FEATURES)) console.warn(warning);
});
