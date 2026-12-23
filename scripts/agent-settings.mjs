#!/usr/bin/env node
// Installs the toolkit's Claude Code hooks and deny rules in an app (developer-home
// toolkit/standards/agent-permissions.md). Agents may not edit `.claude/hooks/**` or
// `.claude/settings.json` in an app (`APP_DENY`), so a toolkit sync runs this script
// instead: it copies the distributed hooks and adds missing deny rules and hook
// registrations, and keeps every other setting as it is.
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafeProjectPath } from './lib/env/files.mjs';
import {
  APP_DENY, BASELINE_DENY, GUARD_COMMAND, GUARD_FILE, GUARD_SOURCE, MERGE_MATCHER,
  QUESTION_GUARD_COMMAND, QUESTION_GUARD_FILE, QUESTION_GUARD_SOURCE,
} from './lib/project/agent-permissions.mjs';
import { STOP_COMMAND, STOP_FILE, STOP_SOURCE } from './lib/project/stop-checks.mjs';

const SETTINGS = '.claude/settings.json';
const HOOKS = [
  { file: GUARD_FILE, source: GUARD_SOURCE },
  { file: QUESTION_GUARD_FILE, source: QUESTION_GUARD_SOURCE },
  { file: STOP_FILE, source: STOP_SOURCE },
];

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
export function applySettings(settings) {
  const next = structuredClone(settings ?? {});
  const changes = [];
  next.permissions ??= {};
  const deny = next.permissions.deny = Array.isArray(next.permissions.deny) ? next.permissions.deny : [];
  for (const rule of [...BASELINE_DENY, ...APP_DENY]) if (!deny.includes(rule)) { deny.push(rule); changes.push(`deny ${rule}`); }
  if (register(next, 'PreToolUse', 'Bash', { type: 'command', command: GUARD_COMMAND })) changes.push(`hook ${GUARD_FILE}`);
  if (register(next, 'PreToolUse', MERGE_MATCHER, { type: 'command', command: GUARD_COMMAND })) changes.push(`hook ${GUARD_FILE} for merges`);
  if (register(next, 'PreToolUse', 'AskUserQuestion', { type: 'command', command: QUESTION_GUARD_COMMAND })) changes.push(`hook ${QUESTION_GUARD_FILE}`);
  if (register(next, 'Stop', undefined, { type: 'command', command: STOP_COMMAND, timeout: 240 })) changes.push(`hook ${STOP_FILE}`);
  return { settings: next, changes };
}

export async function agentSettings(root, { check = false } = {}) {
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
  for (const { file, source } of HOOKS) {
    const text = await read(source);
    if (text === null) throw new Error(`${source} missing; sync the toolkit first`);
    if (await read(file) !== text) writes.push({ path: file, text, change: `copy ${source} to ${file}` });
  }
  const current = await read(SETTINGS);
  const { settings, changes } = applySettings(current === null ? {} : JSON.parse(current));
  if (changes.length || current === null) writes.push({ path: SETTINGS, text: `${JSON.stringify(settings, null, 2)}\n`, change: `${SETTINGS}: ${changes.join(', ')}` });
  for (const { path } of writes) await assertSafeProjectPath(root, path);
  if (!check) for (const { path, text } of writes) {
    await mkdir(dirname(resolve(root, path)), { recursive: true });
    await writeFile(resolve(root, path), text);
  }
  return writes.map(x => x.change);
}

if (process.argv[1] && await realpath(resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2); let root = process.cwd(), check = false;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--check') check = true;
      else if (args[i] === '--path' && args[i + 1] && !args[i + 1].startsWith('-')) root = args[++i];
      else if (args[i] === '--help') { console.log('node scripts/agent-settings.mjs [--path project] [--check]  (--check lists changes and fails when there are any)'); process.exit(0); }
      else throw new Error('Invalid arguments');
    }
    const changes = await agentSettings(root, { check });
    console.log(changes.length ? changes.map(x => `${check ? 'would ' : ''}${x}`).join('\n') : 'Agent settings and hooks are current');
    process.exitCode = check && changes.length ? 1 : 0;
  } catch (error) { console.error(`Agent settings failed: ${error.message}`); process.exitCode = 1; }
}
