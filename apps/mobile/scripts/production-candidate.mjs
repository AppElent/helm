// Picks the commit that mobile-update-production.yml publishes, and checks
// everything about it except the runtime fingerprint (channel-runtime.mjs).
//
//   REF=… SHA=… node scripts/production-candidate.mjs
//
// - Daily (`REF` empty): the newest commit that has been on `preview` for 24
//   hours, when production does not have it yet.
// - Hotfix (`REF` = release/<version>): that branch's head, which must be the
//   approved `SHA`. No soak, and it need not be on main.
//
// Both need the production backend to have the commit's Convex functions. A
// daily commit that fails a gate is skipped; a hotfix that fails one fails the
// run, because someone asked for it.
//
// Writes `commit`, `ref` and `label` to GITHUB_OUTPUT when there is something
// to publish, and the reason to GITHUB_STEP_SUMMARY. Needs EXPO_TOKEN for the
// daily path, and GH_TOKEN.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatOtaLabel } from "../../../docs/standards/releases/ota-label.mjs";

const appRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const TAG = "refs/tags/ota-production";
const MAIN = "refs/remotes/origin/main";
const SOAK_HOURS = 24;
/**
 * Same paths as mobile-update.yml; the app imports convex/_generated and
 * ota-label.mjs. `:/` reads them from the repository root, because git runs in
 * apps/mobile.
 */
const BUNDLE_PATHS = [
	":/apps/mobile",
	":/packages/core",
	":/convex/_generated",
	":/docs/standards/releases/ota-label.mjs",
	":/pnpm-lock.yaml",
];
/** Names the published hotfix commit whose fix main has (mobile-releases.md). */
const LANDED_FILE = ".github/landed-production-hotfix";

/** The validated hotfix request, or null for a daily run. Runs before any git. */
export function parseHotfix(ref = "", rawSha = "") {
	if (!ref && !rawSha) return null;
	// GitHub shows and copies SHAs in either case; git names them in lowercase.
	const sha = rawSha.toLowerCase();
	if (!/^release\/[0-9]+\.[0-9]+\.[0-9]+$/.test(ref)) {
		throw new Error(
			`Invalid ref ${JSON.stringify(ref)}: expected release/<version>, such as release/1.0.0.`,
		);
	}
	if (!/^[0-9a-f]{40}$/.test(sha)) {
		throw new Error(
			`Invalid sha ${JSON.stringify(sha)}: a hotfix needs the approved 40-character commit.`,
		);
	}
	return { ref, sha };
}

function run(command, args, cwd) {
	const result = spawnSync(command, args, {
		cwd,
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	});
	if (result.error) throw result.error;
	return result;
}

function output(command, args, cwd) {
	const { status, stdout, stderr } = run(command, args, cwd);
	if (status !== 0) {
		throw new Error(`${command} ${args.join(" ")} failed: ${stderr.trim()}`);
	}
	return stdout.trim();
}

/**
 * The newest commit that has been on `preview` for SOAK_HOURS, or null. Groups
 * come newest first. A rollback to the embedded bundle stops the search: what
 * is behind it is what was rolled back.
 */
export function soakedCommit(eas, now = Date.now()) {
	const { currentPage: groups } = eas([
		"update:list",
		"--branch",
		"preview",
		"--platform",
		"ios",
		"--limit",
		"50",
		"--json",
		"--non-interactive",
	]);
	for (const { group, isRollBackToEmbedded } of groups) {
		if (isRollBackToEmbedded) return null;
		const update = eas(["update:view", group, "--json"]).find(
			({ platform }) => platform === "ios",
		);
		if (
			!update ||
			Date.parse(update.createdAt) > now - SOAK_HOURS * 3_600_000
		) {
			continue;
		}
		if (!update.gitCommitHash) {
			throw new Error(`Preview update ${group} records no commit.`);
		}
		return update.gitCommitHash;
	}
	return null;
}

/** The commit of the last successful deploy to the production Environment. */
export function deployedCommit(api) {
	const deployment = api("deployments?environment=production&per_page=30").find(
		({ id }) =>
			api(`deployments/${id}/statuses?per_page=1`)[0]?.state === "success",
	);
	if (!deployment) throw new Error("No successful production deploy found.");
	return deployment.sha;
}

/**
 * `{ commit, ref, label, summary }` to publish, or `{ summary }` when a daily
 * run has nothing to do. Throws when a hotfix may not ship.
 */
