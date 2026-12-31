#!/usr/bin/env node
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafeProjectPath } from './lib/env/files.mjs';
import { manifestWarnings, validateManifest } from './lib/project/manifest.mjs';
import { agentPermissionFindings, GUARD_FILE, GUARD_SOURCE, QUESTION_GUARD_FILE, QUESTION_GUARD_SOURCE } from './lib/project/agent-permissions.mjs';
import { ENV_GUARDS, environmentGuardFindings } from './lib/project/environment-guards.mjs';
import { STOP_FILE, STOP_SOURCE, stopCheckFindings } from './lib/project/stop-checks.mjs';
import { appConfigProblems, convexJsonProblems, dependabotProblems, deployWorkflowProblems, easJsonProblems, packageScriptProblems, previewWorkflowProblems, stripComment, workflowEvents, workflowProblems } from './lib/project/standard-rules.mjs';
import { deployGuardProblems, workflowCallers } from './lib/project/deploy-guards.mjs';
import { SKIP_DIRS, SOURCE_ROOTS, SOURCE_RULES, scansPath, sourceProblems } from './lib/project/source-rules.mjs';

// developer-home runs this file from its own toolkit/scripts; an app runs its synced
// copy from scripts/. Only the source repository skips the app-only rules.
const toolkitRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const isToolkitSource = root => root === toolkitRoot && basename(dirname(fileURLToPath(import.meta.url))) === 'scripts' && basename(resolve(dirname(fileURLToPath(import.meta.url)), '..')) === 'toolkit';

