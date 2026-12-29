import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual as equal } from "node:util";

const script = fileURLToPath(import.meta.url);
export const names = [
	"schema_additive",
	"no_api_removal",
	"no_required_env_added",
	"no_native_change",
	"migration_present",
];
export const protectedFiles = [
	"scripts/breaking.mjs",
	".github/workflows/breaking.yml",
	"apps/mobile/scripts/fingerprint.mjs",
];
const result = (status, evidence) => ({ status, evidence });
const pass = (evidence) => result("pass", evidence);
const fail = (evidence) => result("fail", evidence);
const unknown = (evidence) => result("unknown", evidence);
export const unavailable = (reason) =>
	Object.fromEntries(names.map((name) => [name, unknown(reason)]));

function present(path) {
	return !!statSync(path, { throwIfNoEntry: false });
}
function content(path) {
	return present(path) ? readFileSync(path, "utf8") : null;
}
function requireShape(ok) {
	if (!ok) throw Error("Unsupported contract");
}
function keyed(items, key) {
	const entries = items.map((item) => [item[key], item]);
	requireShape(entries.every(([id]) => typeof id === "string" && id));
	const map = new Map(entries);
	requireShape(map.size === entries.length);
	return map;
}

function* modules(dir, prefix = "") {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (
				entry.name !== "_generated" &&
				!present(join(path, "convex.config.ts"))
			)
				yield* modules(path, prefix + entry.name + "/");
		} else if (
			/^[^.# ][^. ]*\.[cm]?[jt]sx?$/.test(entry.name) &&
			!/^schema\./.test(entry.name)
		) {
			yield [prefix + entry.name.split(".")[0], path];
		}
	}
}

