import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Preview OTA (APP-2370): only the dependency-free `tag` job moves
// ota-preview, after GitHub confirms this attempt's release steps.
const workflow = readFileSync(".github/workflows/mobile-update.yml", "utf8");
const writer = workflow.split("\n  tag:\n")[1];
const confirm = writer
	.split("name: Confirm release steps in this attempt")[1]
	.split("run: |")[1]
	.split("\n      - ")[0]
	.replace(/^ {10}/gm, "");
const RELEASE_STEPS = [
	"Changed since last publish",
	"Match fingerprints",
	"eas update",
];

function confirms(jobs: unknown[]) {
	const dir = mkdtempSync(join(tmpdir(), "preview-tag-"));
	try {
		writeFileSync(join(dir, "jobs.json"), JSON.stringify({ jobs }));
		writeFileSync(
			join(dir, "gh"),
			`#!/bin/sh\ncat "${join(dir, "jobs.json")}"\n`,
			{
				mode: 0o755,
			},
		);
		const run = spawnSync("bash", ["-e", "-c", confirm], {
			encoding: "utf8",
			env: {
				...process.env,
				PATH: `${dir}:${process.env.PATH}`,
				PUBLISH_JOB: "publish",
				GITHUB_REPOSITORY: "o/r",
				GITHUB_RUN_ID: "1",
				GITHUB_RUN_ATTEMPT: "1",
			},
		});
		return run.status === 0;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const job = (name: string, result = (_: string) => "success") => ({
	name,
	steps: ["Guard ref", ...RELEASE_STEPS].map((step) => ({
		name: step,
		conclusion: result(step),
	})),
});

// Runs the writer's push step in a clone of a local origin whose ota-preview
// tag is at `tagged`, for the commit `publishing`.
const push = writer
	.split("name: Push published tags")[1]
	.split("run: |")[1]
	.replace(/^ {10}/gm, "");
function pushTag(publishing: number, tagged: number) {
	const dir = mkdtempSync(join(tmpdir(), "preview-push-"));
	const git = (...args: string[]) =>
		execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
	try {
		git("init", "-q", "-b", "main");
		git("config", "user.email", "ci@example.com");
		git("config", "user.name", "CI");
		const commits = ["a", "b", "c"].map((name) => {
			git("commit", "-q", "--allow-empty", "-m", name);
			return git("rev-parse", "HEAD");
		});
		git("tag", "ota-preview", commits[tagged]);
		git("clone", "-q", "--bare", ".", "origin.git");
		git("remote", "add", "origin", join(dir, "origin.git"));
		git("fetch", "-q", "origin");
		const run = spawnSync("bash", ["-e", "-c", push], {
			cwd: dir,
			encoding: "utf8",
			env: { ...process.env, GITHUB_SHA: commits[publishing] },
		});
		const remote = execFileSync("git", ["rev-parse", "refs/tags/ota-preview"], {
			cwd: join(dir, "origin.git"),
			encoding: "utf8",
		}).trim();
		return { ok: run.status === 0, tag: commits.indexOf(remote) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

describe("preview OTA tag writer", () => {
	it("guards the ref and installs nothing", () => {
		expect(writer).toContain('"$GITHUB_REF" != refs/heads/main');
		expect(writer).toContain("persist-credentials: false");
		expect(writer).not.toMatch(/pnpm|setup-node|node /);
	});

	it.each([
		["publication from Deploy", [job("mobile-preview / publish")], true],
		["manual publication", [job("publish")], true],
		[
			"skipped eas update",
			[job("publish", (s) => (s === "eas update" ? "skipped" : "success"))],
			false,
		],
		[
			"failed fingerprint match",
			[
				job("publish", (s) =>
					s === "Match fingerprints" ? "failure" : "success",
				),
			],
			false,
		],
		["missing publisher", [job("tag")], false],
	])("accepts a %s: %s", (_, jobs, ok) => {
		expect(confirms(jobs)).toBe(ok);
	});

	it.each([
		["advances to a newer publication", 2, 1, 2],
		["keeps a newer tag when an older writer finishes last", 0, 1, 1],
		["is idempotent on a re-run", 1, 1, 1],
	])("%s", (_, publishing, tagged, tag) => {
		expect(pushTag(publishing, tagged)).toEqual({ ok: true, tag });
	});
});
