#!/usr/bin/env node
// Installs the toolkit's Claude Code hooks and deny rules in an app (developer-home
// toolkit/standards/agent-permissions.md). Agents may not edit `.claude/hooks/**` or
// `.claude/settings.json` in an app (`APP_DENY`), so a toolkit sync runs this script
// instead: it copies the distributed hooks, adds missing deny rules and hook
// registrations, removes Convex CLI allow rules that lack the anonymous prefix
// (APP-2010), and keeps every other setting as it is.
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafeProjectPath } from './lib/env/files.mjs';
import {
  APP_DENY, BASELINE_DENY, GUARD_COMMAND, GUARD_FILE, GUARD_SOURCE, isUnguardedConvexAllow, MERGE_MATCHER,
  QUESTION_GUARD_COMMAND, QUESTION_GUARD_FILE, QUESTION_GUARD_SOURCE,
} from './lib/project/agent-permissions.mjs';
import { ENV_GUARDS, envGuardCommand, registeredEnvGuards } from './lib/project/environment-guards.mjs';
import { STOP_COMMAND, STOP_FILE, STOP_SOURCE } from './lib/project/stop-checks.mjs';

const SETTINGS = '.claude/settings.json';
const HOOKS = [
  { file: GUARD_FILE, source: GUARD_SOURCE },
  { file: QUESTION_GUARD_FILE, source: QUESTION_GUARD_SOURCE },
  { file: STOP_FILE, source: STOP_SOURCE },
];

// The guarded local Convex commands (local-backend standard). Added with the
// environment guards; on a plain run only in place of an unprefixed equivalent.
const CONVEX_GUARD_COMMAND = 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/convex-local-guard.mjs"';
const CONVEX_ALLOW = ['npx convex', 'pnpm exec convex'].flatMap(runner =>
  ['dev', 'dev:*', 'env set:*', 'env get:*', 'env list'].map(command =>
    `Bash(CONVEX_AGENT_MODE=anonymous ${runner} ${command})`));
const ENV_ALLOW = [
  'Bash(pnpm env:check)', 'Bash(pnpm env:check:*)', 'Bash(pnpm env:plan:*)', 'Bash(pnpm env:generate)',
  'Bash(pnpm env:apply local:*)', 'Bash(pnpm env:apply dev:*)', 'Bash(pnpm env:apply preview:*)',
  ...CONVEX_ALLOW,
];
// Only the two install-and-print-branch variants of the old template.
const BOOTSTRAP = '.claude/hooks/session-start.mjs';
const BOOTSTRAP_HASHES = new Set([
  '57ad79b7ef0e651a29889790cf11d65faa425c4a9d4e0cb9561124a16ea9e4d5',
  'd8805d5f102a058fa5ff272f8b00f0f39fd06db2f5a426cab546cbc2d5335d71',
]);

// Adds `hook` under an entry with this matcher, unless one already holds it. A copy
// under another matcher stays, as the project set it; check-project reports it.
function register(settings, event, matcher, hook) {
  settings.hooks ??= {};
  const entries = settings.hooks[event] = Array.isArray(settings.hooks[event]) ? settings.hooks[event] : [];
  const sameMatcher = entries.filter(x => (x?.matcher ?? undefined) === matcher && Array.isArray(x.hooks));
  if (sameMatcher.some(entry => entry.hooks.some(x => x?.type === 'command' && x.command === hook.command))) return false;
  let entry = sameMatcher[0];
  if (!entry) entries.push(entry = { ...(matcher ? { matcher } : {}), hooks: [] });
  entry.hooks.push(hook);
  return true;
}

