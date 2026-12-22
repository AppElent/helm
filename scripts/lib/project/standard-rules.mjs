import { createHash } from 'node:crypto';

// Rules from the shared standards that a file check can take over. Each returns
// plain problem strings; check-project.mjs reports them as warnings, so
// `--strict` fails on them. Pure functions: callers read the files.

// convex.md: without it, every `convex dev` writes Convex's block into AGENTS.md.
export function convexJsonProblems(text) {
  let config;
  try { config = JSON.parse(text); } catch { return ['convex.json: not valid JSON']; }
  return config?.aiFiles?.enabled === false ? [] : ['convex.json: set "aiFiles": { "enabled": false } so convex dev leaves AGENTS.md alone'];
}

// mobile-baseline.md: plain `expo run:ios` installs the watch app or a widget in an app
// with a watch target. An Apple TV build (`EXPO_TV=1`) has no devbuild-ios replacement.
export function packageScriptProblems(pkg) {
  const problems = [];
  for (const [name, script] of Object.entries(pkg?.scripts ?? {})) {
    if (typeof script !== 'string' || /\bEXPO_TV=(1|true)\b/.test(script)) continue;
    if (/\bexpo\s+run:ios\b/.test(script)) problems.push(`script ${name} runs plain expo run:ios; build the dev client with devbuild-ios.mjs`);
  }
  return problems;
}

