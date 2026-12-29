#!/usr/bin/env node
// Run and drive an app's Expo dev client on an iOS simulator, the same way in
// every AppElent app. Synced from AppElent/developer-home; see
// docs/standards/mobile-run.md. Do not edit in an app.
//
//   node scripts/run-mobile.mjs up --device <agent-device command> [--lang en|nl] [--clear] [--env KEY=VALUE]
//   node scripts/run-mobile.mjs signin [--email E --password P]
//   node scripts/run-mobile.mjs ad <agent-device args>
//   node scripts/run-mobile.mjs ss [file] [screenshot flags] | reload | logs [n] | backend | state | down
//
// Config: `runMobile` in apps/mobile/package.json, for example
//   "runMobile": { "bundleId": "com.appelent.foundry.dev", "port": 8090 }
//
// The simulator is leased from Simlock by T3's `device_open`, which returns an
// agent-device command bound to that device. `up --device <command>` (or
// RUN_MOBILE_DEVICE) hands it to this script, and every install, launch, tap and
// screenshot goes through it, so Eric can watch in T3's Device panel. Simlock's
// simulators live in their own device set: never use `xcrun simctl` on them.
// `down` stops Metro; the thread then returns the device with
// `device_close` (shutdown: true).
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	lstatSync,
	mkdirSync,
	openSync,
	readdirSync,
	readFileSync,
	readlinkSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// Pure helpers (tested in developer-home tests/run-mobile.test.mjs)

/** The sign-in button's label in every app language `up --lang` offers. */
export const SIGN_IN_LABELS = ["Sign in", "Inloggen"];

/**
 * An agent-device selector for the sign-in submit button in any app language:
 * the `sign-in-submit` testID where the app sets it, else an element whose
 * label is one of SIGN_IN_LABELS (`||` is agent-device's fallback chain).
 */
export function signInSelector(labels = SIGN_IN_LABELS) {
	return ['id="sign-in-submit"', ...labels.map((label) => `label=${JSON.stringify(label)}`)].join(" || ");
}

/**
 * testIDs of a dev-only "sign in as the test user" shortcut. Gather shows it on
 * its welcome screen (`welcome-dev-sign-in`) instead of pre-filling the form.
 */
export const DEV_SIGN_IN_IDS = ["dev-sign-in", "welcome-dev-sign-in"];

/** An agent-device selector for the dev sign-in shortcut, whichever testID the app uses. */
export function devSignInSelector(ids = DEV_SIGN_IN_IDS) {
	return ids.map((id) => `id=${JSON.stringify(id)}`).join(" || ");
}

/** Stable 8-character id for a checkout path. */
export function checkoutId(dir) {
	return createHash("sha1").update(dir).digest("hex").slice(0, 8);
}

/** Minimal dotenv parser: KEY=VALUE lines, optional quotes, `#` comments. */
export function parseEnv(text) {
	const out = {};
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (!line || line.startsWith("#")) continue;
		const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
		if (!match) continue;
		let value = match[2].trim();
		if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
		else value = value.replace(/\s+#.*$/, "");
		out[match[1]] = value;
	}
	return out;
}

const INLINED_URL = /"EXPO_PUBLIC_CONVEX_URL":\s*(?:\{[^}]*?value:\s*)?"(https?:\/\/[^"\s]+)"/g;

function origin(url) {
	try {
		return new URL(url).origin;
	} catch {
		return null;
	}
}

/** Origins the bundle inlines for `EXPO_PUBLIC_CONVEX_URL`, and nothing else (bundles inline test passwords). */
export function bundleConvexOrigins(bundle) {
	return [...new Set([...bundle.matchAll(INLINED_URL)].map((m) => origin(m[1])).filter(Boolean))].sort();
}

/** `expected` maps a source label to a configured Convex URL. Every source and the bundle must name one deployment. */
export function compareBackends({ expected, bundle }) {
	const configured = Object.entries(expected)
		.filter(([, url]) => url)
		.map(([source, url]) => ({ source, origin: origin(url) }));
	const inlined = bundleConvexOrigins(bundle);
	const problems = [];
	for (const { source, origin: value } of configured) if (!value) problems.push(`${source} is not a valid URL`);
	const target = configured.find(({ origin: value }) => value)?.origin;
	if (!target) problems.push("no EXPO_PUBLIC_CONVEX_URL configured");
	for (const { source, origin: value } of configured)
		if (value && target && value !== target) problems.push(`${source} names ${value}, expected ${target}`);
	if (inlined.length === 0) problems.push("bundle does not inline EXPO_PUBLIC_CONVEX_URL");
	for (const value of inlined) if (target && value !== target) problems.push(`bundle uses ${value}, expected ${target}`);
	return { ok: problems.length === 0, target, bundle: inlined, problems };
}