// Returns the settings with the toolkit rules and hooks added, and what changed.
export function applySettings(settings, { environmentGuards = false } = {}) {
  const next = structuredClone(settings ?? {});
  const changes = [];
  next.permissions ??= {};
  const deny = next.permissions.deny = Array.isArray(next.permissions.deny) ? next.permissions.deny : [];
  for (const rule of [...BASELINE_DENY, ...APP_DENY]) if (!deny.includes(rule)) { deny.push(rule); changes.push(`deny ${rule}`); }
  if (register(next, 'PreToolUse', 'Bash', { type: 'command', command: GUARD_COMMAND })) changes.push(`hook ${GUARD_FILE}`);
  if (register(next, 'PreToolUse', MERGE_MATCHER, { type: 'command', command: GUARD_COMMAND })) changes.push(`hook ${GUARD_FILE} for merges`);
  if (register(next, 'PreToolUse', 'AskUserQuestion', { type: 'command', command: QUESTION_GUARD_COMMAND })) changes.push(`hook ${QUESTION_GUARD_FILE}`);
  if (register(next, 'Stop', undefined, { type: 'command', command: STOP_COMMAND, timeout: 240 })) changes.push(`hook ${STOP_FILE}`);
  if (environmentGuards) {
    for (const { file } of ENV_GUARDS) {
      if (register(next, 'PreToolUse', 'Bash', { type: 'command', command: envGuardCommand(file) })) changes.push(`hook ${file}`);
    }
    const allow = next.permissions.allow ??= [];
    if (!Array.isArray(allow)) throw new Error('Expected permissions.allow to be an array');
    for (const rule of ENV_ALLOW) if (!allow.includes(rule)) { allow.push(rule); changes.push(`allow ${rule}`); }
  }
  // register() above has made hooks.PreToolUse an array.
  const convexGuarded = next.hooks.PreToolUse.some(entry => entry?.matcher === 'Bash' &&
    Array.isArray(entry.hooks) && entry.hooks.some(hook => hook?.type === 'command' && hook.command === CONVEX_GUARD_COMMAND));
  if (next.permissions.allow != null) {
    if (!Array.isArray(next.permissions.allow)) throw new Error('Expected permissions.allow to be an array');
    const allow = next.permissions.allow;
    next.permissions.allow = allow.flatMap(rule => {
      if (!isUnguardedConvexAllow(rule) && !(environmentGuards && rule === 'Bash(pnpm run seed)')) return [rule];
      changes.push(`remove allow ${rule}`);
      // In a project that registers the Convex guard, an unprefixed rule for one of the
      // guarded commands becomes its prefixed form, so the local workflow keeps running.
      const prefixed = rule.replace(/^Bash\(/, 'Bash(CONVEX_AGENT_MODE=anonymous ');
      if (!convexGuarded || !CONVEX_ALLOW.includes(prefixed) || allow.includes(prefixed)) return [];
      changes.push(`allow ${prefixed}`);
      return [prefixed];
    });
    next.permissions.allow = [...new Set(next.permissions.allow)];
  }
  return { settings: next, changes };
}

export async function agentSettings(root, { check = false, environmentGuards = false, retireTemplate = false } = {}) {
  root = await realpath(root);
  // Every path stays inside the project and never follows a symlink out of it.
  const read = async path => {
    await assertSafeProjectPath(root, path);
    try { return await readFile(resolve(root, path), 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  };
  if (root === resolve(dirname(fileURLToPath(import.meta.url)), '../..'))
    throw new Error('developer-home is the toolkit source; edit its settings and hooks directly');
  const writes = [];
  const current = await read(SETTINGS);
  const parsed = current === null ? {} : JSON.parse(current);
  // Without --environment-guards a run only refreshes the guards an app already has,
  // installed or registered, and adds no registrations or environment permissions.
  const registered = registeredEnvGuards(parsed);
  const envHooks = [];
  for (const guard of ENV_GUARDS) {
    if (environmentGuards || registered.has(guard.file) || await read(guard.file) !== null) envHooks.push(guard);
  }
  for (const { file, source } of [...HOOKS, ...envHooks]) {
    const text = await read(source);
    if (text === null) throw new Error(`${source} missing; sync the toolkit first`);
    if (await read(file) !== text) writes.push({ path: file, text, change: `copy ${source} to ${file}` });
  }
  const { settings, changes } = applySettings(parsed, { environmentGuards });
  let removeBootstrap = false;
  if (retireTemplate) {
    const bootstrap = await read(BOOTSTRAP);
    const entries = settings.hooks.SessionStart;
    if (bootstrap !== null || entries !== undefined) {
      const expected = [{ hooks: [{ type: 'command', command: `node ${BOOTSTRAP}` }] }];
      if (JSON.stringify(entries) !== JSON.stringify(expected) || !bootstrap ||
          !BOOTSTRAP_HASHES.has(createHash('sha256').update(bootstrap).digest('hex'))) {
        throw new Error('Preserving unrecognized SessionStart configuration');
      }
      delete settings.hooks.SessionStart;
      changes.push(`retire ${BOOTSTRAP}`);
      removeBootstrap = true;
    }
  }
  if (changes.length || current === null) writes.push({ path: SETTINGS, text: `${JSON.stringify(settings, null, 2)}\n`, change: `${SETTINGS}: ${changes.join(', ')}` });
  for (const { path } of writes) await assertSafeProjectPath(root, path);
  if (!check) for (const { path, text } of writes) {
    await mkdir(dirname(resolve(root, path)), { recursive: true });
    await writeFile(resolve(root, path), text);
  }
  if (!check && removeBootstrap) await unlink(resolve(root, BOOTSTRAP));
  return writes.map(x => x.change);
}

if (process.argv[1] && await realpath(resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2); let root = process.cwd(), check = false, environmentGuards = false, retireTemplate = false;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--check') check = true;
      else if (args[i] === '--environment-guards') environmentGuards = true;
      else if (args[i] === '--retire-template') retireTemplate = true;
      else if (args[i] === '--path' && args[i + 1] && !args[i + 1].startsWith('-')) root = args[++i];
      else if (args[i] === '--help') { console.log('node scripts/agent-settings.mjs [--path project] [--check] [--environment-guards] [--retire-template]  (--check lists changes and fails when there are any)'); process.exit(0); }
      else throw new Error('Invalid arguments');
    }
    const changes = await agentSettings(root, { check, environmentGuards, retireTemplate });
    console.log(changes.length ? changes.map(x => `${check ? 'would ' : ''}${x}`).join('\n') : 'Agent settings and hooks are current');
    process.exitCode = check && changes.length ? 1 : 0;
  } catch (error) { console.error(`Agent settings failed: ${error.message}`); process.exitCode = 1; }
}
