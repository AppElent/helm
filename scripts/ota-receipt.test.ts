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
	expect(step("Move ")).toContain(
		"!cancelled() && steps.receipt.outcome == 'success'",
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
		rmSync(publisher, { recursive: true });
		const recover = (receipt: string) => {
			writeFileSync(join(writer, "publication.txt"), receipt);
			return spawnSync(
				"/bin/bash",
				["-ec", `git(){ echo "$@"; }; node(){ exit 99; }; ${shell("Move ")}`],
				{ env: { ...env, RUNNER_TEMP: writer }, encoding: "utf8" },
			);
		};
		for (const field of artifact.trim().split(":").keys()) {
			const parts = artifact.trim().split(":");
			parts[field] = "wrong";
			const result = recover(`${parts.join(":")}\n`);
			expect(result.status).toBe(1);
			expect(result.stdout).toBe("");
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
