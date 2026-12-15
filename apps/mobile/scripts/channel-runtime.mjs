// Which platforms can take an OTA update on a channel right now: those where
// an earlier update or a finished EAS build already runs this checkout's
// runtime fingerprint. Used by the mobile-update workflows.
//
// The channel is the install variant (app.config.ts), so the fingerprint is
// the one a build of that variant records. Helm ships iOS only
// (fingerprint.mjs PLATFORMS).
//
//   node scripts/channel-runtime.mjs <preview|production> [--platform <p>]
//     [--force] [--summary <file>] [--output <file>]
//
// Writes `platforms=<space-separated>` and `due=<space-separated>` to
// --output (GITHUB_OUTPUT) and a Markdown line per platform to --summary.
// Needs EXPO_TOKEN.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { appRoot, fingerprint, PLATFORMS } from "./fingerprint.mjs";

const args = process.argv.slice(2);
const channel = args[0];
if (!["preview", "production"].includes(channel)) {
	console.error(
		"Usage: channel-runtime.mjs <preview|production> [--force] [--summary <file>] [--output <file>]",
	);
	process.exit(1);
}
const option = (name) => {
	const index = args.indexOf(name);
	return index === -1 ? undefined : args[index + 1];
};
const force = args.includes("--force");
const env = { ...process.env, APP_VARIANT: channel };

/**
 * Parsed JSON from an `eas` command; exits on failure, since a gate must not
 * guess. `missing` is returned instead when stderr matches `missingPattern`.
 */
function eas(easArgs, missing, missingPattern) {
	const result = spawnSync(
		"pnpm",
		["exec", "eas", ...easArgs, "--json", "--non-interactive"],
		{
			cwd: appRoot,
			env,
			encoding: "utf8",
			maxBuffer: 64 * 1024 * 1024,
		},
	);
	if (
		result.status !== 0 &&
		missingPattern?.test(`${result.stdout}${result.stderr}`)
	) {
		return missing;
	}
	if (result.status !== 0) {
		console.error(`eas ${easArgs.join(" ")} failed:\n${result.stderr}`);
		process.exit(result.status || 1);
	}
	return JSON.parse(result.stdout);
}

const only = option("--platform");
if (only && !PLATFORMS.includes(only)) {
	console.error(`Unknown platform "${only}"`);
	process.exit(1);
}
// A channel can be remapped. Only count updates on its current branch.
// A new channel may have no branch yet. Never guess during a rollout.
const { updateBranches } = eas(
	["channel:view", channel],
	{ currentPage: { updateBranches: [] } },
	/Could not find channel with the name/i,
).currentPage;
if (updateBranches.length > 1) {
	throw new Error(
		`Multiple branches on ${channel}. Check the rollout before publishing.`,
	);
}
const branch = updateBranches[0]?.name;
const results = PLATFORMS.filter((p) => !only || p === only).map((platform) => {
	const runtime = fingerprint(channel, platform).hash;
	const updates = branch
		? eas([
				"update:list",
				"--branch",
				branch,
				"--runtime-version",
				runtime,
				"--limit",
				"50",
			]).currentPage.filter((group) =>
				String(group.platforms).includes(platform),
			).length
		: 0;
	const builds = eas([
		"build:list",
		"--platform",
		platform,
		"--channel",
		channel,
		"--runtime-version",
		runtime,
		"--status",
		"finished",
		"--limit",
		"1",
	]).length;
	return { platform, runtime, updates, builds };
});

// A platform takes the update when something on the channel already runs
// this fingerprint (an earlier update or a finished build), or when forced.
const publish = results
	.filter(({ updates, builds }) => force || updates > 0 || builds > 0)
	.map(({ platform }) => platform);
const due = results
	.map(({ platform }) => platform)
	.filter((platform) => !publish.includes(platform));
const lines = results.map(({ platform, runtime }) =>
	publish.includes(platform)
		? `- ${platform} \`${runtime.slice(0, 12)}\`: publishing to \`${channel}\``
		: `- ${platform} \`${runtime.slice(0, 12)}\`: **native change, ${channel === "production" ? "store build due" : "rebuild `preview-internal`"}** (nothing on \`${channel}\` has this fingerprint)`,
);
console.log(lines.join("\n"));
const summary = option("--summary");
if (summary) appendFileSync(summary, `${lines.join("\n")}\n`);
const output = option("--output");
if (output)
	appendFileSync(
		output,
		`platforms=${publish.join(" ")}\ndue=${due.join(" ")}\n`,
	);