export async function checkProject(root) {
  root = await realpath(root);
  const findings = [];
  const add = (level, message) => findings.push({ level, message });
  const read = async path => {
    await assertSafeProjectPath(root, path);
    try { return await readFile(resolve(root, path), 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  };
  const [major, minor] = process.versions.node.split('.').map(Number);
  add(major > 22 || (major === 22 && minor >= 19) ? 'pass' : 'fail', 'Toolkit requires Node 22.19+');
  const text = await read('package.json');
  if (text) {
    const pkg = JSON.parse(text);
    add(/^pnpm@/.test(pkg.packageManager ?? '') ? 'pass' : 'warn', 'Declare a pinned pnpm packageManager for JavaScript/TypeScript projects');
    for (const role of ['check', 'typecheck', 'test']) add(pkg.scripts?.[role] ? 'pass' : 'warn', `Package script: ${role}`);
    for (const lock of ['package-lock.json', 'yarn.lock', 'bun.lock', 'bun.lockb']) if (await read(lock) !== null) add('warn', `Review package-manager ownership: ${lock}`);
  } else add('info', 'No package.json; no JavaScript baseline assumed');
  for (const path of ['CODING_STANDARDS.md', 'DESIGN_SYSTEM.md', 'docs/standards/documentation.md']) add(await read(path) === null ? 'warn' : 'pass', `Toolkit routing: ${path}`);
  const appelent = await read('appelent.json');
  if (appelent !== null) {
    try {
      const manifest = validateManifest(JSON.parse(appelent));
      const warnings = manifestWarnings(manifest);
      for (const warning of warnings) add('warn', `appelent.json: ${warning}`);
      if (!warnings.length) add('pass', 'appelent.json matches the current schema');
    } catch (error) { add('fail', error.issues ? error.message : 'Invalid appelent.json: file is not valid JSON'); }
  }
  for (const finding of agentPermissionFindings({
    settingsText: await read('.claude/settings.json'),
    guardText: await read(GUARD_FILE),
    sourceText: await read(GUARD_SOURCE),
    questionGuardText: await read(QUESTION_GUARD_FILE),
    questionSourceText: await read(QUESTION_GUARD_SOURCE),
    toolkitSource: isToolkitSource(root),
    synced: await read('.appelent/devtools.json') !== null,
  })) add(finding.level, finding.message);
  for (const finding of stopCheckFindings({
    settingsText: await read('.claude/settings.json'),
    hookText: await read(STOP_FILE),
    sourceText: await read(STOP_SOURCE),
  })) add(finding.level, finding.message);
  const guards = [];
  for (const { file, source } of ENV_GUARDS) guards.push({ file, source, installedText: await read(file), sourceText: await read(source) });
  for (const finding of environmentGuardFindings({ settingsText: await read('.claude/settings.json'), guards })) add(finding.level, finding.message);
  if (await read('env.manifest.ts') !== null) add('info', 'Environment manifest exists; use env.mjs check for trusted execution and validation');
  if (text) {
    for (const path of await packagePaths(root, read, add)) {
      let pkg;
      try { pkg = JSON.parse(await read(path)); } catch (error) { add('warn', `${path}: ${unreadable(error, 'JSON')}`); continue; }
      if (!pkg || typeof pkg !== 'object') { add('warn', `${path}: not a JSON object`); continue; }
      for (const problem of [...dependencyProblems(pkg), ...packageScriptProblems(pkg)]) add('warn', `${path}: ${problem}`);
    }
    await checkCi(read, add);
  }
  const convexJson = await read('convex.json');
  if (convexJson !== null) {
    const problems = convexJsonProblems(convexJson);
    for (const problem of problems) add('warn', problem);
    if (!problems.length) add('pass', 'convex.json: aiFiles disabled');
  }
  await checkWorkflows(root, read, add);
  await checkDependabot(read, add);
  await checkExpoApps(root, read, add);
  await checkSource(root, read, add);
  for (const path of await wranglerPaths(root, read, add)) {
    let config;
    try { config = parseJsonc(await read(path)); } catch (error) { add('warn', `${path}: ${unreadable(error, 'JSONC')}`); continue; }
    const names = Object.keys(config?.env ?? {}).filter(name => !WRANGLER_ENVIRONMENTS.has(name));
    add(names.length ? 'warn' : 'pass', names.length ? `${path}: Wrangler environments ${names.join(', ')} are not dev, staging, or pr` : `${path}: Wrangler environments use the standard names`);
  }
  let toml = [];
  try { toml = [...await read('wrangler.toml') !== null ? ['wrangler.toml'] : [], ...await childPaths(root, read, add, 'wrangler.toml')]; }
  catch (error) { add('warn', `wrangler.toml: ${unreadable(error, 'TOML')}`); }
  for (const path of toml) add('warn', `${path}: use wrangler.jsonc; environments in TOML are not checked`);
  add('info', 'Read-only file checks of package, Convex, workflow, and Wrangler metadata, plus source pattern scans; no dotenv values, providers, builds, or live acceptance were inspected');
  return { ok: !findings.some(x => x.level === 'fail'), findings };
}

const WRANGLER_ENVIRONMENTS = new Set(['dev', 'staging', 'pr']);
const WORKSPACE_DIRS = ['apps', 'packages'];
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const LOCAL_SPEC = /^(workspace|catalog|link|file|portal):/;
const DIST_TAG = /^[A-Za-z][\w.-]*$/;

// A parse error means the file is broken; anything else (a symlink, a directory) means it was not read.
function unreadable(error, format) {
  return error instanceof SyntaxError ? `not valid ${format}` : `could not be read (${error.code ?? error.message})`;
}

async function childPaths(root, read, add, file) {
  const paths = [];
  for (const directory of WORKSPACE_DIRS) {
    let entries = [];
    try { entries = await readdir(resolve(root, directory), { withFileTypes: true }); }
    catch (error) { if (error.code !== 'ENOENT') add('warn', `${directory}/: could not be listed (${error.code ?? error.message})`); continue; }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) { if (file === 'package.json') add('info', `${directory}/${entry.name}: symlinked workspace not checked`); continue; }
      if (!entry.isDirectory()) continue;
      const path = `${directory}/${entry.name}/${file}`;
      try { if (await read(path) !== null) paths.push(path); }
      catch (error) { add('warn', `${path}: ${unreadable(error, 'JSON')}`); }
    }
  }
  return paths;
}

async function packagePaths(root, read, add) {
  return ['package.json', ...await childPaths(root, read, add, 'package.json')];
}

async function wranglerPaths(root, read, add) {
  const paths = [];
  for (const file of ['wrangler.jsonc', 'wrangler.json']) {
    try { if (await read(file) !== null) paths.push(file); } catch (error) { add('warn', `${file}: ${unreadable(error, 'JSONC')}`); }
    paths.push(...await childPaths(root, read, add, file));
  }
  return paths;
}

// The one npm alias the toolkit accepts: an Apple TV app swaps React Native for
// its TV fork (react-native-tvos), which Expo documents as an alias of
// `react-native`. It must name one exact version: no range, no dist-tag.
const ALLOWED_ALIASES = { 'react-native': /^npm:react-native-tvos@\d+\.\d+\.\d+(-\d+)?$/ };