/** Validated `runMobile` config from apps/mobile/package.json. */
export function readConfig(pkg) {
	const config = pkg.runMobile;
	if (!config || typeof config.bundleId !== "string" || !Number.isInteger(config.port))
		throw new Error('apps/mobile/package.json needs "runMobile": { "bundleId": "<id>.dev", "port": <number> }');
	return { bundleId: config.bundleId, port: config.port };
}

/**
 * The agent-device command to drive: `--device` on `up`, else RUN_MOBILE_DEVICE, else the one an
 * earlier `up` saved. Returns { command } or { error }.
 */
export function resolveDevice({ flag = "", env = "", saved = "" }, exists = existsSync) {
	const command = flag || env || saved;
	if (!command)
		return { error: "no device: open a Simlock simulator with T3's device_open, then run up --device <its agent-device command>" };
	if (!exists(command))
		return { error: `device command ${command} is gone (the device was closed or T3 restarted); call device_open again, then up --device <new command>` };
	return { command };
}

/** True when agent-device's `apps` output lists the bundle id. */
export function hasApp(appsOutput, bundleId) {
	return appsOutput.split("\n").some((line) => line.includes(`(${bundleId})`) || line.trim() === bundleId);
}

/** The dev client's launch URL: Metro on the port, without the dev menu's onboarding sheet, floating gear or auto launch. */
export function devClientUrl(bundleId, port) {
	return `${bundleId}://expo-development-client/?url=${encodeURIComponent(`http://127.0.0.1:${port}`)}&disableOnboarding=1&disableFab=1&disableAutoLaunch=1`;
}

/** Launch arguments that run the app in one language, whatever the simulator's own (it copies the Mac's, Dutch). */
export function languageArgs(lang) {
	const locale = { en: "en_US", nl: "nl_NL" }[lang];
	if (!locale) return null;
	return ["-AppleLanguages", `(${lang})`, "-AppleLocale", locale].flatMap((arg) => ["--launch-args", arg]);
}

/** Repo name in a remote URL (https, ssh or a local path), or "" without one. */
export function repoFromRemote(url) {
	return url.trim().replace(/(?:\/|\.git)+$/, "").split(/[/:]/).at(-1);
}

// ---------------------------------------------------------------------------
// Side effects