// Load each checkout in its own process. Node strips types but relative imports
// in Convex and shared packages often omit the TypeScript extension.
async function snapshot(part, root) {
	const ts = () => createRequire(join(root, "package.json"))("typescript");
	const config = join(root, "tsconfig.json");
	const paths =
		present(config) && (part === "api" || part === "mcp")
			? (ts().readConfigFile(config, ts().sys.readFile).config?.compilerOptions
					?.paths ?? {})
			: {};
	(await import("node:module")).registerHooks({
		load(url, context, next) {
			if (!url.startsWith("file:") || !url.endsWith(".ts"))
				return next(url, context);
			const compiler = ts();
			const { outputText, diagnostics } = compiler.transpileModule(
				readFileSync(new URL(url), "utf8"),
				{
					compilerOptions: {
						module: compiler.ModuleKind.ESNext,
						target: compiler.ScriptTarget.ESNext,
					},
					reportDiagnostics: true,
				},
			);
			requireShape(!diagnostics.length);
			return { format: "module", source: outputText, shortCircuit: true };
		},
		resolve(id, context, next) {
			if (context.parentURL?.endsWith(".ts")) {
				for (const [pattern, targets] of Object.entries(paths)) {
					if (!pattern.endsWith("/*") || !id.startsWith(pattern.slice(0, -1)))
						continue;
					requireShape(targets.length === 1 && targets[0].endsWith("/*"));
					id = pathToFileURL(
						join(root, targets[0].slice(0, -1), id.slice(pattern.length - 1)),
					).href;
					break;
				}
				if (!id.startsWith(".") && !id.startsWith("file:"))
					return next(id, context);
				for (const suffix of [".ts", ".js", "/index.ts", "/index.js"]) {
					const url = new URL(id + suffix, context.parentURL);
					if (present(url)) return next(url.href, context);
				}
			}
			return next(id, context);
		},
	});
	const load = (path) => import(pathToFileURL(path));
	const convex = join(root, "convex");
	if (part === "schema") {
		if (!present(convex)) return null;
		const path = ["schema.ts", "schema.js"]
			.map((f) => join(convex, f))
			.find(present);
		return JSON.parse((await load(path)).default.export());
	}
	if (part === "env") {
		const path = join(root, "env.manifest.ts");
		return present(path) ? (await load(path)).ENTRIES : null;
	}
	if (part === "native") {
		const mobile = join(root, "apps/mobile");
		if (!present(mobile)) return null;
		const { fingerprint, VARIANTS, PLATFORMS } = await load(
			join(mobile, "scripts/fingerprint.mjs"),
		);
		const hashes = {};
		for (const variant of VARIANTS) {
			for (const platform of PLATFORMS) {
				const { hash } = fingerprint(variant, platform);
				requireShape(typeof hash === "string" && hash);
				hashes[variant + "/" + platform] = hash;
			}
		}
		requireShape(Object.keys(hashes).length);
		return hashes;
	}
	if (part === "mcp") {
		const dir = join(root, "src/lib/mcp");
		if (!present(dir)) return null;
		// Follow the registered array without executing the web server or its
		// bundler-only view imports. Unsupported registry shapes stay unknown.
		const compiler = ts();
		const file = compiler.createSourceFile(
			"server.ts",
			content(join(dir, "server.ts")),
			compiler.ScriptTarget.Latest,
		);
		requireShape(!file.parseDiagnostics.length);
		const imports = new Map(),
			lists = [];
		for (const node of file.statements) {
			if (compiler.isImportDeclaration(node)) {
				for (const item of node.importClause?.namedBindings?.elements ?? [])
					imports.set(item.name.text, [
						node.moduleSpecifier.text,
						item.propertyName?.text ?? item.name.text,
					]);
			}
			if (compiler.isVariableStatement(node)) {
				for (const decl of node.declarationList.declarations)
					if (decl.name.text?.endsWith("_MCP_TOOLS")) lists.push(decl);
			}
		}
		requireShape(
			lists.length === 1 &&
				compiler.isArrayLiteralExpression(lists[0].initializer),
		);
		// Only accept a direct registration on the instance that the exported
		// factory creates and returns. A call in a dead helper proves nothing.
		const factories = file.statements.filter(
			(node) =>
				compiler.isFunctionDeclaration(node) &&
				/^create\w*McpServer$/.test(node.name?.text) &&
				node.modifiers?.some(
					(m) => m.kind === compiler.SyntaxKind.ExportKeyword,
				),
		);
		requireShape(factories.length === 1);
		const statements = factories[0].body.statements;
		const last = statements.at(-1);
		requireShape(
			compiler.isReturnStatement(last) &&
				compiler.isIdentifier(last.expression),
		);
		const server = last.expression.text;
		let created = false,
			registered = false;
		for (const node of statements.slice(0, -1)) {
			if (compiler.isVariableStatement(node)) {
				for (const decl of node.declarationList.declarations) {
					if (
						decl.name.text === server &&
						compiler.isNewExpression(decl.initializer) &&
						decl.initializer.expression.text === "McpServer"
					)
						created = true;
				}
				continue;
			}
			// Some servers attach optional skills after registering the tools.
			if (
				registered &&
				compiler.isIfStatement(node) &&
				!node.elseStatement &&
				compiler.isExpressionStatement(node.thenStatement)
			)
				continue;
			requireShape(compiler.isExpressionStatement(node));
			const call = node.expression;
			if (
				!compiler.isCallExpression(call) ||
				call.expression.text !== "registerTools"
			)
				continue;
			requireShape(
				created &&
					!registered &&
					compiler.isIdentifier(call.arguments[0]) &&
					call.arguments[0].text === server &&
					compiler.isIdentifier(call.arguments[1]) &&
					call.arguments[1].text === lists[0].name.text,
			);
			registered = true;
		}
		requireShape(registered);
		const tools = [];
		for (const element of lists[0].initializer.elements) {
			requireShape(
				compiler.isSpreadElement(element) &&
					compiler.isIdentifier(element.expression),
			);
			const [path, name] = imports.get(element.expression.text);
			requireShape(path.startsWith("./tools/"));
			tools.push(...(await load(join(dir, path + ".ts")))[name]);
		}
		return tools.map(({ name, input }) => ({
			name,
			args: Object.fromEntries(
				Object.entries(input).map(([key, validator]) => [
					key,
					{ optional: validator.isOptional() },
				]),
			),
		}));
	}
	requireShape(part === "api");
	if (!present(convex)) return null;
	const functions = [];
	for (const [module, path] of modules(convex)) {
		for (const [key, fn] of Object.entries(await load(path))) {
			if (!(fn?.isQuery || fn?.isMutation || fn?.isAction || fn?.isPublic))
				continue;
			if (fn.isInternal) continue;
			requireShape(fn.isPublic && typeof fn.exportReturns === "function");
			const args = JSON.parse(fn.exportArgs());
			requireShape(args.type === "object");
			const kinds = ["isQuery", "isMutation", "isAction"].filter(
				(kind) => fn[kind],
			);
			requireShape(kinds.length === 1);
			functions.push({
				name: module + ":" + key,
				kind: kinds[0],
				args: args.value,
			});
		}
	}
	return functions;
}