export function dependencyProblems(pkg) {
  const problems = [];
  for (const field of DEPENDENCY_FIELDS) {
    const deps = pkg[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const [name, spec] of Object.entries(deps)) {
      if (typeof spec !== 'string' || LOCAL_SPEC.test(spec)) continue;
      const range = spec.trim();
      if (name === '@typescript/native') problems.push(`${name} is not allowed; use typescript ~6.0.x`);
      else if (range.startsWith('npm:') && ALLOWED_ALIASES[name]?.test(range)) continue;
      else if (name === 'react-native' && /^npm:react-native-tvos(@|$)/.test(range)) problems.push(`${name} aliases ${range.slice(4)}; name one exact version, such as npm:react-native-tvos@0.88.1-0`);
      else if (range.startsWith('npm:')) problems.push(`${name} is an npm alias (${range}); depend on the package directly`);
      else if (field === 'peerDependencies' && range === '*') continue;
      else if (range === '' || range === '*' || DIST_TAG.test(range)) problems.push(`${name} uses a floating range or dist-tag (${range || 'empty'}); pin a version or semver range`);
      else if (name === 'typescript' && !/^~?6\.0(\.(\d+|[xX*]))?$/.test(range)) problems.push(`typescript is ${range}; use a 6.0 range such as ~6.0.3`);
    }
  }
  return problems;
}