const log = (msg) => process.stderr.write(`[run-mobile] ${msg}\n`);
let leased = false;
function die(msg) {
	log(`ERROR: ${msg}`);
	if (leased) log("the simulator stays leased; run: node scripts/run-mobile.mjs down, then device_close (shutdown: true)");
	process.exit(1);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Run a command and wait for it. With `opts.timeout` (ms) a command that does not return is killed
 * (SIGKILL unless `killSignal` says otherwise) and the result has `timedOut: true`. A command that
 * could not start gives its error in `out`.
 */
export function run(cmd, args, opts = {}) {
	const r = spawnSync(cmd, args, { encoding: "utf8", ...(opts.timeout ? { killSignal: "SIGKILL" } : {}), ...opts });
	const timedOut = r.error?.code === "ETIMEDOUT";
	const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
	return { ok: r.status === 0, timedOut, out: out || (r.error && !timedOut ? r.error.message : ""), stdout: r.stdout ?? "" };
}

/**
 * The repo's possible folder names under ~/Developer and ~/Developer/.builds,
 * from any checkout, best first. A worktree's own folder (`t3-<id>`) does not
 * name the repo, so: the origin remote, then the main worktree's folder (a
 * renamed fork or mirror as origin names another folder). Outside git, the
 * checkout folder.
 */
export function repoFolders(checkout) {
	const git = (...args) => {
		const r = run("git", ["-C", checkout, ...args]);
		return r.ok ? r.stdout.trim() : "";
	};
	const gitDir = git("rev-parse", "--path-format=absolute", "--git-common-dir");
	const main = basename(basename(gitDir) === ".git" ? dirname(gitDir) : checkout);
	return [...new Set([repoFromRemote(git("remote", "get-url", "origin")), main].filter(Boolean))];
}

/** The repo's folder name, from any checkout: the first of `repoFolders`. */
export const repoFolder = (checkout) => repoFolders(checkout)[0];

const lstat = (path) => lstatSync(path, { throwIfNoEntry: false });

/** Who besides `uid` controls the file or directory itself, or "". Reads mode bits only, not ACLs. */
export function othersControl(stat, uid) {
	if (stat.uid !== uid) return "belongs to another account";
	return stat.mode & 0o022 ? "is writable by other accounts" : "";
}

/**
 * Why another account could replace what is at the existing absolute `path`, through any directory or link
 * on the way to it, or "". Follows links one component at a time, as the kernel does: `..` after a link
 * starts from the link's target. Root is trusted, and so is a sticky directory such as /tmp: there only an
 * entry's owner can replace it.
 */
function replaceable(path, uid) {
	const parts = (p) => p.split("/").filter((part) => part && part !== ".");
	const rest = parts(path);
	let at = "/"; // always free of links
	let links = 0;
	for (let next = at; ; ) {
		const stat = lstatSync(next);
		if (stat.uid !== uid && stat.uid !== 0) return `${next} belongs to another account`;
		if (stat.isSymbolicLink()) {
			if (++links > 32) throw new Error(`too many symbolic links at ${next}`);
			const target = readlinkSync(next);
			if (target.startsWith("/")) at = "/";
			rest.unshift(...parts(target));
		} else {
			if (stat.mode & 0o022 && !(stat.mode & 0o1000)) return `${next} is writable by other accounts`;
			at = next;
		}
		if (!rest.length) return "";
		next = join(at, rest.shift());
	}
}

/**
 * Why the state directory is not safe to use, or "". State names a command this script runs and
 * processes it stops, so only this account may write it (APP-1739). A directory that does not exist
 * yet is judged by its nearest existing parent.
 */
export function stateProblem(path, uid = process.getuid()) {
	const dir = resolve(path);
	const hint = "remove it if it only holds run-mobile state, or set RUN_MOBILE_STATE to a directory only you can write to";
	try {
		const stat = lstat(dir);
		if (stat) {
			const problem = stat.isSymbolicLink() ? "is a symbolic link" : stat.isDirectory() ? othersControl(stat, uid) : "is not a directory";
			if (problem) return `state directory ${dir} ${problem}; ${hint}`;
		}
		let parent = dirname(dir);
		while (!lstat(parent)) parent = dirname(parent);
		const above = replaceable(parent, uid);
		if (above) return `state directory ${dir} can be replaced: ${above}; set RUN_MOBILE_STATE to a directory only you can write to`;
		const deviceFile = join(dir, "device");
		const device = stat && lstat(deviceFile);
		if (!device) return "";
		const problem = device.isSymbolicLink() ? "is a symbolic link" : device.isFile() ? othersControl(device, uid) : "is not a file";
		return problem && `saved device file ${deviceFile} ${problem}; delete it, then run up --device <agent-device command>`;
	} catch (error) {
		return `cannot check state directory ${dir} (${error.message}); set RUN_MOBILE_STATE to a directory only you can write to`;
	}
}

/** Create the state directory for this account only, or stop when it is not private. Never repairs permissions. */
function openState(dir) {
	const unsafe = stateProblem(dir);
	if (unsafe) die(unsafe);
	try {
		mkdirSync(dir, { recursive: true, mode: 0o700 });
	} catch (error) {
		die(`cannot create state directory ${dir} (${error.message}); set RUN_MOBILE_STATE to a directory only you can write to`);
	}
	// Again: in a shared parent such as /tmp another account may have created it in between.
	const raced = stateProblem(dir);
	if (raced) die(raced);
	return dir;
}

function context() {
	const repo = resolve(fileURLToPath(import.meta.url), "../..");
	const mobile = join(repo, "apps/mobile");
	const pkgPath = join(mobile, "package.json");
	if (!existsSync(pkgPath)) die(`no apps/mobile/package.json under ${repo}`);
	const config = readConfig(JSON.parse(readFileSync(pkgPath, "utf8")));
	const id = checkoutId(mobile);
	const state = openState(resolve(process.env.RUN_MOBILE_STATE || join(tmpdir(), `run-mobile-${id}`)));
	// `up` moves to the next free port when another process holds the app's port; later commands reuse it.
	const portFile = join(state, "port");
	const saved = existsSync(portFile) ? Number(readFileSync(portFile, "utf8")) : 0;
	const port = Number(process.env.RUN_MOBILE_PORT || saved || config.port);
	const deviceFile = join(state, "device");
	return {
		repo,
		mobile,
		id,
		port,
		basePort: config.port,
		portFile,
		deviceFile,
		state,
		bundleId: config.bundleId,
		pinned: Boolean(process.env.RUN_MOBILE_PORT),
	};
}

/** The device command `up` saved; `flag` (from `up --device`) wins over RUN_MOBILE_DEVICE and the saved one. */
function useDevice(ctx, flag = "") {
	const saved = existsSync(ctx.deviceFile) ? readFileSync(ctx.deviceFile, "utf8").trim() : "";
	const picked = resolveDevice({ flag, env: process.env.RUN_MOBILE_DEVICE ?? "", saved });
	if (picked.error) die(picked.error);
	ctx.device = picked.command;
	leased = true;
	return picked.command;
}

/**
 * Run agent-device through the device command T3 bound to the leased simulator. It runs from the
 * caller's folder: T3 accepts `install` for a lease only from the folder of the thread that opened it.
 */
function ad(ctx, args, { quiet = false, timeoutMs = 0 } = {}) {
	if (!ctx.device) useDevice(ctx);
	const r = run(ctx.device, args, { cwd: process.cwd(), ...(timeoutMs ? { timeout: timeoutMs } : {}) });
	if (!quiet && r.out.trim()) process.stdout.write(r.out.endsWith("\n") ? r.out : `${r.out}\n`);
	return { ok: r.ok, timedOut: r.timedOut, out: r.out };
}

/** How long `ss` waits for the screenshot before it stops the device command (APP-1470). */
export const SCREENSHOT_TIMEOUT_MS = 30_000;

/** The `ss` time limit in ms: RUN_MOBILE_SS_TIMEOUT in seconds when it is a positive number, else 30 s. */
export function screenshotTimeoutMs(env = "") {
	const seconds = Number(env);
	return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : SCREENSHOT_TIMEOUT_MS;
}

/** The agent-device arguments for `ss [file] [flags]`: device pixels (3x) unless --pixel-density is given. */
export function screenshotArgs(out, flags = []) {
	return ["screenshot", out, ...(flags.includes("--pixel-density") ? [] : ["--pixel-density", "3"]), ...flags];
}

/** Why `ss` failed, for its error line: a time-out says how long it waited and what to do next. */
export function screenshotFailure(r, timeoutMs) {
	if (!r.timedOut) return `screenshot failed: ${r.out.trim()}`;
	const seconds = Math.round(timeoutMs / 100) / 10;
	return (
		`screenshot timed out after ${seconds}s; the device command did not return. ` +
		"Check the simulator in T3's Device panel; if it is stuck, call device_open again and run up --device <new command>. " +
		"RUN_MOBILE_SS_TIMEOUT=<seconds> changes the limit"
	);
}

function plistBundleId(app) {
	const r = run("plutil", ["-extract", "CFBundleIdentifier", "raw", join(app, "Info.plist")]);
	return r.ok ? r.stdout.trim() : "";
}

/**
 * The dev client to install: RUN_MOBILE_APP, else the newest build with this
 * bundle id in DerivedData or the repo's .builds folder, or "". The first of
 * `repoFolders` whose .builds folder has a matching build is the one used.
 */
export function findDevClient(checkout, bundleId, { home = homedir(), bundleIdOf = plistBundleId } = {}) {
	if (process.env.RUN_MOBILE_APP) return process.env.RUN_MOBILE_APP;
	const scan = (dir, depth) => {
		if (depth < 0 || !existsSync(dir)) return [];
		return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
			if (!entry.isDirectory()) return [];
			const path = join(dir, entry.name);
			if (!entry.name.endsWith(".app")) return scan(path, depth - 1);
			return bundleIdOf(path) === bundleId ? [path] : [];
		});
	};
	const derived = join(home, "Library/Developer/Xcode/DerivedData");
	const matching = existsSync(derived)
		? readdirSync(derived).flatMap((d) => scan(join(derived, d, "Build/Products/Debug-iphonesimulator"), 0))
		: [];
	for (const folder of repoFolders(checkout)) {
		const builds = scan(join(home, "Developer/.builds", folder), 4);
		matching.push(...builds);
		if (builds.length) break;
	}
	matching.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
	return matching[0] ?? "";
}

