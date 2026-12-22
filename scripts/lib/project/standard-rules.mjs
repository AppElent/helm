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
export function workflowProblems(yaml) {
  const problems = [];
  const lines = yaml.replace(/^\uFEFF/, '').split(/\r?\n/).map(stripComment);
  if (workflowEvents(lines).includes('pull_request_target')) problems.push('uses pull_request_target; Dependabot and fork runs must use pull_request');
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
