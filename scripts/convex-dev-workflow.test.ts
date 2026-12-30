import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Guards .github/workflows/convex-dev.yml (docs/standards/deployments.md 3.2.0,
// Implementation step 4; APP-1770): it must run for every backend change, and it must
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

// The steps without comment lines, so the checks read only what runs.
const steps = workflow
	.slice(workflow.indexOf("    steps:"))
	.split("\n")
	.filter((line) => !line.trimStart().startsWith("#"))
	.join("\n");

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
		expect(workflow).toContain(
			"concurrency:\n  group: ${{ github.ref == 'refs/heads/main' && github.ref_protected && 'deploy-dev' || format('dev-refused-{0}', github.run_id) }}\n  cancel-in-progress: false",
		);
		expect(workflow).not.toMatch(/^\s+needs:/m);
		expect(workflow).not.toMatch(/^\s+uses: \.\/\.github\/workflows\//m);
		expect(deploy).not.toContain("convex-dev");
		expect(deploy).toContain(
			"group: ${{ github.ref == 'refs/heads/main' && github.ref_protected && 'deploy' || format('deploy-refused-{0}', github.run_id) }}\n",
		);
	});

	it("pushes only main, only with a dev: key, before installing anything", () => {
		expect(workflow).toMatch(/push:\n {4}branches: \[main\]/);
		expect(workflow).toContain("environment: dev\n");
		// In the shell: expressions compare strings ignoring case (APP-2331).
		const refGuard = workflow.indexOf(
			'if [ "$GITHUB_REF" != refs/heads/main ]; then',
		);
		expect(workflow).not.toMatch(/if: github\.ref [!=]=/);
		const keyCheck = workflow.indexOf('"dev:patient-shrimp-973|"*) ;;');
		const install = workflow.indexOf("pnpm install");
		expect(refGuard).toBeGreaterThan(-1);
		expect(keyCheck).toBeGreaterThan(refGuard);
		expect(install).toBeGreaterThan(keyCheck);
		expect(workflow).not.toMatch(/--prod|prod:\*/);
	});

	it("scopes the deploy key to the steps that use it and bounds the run", () => {
		const job = workflow.slice(
			workflow.indexOf("  push-dev:"),
			workflow.indexOf("    steps:"),
		);
		expect(job).not.toMatch(/^ {4}env:/m);
		// 15 minutes for the push plus 30 for Run migrations.
		expect(job).toMatch(/^ {4}timeout-minutes: 45$/m);
		const keyed = [
			...steps.matchAll(
				/\n {6}- name: ([^\n]+)\n(?:(?! {6}- )[^\n]*\n)*? {10}CONVEX_DEPLOY_KEY: \$\{\{ secrets\.CONVEX_DEPLOY_KEY \}\}/g,
			),
		].map((match) => match[1]);
		expect(keyed).toEqual([
			"Check dev key",
			"Push functions to dev",
			"Run migrations",
			"Function spec",
		]);
		expect(workflow.match(/secrets\.CONVEX_DEPLOY_KEY/g)).toHaveLength(
			keyed.length,
		);
		expect(steps).toMatch(
			/- name: Push functions to dev\n {8}timeout-minutes: 10\n/,
		);
		expect(steps).toMatch(/- name: Function spec\n {8}shell: bash\n/);
	});

	// APP-2148: the series in convex/migrations.ts runs on dev after each push,
	// and production runs it after its functions and before its Worker.
	it("runs the migration series after the push and waits on its status", () => {
		const push = steps.indexOf("- name: Push functions to dev");
		const migrate = steps.indexOf("- name: Run migrations");
		expect(migrate).toBeGreaterThan(push);
		expect(migrate).toBeLessThan(steps.indexOf("- name: Function spec"));
		const step = steps.slice(migrate, steps.indexOf("- name: Function spec"));
		expect(step).toMatch(/\n {8}timeout-minutes: 30\n/);
		expect(step).toContain("pnpm exec convex run migrations:runAll");
		expect(step).toContain("pnpm exec convex run migrations:status");

		const web = readFileSync(
			join(root, ".github/workflows/deploy-web.yml"),
			"utf8",
		);
		const at = (name: string) => web.indexOf(`- name: ${name}\n`);
		expect(at("Run migrations")).toBeGreaterThan(at("Convex deploy + build"));
		expect(at("Run migrations")).toBeLessThan(at("Deploy Worker"));
		expect(web.slice(at("Run migrations"))).toMatch(
			/^- name: Run migrations\n {8}if: inputs\.environment == 'production'\n {8}timeout-minutes: 30\n/,
		);
		expect(web).toMatch(/^ {4}timeout-minutes: 50$/m);
	});

	// The polling loop is the toolkit's: it fails the run on a failed,
	// canceled, stale or unfinished migration. Each copy must stay the same.
	it("keeps each Run migrations step as the toolkit template has it", () => {
		const step = (path: string) => {
			const text = readFileSync(join(root, path), "utf8");
			const start = text.indexOf("      - name: Run migrations\n");
			expect(start).toBeGreaterThan(-1);
			return text.slice(start, text.indexOf("\n\n", start));
		};
		const templates = "docs/standards/deployments/templates";
		for (const name of ["convex-dev.yml", "deploy-web.yml"])
			expect(step(`.github/workflows/${name}`)).toBe(
				step(`${templates}/${name}`),
			);
	});

	it("blocks a re-run of an older commit after checkout, before install and push", () => {
		const checkout = steps.indexOf("actions/checkout@");
		const guard = steps.indexOf("- name: Guard stale re-run");
		expect(checkout).toBeGreaterThan(-1);
		expect(guard).toBeGreaterThan(checkout);
		expect(guard).toBeLessThan(steps.indexOf("pnpm/action-setup@"));
		expect(guard).toBeLessThan(steps.indexOf("run: pnpm exec convex deploy"));
		const step = steps.slice(guard, steps.indexOf("pnpm/action-setup@"));
		expect(step).toMatch(/\n {8}if: github\.run_attempt != '1'\n/);
		expect(step).toContain("git fetch -q origin main");
		expect(step).toContain('if [ "$head" != "$GITHUB_SHA" ]; then');
		expect(step).toContain("exit 1");
	});
});