/** Every process listening on the port, with its folder (`?` when lsof cannot read it) and process group. */
function listenersOn(port) {
	const pids = run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]).stdout.split("\n").map((s) => s.trim());
	return [...new Set(pids.filter(Boolean))].map((pid) => {
		const line = run("lsof", ["-a", "-p", pid, "-d", "cwd", "-Fn"]).stdout.split("\n").find((l) => l.startsWith("n"));
		return { pid, pgid: run("ps", ["-o", "pgid=", "-p", pid]).stdout.trim(), cwd: line ? line.slice(1) : "?" };
	});
}

/** Pids of the Metro an earlier `up` of this checkout started: its process group (metro.pid) and listener. */
function ownMetroPids(state) {
	return ["metro.pid", "metro.listener"]
		.map((name) => join(state, name))
		.filter((path) => existsSync(path))
		.map((path) => readFileSync(path, "utf8").trim())
		.filter(Boolean);
}

/** True when nothing holds the port: lsof misses some listeners, so try to bind it as Metro would. */
function bindable(port, host) {
	return new Promise((done) => {
		const server = createServer();
		server.once("error", () => done(false));
		server.listen({ port, host, exclusive: true }, () => server.close(() => done(true)));
	});
}

/** True when the listener on the port answers as a running Metro within the timeout. */
export async function isMetro(port, { timeoutMs = 3000 } = {}) {
	try {
		const r = await fetch(`http://127.0.0.1:${port}/status`, { signal: AbortSignal.timeout(timeoutMs) });
		return r.ok && (await r.text()).trim() === "packager-status:running";
	} catch {
		return false;
	}
}

