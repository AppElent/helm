import { spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Guards the preview OTA's "Changed since last publish" step in
// .github/workflows/mobile-update.yml (APP-1914): called from deploy.yml it
// skips only when a newer push run of deploy.yml exists for another commit, so
// a re-run of an older Deploy run publishes nothing, while a docs-only commit
// on main (no Deploy run) no longer stops the newest code run from publishing.
// A manual run of the workflow still publishes only main's tip.
const root = join(import.meta.dirname, "..");
const workflows = join(root, ".github/workflows");
const mobile = readFileSync(join(workflows, "mobile-update.yml"), "utf8");
const deploy = readFileSync(join(workflows, "deploy.yml"), "utf8");

function stepScript(name: string): string {
	const lines = mobile.split("\n");
	const start = lines.indexOf(`      - name: ${name}`);
	if (start < 0) throw new Error(`No step ${name}`);
	const run = lines.indexOf("        run: |", start);
	const body: string[] = [];
	for (const line of lines.slice(run + 1)) {
		if (line.trim() !== "" && !line.startsWith(" ".repeat(10))) break;
		body.push(line.slice(10));
	}
	return body.join("\n");
}

const script = stepScript("Changed since last publish");
const code = "c0de000000000000000000000000000000000001";
const newerCode = "bee5000000000000000000000000000000000002";
const docs = "d0c5000000000000000000000000000000000003";

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "mobile-update-"));
	// gh prints the runs fixture, or fails when there is none.
	writeFileSync(
		join(dir, "gh"),
		'#!/bin/bash\necho "$*" >> "$STUB_DIR/gh.log"\n[ -n "$GH_RUNS" ] || exit 1\nprintf %s "$GH_RUNS"\n',
	);
	// git answers the three questions the step asks.
	writeFileSync(
		join(dir, "git"),
		[
			"#!/bin/bash",
			'case "$1" in',
			'  ls-remote) printf "%s\\trefs/heads/main\\n" "$TIP" ;;',
			'  rev-parse) if [ "$2" = HEAD ]; then echo "$HEAD_SHA"; fi ;;',
			'  merge-base) exit "$TAG_BEHIND_EXIT" ;;',
			'  diff) exit "$DIFF_EXIT" ;;',
			"esac",
		].join("\n"),
	);
	chmodSync(join(dir, "gh"), 0o755);
	chmodSync(join(dir, "git"), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

type Run = { run_number: number; head_sha: string };

function publish(opts: {
	workflow: "deploy.yml" | "mobile-update.yml";
	runNumber?: number;
	head?: string;
	tip?: string;
	runs?: Run[] | null;
	appChanged?: boolean;
	tagAhead?: boolean;
}) {
	const head = opts.head ?? code;
	const output = join(dir, "output");
	const summary = join(dir, "summary");
	writeFileSync(output, "");
	writeFileSync(summary, "");
	// As GitHub runs a `run:` step with no `shell:` (bash -e {0}).
	const result = spawnSync("bash", ["-e", "-c", script], {
		encoding: "utf8",
		env: {
			PATH: `${dir}:${process.env.PATH}`,
			STUB_DIR: dir,
			GITHUB_REPOSITORY: "AppElent/helm",
			GITHUB_WORKFLOW_REF: `AppElent/helm/.github/workflows/${opts.workflow}@refs/heads/main`,
			GITHUB_RUN_NUMBER: String(opts.runNumber ?? 40),
			GITHUB_SHA: head,
			GITHUB_OUTPUT: output,
			GITHUB_STEP_SUMMARY: summary,
			HEAD_SHA: head,
			TIP: opts.tip ?? head,
			GH_RUNS:
				opts.runs === null
					? ""
					: JSON.stringify({ workflow_runs: opts.runs ?? [] }),
			DIFF_EXIT: opts.appChanged === false ? "0" : "1",
			TAG_BEHIND_EXIT: opts.tagAhead ? "1" : "0",
			FORCE: "false",
			TAG: "ota-preview",
		},
	});
	let ghLog = "";
	try {
		ghLog = readFileSync(join(dir, "gh.log"), "utf8");
	} catch {}
	return {
		status: result.status,
		stdout: result.stdout,
		changed: readFileSync(output, "utf8").match(/changed=(\w+)/)?.[1],
		summary: readFileSync(summary, "utf8"),
		ghLog,
	};
}

describe("Mobile Update (preview) workflow", () => {
	it("publishes nothing from an older Deploy run once a newer push run exists", () => {
		const result = publish({
			workflow: "deploy.yml",
			runNumber: 40,
			tip: newerCode,
			runs: [
				{ run_number: 41, head_sha: newerCode },
				{ run_number: 40, head_sha: code },
				{ run_number: 39, head_sha: "0".repeat(40) },
			],
		});
		expect(result.status).toBe(0);
		expect(result.changed).toBe("false");
		expect(result.summary).toContain(
			"newer commit `bee5000` with its own run #41",
		);
		expect(result.ghLog).toContain(
			"repos/AppElent/helm/actions/workflows/deploy.yml/runs?branch=main&event=push",
		);
	});

	it("still publishes the newest code run after a docs-only commit on main", () => {
		const result = publish({
			workflow: "deploy.yml",
			runNumber: 40,
			tip: docs,
			runs: [
				{ run_number: 40, head_sha: code },
				{ run_number: 39, head_sha: "0".repeat(40) },
			],
		});
		expect(result.status).toBe(0);
		expect(result.changed).toBe("true");
	});

	it("does not count a newer run of the same commit", () => {
		const result = publish({
			workflow: "deploy.yml",
			runNumber: 40,
			runs: [{ run_number: 41, head_sha: code }],
		});
		expect(result.changed).toBe("true");
	});

	it("still skips when nothing the app bundles changed", () => {
		const result = publish({
			workflow: "deploy.yml",
			runs: [],
			appChanged: false,
		});
		expect(result.changed).toBe("false");
		expect(result.summary).toContain("Nothing the app bundles changed");
	});

	it("never moves ota-preview back from a newer commit published another way", () => {
		const result = publish({
			workflow: "deploy.yml",
			runNumber: 40,
			tip: newerCode,
			runs: [{ run_number: 40, head_sha: code }],
			tagAhead: true,
		});
		expect(result.status).toBe(0);
		expect(result.changed).toBe("false");
		expect(result.summary).toContain("is already on a newer commit");
	});

	it("fails rather than publishes when it cannot list deploy.yml's runs", () => {
		const result = publish({ workflow: "deploy.yml", runs: null });
		expect(result.status).toBe(1);
		expect(result.changed).toBeUndefined();
		expect(result.stdout).toContain("actions: read");
	});

	it("publishes a manual run on main's tip without listing runs", () => {
		const result = publish({ workflow: "mobile-update.yml", runs: null });
		expect(result.status).toBe(0);
		expect(result.changed).toBe("true");
		expect(result.ghLog).toBe("");
	});

	it("skips a manual run whose commit is no longer main's tip", () => {
		const result = publish({
			workflow: "mobile-update.yml",
			tip: newerCode,
			runs: null,
		});
		expect(result.changed).toBe("false");
		expect(result.summary).toContain("main moved on to `bee5000`");
	});

	it("keeps actions: read and limits contents: write to the tag job and caller", () => {
		const [publisher, writer] = mobile.split("\n  tag:\n");
		expect(writer).toContain("contents: write");
		expect(writer).toContain(
			"needs.publish.outputs.attempt == github.run_attempt",
		);
		expect(writer).not.toContain("pnpm install");
		expect(publisher).toContain("persist-credentials: false");
		expect(publisher).not.toContain("git push");
		expect(publisher).toMatch(
			/ {4}permissions:\n(?: {6}#.*\n)* {6}contents: read\n(?: {6}#.*\n)* {6}actions: read\n/,
		);
		const caller = deploy.slice(deploy.indexOf("  mobile-preview:"));
		expect(caller).toMatch(
			/ {4}permissions:\n {6}contents: write\n(?: {6}#.*\n)* {6}actions: read\n/,
		);
		const step = mobile.slice(
			mobile.indexOf("- name: Changed since last publish"),
		);
		expect(step).toContain(`GH_TOKEN: \${{ github.token }}`);
	});
});