function read(part, root) {
	return JSON.parse(
		execFileSync(process.execPath, [script, "--snapshot", part, root], {
			cwd: root,
			timeout: 240_000,
			maxBuffer: 32 * 1024 ** 2,
			stdio: ["ignore", "pipe", "ignore"],
		}),
	);
}

function validatorChanges(a, b, name) {
	if (equal(a, b)) return [];
	if (a.type === "object" && b.type === "object")
		return fields(a.value, b.value, name, true);
	if (a.type === "array" && b.type === "array")
		return validatorChanges(a.value, b.value, name + "[]");
	if (a.type === "record" && b.type === "record" && equal(a.keys, b.keys))
		return fields({ value: a.values }, { value: b.values }, name, true);
	if (b.type === "union") {
		const previous = a.type === "union" ? a.value : [a];
		if (previous.length > b.value.length)
			return [fail(name + " union narrowed")];
		// Pair exact members first, regardless of order. Avoid guessing when
		// several edited members could represent the same old client shape.
		const remaining = [...b.value];
		const edited = previous.filter((item) => {
			const index = remaining.findIndex((candidate) => equal(item, candidate));
			if (index < 0) return true;
			remaining.splice(index, 1);
			return false;
		});
		if (!remaining.length) return [];
		if (edited.length === 1 && remaining.length === 1)
			return validatorChanges(edited[0], remaining[0], name);
		return [unknown(name + " union changed")];
	}
	return [fail(name + " type changed")];
}

function fields(before, after, path, schema) {
	const changes = [];
	for (const [key, old] of Object.entries(before)) {
		const name = path + "." + key;
		if (!Object.hasOwn(after, key)) {
			changes.push(fail(name + " removed"));
			continue;
		}
		const current = after[key];
		if (old.optional && !current.optional)
			changes.push(fail(name + " now required"));
		if (!schema) continue;
		if (!old.optional && current.optional)
			changes.push(unknown(name + " now optional"));
		changes.push(...validatorChanges(old.fieldType, current.fieldType, name));
	}
	for (const [key, field] of Object.entries(after)) {
		if (!Object.hasOwn(before, key)) {
			const name = path + "." + key;
			changes.push(
				field.optional ? pass(name + " optional") : fail(name + " required"),
			);
		}
	}
	return changes;
}

function worst(changes, fallback) {
	return (
		changes.find((c) => c.status === "fail") ??
		changes.find((c) => c.status === "unknown") ??
		changes[0] ??
		pass(fallback)
	);
}

export function schemaCheck(before, after) {
	if (!before && !after) return pass("No Convex");
	const old = keyed(before ? before.tables : [], "tableName");
	const current = keyed(after ? after.tables : [], "tableName");
	const changes = [];
	if (before && after && before.schemaValidation !== after.schemaValidation)
		changes.push(unknown("Schema validation changed"));
	for (const [name, table] of old) {
		const next = current.get(name);
		if (!next) return fail(name + " removed");
		for (const kind of ["indexes", "searchIndexes", "vectorIndexes"]) {
			for (const index of table[kind]) {
				if (!next[kind].some((i) => equal(index, i)))
					return fail(
						name + "." + index.indexDescriptor + " removed or changed",
					);
			}
		}
		changes.push(
			...fields(
				{ row: { fieldType: table.documentType } },
				{ row: { fieldType: next.documentType } },
				name,
				true,
			),
		);
	}
	return worst(
		changes,
		current.size + " Convex tables, compatible fields and indexes",
	);
}

export function apiCheck(before, after, source) {
	if (before === null && after === null) return pass("No " + source);
	const current = keyed(after ?? [], "name");
	const changes = [];
	for (const [name, fn] of keyed(before ?? [], "name")) {
		if (!current.has(name)) return fail(name + " removed");
		if (fn.kind !== current.get(name).kind)
			return fail(name + " function kind changed");
		changes.push(...fields(fn.args, current.get(name).args, name, false));
	}
	return worst(changes, current.size + " " + source);
}