const isFree = async (port) => (await bindable(port, "127.0.0.1")) && (await bindable(port));

/**
 * What holds a port:
 * - "ours": this checkout's Metro; every listener runs from `mobile` in one process group and answers as Metro.
 * - "free": nothing listens and the port can be bound.
 * - "own-slow": the Metro an earlier `up` started (a listener's pid or group is in `ownPids`) still does not
 *   answer after `waitMs`. Never start a second Metro beside it (APP-743).
 * - "own-other": only this checkout's processes listen, but they are not its Metro (a web server, say).
 * - "taken": another checkout's Metro or any other process, also one whose folder lsof cannot read.
 * Every listener counts, so separate IPv4 and IPv6 listeners cannot hide each other (APP-744).
 */
export async function portStatus(
	mobile,
	port,
	{ listenersOf = listenersOn, answersAsMetro = isMetro, free = isFree, ownPids = [], waitMs = 30000, pause = sleep, onWait = () => {} } = {},
) {
	const listeners = listenersOf(port);
	if (listeners.length === 0) return (await free(port)) ? "free" : "taken";
	if (listeners.some((l) => l.cwd !== mobile)) return "taken";
	if (new Set(listeners.map((l) => l.pgid || l.pid)).size > 1) return "own-other";
	if (await answersAsMetro(port)) return "ours";
	if (!listeners.some((l) => ownPids.includes(l.pid) || (l.pgid && ownPids.includes(l.pgid)))) return "own-other";
	onWait(port);
	const deadline = Date.now() + waitMs;
	while (Date.now() < deadline) {
		await pause(1000);
		if (await answersAsMetro(port, { timeoutMs: 5000 })) return "ours";
	}
	return "own-slow";
}

/** Why `up` cannot use a port, for its messages. */
export function heldBy(status, port) {
	if (status === "own-other") return `port ${port} is held by a process from this checkout's apps/mobile that is not its Metro`;
	if (status === "own-slow") return `this checkout's Metro on :${port} does not answer; wait and rerun up, or run down, then up`;
	return `port ${port} is in use by another process`;
}

