// Copy to <mobile target>/scripts/devbuild-ios.mjs, and its test example to
// scripts/devbuild-ios.test.mjs. Nothing to fill in. In the mobile package.json:
//
//   "ios": "node scripts/devbuild-ios.mjs",
//   "devbuild:ios": "node scripts/devbuild-ios.mjs"
//
// Builds, installs and opens the app's dev client on an iOS simulator or iPhone:
//
//   pnpm devbuild:ios [--device [<name|udid>]] [--port <port>] [--no-bundler] [--configuration <c>] [--build-only]
//
// Why not plain `expo run:ios`: in an app with a watch target, the build also
// writes `Debug-watchsimulator` (or `Debug-watchos`). @expo/cli (58.1.x,
// `getAppBinaryPath`) picks the app to install from the build log by the
// *shortest* CONFIGURATION_BUILD_DIR and the *last* product name, so it lands on
// a watch product or an extension (`watch.app`, `widgets.app`) and installs
// that, or stops with ENOENT on its Info.plist.
//
// This script runs the same xcodebuild (default DerivedData, so
// `scripts/run-mobile.mjs up` finds the result), asks Xcode for the phone app's
// path, then hands it to `expo run:ios --binary`, which installs, opens and
// starts Metro as usual. With `--no-bundler` it skips Expo and installs only.
// It never passes `-sdk`: the watch target would then
// compile against the iOS SDK and fail. `expo prebuild --platform ios` runs
// first, every time: it creates a missing `ios/`, re-applies config plugins and
// runs `pod install`, so a new or upgraded native module is in the build. The
// scheme is the one workspace prebuild writes.
//
// - Without `--device`: the first booted iPhone simulator, else the first
//   available one, by device type and whatever its name. With more threads on
//   one Mac that can be another thread's, so agents pass `--build-only`.
//   An empty value is refused, never read as bare.
// - `--build-only`: build and print the app's path, then stop. Nothing is
//   installed and no simulator boots; the simulator only names the build
//   destination. Agents use this: their simulators come from Simlock, outside
//   Xcode's device set, and `node scripts/run-mobile.mjs up` installs the build
//   there (mobile-run standard).
// - `--no-bundler`: install without opening or starting Metro. Run the printed
//   command in the mobile package, then select the simulator or scan the QR code.
// - `--device` with no value: the one connected iPhone. With a value: a
//   simulator or iPhone by name or UDID.
// - The Metro port defaults to `runMobile.port` in the mobile package.json.
// - APP_VARIANT defaults to `development`.
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const appRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const iosDir = join(appRoot, "ios");

/**
 * The phone app among `xcodebuild -showBuildSettings -json` entries: the
 * target that wraps an `.app` for the iOS simulator or device, never the watch
 * app or an extension.
 */
export function phoneAppPath(entries) {
	const apps = entries
		.map((entry) => entry.buildSettings ?? {})
		.filter(
			(s) =>
				s.WRAPPER_EXTENSION === "app" &&
				(s.PLATFORM_NAME === "iphonesimulator" ||
					s.PLATFORM_NAME === "iphoneos"),
		);
	if (apps.length !== 1) {
		const names = apps.map((s) => s.FULL_PRODUCT_NAME).join(", ") || "none";
		throw new Error(
			`expected one iOS app target, found ${apps.length} (${names})`,
		);
	}
	return join(apps[0].TARGET_BUILD_DIR, apps[0].FULL_PRODUCT_NAME);
}

/**
 * Split our arguments into the device to build for and the rest, which go to
 * `expo run:ios` unchanged. `device` is `undefined` without `--device`, `""`
 * for a bare `--device`, else the name or UDID given. The port goes to expo
 * only when expo starts Metro: it refuses `--port` with `--no-bundler`.
 */
export function parseArgs(argv, defaultPort = "") {
	const rest = [];
	let device;
	let port = "";
	let configuration = "Debug";
	let buildOnly = false;
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		const [flag, inline] = arg.includes("=")
			? arg.split(/=(.*)/s)
			: [arg, undefined];
		const value = () => inline ?? argv[++i] ?? "";
		if (flag === "--device" || flag === "-d") {
			const next = argv[i + 1];
			// `--device "$(some command)"` that prints nothing passes an empty
			// value; reading it as a bare --device would pick the iPhone.
			if (inline === "" || (inline === undefined && next === ""))
				throw new Error(
					`${flag} got an empty value; pass a simulator name or UDID, or ${flag} alone for the connected iPhone`,
				);
			device =
				inline ?? (next !== undefined && !next.startsWith("-") ? value() : "");
		} else if (flag === "--build-only") buildOnly = true;
		else if (flag === "--configuration") configuration = value();
		else if (flag === "--port" || flag === "-p") port = value();
		else if (flag === "--binary")
			throw new Error("--binary: use `expo run:ios --binary` directly");
		else rest.push(arg);
	}
	port ||= defaultPort;
	if (port && !rest.includes("--no-bundler")) rest.push("--port", port);
	return { device, port, configuration, rest, buildOnly };
}

