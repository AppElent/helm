import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

const workflow = readFileSync(
	".github/workflows/mobile-update-production.yml",
	"utf8",
);
const step = (name: string) =>
	workflow.split(`      - name: ${name}`)[1].split("\n      - ")[0];
const shell = (name: string) => step(name).split("run: |")[1];

it("requires a gated publication and durable receipt before source maps", () => {
	expect(step("eas update")).toContain(
		"if: steps.match.outputs.platforms != ''",
	);
	expect(step("Record confirmed publication")).toContain(
		"if: steps.publish.outcome == 'success'",
	);
	expect(step("Preserve publication")).toContain(
		"if: steps.receipt.outcome == 'success'",
	);
	expect(step("Preserve publication")).toContain("actions/upload-artifact@");
	expect(step("Preserve publication")).toContain(
		"path: ${{ runner.temp }}/publication.txt",
	);
	expect(step("Preserve publication")).toContain("if-no-files-found: error");
	expect(step("Upload source maps")).toContain(
		"steps.preserve.outcome == 'success'",
	);
	// Only the separate writer moves the tag, from the preserved receipt.
	const publisher = workflow.slice(0, workflow.indexOf("\n  tag:\n"));
	expect(publisher).not.toContain("git push");
	expect(step("Move ota-production")).toContain(
		"if: steps.confirm.outputs.published == 'true'",
	);
	expect(step("Move ota-production")).toContain(
		'gh run download "$GITHUB_RUN_ID" -n "ota-production-$PLATFORM-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"',
	);
});

it("captures the production lease for both missing and existing tags", () => {
	const cwd = mkdtempSync(join(tmpdir(), "lease-"));
	try {
		const env = {
			PATH: process.env.PATH,
			TAG: "ota-production",
			GITHUB_OUTPUT: join(cwd, "output"),
			GIT_CONFIG_GLOBAL: "/dev/null",
			GIT_CONFIG_NOSYSTEM: "1",
		};
		const git = (...args: string[]) =>
			execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
		git("init", "-q");
		const capture = () =>
			execFileSync(
				"/bin/bash",
				["-ec", shell("Capture production tag lease")],
				{ cwd, env },
			);
		capture();
		const sha = git("hash-object", "-w", "--stdin");
		git("update-ref", "refs/tags/" + env.TAG, sha);
		capture();
		expect(readFileSync(env.GITHUB_OUTPUT, "utf8")).toBe(
			`previous=\nprevious=${sha}\n`,
		);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
});

it("checks the restored receipt against independent values after publisher loss", () => {
	const publisher = mkdtempSync(join(tmpdir(), "publisher-"));
	const writer = mkdtempSync(join(tmpdir(), "writer-"));
	const env = {
		GITHUB_REPOSITORY: "AppElent/helm",
		GITHUB_RUN_ID: "42",
		GITHUB_RUN_ATTEMPT: "2",
		PLATFORM: "ios",
		TAG: "ota-production",
		COMMIT: "a".repeat(40),
		PREVIOUS: "b".repeat(40),
		GITHUB_STEP_SUMMARY: join(writer, "summary"),
	};
	try {
		expect(
			spawnSync("/bin/bash", ["-ec", shell("Record confirmed publication")], {
				env: { ...env, RUNNER_TEMP: publisher },
			}).status,
		).toBe(0);
		const artifact = readFileSync(join(publisher, "publication.txt"), "utf8");
		expect(artifact).toBe(
			`AppElent/helm:42:2:production:ios:${env.COMMIT}:ota-production:${env.PREVIOUS}\n`,
		);
		// The selection record, written by its own step before publishing.
		expect(
			spawnSync("/bin/bash", ["-ec", shell("Record selection")], {
				env: { ...env, RUNNER_TEMP: writer },
			}).status,
		).toBe(0);
		expect(readFileSync(join(writer, "selection.txt"), "utf8")).toBe(artifact);
		rmSync(publisher, { recursive: true });
		const recover = (receipt: string) => {
			writeFileSync(join(writer, "publication.txt"), receipt);
			// The writer job restores the receipt on a fresh runner.
			const stubs = [
				`gh(){ case "$1 $5" in "run ota-production-ios-42-2") cp "$RESTORED" "$7/publication.txt" ;; "run ota-selection-ios-42-2") cp "$SELECTED" "$7/selection.txt" ;; *) return 1 ;; esac; }`,
				`git(){ case "$1" in merge-base|fetch) ;; *) echo "$@" ;; esac; }`,
				"node(){ exit 99; }",
			].join("; ");
			return spawnSync(
				"/bin/bash",
				["-ec", `${stubs}; ${shell("Move ota-production")}`],
				{
					env: {
						...env,
						RESTORED: join(writer, "publication.txt"),
						SELECTED: join(writer, "selection.txt"),
					},
					encoding: "utf8",
				},
			);
		};
		for (const field of artifact.trim().split(":").keys()) {
			const parts = artifact.trim().split(":");
			parts[field] = "wrong";
			const result = recover(`${parts.join(":")}\n`);
			expect(result.status).toBe(1);
			expect(result.stdout).not.toContain("push");
		}
		const result = recover(artifact);
		expect(result.status).toBe(0);
		expect(result.stdout.trim()).toBe(
			`push --force-with-lease=refs/tags/${env.TAG}:${env.PREVIOUS} origin ${env.COMMIT}:refs/tags/${env.TAG}`,
		);
	} finally {
		for (const dir of [publisher, writer])
			rmSync(dir, { recursive: true, force: true });
	}
});

// APP-2373: installs never hold a token that can move tags.
it("keeps the publisher read-only and moves tags only from a separate job without installs", () => {
	const tagAt = workflow.indexOf("\n  tag:\n");
	expect(tagAt).toBeGreaterThan(-1);
	const publisher = workflow.slice(workflow.indexOf("\n  publish:\n"), tagAt);
	const writer = workflow.slice(tagAt);
	expect(publisher).toMatch(/permissions:\n\s+contents: read\n/);
	expect(publisher).not.toContain("contents: write");
	expect(publisher).not.toContain("git push");
	for (const job of [publisher, writer]) {
		const checkouts = [
			...job.matchAll(
				/uses: actions\/checkout@.+\n(?:\s+if: .+\n)?\s+with:\n((?:\s{10}.+\n)+)/g,
			),
		];
		expect(checkouts.length).toBeGreaterThan(0);
		for (const [, inputs] of checkouts) {
			expect(inputs).toContain("persist-credentials: false");
		}
	}
	expect(writer).toContain("needs: publish");
	expect(writer).toContain("if: always() && github.ref == 'refs/heads/main'");
	expect(writer).toMatch(
		/permissions:\n\s+contents: write\n(?:\s+#.*\n)?\s+actions: read\n/,
	);
	expect(writer).not.toMatch(/pnpm|npm |setup-node|node /);
	expect(writer).not.toContain("secrets.");
	const guard = writer.split("      - name: ")[1];
	expect(guard).toMatch(/^Guard ref\n/);
	expect(guard).toContain('if [ "$GITHUB_REF" != refs/heads/main ]; then');
});