/**
 * The port `up` uses. A pinned port is never moved. Otherwise `saved` (an earlier `up`'s port) when this
 * checkout's Metro still runs there, else the first port from `start` (up to +range) that is ours or free.
 * A slow own Metro is an error, never a reason to move on. Returns { port, status, held? } (held: why `start`
 * was skipped) or { error }.
 */
export async function pickPort(start, statusOf, { pinned = false, saved = 0, range = 20 } = {}) {
	const usable = (status) => status === "ours" || status === "free";
	if (pinned) {
		const status = await statusOf(start);
		if (status === "own-slow") return { error: heldBy(status, start) };
		if (!usable(status)) return { error: `${heldBy(status, start)}; unset RUN_MOBILE_PORT or pick another` };
		return { port: start, status };
	}
	if (saved && saved !== start) {
		const status = await statusOf(saved);
		if (status === "ours") return { port: saved, status };
		if (status === "own-slow") return { error: heldBy(status, saved) };
	}
	let held;
	for (let port = start; port <= start + range; port++) {
		const status = await statusOf(port);
		if (status === "own-slow") return { error: heldBy(status, port) };
		if (usable(status)) return held ? { port, status, held } : { port, status };
		held ??= status;
	}
	return { error: `ports ${start}-${start + range} are all in use; set RUN_MOBILE_PORT` };
}

async function ensureMetro(ctx, { clear, env }) {
	// The port an earlier `up` saved may have been taken since (APP-550): check it, never trust it.
	const start = ctx.pinned ? ctx.port : ctx.basePort;
	const ownPids = ownMetroPids(ctx.state);
	const onWait = (p) => log(`this checkout's Metro on :${p} is slow to answer; waiting up to 30s`);
	const picked = await pickPort(start, (p) => portStatus(ctx.mobile, p, { ownPids, onWait }), { pinned: ctx.pinned, saved: ctx.port });
	if (picked.error) die(picked.error);
	if (picked.held) log(`${heldBy(picked.held, start)}; using ${picked.port}`);
	ctx.port = picked.port;
	writeFileSync(ctx.portFile, String(ctx.port), { mode: 0o600 });
	if (picked.status === "ours") {
		if (clear || Object.keys(env).length) die("Metro is already running; run down, then up with these flags");
		log(`reusing Metro on :${ctx.port}`);
		return;
	}
	log(`starting Metro on :${ctx.port} (log: ${join(ctx.state, "metro.log")})`);
	const out = openSync(join(ctx.state, "metro.log"), "w", 0o600);
	const args = ["exec", "expo", "start", "--dev-client", "--port", String(ctx.port), ...(clear ? ["--clear"] : [])];
	const child = spawn("pnpm", args, { cwd: ctx.mobile, detached: true, stdio: ["ignore", out, out], env: { ...process.env, ...env } });
	child.unref();
	writeFileSync(join(ctx.state, "metro.pid"), String(child.pid), { mode: 0o600 });
	for (let i = 0; i < 90; i++) {
		if (await isMetro(ctx.port)) {
			const listener = run("lsof", ["-nP", `-iTCP:${ctx.port}`, "-sTCP:LISTEN", "-t"]).stdout.split("\n")[0].trim();
			writeFileSync(join(ctx.state, "metro.listener"), listener, { mode: 0o600 });
			return;
		}
		await sleep(1000);
	}
	die(`Metro did not come up; see ${join(ctx.state, "metro.log")}`);
}

function envFiles(ctx) {
	const read = (p) => (existsSync(p) ? parseEnv(readFileSync(p, "utf8")).EXPO_PUBLIC_CONVEX_URL : undefined);
	return {
		"apps/mobile/.env.local": read(join(ctx.mobile, ".env.local")),
		"apps/mobile/.env": read(join(ctx.mobile, ".env")),
	};
}

async function cmdBackend(ctx) {
	let bundle;
	try {
		const r = await fetch(`http://127.0.0.1:${ctx.port}/.expo/.virtual-metro-entry.bundle?platform=ios&dev=true&lazy=false&minify=false`);
		if (!r.ok) throw new Error(`Metro returned ${r.status}`);
		bundle = await r.text();
	} catch (error) {
		log(`no bundle from Metro on :${ctx.port} (${error.message})`);
		return false;
	}
	const result = compareBackends({ expected: envFiles(ctx), bundle });
	log(`backend: ${result.target ?? "?"}; bundle: ${result.bundle.join(", ") || "none"}`);
	for (const p of result.problems) log(`  ${p}`);
	return result.ok;
}