export function envCheck(before, after) {
	if (before === null && after === null) return pass("No env manifest");
	const old = keyed(before ?? [], "key");
	for (const [key, entry] of keyed(after ?? [], "key")) {
		const previous = old.get(key);
		if (entry.optional !== true && (!previous || previous.optional === true))
			return fail(key + " required");
		if (!previous) continue;
		for (const [target, landing] of Object.entries(entry.lands)) {
			const prior = previous.lands[target];
			if (
				!prior ||
				prior.name !== landing.name ||
				landing.environments.some((env) => !prior.environments.includes(env))
			)
				return fail(key + " new destination " + target);
		}
	}
	return pass("No new requirements in env.manifest.ts");
}

export function nativeCheck(before, after) {
	if (!before && !after) return pass("No mobile app");
	for (const key of new Set([
		...Object.keys(before ?? {}),
		...Object.keys(after ?? {}),
	])) {
		if (before?.[key] !== after?.[key])
			return fail(key + " fingerprint changed");
	}
	return pass(Object.keys(after).join(", ") + " fingerprints match");
}

function checked(name, run) {
	try {
		return run();
	} catch {
		return unknown("Could not read " + name);
	}
}

export function compare(base, head) {
	try {
		for (const root of [base, head])
			requireShape(statSync(join(root, "package.json")).isFile());
		for (const path of protectedFiles) {
			if (content(join(base, path)) !== content(join(head, path)))
				return unavailable(path + " changed");
		}
	} catch {
		return unavailable("Unreadable checkout");
	}
	const pair = (part, check) =>
		checked(part, () => check(read(part, base), read(part, head), part));
	const schema = pair("schema", schemaCheck);
	const api = pair("api", apiCheck),
		mcp = pair("mcp", apiCheck);
	const combined = worst([api, mcp]);
	return {
		schema_additive: schema,
		no_api_removal: result(combined.status, api.evidence + ", " + mcp.evidence),
		no_required_env_added: pair("env", envCheck),
		no_native_change: pair("native", nativeCheck),
		migration_present: checked("migration", () => {
			if (schema.status === "pass") return pass("Additive or unchanged schema");
			const path = "convex/migrations.ts";
			const migration = content(join(head, path));
			if (migration?.trim() && migration !== content(join(base, path)))
				return pass(path + " changed");
			return schema.status === "unknown"
				? unknown(
						"No migration change, check if one is needed: " + schema.evidence,
					)
				: fail("No migration change");
		}),
	};
}

// realpath on both sides: run through a symlinked path (macOS /tmp), the script must still run, not exit silently.
const realPath = (file) => {
	try {
		return realpathSync(file);
	} catch {
		return resolve(file);
	}
};
if (process.argv[1] && realPath(process.argv[1]) === realPath(script)) {
	const [a, b, root] = process.argv.slice(2);
	const output =
		a === "--snapshot"
			? await snapshot(b, root)
			: compare(resolve(a), resolve(b));
	console.log(JSON.stringify(output));
}

export const marker = "<!-- appelent-breaking-v1 -->";

export function validChecks(checks) {
	return names.every((name) => {
		const check = checks?.[name];
		return (
			["pass", "fail", "unknown"].includes(check?.status) &&
			typeof check.evidence === "string" &&
			check.evidence.trim() &&
			check.evidence.length <= 500
		);
	});
}

// Read the JSON data back from a comment body.
export function reported(body) {
	try {
		return JSON.parse(body.split("\n```json\n")[1].split("\n```")[0]);
	} catch {
		return null;
	}
}

// Workflows copied before baseline 2.7.0 do not pass the base.
export function comment(head, checks, base) {
	if (!validChecks(checks)) checks = unavailable("Comparison unavailable");
	const rows = names.map((name) => {
		const { status, evidence } = checks[name];
		return (
			"| " +
			name +
			" | " +
			status +
			" | " +
			evidence.replace(/[^\w .,:/()-]/g, " ") +
			" |"
		);
	});
	const data = JSON.stringify({
		head,
		base,
		checks: Object.fromEntries(
			names.map((name) => {
				const { status, evidence } = checks[name];
				return [name, { status, evidence }];
			}),
		),
	});
	return [
		marker,
		"### Compatibility at " + head + (base ? " against base " + base : ""),
		"",
		"| Check | Result | Evidence |",
		"| --- | --- | --- |",
		...rows,
		"",
		"```json",
		data.replaceAll("`", "\\u0060"),
		"```",
	].join("\n");
}