const unquote = key => key.replace(/^(['"])(.*)\1$/, '$2');

// A secret other than GITHUB_TOKEN inside any `${{ }}` expression of the text, which may
// span lines. Only `${{ }}` reads a secret, so plain text naming one does not count.
export function readsSecret(text) {
  for (const [, inner] of text.matchAll(/\$\{\{([\s\S]*?)\}\}/g)) {
    if (/\bsecrets\s*(\.(?!GITHUB_TOKEN\b)[A-Za-z_]|\[(?!\s*['"]GITHUB_TOKEN['"]))/.test(inner)) return true;
  }
  return false;
}

// Drops a YAML comment: a # after whitespace, outside a quoted scalar. A quote only
// opens a scalar where a value starts, so an apostrophe inside a word is plain text.
export function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quote === '"') { if (char === '\\') i++; else if (char === '"') quote = null; }
    else if (quote === "'") { if (char === "'") { if (line[i + 1] === "'") i++; else quote = null; } }
    else if ((char === '"' || char === "'") && /(^|[:\-[{,]\s*|^\s*)$/.test(line.slice(0, i))) quote = char;
    else if (char === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}

const KEY = /^\s*(-\s+)?("[^"]*"|'[^']*'|[A-Za-z0-9_.-]+)\s*:(\s|$)/;
const width = line => line.length - line.trimStart().length;

// Top-level entries of a flow collection: items of `[a, b]`, keys of `{a: x, b: y}`.
function flowEntries(text) {
  const entries = [];
  let depth = 0, token = '', mapping = false;
  const flush = () => {
    const item = token.trim(); token = '';
    if (!item) return;
    const key = mapping ? /^("[^"]*"|'[^']*'|[^:\s]+)\s*:/.exec(item)?.[1] : item;
    if (key) entries.push(unquote(key));
  };
  for (const char of text) {
    if (char === '[' || char === '{') { depth++; if (depth === 1) mapping = char === '{'; else token += char; }
    else if (char === ']' || char === '}') { depth--; if (depth === 0) flush(); else token += char; }
    else if (char === ',' && depth === 1) flush();
    else if (depth >= 1) token += char;
  }
  return entries;
}

// The events a workflow triggers on: `on: x`, a flow list or mapping, or a block of keys
// or items. YAML 1.1 parsers read a bare `on` as true, so GitHub also accepts `true:`.
export function workflowEvents(lines) {
  const start = lines.findIndex(line => /^("on"|'on'|on|true)\s*:/.test(line));
  if (start < 0) return [];
  const rest = lines[start].replace(/^("on"|'on'|on|true)\s*:/, '').trim();
  if (/^[[{]/.test(rest)) {
    // A flow collection runs until its brackets close, whatever the indentation.
    let text = '', depth = 0;
    for (const line of lines.slice(start)) {
      const part = text ? line : rest;
      text += ` ${part}`;
      for (const char of part) depth += char === '[' || char === '{' ? 1 : char === ']' || char === '}' ? -1 : 0;
      if (depth <= 0) break;
    }
    return flowEntries(text);
  }
  const section = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) continue;
    if (width(line) === 0 && !/^-\s/.test(line)) break;
    section.push(line);
  }
  if (rest) return [unquote(rest)];
  if (!section.length) return [];
  const indent = width(section[0]);
  const events = [];
  for (const line of section) {
    if (width(line) !== indent) continue;
    const item = /^\s*-\s+(.*)$/.exec(line)?.[1];
    if (item !== undefined) { const key = KEY.exec(item)?.[2]; events.push(unquote(key ?? item.trim())); continue; }
    const key = KEY.exec(line)?.[2];
    if (key) events.push(unquote(key));
  }
  return events;
}

// dependency-updates.md and previews.md: never pull_request_target. deployments.md,
// previews.md and mobile-baseline.md: a secret sits only in the env of the steps that
// use it, never in the workflow's or a job's env. Block-style YAML, as the templates use.
// The one exception is agent-permissions/weakened-checks.md's `weakened-checks.yml`,
// copied unchanged: it reads the pull request as git data only. Only its code lines
// count (comments and blank lines may differ), and the test keeps the digest in step.
export const WEAKENED_CHECKS_DIGEST = '09fae8363647cad9551e4b374c6a15bcfc282d1ba47b67f3c89d021547124c99';
export const workflowDigest = yaml => createHash('sha256')
  .update(yaml.replace(/^\uFEFF/, '').split(/\r?\n/).map(line => stripComment(line).trimEnd()).filter(Boolean).join('\n'))
  .digest('hex');
const trustedTarget = (name, yaml) => name === 'weakened-checks.yml' && workflowDigest(yaml) === WEAKENED_CHECKS_DIGEST;
export function workflowProblems(yaml, name) {
  const problems = [];
  const lines = yaml.replace(/^\uFEFF/, '').split(/\r?\n/).map(stripComment);
  if (workflowEvents(lines).includes('pull_request_target') && !trustedTarget(name, yaml)) problems.push('uses pull_request_target; Dependabot and fork runs must use pull_request');
  const blocks = [];
  let top = null, jobIndent = null, job = null, childIndent = null, block = null;
  const keyOf = line => unquote(KEY.exec(line)?.[2] ?? '') || null;
  for (const line of lines) {
    if (!line.trim()) continue;
    const w = width(line);
    if (block && w > block.indent) { block.text += `\n${line}`; continue; }
    block = null;
    if (w === 0) {
      top = keyOf(line); job = null; jobIndent = null;
      if (top === 'env') blocks.push(block = { owner: 'the workflow', indent: 0, text: line });
      continue;
    }
    if (top !== 'jobs') continue;
    jobIndent ??= w;
    if (w === jobIndent) { job = keyOf(line); childIndent = null; continue; }
    if (!job || w < jobIndent) continue;
    childIndent ??= w;
    if (w === childIndent && keyOf(line) === 'env') blocks.push(block = { owner: `job ${job}`, indent: w, text: line });
  }
  const owners = new Set(blocks.filter(x => readsSecret(x.text)).map(x => x.owner));
  for (const owner of owners) problems.push(`${owner} sets a secret in env; set it only in the env of the steps that use it`);
  return problems;
}

// releases.md: build numbers stay with EAS.
export function easJsonProblems(text) {
  let config;
  try { config = JSON.parse(text); } catch { return ['not valid JSON']; }
  return config?.cli?.appVersionSource === 'remote' ? [] : ['set "cli": { "appVersionSource": "remote" } so build numbers stay with EAS'];
}

// Drops // and /* */ comments outside string and template literals.
function stripJsComments(text) {
  let out = '', quote = null;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote) { out += char; if (char === '\\') out += text[++i] ?? ''; else if (char === quote) quote = null; continue; }
    if (char === '"' || char === "'" || char === '`') { quote = char; out += char; continue; }
    if (char === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue; }
    if (char === '/' && text[i + 1] === '*') { const end = text.indexOf('*/', i + 2); i = end === -1 ? text.length : end + 1; continue; }
    out += char;
  }
  return out;
}

const KEY_RE = name => `(?:\\b${name}|['"]${name}['"])\\s*:`;

// releases.md and mobile-distribution.md: a fingerprint runtime policy, and the variant
// read from APP_VARIANT. The policy may sit in app.json or in the dynamic config,
// which overrides it.
export function appConfigProblems({ appJson = null, configText = null }) {
  const problems = [];
  let policy;
  if (appJson !== null) {
    try { const json = JSON.parse(appJson); policy = (json?.expo ?? json)?.runtimeVersion?.policy; }
    catch { problems.push('app.json is not valid JSON'); }
  }
  const dynamic = configText === null ? '' : stripJsComments(configText);
  const policies = [...dynamic.matchAll(new RegExp(`${KEY_RE('runtimeVersion')}\\s*\\{[^}]*?${KEY_RE('policy')}\\s*['"\`]([^'"\`]*)['"\`]`, 'g'))].map(match => match[1]);
  const handSet = new RegExp(`${KEY_RE('runtimeVersion')}\\s*['"\`]`).test(dynamic);
  const fingerprint = (policy === 'fingerprint' || policies.includes('fingerprint')) && policies.every(value => value === 'fingerprint') && !handSet;
  if (!fingerprint) problems.push('set runtimeVersion { "policy": "fingerprint" }, never appVersion or a hand-set runtime');
  if (configText !== null && !/\bprocess\.env\.APP_VARIANT\b|\bprocess\.env\[\s*['"]APP_VARIANT['"]\s*\]/.test(dynamic)) {
    problems.push('pick the variant from process.env.APP_VARIANT');
  }
  return problems;
}

const blockOf = (lines, i) => {
  const out = [];
  for (const line of lines.slice(i + 1)) { if (!line.trim()) continue; if (width(line) <= width(lines[i])) break; out.push(line); }
  return out;
};
const scalar = value => unquote(value.trim());

// The jobs under the top-level `jobs:` key, each with the lines of its body.
function jobBlocks(lines) {
  const jobs = new Map();
  const start = lines.findIndex(line => /^jobs\s*:\s*$/.test(line));
  if (start < 0) return jobs;
  const body = blockOf(lines, start);
  if (!body.length) return jobs;
  const indent = width(body[0]);
  let current = null;
  for (const line of body) {
    if (width(line) === indent) { const key = KEY.exec(line)?.[2]; current = key ? unquote(key) : null; if (current) jobs.set(current, []); }
    else if (current) jobs.get(current).push(line);
  }
  return jobs;
}

// The GitHub Environment a job targets: its own `environment: x`, `{ name: x }` or a
// block with `name: x`, or `with: environment: x` when the job calls a reusable deploy
// workflow. A step's `with:` is deeper and does not count.
function jobEnvironment(body) {
  if (!body.length) return undefined;
  const indent = width(body[0]);
  const read = (lines, i, value) => {
    value = value.trim();
    if (value.startsWith('{')) return scalar(/\bname\s*:\s*("[^"]*"|'[^']*'|[^,}\s]+)/.exec(value)?.[1] ?? '');
    if (value) return scalar(value);
    for (const child of blockOf(lines, i)) { const name = /^\s*name\s*:(.*)$/.exec(child)?.[1]; if (name) return scalar(name); }
    return '';
  };
  for (let i = 0; i < body.length; i++) {
    if (width(body[i]) !== indent) continue;
    const own = /^\s*environment\s*:(.*)$/.exec(body[i]);
    if (own) return read(body, i, own[1]);
    if (/^\s*with\s*:\s*$/.test(body[i])) {
      const children = blockOf(body, i);
      const at = children.findIndex(line => width(line) === width(children[0]) && /^\s*environment\s*:/.test(line));
      if (at >= 0) return read(children, at, /^\s*environment\s*:(.*)$/.exec(children[at])[1]);
    }
  }
  return undefined;
}

const PRODUCTION_JOB = /(^|[-_])prod(uction)?($|[-_])/i;

// Each key with its whole value: a block scalar (`key: >-`) or a plain scalar that
// continues on deeper lines is joined into one text.
function keyedValues(lines) {
  const values = [];
  for (let i = 0; i < lines.length; i++) {
    const match = /^\s*(?:-\s+)?("[^"]*"|'[^']*'|[A-Za-z0-9_.-]+)\s*:(.*)$/.exec(lines[i]);
    if (!match) { if (values.length && width(lines[i]) > values[values.length - 1].indent) values[values.length - 1].text += ` ${lines[i].trim()}`; continue; }
    values.push({ key: unquote(match[1]), indent: width(lines[i]), text: match[2] });
  }
  return values;
}

// A `${{ }}` expression that picks a value by github.event_name (`event_name == 'x' &&
// a || b`). Naming the event in a value, and any `if:` condition, pass.
function picksByEvent(lines) {
  return keyedValues(lines).some(({ key, text }) => key !== 'if'
    && [...text.matchAll(/\$\{\{([\s\S]*?)\}\}/g)].some(([, inner]) => /\bgithub\.event_name\b/.test(inner) && /&&|\|\|/.test(inner)));
}

// deployments.md: deploys never cancel each other, every production job sets
// `environment: production`, and no value is picked by github.event_name. A reusable
// workflow (only workflow_call) inherits its caller's concurrency; one of its jobs
// binds the environment (a guard job beside it need not).
export function deployWorkflowProblems(yaml) {
  const problems = [];
  const lines = yaml.replace(/^\uFEFF/, '').split(/\r?\n/).map(stripComment);
  const entry = workflowEvents(lines).some(event => event !== 'workflow_call');
  const cancels = lines.flatMap(line => [...line.matchAll(/(?:^|[\s{,])cancel-in-progress\s*:\s*("[^"]*"|'[^']*'|\$\{\{.*?\}\}|[^,}\s]+)/g)].map(match => scalar(match[1])));
  if (cancels.some(value => value !== 'false')) problems.push('sets cancel-in-progress to something other than false; deploys never cancel each other');
  else if (entry && !cancels.length) problems.push('has no concurrency with cancel-in-progress: false; deploys never cancel each other');
  const jobs = jobBlocks(lines);
  if (entry) {
    const named = [...jobs].filter(([name]) => PRODUCTION_JOB.test(name));
    for (const [name, body] of named) if (jobEnvironment(body) !== 'production') problems.push(`job ${name} does not target environment: production`);
    if (!named.length && ![...jobs.values()].some(body => jobEnvironment(body) === 'production')) problems.push('no job targets environment: production');
  } else if (jobs.size && ![...jobs.values()].some(body => jobEnvironment(body))) {
    problems.push('no job binds an environment; set environment: ${{ inputs.environment }} on the deploy job');
  }
  if (picksByEvent(lines)) problems.push('picks a value by github.event_name; map each value to one name');
  return problems;
}

// The items of a block sequence starting after line `i` (a key such as `updates:`),
// each as its lines. YAML lets the dashes sit at the key's own indentation.
function sequenceItems(lines, i) {
  const items = [];
  const key = width(lines[i]);
  let dash = null;
  for (const line of lines.slice(i + 1)) {
    if (!line.trim()) continue;
    const w = width(line);
    const isDash = /^\s*-(\s|$)/.test(line);
    if (dash === null) { if (!isDash || w < key) break; dash = w; }
    if (w < dash || (w === dash && !isDash)) break;
    if (w === dash) items.push([line.replace(/^(\s*)-/, '$1 ')]); else items[items.length - 1].push(line);
  }
  return items;
}

// dependency-updates.md: every ecosystem entry ignores majors, with update-types.
export function dependabotProblems(yaml) {
  const problems = [];
  const lines = yaml.replace(/^\uFEFF/, '').split(/\r?\n/).map(stripComment);
  const at = lines.findIndex(line => /^updates\s*:\s*$/.test(line));
  if (at < 0) return problems;
  for (const item of sequenceItems(lines, at)) {
    const indent = width(item[0]);
    const own = item.filter(line => width(line) === indent);
    const name = scalar(own.map(line => /^\s*package-ecosystem\s*:(.*)$/.exec(line)?.[1]).find(x => x !== undefined) ?? 'an entry');
    const ignore = item.findIndex(line => width(line) === indent && /^\s*ignore\s*:\s*$/.test(line));
    const items = ignore < 0 ? [] : sequenceItems(item, ignore).map(x => x.join('\n'));
    const ignoresMajors = items.some(text => /dependency-name\s*:\s*['"]?\*['"]?\s*(\n|$)/.test(text) && /version-update:semver-major/.test(text));
    if (!ignoresMajors) problems.push(`${name}: ignore dependency-name "*" with update-types ["version-update:semver-major"]; majors are planned work`);
  }
  return problems;
}

// previews.md: closing a PR always runs cleanup: the pull_request types include
// `closed`, and a job named for cleanup runs on it.
export function previewWorkflowProblems(yaml) {
  const problems = [];
  const lines = yaml.replace(/^\uFEFF/, '').split(/\r?\n/).map(stripComment);
  const on = lines.findIndex(line => /^("on"|'on'|on|true)\s*:\s*$/.test(line));
  const events = on < 0 ? [] : blockOf(lines, on);
  const pr = events.findIndex(line => width(line) === width(events[0]) && /^\s*['"]?pull_request['"]?\s*:/.test(line));
  const settings = pr < 0 ? [] : blockOf(events, pr);
  const at = settings.findIndex(line => width(line) === width(settings[0]) && /^\s*types\s*:/.test(line));
  let typesClosed = false;
  if (at >= 0) {
    const value = /^\s*types\s*:(.*)$/.exec(settings[at])[1].trim();
    if (value.startsWith('[')) {
      let text = value;
      for (let j = at + 1; !text.includes(']') && j < settings.length; j++) text += ` ${settings[j]}`;
      typesClosed = flowEntries(text).includes('closed');
    } else if (value) typesClosed = scalar(value) === 'closed';
    else typesClosed = sequenceItems(settings, at).some(item => /^\s*['"]?closed['"]?\s*$/.test(item[0]));
  }
  if (!typesClosed) { problems.push('pull_request types leave out closed; closing a PR must run cleanup'); return problems; }
  const cleanup = [...jobBlocks(lines)].filter(([name]) => /clean/i.test(name));
  const runsOnClosed = cleanup.some(([, body]) => body.join('\n').match(/github\.event\.action\s*==\s*['"]closed['"]/));
  if (!runsOnClosed) problems.push("no cleanup job runs on github.event.action == 'closed'; closing a PR must run cleanup");
  return problems;
}