async function cmdUp(ctx, args) {
	let lang = "en";
	let clear = false;
	let device = "";
	const env = {};
	for (let i = 0; i < args.length; i++) {
		if (args[i] === "--lang") lang = args[++i];
		else if (args[i] === "--clear") clear = true;
		else if (args[i] === "--device") device = args[++i] ?? "";
		else if (args[i] === "--env") {
			const [k, ...v] = (args[++i] ?? "").split("=");
			if (!k) die("--env needs KEY=VALUE");
			env[k] = v.join("=");
		} else die(`up: unknown flag ${args[i]}`);
	}
	const launchArgs = languageArgs(lang);
	if (!launchArgs) die("--lang must be en or nl");
	writeFileSync(ctx.deviceFile, useDevice(ctx, device), { mode: 0o600 });
	// A Simlock lease starts with no apps installed.
	if (!hasApp(ad(ctx, ["apps"], { quiet: true }).out, ctx.bundleId)) {
		const app = findDevClient(ctx.repo, ctx.bundleId);
		if (!app) die(`no dev client build for ${ctx.bundleId}; build one with the mobile package's devbuild:ios script or set RUN_MOBILE_APP`);
		log(`installing ${app}`);
		const r = ad(ctx, ["install", ctx.bundleId, app], { quiet: true });
		if (!r.ok) die(`install failed: ${r.out.trim()}`);
	}
	await ensureMetro(ctx, { clear, env });
	const metroLog = join(ctx.state, "metro.log");
	const bundled = () => (existsSync(metroLog) ? (readFileSync(metroLog, "utf8").match(/iOS Bundled/g) ?? []).length : 0);
	const before = bundled();
	const open = ad(
		ctx,
		["open", ctx.bundleId, "--relaunch", "--metro-port", String(ctx.port), "--launch-url", devClientUrl(ctx.bundleId, ctx.port), ...launchArgs],
		{ quiet: true },
	);
	if (!open.ok) die(`agent-device open failed: ${open.out.trim()}`);
	log("waiting for the iOS bundle (max 180s)");
	let ok = false;
	for (let i = 0; i < 90; i++) {
		if (bundled() > before) {
			ok = true;
			break;
		}
		if (existsSync(metroLog) && /Bundling failed|PluginError|Unable to resolve/.test(readFileSync(metroLog, "utf8")))
			die(`Metro error; see ${metroLog} (stale Metro? down, then up --clear)`);
		await sleep(2000);
	}
	if (!ok) die(`no new iOS bundle after 180s; see ${metroLog}`);
	if (!(await cmdBackend(ctx))) die("the app is not on the configured backend; make no writes");
	await sleep(3000);
	log(`up: device=${ctx.device} port=${ctx.port} lang=${lang}`);
}

function cmdSignin(ctx, args) {
	let email = "";
	let password = "";
	for (let i = 0; i < args.length; i++) {
		if (args[i] === "--email") email = args[++i] ?? "";
		else if (args[i] === "--password") password = args[++i] ?? "";
		else die(`signin: unknown option ${args[i]}`);
	}
	if (Boolean(email) !== Boolean(password)) die("signin: --email and --password go together");
	const submit = signInSelector();
	const shortcut = devSignInSelector();
	if (!ad(ctx, ["wait", `${shortcut} || ${submit}`, "20000"], { quiet: true }).ok) die("sign-in screen not visible (already signed in?)");
	const hasField = () => /\[text-field\]/.test(ad(ctx, ["snapshot", "-i"], { quiet: true }).out);
	if (!email && ad(ctx, ["is", "visible", shortcut], { quiet: true }).ok) {
		// Gather: the welcome screen's dev shortcut signs the test user in; its form is not pre-filled.
		ad(ctx, ["press", shortcut], { quiet: true });
	} else {
		if (!hasField()) {
			// A welcome screen's "Sign in" opens the form; then wait for the form's own submit button.
			ad(ctx, ["press", submit], { quiet: true });
			if (!ad(ctx, ["wait", 'id="sign-in-submit"', "20000"], { quiet: true }).ok || !hasField()) die("sign-in form did not open");
			if (!email) die("the sign-in form is not pre-filled and the app shows no dev sign-in shortcut; pass --email and --password");
		}
		if (email) {
			const ref = (kind) => new RegExp(`\\[${kind}\\][^\\n]*?(@e\\d+)|(@e\\d+)[^\\n]*\\[${kind}\\]`).exec(ad(ctx, ["snapshot", "-i"], { quiet: true }).out);
			const field = ref("text-field");
			if (!field || !ad(ctx, ["fill", field[1] ?? field[2], email], { quiet: true }).ok) die("could not fill email");
			const secure = ref("securetextfield");
			if (!secure || !ad(ctx, ["fill", secure[1] ?? secure[2], password], { quiet: true }).ok) die("could not fill password");
			if (!ad(ctx, ["snapshot", "-i"], { quiet: true }).out.includes(`"${email}"`)) die(`email field does not show ${email}; not signing in`);
		}
		ad(ctx, ["press", submit], { quiet: true });
	}
	if (!ad(ctx, ["wait", "role=tab-bar", "30000"], { quiet: true }).ok) die("tab bar not visible after sign-in");
	log("signed in");
}