export function selectCandidate({ ref, sha, cwd, findSoaked, findDeployed }) {
	const hotfix = parseHotfix(ref, sha);
	const git = (...args) => output("git", args, cwd);
	/** For commands that answer with exit code 0 or 1; anything else throws. */
	const test = (...args) => {
		const { status, stderr } = run("git", args, cwd);
		if (status !== 0 && status !== 1) {
			throw new Error(`git ${args[0]} failed: ${stderr.trim()}`);
		}
		return status === 0;
	};
	const contains = (commit, ancestor) =>
		test("merge-base", "--is-ancestor", ancestor, commit);
	const exists = (name) =>
		test("rev-parse", "--quiet", "--verify", `${name}^{commit}`);
	const picked = (commit, summary) => {
		const { version } = JSON.parse(
			git("show", `${commit}:apps/mobile/app.json`),
		).expo;
		return {
			commit,
			ref: hotfix?.ref ?? "",
			label: formatOtaLabel(version, new Date(), commit),
			summary,
		};
	};

	if (hotfix) {
		const branch = `refs/remotes/origin/${hotfix.ref}`;
		const fetched = run(
			"git",
			["fetch", "origin", `+refs/heads/${hotfix.ref}:${branch}`],
			cwd,
		);
		if (fetched.status !== 0) {
			throw new Error(
				`Could not fetch ${hotfix.ref} from origin; does the branch exist? ${fetched.stderr.trim()}`,
			);
		}
		const commit = git("rev-parse", `${branch}^{commit}`);
		if (commit !== hotfix.sha) {
			throw new Error(
				`${hotfix.ref} is at ${commit}, not the approved ${hotfix.sha}.`,
			);
		}
		const tag = hotfix.ref.replace("release/", "v");
		const store = `refs/tags/${tag}`;
		if (!exists(store) || !contains(commit, store)) {
			throw new Error(`${hotfix.ref} is not cut from an existing ${tag} tag.`);
		}
		// Only main deploys the backend, so the branch may use what production
		// runs, and may not bring functions of its own.
		const fork = git("merge-base", commit, MAIN);
		if (!contains(findDeployed(), fork)) {
			throw new Error(
				`The production backend does not have ${fork}, which ${hotfix.ref} is based on.`,
			);
		}
		if (!test("diff", "--quiet", fork, commit, "--", ":/convex")) {
			throw new Error(
				`${hotfix.ref} changes convex/, which a hotfix branch cannot deploy.`,
			);
		}
		return picked(commit, `Hotfix \`${hotfix.ref}\` at \`${commit}\`.`);
	}

	const commit = findSoaked();
	if (!commit) {
		return {
			summary: `Skipped: no \`preview\` update has soaked for ${SOAK_HOURS} hours.`,
		};
	}
	const short = commit.slice(0, 7);
	const skip = (reason) => ({ summary: `Skipped \`${short}\`: ${reason}.` });
	// A preview published by hand can come from a commit that never reached main.
	if (!exists(commit) || !contains(MAIN, commit)) {
		return skip("it is not on `main`");
	}
	// An update replaces the store build's own JavaScript even when it is older,
	// so one from before the newest store build would take the app back.
	const [store] = git(
		"for-each-ref",
		"--sort=-version:refname",
		"--format=%(refname)",
		"refs/tags/v*",
	).split("\n");
	if (store && contains(store, commit)) {
		return skip("the newest store build already has it");
	}
	const published = exists(TAG) ? TAG : store;
	if (published) {
		if (contains(published, commit)) return skip("production already has it");
		if (!contains(commit, published)) {
			const live = git("rev-parse", `${published}^{commit}`);
			const landed = run("git", ["show", `${commit}:${LANDED_FILE}`], cwd);
			if (landed.status !== 0 || landed.stdout.trim() !== live) {
				return skip(
					`production runs hotfix \`${live}\`, and \`${LANDED_FILE}\` does not say that \`main\` has the fix`,
				);
			}
		}
		if (test("diff", "--quiet", published, commit, "--", ...BUNDLE_PATHS)) {
			return skip("nothing the app bundles changed since the last publish");
		}
	}
	if (!contains(findDeployed(), commit)) {
		return skip("the production backend does not have it yet");
	}
	return picked(commit, `Soaked on \`preview\`: \`${short}\`.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const { REF, SHA, GITHUB_REPOSITORY, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } =
		process.env;
	const report = (line) => {
		console.log(line);
		if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${line}\n`);
	};
	try {
		const { summary, ...candidate } = selectCandidate({
			ref: REF,
			sha: SHA,
			cwd: appRoot,
			findSoaked: () =>
				soakedCommit((args) =>
					JSON.parse(output("pnpm", ["exec", "eas", ...args], appRoot)),
				),
			findDeployed: () =>
				deployedCommit((path) =>
					JSON.parse(
						output("gh", ["api", `repos/${GITHUB_REPOSITORY}/${path}`]),
					),
				),
		});
		report(summary);
		if (GITHUB_OUTPUT) {
			for (const [key, value] of Object.entries(candidate)) {
				appendFileSync(GITHUB_OUTPUT, `${key}=${value}\n`);
			}
		}
	} catch (error) {
		const line = error.message.replace(/\s+/g, " ");
		report(`Nothing published. ${line}`);
		console.log(`::error::${line}`);
		process.exitCode = 1;
	}
}
