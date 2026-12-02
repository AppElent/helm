import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Guards .github/workflows/convex-dev.yml (docs/standards/deployments.md 1.5.0,
// Implementation step 4): it must run for every backend change, and it must
// never hold up or touch the staging and production deploy.
const root = join(import.meta.dirname, "..");
const workflow = readFileSync(
	join(root, ".github/workflows/convex-dev.yml"),
	"utf8",
);
const deploy = readFileSync(join(root, ".github/workflows/deploy.yml"), "utf8");

function backendFiles(dir: string): string[] {
	return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(
		(entry) => {
			const path = join(dir, entry.name);
			if (entry.isDirectory())
				return entry.name === "_generated" ? [] : backendFiles(path);
			return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
				? [path]
				: [];
		},
	);
}

const pathFilters = [...workflow.matchAll(/^ {6}- "([^"]+)"$/gm)].map(
	(match) => match[1],
);

describe("Convex dev workflow", () => {
	it("watches every workspace package the deployed functions import", () => {
		const packages = new Set<string>();
		for (const file of backendFiles("convex")) {
			const source = readFileSync(join(root, file), "utf8");
			for (const [, name] of source.matchAll(/from ["']@helm\/([a-z-]+)/g))
				packages.add(`packages/${name}/**`);
		}
		expect(packages.size).toBeGreaterThan(0);
		expect(pathFilters).toEqual(
			expect.arrayContaining([
				"convex/**",
				"pnpm-lock.yaml",
				".github/workflows/convex-dev.yml",
				...packages,
			]),
		);
	});

	it("runs on its own, never queued with or cancelling a deploy", () => {
		expect(workflow).toMatch(
			/concurrency:\n {2}group: deploy-dev\n {2}cancel-in-progress: false/,
		);
		expect(workflow).not.toMatch(/^\s+needs:/m);
		expect(workflow).not.toMatch(/^\s+uses: \.\/\.github\/workflows\//m);
		expect(deploy).not.toContain("convex-dev");
		expect(deploy).toMatch(/group: deploy\n/);
	});

	it("pushes only main, only with a dev: key, before installing anything", () => {
		expect(workflow).toMatch(/push:\n {4}branches: \[main\]/);
		expect(workflow).toContain("environment: dev\n");
		const refGuard = workflow.indexOf("github.ref != 'refs/heads/main'");
		const keyCheck = workflow.indexOf("dev:*) ;;");
		const install = workflow.indexOf("pnpm install");
		expect(refGuard).toBeGreaterThan(-1);
		expect(keyCheck).toBeGreaterThan(refGuard);
		expect(install).toBeGreaterThan(keyCheck);
		expect(workflow).not.toMatch(/--prod|prod:\*/);
	});
});