/** Stop this checkout's Metro and forget the device. The thread returns the device itself with device_close. */
function cmdDown(ctx) {
	const pidFile = join(ctx.state, "metro.pid");
	if (existsSync(pidFile)) {
		const pid = Number(readFileSync(pidFile, "utf8"));
		try {
			process.kill(-pid);
		} catch {}
		rmSync(pidFile, { force: true });
	}
	const listenerFile = join(ctx.state, "metro.listener");
	if (existsSync(listenerFile)) {
		const pid = readFileSync(listenerFile, "utf8").trim();
		const owners = run("lsof", ["-nP", `-iTCP:${ctx.port}`, "-sTCP:LISTEN", "-t"]).stdout.split("\n").map((s) => s.trim());
		if (pid && owners.includes(pid))
			try {
				process.kill(Number(pid));
			} catch {}
		rmSync(listenerFile, { force: true });
	}
	const hadDevice = existsSync(ctx.deviceFile);
	rmSync(ctx.deviceFile, { force: true });
	rmSync(ctx.portFile, { force: true });
	log(hadDevice ? "down; now return the simulator with device_close (shutdown: true)" : "down");
}

async function main(argv) {
	const [cmd, ...args] = argv;
	const ctx = context();
	switch (cmd) {
		case "up":
			return cmdUp(ctx, args);
		case "signin":
			return cmdSignin(ctx, args);
		case "ad":
			process.exitCode = ad(ctx, args).ok ? 0 : 1;
			return;
		case "ss": {
			// Device pixels by default (agent-device saves 1x points on iOS); pass --pixel-density to change it.
			const [file, ...flags] = args[0]?.startsWith("--") ? [undefined, ...args] : args;
			const out = file ?? join(ctx.state, `screen-${Date.now()}.png`);
			const timeoutMs = screenshotTimeoutMs(process.env.RUN_MOBILE_SS_TIMEOUT);
			const r = ad(ctx, screenshotArgs(out, flags), { quiet: true, timeoutMs });
			if (!r.ok) die(screenshotFailure(r, timeoutMs));
			console.log(out);
			return;
		}
		case "reload": {
			const r = await fetch(`http://127.0.0.1:${ctx.port}/reload`, { method: "POST" }).catch(() => null);
			if (!r?.ok) die(`Metro not reachable on :${ctx.port}`);
			log("reload sent");
			return;
		}
		case "logs": {
			const p = join(ctx.state, "metro.log");
			if (existsSync(p)) console.log(readFileSync(p, "utf8").split("\n").slice(-Number(args[0] ?? 40)).join("\n"));
			return;
		}
		case "backend":
			process.exitCode = (await cmdBackend(ctx)) ? 0 : 1;
			return;
		case "state":
			console.log(ctx.state);
			return;
		case "down":
			return cmdDown(ctx);
		default:
			console.log(
				"commands: up --device <agent-device command> [--lang en|nl] [--clear] [--env KEY=VALUE] | signin [--email E --password P] | ad <args> | ss [file] [flags] | reload | logs [n] | backend | state | down",
			);
			process.exitCode = 2;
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
if (process.argv[1] && realPath(process.argv[1]) === realPath(fileURLToPath(import.meta.url))) await main(process.argv.slice(2));