/**
 * The `expo run:ios` call that installs and opens the built app. Debug is
 * expo's default and is left out: expo starts Metro whenever
 * `--configuration Debug` is passed, even with `--no-bundler`.
 */
export function expoRunArgs(app, udid, configuration, rest) {
	return [
		"exec",
		"expo",
		"run:ios",
		"--binary",
		app,
		"--device",
		udid,
		...(configuration === "Debug" ? [] : ["--configuration", configuration]),
		...rest,
	];
}

/** Expo opens on 8081 with --no-bundler and refuses an explicit port with it. */
export function installCommands(app, target, configuration, rest) {
	const { udid, physical, state } = target;
	if (!rest.includes("--no-bundler"))
		return [["pnpm", ...expoRunArgs(app, udid, configuration, rest)]];
	if (physical)
		return [["xcrun", "devicectl", "device", "install", "app", "--device", udid, app]];

	const commands = [];
	if (state !== "Booted")
		commands.push(["xcrun", "simctl", "bootstatus", udid, "-b"]);
	commands.push(["xcrun", "simctl", "install", udid, app]);
	return commands;
}

/** Expo can open the installed copy. run-mobile targets a different device. */
export function installMessage(target, port) {
	const metro = `pnpm exec expo start --dev-client${port ? ` --port ${port}` : ""}`;
	const next = target.physical
		? "Scan the QR code on the connected device."
		: `Press Shift+i and select ${target.name}. For a separate Simlock lease, use node scripts/run-mobile.mjs up from the repo root with its --device command.`;
	return `devbuild:ios: installed without opening on ${target.name}. In the mobile package directory, run:\n${metro}\n${next}`;
}

/**
 * The simulator named or with that UDID, else the first booted iPhone
 * simulator, else the first available one. iPhones are told
 * apart by device type: pool and agent simulators have other names. Returns
 * `undefined` when `wanted` names no simulator, so the caller can look for an
 * iPhone.
 */
export function pickSimulator(simctlDevices, wanted) {
	const ios = Object.entries(simctlDevices)
		.filter(([runtime]) => runtime.includes("iOS"))
		.flatMap(([, list]) => list)
		.filter((d) => d.isAvailable);
	if (wanted) return ios.find((d) => d.udid === wanted || d.name === wanted);
	const iphones = ios.filter((d) =>
		d.deviceTypeIdentifier?.includes(".SimDeviceType.iPhone"),
	);
	const pick = iphones.find((d) => d.state === "Booted") ?? iphones[0];
	if (!pick)
		throw new Error(
			"no available iPhone simulator; create one in Xcode or pass --device",
		);
	return pick;
}

/**
 * A bare `--device` requires exactly one reachable paired iPhone.
 * An explicit name or UDID can select a paired iPhone or iPad.
 */
export function pickPhysicalDevice(devicectlJson, wanted) {
	const devices = (devicectlJson?.result?.devices ?? [])
		.filter(
			(d) =>
				d.hardwareProperties?.reality === "physical" &&
				d.hardwareProperties?.platform === "iOS" &&
				d.connectionProperties?.pairingState === "paired" &&
				d.connectionProperties?.tunnelState !== "unavailable",
		)
		.filter(
			({ hardwareProperties: hardware }) =>
				wanted ||
				(hardware.deviceType == null
					? hardware.productType?.startsWith("iPhone")
					: hardware.deviceType === "iPhone"),
		)
		.map((d) => ({
			name: d.deviceProperties?.name ?? "",
			udid: d.hardwareProperties.udid,
		}));
	if (wanted) {
		const match = devices.find((d) => d.udid === wanted || d.name === wanted);
		if (!match)
			throw new Error(
				`no available iOS simulator or paired iPhone or iPad named or with UDID "${wanted}"`,
			);
		return match;
	}
	if (devices.length !== 1) {
		const names = devices.map((d) => d.name).join(", ") || "none";
		throw new Error(
			`--device without a name needs exactly one paired iPhone, found ${devices.length} (${names}); pass --device <name|udid>`,
		);
	}
	return devices[0];
}

function run(cmd, args, options = {}) {
	const r = spawnSync(cmd, args, {
		cwd: appRoot,
		stdio: "inherit",
		...options,
	});
	if (r.status !== 0) {
		console.error(
			`devbuild:ios: ${cmd} ${args.join(" ")} failed (${r.status ?? r.signal})`,
		);
		process.exit(r.status || 1);
	}
	return r;
}