async function checkCi(read, add) {
  let path = '.github/workflows/ci.yml', ci;
  try {
    ci = await read(path);
    if (ci === null) { path = '.github/workflows/ci.yaml'; ci = await read(path); }
  } catch (error) { add('warn', `${path}: ${unreadable(error, 'YAML')}`); return; }
  if (ci === null) { add('warn', 'CI: .github/workflows/ci.yml is missing'); return; }
  const check = workflowJobSettings(ci).get('check');
  if (!check) { add('warn', `CI: no block-style job named check in ${path} (the required status check)`); return; }
  const name = check.name?.replace(/^(['"])(.*)\1$/, '$2');
  if (name !== undefined && name !== 'check') add('warn', `CI: the check job sets name "${name}"; the ruleset matches the reported name, so remove it`);
  if ('strategy' in check) add('warn', 'CI: the check job has a strategy; a matrix renames the status check, so move it to another job');
  if ((name === undefined || name === 'check') && !('strategy' in check)) add('pass', `CI: ${path} has a job named check (the required status check)`);
}

// Source rules (lib/project/source-rules.mjs): one warning a finding, at most
// ten a rule, and one pass line naming the rules every scanned file meets. They
// parse with the project's own TypeScript: the root's copy, else the first
// workspace package (apps/*, packages/*) that resolves one. With TypeScript
// sources and no copy the skip is a warning, so --strict fails instead of
// passing unscanned. The walk prunes skipped folders and never follows a
// symlink, the top folders included.
const TS_SOURCE = /\.(c|m)?tsx?$/;

async function resolveTypescript(root) {
  const from = dir => { try { return createRequire(resolve(root, dir, 'package.json'))('typescript'); } catch { return null; } };
  const ts = from('.');
  if (ts) return { ts };
  for (const top of ['apps', 'packages']) {
    let entries;
    try {
      if ((await lstat(resolve(root, top))).isSymbolicLink()) continue;
      entries = await readdir(resolve(root, top), { withFileTypes: true });
    } catch { continue; }
    for (const entry of entries.filter(x => x.isDirectory() && !SKIP_DIRS.has(x.name)).sort((a, b) => a.name.localeCompare(b.name))) {
      // Only a workspace package's own copy, loaded by path: resolving by name
      // would walk up to an ancestor's node_modules and misname the owner.
      const dir = `${top}/${entry.name}`;
      if (!(await lstat(resolve(root, dir, 'package.json')).then(() => true, () => false))) continue;
      let workspace = null;
      try { workspace = createRequire(resolve(root, 'package.json'))(resolve(root, dir, 'node_modules/typescript')); } catch {}
      if (workspace?.createSourceFile) return { ts: workspace, from: dir };
    }
  }
  return {};
}

async function checkSource(root, read, add) {
  const paths = [];
  let incomplete = 0;
  const walk = async dir => {
    let entries;
    try {
      if ((await lstat(resolve(root, dir))).isSymbolicLink()) return;
      entries = await readdir(resolve(root, dir), { withFileTypes: true });
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') { incomplete++; add('warn', `${dir}/: could not be listed (${error.code ?? error.message})`); }
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) await walk(path);
      if (entry.isFile() && scansPath(path)) paths.push(path);
    }
  };
  for (const top of SOURCE_ROOTS) await walk(top);
  const { ts, from } = await resolveTypescript(root);
  if (!ts) {
    const typed = paths.filter(path => TS_SOURCE.test(path));
    if (typed.length) add('warn', `Source rules did not run: ${typed.length} TypeScript file(s), such as ${typed[0]}, but typescript resolves neither from the project root nor from a workspace package (apps/*, packages/*); add typescript to the root devDependencies and install`);
    else add('info', 'Source rules skipped: the project has no typescript package to parse with');
    return;
  }
  if (from) add('info', `Source rules parse with the typescript package of ${from}; the project root has none`);
  const found = new Map();
  for (const path of paths) {
    let text;
    try { text = await read(path); }
    catch (error) { incomplete++; add('warn', `${path}: could not be read (${error.code ?? error.message})`); continue; }
    for (const problem of sourceProblems(ts, path, text ?? '')) {
      if (!found.has(problem.id)) found.set(problem.id, []);
      found.get(problem.id).push(`${path}:${problem.line}`);
    }
  }
  for (const rule of SOURCE_RULES) {
    const where = found.get(rule.id) ?? [];
    for (const place of where.slice(0, 10)) add('warn', `${place}: ${rule.message} (${rule.standard})`);
    if (where.length > 10) add('warn', `${rule.id}: ${where.length - 10} more like the above (${rule.standard})`);
  }
  const clean = SOURCE_RULES.filter(rule => !found.has(rule.id)).map(rule => rule.id);
  if (clean.length && !incomplete) add('pass', `Source rules met: ${clean.join(', ')}`);
}

async function checkWorkflows(root, read, add) {
  let entries = [];
  try { entries = await readdir(resolve(root, '.github/workflows'), { withFileTypes: true }); }
  catch (error) { if (error.code !== 'ENOENT') add('warn', `.github/workflows/: could not be listed (${error.code ?? error.message})`); return; }
  const texts = new Map();
  for (const entry of entries.filter(x => x.isFile() && /\.ya?ml$/.test(x.name)).sort((a, b) => a.name.localeCompare(b.name))) {
    try { texts.set(entry.name, await read(`.github/workflows/${entry.name}`)); }
    catch (error) { add('warn', `.github/workflows/${entry.name}: ${unreadable(error, 'YAML')}`); }
  }
  const callers = workflowCallers(texts, yaml => workflowEvents(yaml.replace(/^\uFEFF/, '').split(/\r?\n/).map(stripComment)));
  let clean = 0;
  for (const [name, yaml] of texts) {
    const path = `.github/workflows/${name}`;
    let problems;
    try {
      problems = [
        ...workflowProblems(yaml),
        ...(/^deploy[\w.-]*\.ya?ml$/.test(name) ? deployWorkflowProblems(yaml) : []),
        ...(/^preview\.ya?ml$/.test(name) ? previewWorkflowProblems(yaml) : []),
        ...deployGuardProblems(yaml, name, { callers: callers.get(name), workflows: texts }),
      ];
    } catch (error) { add('warn', `${path}: ${unreadable(error, 'YAML')}`); continue; }
    for (const problem of problems) add('warn', `${path}: ${problem}`);
    if (!problems.length) clean++;
  }
  if (clean) add('pass', `Workflows: ${clean} without pull_request_target or secrets in workflow or job env, deploy, re-run guard and preview rules met`);
}

async function checkDependabot(read, add) {
  for (const path of ['.github/dependabot.yml', '.github/dependabot.yaml']) {
    let yaml;
    try { yaml = await read(path); } catch (error) { add('warn', `${path}: ${unreadable(error, 'YAML')}`); return; }
    if (yaml === null) continue;
    const problems = dependabotProblems(yaml);
    for (const problem of problems) add('warn', `${path}: ${problem}`);
    if (!problems.length) add('pass', `${path}: every ecosystem ignores majors`);
    return;
  }
}

// An Expo app is a directory with eas.json: the repository root or a workspace app.
async function checkExpoApps(root, read, add) {
  let paths = [];
  try { paths = [...await read('eas.json') !== null ? ['eas.json'] : [], ...await childPaths(root, read, add, 'eas.json')]; }
  catch (error) { add('warn', `eas.json: ${unreadable(error, 'JSON')}`); return; }
  for (const path of paths) {
    const dir = path.slice(0, -'eas.json'.length);
    try {
      const problems = easJsonProblems(await read(path)).map(x => `${path}: ${x}`);
      let configPath = null, configText = null;
      for (const name of ['app.config.ts', 'app.config.js']) { configText = await read(`${dir}${name}`); if (configText !== null) { configPath = `${dir}${name}`; break; } }
      const appJson = await read(`${dir}app.json`);
      problems.push(...appConfigProblems({ appJson, configText }).map(x => `${configPath ?? `${dir}app.json`}: ${x}`));
      for (const problem of problems) add('warn', problem);
      if (!problems.length) add('pass', `${dir || './'}: EAS app versions, fingerprint runtime and APP_VARIANT`);
    } catch (error) { add('warn', `${path}: ${unreadable(error, 'JSON')}`); }
  }
}

// Top-level jobs under `jobs:` with their direct settings as raw strings; enough for the
// shared CI template's block style. Flow-style YAML is not understood.
export function workflowJobSettings(yaml) {
  const jobs = new Map();
  let inJobs = false, indent = null, job = null, childIndent = null;
  for (const line of yaml.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (/^\S/.test(line)) { inJobs = /^jobs:\s*(#.*)?$/.test(line); indent = null; job = null; continue; }
    if (!inJobs) continue;
    const width = line.length - line.trimStart().length;
    indent ??= width;
    if (width === indent) {
      const match = /^\s*(['"]?)([A-Za-z0-9_-]+)\1:\s*(#.*)?$/.exec(line);
      job = match ? match[2] : null; childIndent = null;
      if (job) jobs.set(job, {});
    } else if (job && width > indent) {
      childIndent ??= width;
      const setting = width === childIndent && /^\s*([A-Za-z0-9_-]+):\s*((?:"[^"]*"|'[^']*'|[^\s#'"]|\s+(?!#|$))*)\s*(#.*)?$/.exec(line);
      if (setting) jobs.get(job)[setting[1]] = setting[2].trimEnd();
    }
  }
  return jobs;
}

export function workflowJobs(yaml) {
  return [...workflowJobSettings(yaml).keys()];
}

// JSON with comments and trailing commas, as Wrangler accepts it. Strings are kept intact.
export function parseJsonc(text) {
  text = text.replace(/^\uFEFF/, '');
  let out = '', i = 0;
  const skipSpaceAndComments = j => {
    for (;;) {
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text.startsWith('//', j)) { while (j < text.length && text[j] !== '\n') j++; }
      else if (text.startsWith('/*', j)) { const end = text.indexOf('*/', j + 2); j = end === -1 ? text.length : end + 2; }
      else return j;
    }
  };
  while (i < text.length) {
    const char = text[i];
    if (char === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1); i = j + 1;
    } else if (char === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
    } else if (char === ',') {
      const next = text[skipSpaceAndComments(i + 1)];
      if (next !== '}' && next !== ']') out += char;
      i++;
    } else { out += char; i++; }
  }
  return JSON.parse(out);
}

if (process.argv[1] && await realpath(resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2); let root = process.cwd(), json = false, strict = false;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--json') json = true;
      else if (args[i] === '--strict') strict = true;
      else if (args[i] === '--path' && args[i + 1] && !args[i + 1].startsWith('-')) root = args[++i];
      else if (args[i] === '--help') { console.log('node scripts/check-project.mjs [--path project] [--json] [--strict]  (--strict fails on warnings too)'); process.exit(0); }
      else throw new Error('Invalid arguments');
    }
    const result = await checkProject(root);
    console.log(json ? JSON.stringify(result, null, 2) : result.findings.map(x => `${x.level}: ${x.message}`).join('\n'));
    process.exitCode = result.ok && !(strict && result.findings.some(x => x.level === 'warn')) ? 0 : 1;
  } catch { console.error('Project check failed; inspect project path and metadata.'); process.exitCode = 1; }
}
