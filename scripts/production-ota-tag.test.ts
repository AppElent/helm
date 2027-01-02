import { execFileSync, spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// The production tag writer (APP-2373) runs the real `tag` job steps against
// a local bare remote, with `gh` stubbed to return a fixture job record and
// receipt. Nothing reaches GitHub or EAS.
const workflow = readFileSync(
	".github/workflows/mobile-update-production.yml",
	"utf8",
);
const tagJob = workflow.slice(workflow.indexOf("\n  tag:\n"));
const shell = (name: string) =>
	tagJob
		.split(`      - name: ${name}\n`)[1]
		.split("run: |\n")[1]
		.split("\n      - ")[0];
const writer = [
	shell("Confirm publication in this attempt"),
	'[ "$(cat "$GITHUB_OUTPUT")" = published=true ] || exit 0',
	shell("Move ota-production"),
].join("\n");

const REPO = "AppElent/helm";
const RUN = "4242";
const gates = [
	"Guard ref",
	"Check tokens",
	"Pick the commit",
	"Check out the commit",
	"Match fingerprints",
	"Capture production tag lease",
	"Record selection",
	"Preserve selection",
	"eas update",
	"Record confirmed publication",
	"Preserve publication",
];

function setup() {
	const cwd = mkdtempSync(join(tmpdir(), "ota-tag-"));
	const env = {
		PATH: process.env.PATH,
		GIT_CONFIG_GLOBAL: "/dev/null",
		GIT_CONFIG_NOSYSTEM: "1",
		GIT_ALLOW_PROTOCOL: "file",
	};
	const git = (...args: string[]) =>
		execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
	git("init", "-q", "-b", "main");
	git("init", "-q", "--bare", "remote.git");
	git("remote", "add", "origin", "./remote.git");
	const commit = (name: string) => {
		git(
			"-c",
			"user.name=Test",
			"-c",
			"user.email=test@example.org",
			"commit",
			"-qm",
			name,
			"--allow-empty",
		);
		return git("rev-parse", "HEAD");
	};
	const original = commit("original");
	const a = commit("A");
	const b = commit("B");
	git("checkout", "-q", "-b", "release/1.0.1", original);
	const hotfix = commit("hotfix");
	git("checkout", "-q", "-b", "side", original);
	const offMain = commit("off main");
	const other = commit("other");
	git("checkout", "-q", "--detach", a);
	git("push", "-q", "origin", "main", "release/1.0.1");
	git("fetch", "-q", "origin");
	// Checkout pins origin/main to the run's own SHA (A); main is now at B.
	git("update-ref", "refs/remotes/origin/main", a);
	return { cwd, env, git, shas: { original, a, b, hotfix, offMain, other } };
}

type Ctx = ReturnType<typeof setup>;
type Options = {
	attempt?: string;
	hotfix?: string;
	approved?: string;
	succeeded?: string[];
	receipt?: string;
	selection?: string | null;
	artifactAttempt?: string;
	remoteTag?: string;
	pushFailures?: number;
	lostReplies?: number;
	head?: string;
};

function run(ctx: Ctx, options: Options) {
	const platform = "ios";
	const {
		attempt = "1",
		hotfix = "",
		approved = "",
		succeeded = gates,
		receipt,
		selection = receipt,
		artifactAttempt = attempt,
		remoteTag,
		pushFailures = 0,
		lostReplies = 0,
		head = ctx.shas.a,
	} = options;
	const { cwd, env, git } = ctx;
	const tag = "ota-production";
	if (remoteTag)
		git("push", "-q", "-f", "origin", `${remoteTag}:refs/tags/${tag}`);
	const bin = join(cwd, "bin");
	mkdirSync(bin, { recursive: true });
	const jobs = {
		total_count: 2,
		jobs: [
			{
				name: "publish",
				steps: gates.map((name) => ({
					name,
					conclusion: succeeded.includes(name) ? "success" : "skipped",
				})),
			},
			{ name: "tag", steps: [] },
		],
	};
	writeFileSync(join(cwd, "jobs.json"), JSON.stringify(jobs));
	rmSync(join(cwd, "selection"), { force: true });
	if (receipt !== undefined) writeFileSync(join(cwd, "receipt"), receipt);
	if (selection != null) writeFileSync(join(cwd, "selection"), selection);
	const artifact = `ota-production-${platform}-${RUN}-${artifactAttempt}`;
	const selectionArtifact = `ota-selection-${platform}-${RUN}-${artifactAttempt}`;
	const stub = (name: string, body: string) =>
		writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
	stub(
		"gh",
		`
		echo "gh $*" >> "$CALLS"
		case "$1" in
			api)
				[ "$3" = "repos/${REPO}/actions/runs/${RUN}/attempts/$GITHUB_RUN_ATTEMPT/jobs?per_page=100" ] || exit 9
				cat "$FIXTURE/jobs.json" ;;
			run)
				[ "$2 $3 $4" = "download ${RUN} -n" ] || exit 9
				if [ "$5" = "${selectionArtifact}" ]; then
					[ -f "$FIXTURE/selection" ] || exit 1
					cp "$FIXTURE/selection" "$7/selection.txt"
				else
					[ "$5" = "${artifact}" ] && [ -f "$FIXTURE/receipt" ] || exit 1
					cp "$FIXTURE/receipt" "$7/publication.txt"
				fi ;;
			*) exit 9 ;;
		esac`,
	);
	stub("sleep", "exit 0");
	stub(
		"git",
		`
		PATH="$REAL_PATH"
		if [ "$1" = push ]; then
			echo push >> "$CALLS"
			n=$(cat "$FIXTURE/pushes" 2>/dev/null || echo 0)
			echo $((n + 1)) > "$FIXTURE/pushes"
			[ "$n" -ge "$PUSH_FAILURES" ] || exit 1
			if [ "$n" -lt "$LOST_REPLIES" ]; then git "$@"; exit 1; fi
		fi
		exec git "$@"`,
	);
	rmSync(join(cwd, "calls"), { force: true });
	rmSync(join(cwd, "pushes"), { force: true });
	writeFileSync(join(cwd, "output"), "");
	writeFileSync(join(cwd, "summary"), "");
	const result = spawnSync("/bin/bash", ["-eo", "pipefail", "-c", writer], {
		cwd,
		encoding: "utf8",
		env: {
			...env,
			PATH: `${bin}:${env.PATH}`,
			REAL_PATH: env.PATH,
			CALLS: join(cwd, "calls"),
			FIXTURE: cwd,
			PUSH_FAILURES: String(pushFailures),
			LOST_REPLIES: String(lostReplies),
			GITHUB_REPOSITORY: REPO,
			GITHUB_RUN_ID: RUN,
			GITHUB_RUN_ATTEMPT: attempt,
			GITHUB_SHA: head,
			GITHUB_OUTPUT: join(cwd, "output"),
			GITHUB_STEP_SUMMARY: join(cwd, "summary"),
			PLATFORM: platform,
			TAG: tag,
			PUBLISH_JOB: "publish",
			HOTFIX: hotfix,
			APPROVED: approved,
		},
	});
	const remote = spawnSync(
		"git",
		["--git-dir=remote.git", "rev-parse", "-q", "--verify", `refs/tags/${tag}`],
		{ cwd, env, encoding: "utf8" },
	).stdout.trim();
	const calls = existsSync(join(cwd, "calls"))
		? readFileSync(join(cwd, "calls"), "utf8")
		: "";
	return {
		status: result.status,
		stderr: result.stderr,
		remote,
		calls,
		summary: readFileSync(join(cwd, "summary"), "utf8"),
	};
}

const receiptFor = (
	commit: string,
	{
		platform = "ios",
		attempt = "1",
		previous = "",
		tag = "ota-production",
	}: {
		platform?: string;
		attempt?: string;
		previous?: string;
		tag?: string;
	} = {},
) =>
	`${REPO}:${RUN}:${attempt}:production:${platform}:${commit}:${tag}:${previous}\n`;

describe("production OTA tag writer", () => {
	let ctx: Ctx;
	beforeEach(() => {
		ctx = setup();
	});
	afterEach(() => rmSync(ctx.cwd, { recursive: true, force: true }));

	it("tags the newer soaked commit a rerun that started at an older commit published", () => {
		const { a, b, original } = ctx.shas;
		const result = run(ctx, {
			head: a,
			attempt: "2",
			remoteTag: original,
			receipt: receiptFor(b, { attempt: "2", previous: original }),
		});
		expect(result.status, result.stderr).toBe(0);
		expect(result.remote).toBe(b);
		expect(result.summary).toContain("moved `ota-production`");
	});

	it("creates a missing tag with an absent lease", () => {
		const { b } = ctx.shas;
		const result = run(ctx, { receipt: receiptFor(b) });
		expect(result.status, result.stderr).toBe(0);
		expect(result.remote).toBe(b);
	});

	it("refuses a published commit that is not on main", () => {
		const { offMain, original } = ctx.shas;
		const result = run(ctx, {
			remoteTag: original,
			receipt: receiptFor(offMain, { previous: original }),
		});
		expect(result.status).toBe(1);
		expect(result.remote).toBe(original);
		expect(result.summary).toContain("not on main");
		expect(result.summary).toContain("Do not republish");
		expect(result.calls).not.toContain("push");
	});

	it("tags an approved hotfix even when the approval is uppercase", () => {
		const { hotfix, original } = ctx.shas;
		const result = run(ctx, {
			hotfix: "release/1.0.1",
			approved: hotfix.toUpperCase(),
			remoteTag: original,
			receipt: receiptFor(hotfix, { previous: original }),
		});
		expect(result.status, result.stderr).toBe(0);
		expect(result.remote).toBe(hotfix);
		expect(result.summary).toContain("from `release/1.0.1`");
	});

	it("refuses a hotfix publication of another commit than the approved one", () => {
		const { hotfix, original, b } = ctx.shas;
		const result = run(ctx, {
			hotfix: "release/1.0.1",
			approved: hotfix,
			remoteTag: original,
			receipt: receiptFor(b, { previous: original }),
		});
		expect(result.status).toBe(1);
		expect(result.remote).toBe(original);
		expect(result.summary).toContain("not the approved hotfix");
	});

	it("leaves the tag alone when this attempt published nothing", () => {
		const { original, b } = ctx.shas;
		const result = run(ctx, {
			succeeded: gates.slice(0, 3),
			remoteTag: original,
			receipt: receiptFor(b, { previous: original }),
		});
		expect(result.status, result.stderr).toBe(0);
		expect(result.remote).toBe(original);
		expect(result.calls).not.toContain("download");
		expect(result.summary).toContain("unchanged");
	});

	it.each([
		["the candidate and backend gate", "Pick the commit"],
		["the fingerprint match", "Match fingerprints"],
		["the receipt upload", "Preserve publication"],
	])("fails without changing the tag when %s did not succeed", (_, step) => {
		const { original, b } = ctx.shas;
		const result = run(ctx, {
			succeeded: gates.filter((name) => name !== step),
			remoteTag: original,
			receipt: receiptFor(b, { previous: original }),
		});
		expect(result.status).toBe(1);
		expect(result.remote).toBe(original);
		expect(result.summary).toContain(`"${step}"`);
		expect(result.calls).not.toContain("download");
	});

	it("refuses the receipt of an earlier attempt", () => {
		const { original, b } = ctx.shas;
		const missing = run(ctx, {
			attempt: "2",
			artifactAttempt: "1",
			remoteTag: original,
			receipt: receiptFor(b, { previous: original }),
		});
		expect(missing.status).toBe(1);
		expect(missing.remote).toBe(original);
		expect(missing.summary).toContain("no receipt for attempt 2");
		const relabelled = run(ctx, {
			attempt: "2",
			remoteTag: original,
			receipt: receiptFor(b, { previous: original }),
		});
		expect(relabelled.status).toBe(1);
		expect(relabelled.remote).toBe(original);
		expect(relabelled.summary).toContain("another run, attempt");
	});

	it.each([
		[
			"another platform",
			(b: string, o: string) =>
				receiptFor(b, { platform: "android", previous: o }),
		],
		[
			"another tag",
			(b: string, o: string) =>
				receiptFor(b, { tag: "ota-preview", previous: o }),
		],
		[
			"a short commit",
			(b: string, o: string) => receiptFor(b.slice(0, 7), { previous: o }),
		],
		[
			"two lines",
			(b: string, o: string) => receiptFor(b, { previous: o }).repeat(2),
		],
	])("refuses a receipt for %s", (_, make) => {
		const { original, b } = ctx.shas;
		const result = run(ctx, {
			remoteTag: original,
			receipt: make(b, original),
		});
		expect(result.status).toBe(1);
		expect(result.remote).toBe(original);
		expect(result.calls).not.toContain("push");
	});

	it("refuses a receipt for another main commit than the one this attempt selected", () => {
		const { original, a, b } = ctx.shas;
		const result = run(ctx, {
			remoteTag: original,
			receipt: receiptFor(a, { previous: original }),
			selection: receiptFor(b, { previous: original }),
		});
		expect(result.status).toBe(1);
		expect(result.remote).toBe(original);
		expect(result.summary).toContain("does not match the commit and lease");
		expect(result.calls).not.toContain("push");
	});

	it("refuses a receipt whose lease differs from the selected one", () => {
		const { original, other, b } = ctx.shas;
		const result = run(ctx, {
			remoteTag: original,
			receipt: receiptFor(b, { previous: other }),
			selection: receiptFor(b, { previous: original }),
		});
		expect(result.status).toBe(1);
		expect(result.remote).toBe(original);
		expect(result.calls).not.toContain("push");
	});

	it("refuses a receipt without this attempt's selection record", () => {
		const { original, b } = ctx.shas;
		const result = run(ctx, {
			remoteTag: original,
			receipt: receiptFor(b, { previous: original }),
			selection: null,
		});
		expect(result.status).toBe(1);
		expect(result.remote).toBe(original);
		expect(result.summary).toContain("no selection record");
	});

	it("picks the candidate from main as it is now, not the run's pinned origin/main", () => {
		const { cwd, env, shas } = ctx;
		const pick = workflow
			.split("      - name: Pick the commit\n")[1]
			.split("run: |\n")[1]
			.split("\n\n")[0];
		const bin = join(cwd, "pick-bin");
		mkdirSync(bin, { recursive: true });
		writeFileSync(
			join(bin, "node"),
			'#!/bin/bash\ngit rev-parse refs/remotes/origin/main > "$SEEN"\n',
			{ mode: 0o755 },
		);
		const result = spawnSync("/bin/bash", ["-eo", "pipefail", "-c", pick], {
			cwd,
			encoding: "utf8",
			env: { ...env, PATH: `${bin}:${env.PATH}`, SEEN: join(cwd, "seen") },
		});
		expect(result.status, result.stderr).toBe(0);
		expect(readFileSync(join(cwd, "seen"), "utf8").trim()).toBe(shas.b);
	});

	it("retries a rejected push with the receipt's lease", () => {
		const { original, b } = ctx.shas;
		const result = run(ctx, {
			remoteTag: original,
			pushFailures: 2,
			receipt: receiptFor(b, { previous: original }),
		});
		expect(result.status, result.stderr).toBe(0);
		expect(result.calls.match(/^push$/gm)).toHaveLength(3);
		expect(result.remote).toBe(b);
	});

	it("confirms a push whose reply was lost on the next attempt", () => {
		const { original, b } = ctx.shas;
		const result = run(ctx, {
			remoteTag: original,
			lostReplies: 1,
			receipt: receiptFor(b, { previous: original }),
		});
		expect(result.status, result.stderr).toBe(0);
		expect(result.calls.match(/^push$/gm)).toHaveLength(2);
		expect(result.remote).toBe(b);
	});

	it("fails without moving the tag when every push is rejected", () => {
		const { original, b } = ctx.shas;
		const result = run(ctx, {
			remoteTag: original,
			pushFailures: 3,
			receipt: receiptFor(b, { previous: original }),
		});
		expect(result.status).toBe(1);
		expect(result.calls.match(/^push$/gm)).toHaveLength(3);
		expect(result.remote).toBe(original);
		expect(result.summary).toContain(b);
		expect(result.summary).toContain("Do not republish");
	});

	it("never overwrites a tag another writer moved since the lease", () => {
		const { original, other, b } = ctx.shas;
		const result = run(ctx, {
			remoteTag: other,
			receipt: receiptFor(b, { previous: original }),
		});
		expect(result.status).toBe(1);
		expect(result.calls.match(/^push$/gm)).toHaveLength(3);
		expect(result.remote).toBe(other);
		expect(result.summary).toContain(b);
		expect(result.summary).toContain("Do not republish");
	});
});
