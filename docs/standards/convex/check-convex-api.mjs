#!/usr/bin/env node
// Generated API check (developer-home toolkit/standards/convex.md).
// Fails when convex/_generated/api.d.ts does not list exactly the modules in
// the functions folder. `convex dev` and `convex codegen` rewrite that file, but
// both need a deployment, so a module added or removed without running one of
// them leaves the committed file behind (APP-788, APP-1118, APP-1345). It needs
// no backend and no download, so it runs in `pnpm check`.
//
// Run from the app root: `node docs/standards/convex/check-convex-api.mjs`.
// The functions folder is `functions` in convex.json, or `convex/`.
//
// It reads the default generated api.d.ts (an `ApiFromModules<{…}>` block);
// `codegen.staticApi` and other output formats are not supported.
//
// The rules below mirror `entryPoints` in convex/dist/esm/bundler/index.js
// (convex 1.51): which files under the functions folder become API modules.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXTENSIONS = [".js", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".jsx"];
const fix = (generated) =>
	`Run \`CONVEX_AGENT_MODE=anonymous pnpm exec convex dev --once\` (or \`pnpm exec convex dev --once\`) and commit ${generated}.`;

/** The module paths (`lib/foo`) Convex generates API entries for. */
export function convexModules(functionsDir) {
	const modules = [];
	const walk = (dir) => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			const rel = path.relative(functionsDir, full).split(path.sep).join("/");
			if (entry.isDirectory()) {
				if (rel === "_generated") continue;
				// A nested component definition is not part of this app's API.
				if (fs.existsSync(path.join(full, "convex.config.ts"))) continue;
				walk(full);
				continue;
			}
			if (!entry.isFile()) continue;
			const base = entry.name;
			if (!EXTENSIONS.some((ext) => base.endsWith(ext))) continue;
			if (base.startsWith(".") || base.startsWith("#")) continue;
			if (base === "schema.ts" || base === "schema.js") continue;
			if ((base.match(/\./g) ?? []).length > 1) continue;
			if (rel.includes(" ")) continue;
			if (
				(base.endsWith(".ts") || base.endsWith(".tsx")) &&
				!/^\s{0,100}(import|export)/m.test(fs.readFileSync(full, "utf8"))
			)
				continue;
			modules.push(rel.slice(0, rel.lastIndexOf(".")));
		}
	};
	walk(functionsDir);
	return modules.sort();
}

/** The module paths listed in a generated api.d.ts. */
export function generatedModules(apiDts) {
	const block = apiDts.match(/ApiFromModules<\{([\s\S]*?)\}>/);
	if (!block) return null;
	return [...block[1].matchAll(/^\s*"?([\w/.-]+)"?\s*:\s*typeof\b/gm)].map((match) => match[1]).sort();
}

/** Problems as readable lines; empty when the generated API is current. */
export function apiDrift(functionsDir) {
	const file = path.join(functionsDir, "_generated", "api.d.ts");
	if (!fs.existsSync(file)) return [`${path.relative(process.cwd(), file) || file} does not exist`];
	const modules = generatedModules(fs.readFileSync(file, "utf8"));
	// An interrupted first deploy leaves an untyped `AnyApi` stub.
	if (!modules) return ["api.d.ts has no ApiFromModules<{…}> block (an untyped stub or another codegen format)"];
	const expected = new Set(convexModules(functionsDir));
	const listed = new Set(modules);
	return [
		...[...expected].filter((m) => !listed.has(m)).map((m) => `missing from api.d.ts: ${m}`),
		...[...listed].filter((m) => !expected.has(m)).map((m) => `in api.d.ts but not in the functions folder: ${m}`),
	];
}

/** The functions folder of the app at `root`, from convex.json. */
export function functionsDir(root) {
	const config = path.join(root, "convex.json");
	const functions = fs.existsSync(config) ? JSON.parse(fs.readFileSync(config, "utf8")).functions : undefined;
	return path.resolve(root, functions ?? "convex");
}

/** The failure message, or null when the generated API is current. */
export function check(root) {
	const dir = functionsDir(root);
	const problems = apiDrift(dir);
	if (problems.length === 0) return null;
	const generated = path.relative(root, path.join(dir, "_generated")).split(path.sep).join("/");
	return `${generated}/api.d.ts is out of date:\n${problems.map((p) => `  ${p}`).join("\n")}\n${fix(generated)}`;
}

const invoked = process.argv[1] && fs.existsSync(process.argv[1]) ? fs.realpathSync(process.argv[1]) : null;
if (invoked && invoked === fs.realpathSync(fileURLToPath(import.meta.url))) {
	const message = check(process.cwd());
	if (message) {
		console.error(message);
		process.exit(1);
	}
}