function workspaceName() {
	const found = existsSync(iosDir)
		? readdirSync(iosDir).filter((f) => f.endsWith(".xcworkspace"))
		: [];
	return found.length === 1 ? found[0] : "";
}

function listSimulators() {
	const list = spawnSync("xcrun", ["simctl", "list", "devices", "-j"], {
		encoding: "utf8",
	});
	if (list.status !== 0) throw new Error(`simctl list failed: ${list.stderr}`);
	return JSON.parse(list.stdout).devices;
}

function listPhysicalDevices() {
	const dir = mkdtempSync(join(tmpdir(), "devbuild-ios-"));
	try {
		const out = join(dir, "devices.json");
		const r = spawnSync(
			"xcrun",
			["devicectl", "list", "devices", "--json-output", out],
			{ encoding: "utf8" },
		);
		if (r.status !== 0) throw new Error(`devicectl list failed: ${r.stderr}`);
		return JSON.parse(readFileSync(out, "utf8"));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** The app's own Metro port, the one run-mobile.mjs uses. */
function runMobilePort() {
	const pkg = JSON.parse(readFileSync(join(appRoot, "package.json"), "utf8"));
	return String(pkg.runMobile?.port ?? "");
}

/** The simulator or iPhone to build for, from `--device`. */
function resolveTarget(device) {
	if (device === undefined)
		return { ...pickSimulator(listSimulators()), physical: false };
	const sim = device ? pickSimulator(listSimulators(), device) : undefined;
	if (sim) return { ...sim, physical: false };
	return {
		...pickPhysicalDevice(listPhysicalDevices(), device),
		physical: true,
	};
}

function main() {
	const { device, port, configuration, rest, buildOnly } = parseArgs(
		process.argv.slice(2),
		runMobilePort(),
	);
	// pod install (prebuild) crashes on a non-UTF-8 locale (mobile-baseline standard).
	const env = {
		...process.env,
		APP_VARIANT: process.env.APP_VARIANT || "development",
		LANG: "en_US.UTF-8",
		LC_ALL: "en_US.UTF-8",
	};

	run("pnpm", ["exec", "expo", "prebuild", "--platform", "ios"], { env });
	const workspace = workspaceName();
	if (!workspace)
		throw new Error(`no single .xcworkspace in ${iosDir} after prebuild`);
	const scheme = workspace.replace(/\.xcworkspace$/, "");

	const target = resolveTarget(device);
	console.log(
		`devbuild:ios: building ${scheme} (${configuration}) for ${target.name} (${target.udid})`,
	);

	const xcodeArgs = [
		"-workspace",
		workspace,
		"-scheme",
		scheme,
		"-configuration",
		configuration,
		"-destination",
		`id=${target.udid}`,
	];
	// An iPhone needs signing: the team set in Xcode, with profiles made on demand.
	const signing = target.physical
		? ["-allowProvisioningUpdates", "-allowProvisioningDeviceRegistration"]
		: [];
	run(
		"xcodebuild",
		[
			...xcodeArgs,
			...signing,
			"COMPILER_INDEX_STORE_ENABLE=NO",
			"-quiet",
			"build",
		],
		{
			cwd: iosDir,
			// Like expo run:ios: never let the build script start its own Metro.
			env: {
				...env,
				RCT_NO_LAUNCH_PACKAGER: "true",
				...(port ? { RCT_METRO_PORT: port } : {}),
			},
		},
	);

	const settings = spawnSync(
		"xcodebuild",
		[...xcodeArgs, "-showBuildSettings", "-json"],
		{
			cwd: iosDir,
			env,
			encoding: "utf8",
			maxBuffer: 256 * 1024 * 1024,
		},
	);
	if (settings.status !== 0)
		throw new Error(`xcodebuild -showBuildSettings failed: ${settings.stderr}`);
	const app = phoneAppPath(JSON.parse(settings.stdout));
	if (!existsSync(join(app, "Info.plist")))
		throw new Error(`built app not found at ${app}`);
	if (buildOnly) {
		console.log(`devbuild:ios: built ${app}`);
		return;
	}
	console.log(`devbuild:ios: installing ${app}`);

	for (const [cmd, ...args] of installCommands(app, target, configuration, rest))
		run(cmd, args, { env });
	if (rest.includes("--no-bundler")) {
		console.log(installMessage(target, port));
	}
}

// realpath on both sides: run through a symlinked path (macOS /tmp), the script must still run, not exit silently.
const realPath = (file) => {
	try {
		return realpathSync(file);
	} catch {
		return resolve(file);
	}
};
if (process.argv[1] && realPath(process.argv[1]) === realPath(fileURLToPath(import.meta.url))) {
	try {
		main();
	} catch (error) {
		console.error(`devbuild:ios: ${error.message}`);
		process.exit(1);
	}
}
