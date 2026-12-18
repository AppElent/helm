// From docs/standards/mobile-baseline/templates/publish-update.mjs. Publishes
// an over-the-air update to a build channel and uploads its source maps. Run
// it through env:exec, which adds the Sentry token from the secret store
// without writing it to a file:
//
//   pnpm mobile:update:preview
//   pnpm mobile:update:production --upload-only   (retry the maps upload only)
//
// It first checks that a finished EAS build on the channel has this
// checkout's runtime fingerprint, since no other build would ever load the
// update. `--without-build` skips that, for a channel whose builds were made
// locally (EAS records only cloud builds) or for publishing ahead of a build.
//
// The channel decides what must match the installed build:
// - `--environment`: EXPO_PUBLIC_* values are inlined at publish time; a bare
//   publish would bake in this machine's .env.local.
// - The maps come from the exact `dist/` just published; never rebuild in
//   between, or the debug IDs no longer match.
// - APP_VARIANT: app.config.ts picks the name, bundle ID, scheme and icons
//   from it, and they are part of the fingerprint. The channel is the
//   variant (`preview` → Helm Preview), so the update matches its builds.
// - EXPO_PUBLIC_GIT_SHA: the published commit. Settings shows it in the OTA
//   label (docs/standards/releases.md § OTA label), which is also the update's
//   message unless `--message` is given.
//
// `--defer-upload` publishes without the maps, for CI: it records the live
// commit first, then uploads the same `dist/` with `--upload-only`.
//
// Production refuses to publish without SENTRY_AUTH_TOKEN, unless the upload is
// deferred. Preview publishes without it and says so, so the pipeline can be
// tried without the token.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { formatOtaLabel } from "../../../docs/standards/releases/ota-label.mjs";
import { appRoot, fingerprint, PLATFORMS } from "./fingerprint.mjs";

// Channel → EAS environment (eas.json).
const ENVIRONMENTS = { preview: "preview", production: "production" };
const CHANNELS = Object.keys(ENVIRONMENTS);

const [channel, ...rest] = process.argv.slice(2);
if (!CHANNELS.includes(channel)) {
	console.error(
		`Usage: publish-update.mjs <${CHANNELS.join("|")}> [--upload-only | --defer-upload] [--without-build] [eas update args]`,
	);
	process.exit(1);
}
const OWN_FLAGS = ["--upload-only", "--without-build", "--defer-upload"];
const uploadOnly = rest.includes("--upload-only");
const deferUpload = !uploadOnly && rest.includes("--defer-upload");
const withoutBuild = rest.includes("--without-build");
const easArgs = rest.filter((arg) => !OWN_FLAGS.includes(arg));
const upload = Boolean(process.env.SENTRY_AUTH_TOKEN);

if (!upload && !deferUpload) {
	const message =
		"SENTRY_AUTH_TOKEN is not set, so source maps cannot be uploaded.";
	if (channel === "production" || uploadOnly) {
		console.error(`${message} Refusing to continue.`);
		process.exit(1);
	}
	console.warn(`${message} Publishing to ${channel} without them.`);
}

const sha = execFileSync("git", ["rev-parse", "HEAD"], {
	cwd: appRoot,
	encoding: "utf8",
}).trim();

const env = {
	...process.env,
	APP_VARIANT: channel,
	EXPO_PUBLIC_GIT_SHA: sha,
	// Same project as the @sentry/react-native plugin in app.json.
	SENTRY_ORG: "appelent",
	SENTRY_PROJECT: "helm",
};

function run(command, args) {
	const result = spawnSync("pnpm", ["exec", command, ...args], {
		cwd: appRoot,
		env,
		stdio: "inherit",
	});
	if (result.error) console.error(result.error.message);
	if (result.status !== 0) {
		if (command !== "eas") {
			console.error(
				"The update is published but its maps are not. Re-run with --upload-only; don't publish again.",
			);
		}
		process.exit(result.status || 1);
	}
}

/** Whether a finished build on this channel and platform has `runtime`. */
function hasBuild(platform, runtime) {
	const result = spawnSync(
		"pnpm",
		[
			"exec",
			"eas",
			"build:list",
			"--channel",
			channel,
			"--platform",
			platform,
			"--runtime-version",
			runtime,
			"--status",
			"finished",
			"--limit",
			"1",
			"--json",
			"--non-interactive",
		],
		{ cwd: appRoot, env, encoding: "utf8" },
	);
	if (result.status !== 0) {
		console.error(result.stderr);
		process.exit(result.status || 1);
	}
	return JSON.parse(result.stdout).length > 0;
}

if (!uploadOnly && !withoutBuild) {
	const found = PLATFORMS.map((platform) => {
		const runtime = fingerprint(channel, platform).hash;
		const ok = hasBuild(platform, runtime);
		console.log(
			`${platform}: runtime ${runtime.slice(0, 12)}, ${ok ? "a build has it" : "no build has it"}`,
		);
		return ok;
	});
	if (!found.some(Boolean)) {
		console.error(
			`No finished ${channel} build has this runtime, so no installed app would load the update. Build first (native code or config changed), or pass --without-build to publish anyway.`,
		);
		process.exit(1);
	}
}

if (!uploadOnly) {
	const { version } = JSON.parse(
		readFileSync(join(appRoot, "app.json"), "utf8"),
	).expo;
	const hasMessage = easArgs.some((arg) => /^(--message|-m)(=|$)/.test(arg));
	run("eas", [
		"update",
		"--channel",
		channel,
		"--environment",
		ENVIRONMENTS[channel],
		...(hasMessage
			? []
			: ["--message", formatOtaLabel(version, new Date(), sha)]),
		...easArgs,
	]);
}
if (upload && !deferUpload) run("sentry-expo-upload-sourcemaps", ["dist"]);
