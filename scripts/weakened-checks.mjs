#!/usr/bin/env node
// Fails a pull request that weakens the project's own checks (developer-home
// toolkit/standards/agent-permissions.md): a new skipped or focused test, a deleted
// test file, a lowered coverage threshold, a lowered lint rule or a switched-off
// TypeScript strictness flag. The `allow-weaker-checks` label turns the failure into
// a warning for an intended change. The workflow runs the base branch's copy on the
// pull request's commits without running any of its code, so this file imports Node
// built-ins only and reads the diff with git alone.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LABEL = 'allow-weaker-checks';
const WORKFLOW = '.github/workflows/weakened-checks.yml';
export const CHECKER_FILES = ['scripts/weakened-checks.mjs', WORKFLOW];

const base = path => path.split('/').pop();
export const isTestFile = path =>
  /\.(test|spec)\.[cm]?[jt]sx?$/.test(path) || /(^|\/)(__tests__|tests?|e2e)\/.+\.[cm]?[jt]sx?$/.test(path)
  // Node's runner also finds `test.js`, `test-pay.js`, `pay-test.js` and `pay_test.js`.
  || /^(?:test|test-.+|.+[-_]test)\.[cm]?js$/.test(base(path));
// Node's names in TypeScript (`test-pay.ts`, `pay_test.mts`) count when the file imports `node:test`,
// so an app module such as `test-data.ts` stays out.
const isNodeTsName = path => /^(?:test|test-.+|.+[-_]test)\.[cm]?tsx?$/.test(base(path));
const importsNodeTest = text => /['"`]node:test['"`]/.test(text ?? '');
// A path without its script extension, so `a.test.ts` and `a.test.tsx` match.
const stem = path => path.replace(/\.[cm]?[jt]sx?$/, '');
// The module a colocated test covers: `src/a.test.ts` tests `src/a`.
const subject = path => stem(path).replace(/\.(test|spec)$|[-_]test$/, '').replace(/(^|\/)test-(?=[^/]+$)/, '$1');
const isCoverageConfig = path => /^(vitest|vite|jest)\.config\.(?:[cm]?[jt]s|json)$|^vitest\.(workspace|projects)\.[cm]?[jt]s$|^package\.json$/.test(base(path));
const isLintConfig = path => /^(biome\.jsonc?|\.eslintrc(\.(?:json|js|cjs|yaml|yml))?|eslint\.config\.[cm]?[jt]s|\.oxlintrc\.json|oxlint\.config\.[cm]?[jt]s)$/.test(base(path));
const isTsconfig = path => /^tsconfig[\w.-]*\.json$/.test(base(path));

// Every test call (`describe`, `it`, `test`, … and the `x`/`f` aliases), matched
// on code where each string is a `'#<n>'` placeholder and comments are gone.
// Group 1 is the alias prefix, 2 the base name, 3 the chain (`.each`, `.for`, `.skip`, …),
// so `xit.each(…)` reads like `it.skip.each(…)`.
// A modifier may take arguments when another one follows, `it.runIf(cond).skip(…)`,
// and the call may have type arguments, `it.each<[string, Partial<Record<K, () => V>>]>(…)`.
// A skipped or focused test function used without a call, `const itOnline = it.skip`.
// `xit`/`fit` only where a value goes (`= xit`, `? fit :`), so a `fit` variable is no helper.
const HELPER = /(?<![.\w$])(?:(?:describe|it|test|suite|context)(?:\s*\.\s*\w+)*?\s*\.\s*(skip|only|fixme|fails|failing)\b(?!\s*(?:[.(<\w'`]|=(?!=)))|(?<=(?:[^=!<>]=|[?:]|\|\|)\s*)([xf])(?:it|test|describe|context)\b(?!\s*(?:[.(<\w'`:]|=(?!=))))/g;
const CALL = /\b(?:(x|f)(?=(?:it|test|describe|context)\b))?(describe|it|test|suite|bench|context)((?:\s*\.\s*(?:concurrent|sequential|each|for|fails|failing|fail|serial|parallel|shuffle|skip|only|todo|skipIf|runIf|fixme)(?:\s*\((?:[^()]|\([^()]*\))*\)(?=\s*\.))?)*)(?:\s*<[\s\S]{0,300}?>)?\s*('#\d+'\s*)?\(/g;
// The top-level arguments of a call whose text starts just after its `(`.
const callArgs = rest => {
  const args = [];
  let depth = 0, current = '';
  for (const c of rest) {
    if (depth === 0 && c === ')') { if (current.trim()) args.push(current.trim()); return args; }
    if (depth === 0 && c === ',') { args.push(current.trim()); current = ''; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    current += c;
  }
  return null;
};
// A threshold: a number, a `const` naming one, or Vitest's `100: true` (all four at 100).
const COVERAGE = /["']?\b(lines|branches|functions|statements|100)\b["']?\s*:\s*(-?\d+(?:\.\d+)?|[A-Za-z_$][\w$]*)/g;
const METRICS = ['lines', 'branches', 'functions', 'statements'];
// A threshold in shorthand, `{ lines }`, read from the `const` of that name.
const SHORTHAND = /(?<=[{,]\s*)\b(lines|branches|functions|statements)\b(?=\s*[,}])/g;
const NUMBER_CONST = /(?<=\b(?:const|let|var)\s+|,\s*)([A-Za-z_$][\w$]*)\s*(?::\s*[\w$]+)?\s*=\s*(-?\d+(?:\.\d+)?)\s*(?=[;,\n]|$)/g;
// A rule set to a level, `{ level }` (Biome) or `[level, options]` (ESLint).
const LINT = /["']?(recommended|[@\w/-]+)["']?\s*:\s*(?:\{\s*["']?level["']?\s*:\s*|\[\s*)?(?:["'](error|warn|info|off|deny|allow)["']|(true|false))/g;
// Biome's `{ "level": … }`, wherever `level` sits in the rule's object.
const BIOME_LEVEL = /["']level["']\s*:\s*["'](error|warn|info|off)["']/g;
// Oxlint also spells them `deny` and `allow`.
const SEVERITY = { off: 0, allow: 0, info: 1, warn: 2, error: 3, deny: 3, false: 0, true: 3 };
// ESLint also takes 0, 1 and 2, bare or as `[2, options]`; only ESLint files use them.
const ESLINT_NUMBER = /["']?([@\w/-]+)["']?\s*:\s*\[?\s*([012])\b(?!\.)/g;
// ESLint rule names are kebab-case or `plugin/rule`, or one of the one-word core
// rules; other keys (`max`, `ignore`, `allow`) are rule options.
const ONE_WORD_RULES = new Set(['camelcase', 'complexity', 'curly', 'eqeqeq', 'indent', 'quotes', 'radix', 'semi', 'strict', 'yoda']);
const isEslintRule = key => /[-/]/.test(key) || ONE_WORD_RULES.has(key);
// Oxlint takes ESLint's shape: rule levels under a root `rules` (and `overrides`), plus `categories`.
const isOxlint = path => /^(?:\.oxlintrc\.json|oxlint\.config\.[cm]?[jt]s)$/.test(base(path));
const isEslint = path => isOxlint(path) || /^(\.eslintrc(\.(?:json|js|cjs|yaml|yml))?|eslint\.config\.[cm]?[jt]s)$/.test(base(path));
// Flags that weaken type checking when turned on.
const LOOSE = /["'](noCheck|allowUnreachableCode|allowUnusedLabels)["']\s*:\s*(true|false)/g;
const STRICT = /["'](strict\w*|noImplicit\w+|noUnchecked\w+|noUnused\w+|noFallthrough\w+|exactOptionalPropertyTypes|noPropertyAccessFromIndexSignature|useUnknownInCatchVariables|alwaysStrict)["']\s*:\s*(true|false)/g;

// Drops comment text from a config line: inline `/* … */`, a trailing `//`
// comment, and a line that continues a block comment.
const code = line => line
  .replace(/\/\*.*?\*\//g, ' ')
  .replace(/^\s*\*(?!\/).*$|^\s*\/\*.*$/, '')
  .replace(/(^|[^:'"`\\])\/\/.*$/, '$1');
// Read a file selector as data. Keep nested arrays distinct and preserve order
// when a negation can undo an earlier match. Ignore formatting and trailing commas.
const selector = (text, start, raw) => {
  const tokens = /\s*("[^"]*"|[\[\],]|[^\s,\[\]}]+)/y;
  tokens.lastIndex = start;
  const stack = [];
  let match;
  while ((match = tokens.exec(text))) {
    const value = match[1];
    if (value === '[') { stack.push([]); continue; }
    if (value === ',') continue;
    let key;
    if (value === ']') {
      const items = stack.pop();
      if (!items) return;
      if (!items.some(item => item.startsWith('"!'))) items.sort();
      key = '[' + items.join(',') + ']';
    } else {
      key = JSON.stringify(raw.get(tokens.lastIndex - value.length) ?? value);
    }
    if (!stack.length) return key;
    stack.at(-1).push(key);
  }
};

// For each offset in `at` (ascending), the keys of the objects and arrays around
// it, outermost first, in one pass over `text`.
const keyPaths = (text, at, raw, lint) => {
  if (!at.length) return [];
  const stack = [], paths = [];
  let last = '', key = '', k = 0;
  for (let i = 0; i <= text.length && (k < at.length || lint); i++) {
    while (k < at.length && at[k] === i) { paths.push([...stack]); k++; }
    const c = text[i];
    // `key: {` names what it opens, and so does `const key = {` (also with a type,
    // `const key: Type = {`); only a `key:` can be a rule (`const strict = [` is not).
    if (c === ':') {
      let end = i - 1;
      while (end >= 0 && /\s/.test(text[end])) end--;
      key = (text[end] === '"' ? raw?.get(text.lastIndexOf('"', end - 1)) : undefined)
        ?? text.slice(Math.max(0, i - 200), i).match(/["']?([^"'\s{}[\],:=]+)["']?\s*$/)?.[1] ?? '';
      // Paths share stack entries: a selector after the rules still applies.
      const entry = stack.at(-1);
      if (entry?.type === '{' && (lint === 'eslint' ? ['files', 'ignores'].includes(key)
        : lint === 'biome' && entry.override && ['includes', 'include'].includes(key))) {
        entry[key] = selector(text, i + 1, raw);
      }
    }
    else if (c === '=' && !/[=!<>]/.test(text[i - 1] ?? '') && !/[=>]/.test(text[i + 1] ?? '')) {
      key = text.slice(Math.max(0, i - 200), i).match(/\b(?:const|let|var)\s+([\w$]+)\s*(?::[^=;]*)?$/)?.[1] ?? '';
    }
    else if (c === '[' || c === '{') stack.push({ key: last === ':' || last === '=' ? key : '', by: last, type: c, override: stack.at(-1)?.key === 'overrides' });
    else if (c === ']' || c === '}') stack.pop();
    if (c !== undefined && !/\s/.test(c)) last = c;
  }
  return paths;
};
const wholeCode = source => {
  const { code: sourceCode, strings, literals } = tokenize(source);
  // Keep the scanner's punctuation-free strings, but look up exact glob and
  // rule names by their opening quote. No placeholder can collide with a name.
  const raw = new Map();
  let shift = 0;
  const text = sourceCode.replace(/'#(\d+)'/g, (token, n, offset) => {
    raw.set(offset + shift, literals[n]);
    const masked = '"' + strings[n].replace(/[^\w@/.*?!-]/g, '_') + '"';
    shift += masked.length - token.length;
    return masked;
  });
  return { text, raw };
};

// Splits JavaScript source into code with strings replaced by `'#<n>'` and
// comments by a space, plus the strings' text. Template literals with `${}`
// keep their text; regex literals count as code (good enough for test files).
export function tokenize(source) {
  let out = '', i = 0;
  const strings = [], literals = [];
  // A `/` starts a regex literal after an operator, an opening bracket, a keyword or nothing.
  const regexAllowed = () => /(?:^|[(,=:[!&|?{};+\-*%~^<>]|\b(?:return|typeof|case|do|else|in|of|void|yield|await|throw|delete|new))\s*$/.test(out.slice(-40));
  // Where the regex literal starting at `start` ends, or -1 when the line has no
  // closing `/` (so it is a JSX closing tag or division, never a regex).
  const regexEnd = start => {
    let j = start + 1, inClass = false;
    while (j < source.length && source[j] !== '\n' && (inClass || source[j] !== '/')) {
      if (source[j] === '\\') j++;
      else if (source[j] === '[') inClass = true;
      else if (source[j] === ']') inClass = false;
      j++;
    }
    return source[j] === '/' ? j : -1;
  };
  while (i < source.length) {
    const c = source[i], next = source[i + 1];
    if (c === '/' && next === '/') { while (i < source.length && source[i] !== '\n') i++; out += ' '; }
    else if (c === '/' && next === '*') { const end = source.indexOf('*/', i + 2); i = end === -1 ? source.length : end + 2; out += ' '; }
    else if (c === '/' && !out.endsWith('<') && regexAllowed() && regexEnd(i) !== -1) {
      i = regexEnd(i) + 1;
      while (/[a-z]/i.test(source[i] ?? '')) i++;
      out += '/re/';
    } else if (c === "'" || c === '"' || c === '`') {
      let text = '', j = i + 1;
      while (j < source.length && source[j] !== c && (c === '`' || source[j] !== '\n')) {
        if (source[j] === '\\') { text += source[j + 1] ?? ''; j += 2; } else text += source[j++];
      }
      literals.push(source.slice(i + 1, j));
      i = j + 1;
      out += `'#${strings.push(text) - 1}'`;
    } else { out += c; i++; }
  }
  return { code: out, strings, literals };
}

// The test calls of a file in order, each with its name and marker (`skip`,
// `only` or none). A `.each(table)` call is named by the title after the table.
// The options object after a title, `it('pay', { skip: true }, run)`, from `at` on:
// `skip`, `only`, `todo` or `fails` set to `true` or a reason string at its top level.
const optionFlag = (text, at, strings = [], first = false) => {
  const start = text.slice(at, at + 200).match(first ? /^\s*\{/ : /^\s*,\s*\{/);
  if (!start) return undefined;
  let depth = 0, key = '', flag;
  for (let i = at + start[0].length - 1; i < text.length; i++) {
    const c = text[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (--depth === 0) return flag; }
    else if (depth === 1) {
      const m = /^(?:(only|skip|todo|fails)|'#(\d+)')\s*:\s*(?:true\b|'#\d+')/.exec(text.slice(i, i + 24));
      const key = m && (m[1] ?? strings[Number(m[2])]);
      // `only` wins, then a skip (`skip`, `todo`), then `fails`.
      const order = { only: 3, skip: 2, todo: 2, fails: 1 };
      if (m && key in order && !/[\w$]/.test(text[i - 1])) { if (!flag || order[key] > order[flag]) flag = key; i += m[0].length - 1; }
    }
  }
  return undefined;
};
// Where the call whose `(` is just before `at` closes, or the end of its first
// argument (the `,` or `)` after it): -1 when the file ends first.
const scanArgs = (text, at, first) => {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (depth === 0) return i; depth--; }
    else if (first && c === ',' && depth === 0) return i;
  }
  return -1;
};
// Where the `(` that matches the `)` at `close` is, or -1.
const openParen = (text, close) => {
  let depth = 0;
  for (let i = close; i >= 0; i--) {
    if (text[i] === ')') depth++;
    else if (text[i] === '(' && --depth === 0) return i;
  }
  return -1;
};
// What the code before `end` closes: an `if`/`switch` condition or `else` ('guard'),
// a loop head ('block'), a function head ('function'), or nothing.
const head = (text, end) => {
  const s = text.slice(0, end).replace(/\s+$/, '');
  if (/\b(?:else|catch|try|finally|do)$/.test(s)) return /\b(?:else|catch)$/.test(s) ? 'guard' : 'block';
  if (/=>$/.test(s)) return 'function';
  if (!s.endsWith(')')) return '';
  const open = openParen(s, s.length - 1);
  const before = s.slice(Math.max(0, open - 12), open);
  return /\b(?:if|switch|catch)\s*$/.test(before) ? 'guard' : /\b(?:for|while|with)\s*$/.test(before) ? 'block' : 'function';
};
// A runtime skip under `if (cond)` or in a `catch` (also `return test.skip()`, inside its braces after
// other statements, or in an `else`), after `&&`, `||`, `?` or a ternary's `:`, only skips where that holds.
// The braces around it count up to the function it is in.
const isGuarded = (text, at) => {
  const before = text.slice(0, at).replace(/(?:\s|\b(?:return|await|void)\b)*$/, '');
  if (/(?:&&|\|\||\?|:)$/.test(before) || head(before, before.length) === 'guard') return true;
  let depth = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    const c = before[i];
    if (c === '}') depth++;
    else if (c === '{' && depth-- === 0) {
      const kind = head(before, i);
      if (kind === 'guard') return true;
      if (kind === 'function') return false;
      depth = 0;
    }
  }
  return false;
};
const BASES = ['describe', 'it', 'test', 'suite', 'bench', 'context'];
// Other names for the test functions in this file: `import { test as setup }` and
// `const authed = test.extend(…)`.
const aliases = text => {
  const names = new Set();
  for (let round = 0; round < 3; round++) {
    const known = [...BASES, ...names].map(x => x.replace(/\$/g, '\\$')).join('|');
    for (const m of text.matchAll(new RegExp(`\\b(?:${known})\\s+as\\s+([\\w$]+)|\\b(?:const|let|var)\\s+([\\w$]+)\\s*=\\s*(?:${known})\\s*(?:\\.\\s*extend\\b|(?=[;\\n]))`, 'g'))) {
      const name = m[1] ?? m[2];
      if (!BASES.includes(name)) names.add(name);
    }
  }
  return [...names];
};
export function testCalls(source) {
  const { code: text, strings } = tokenize(source);
  const calls = [];
  // The test context's names: the first parameter of each test's callback (`it('pay', ctx => …)`).
  const contexts = new Set();
  // Names set to a string in this file: `const reason = 'flaky'; t.skip(reason)` skips with a description.
  const reasons = new Set([...text.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*'#\d+'\s*[;,\n]/g)].map(m => m[1]));
  // Node's runner has no runtime `test.skip(cond)`: there `test.skip(fn)` is always a skipped test.
  const nodeTest = strings.includes('node:test');
  const extra = aliases(text);
  // A test context named `context` (`it('pay', context => …)`) is no Mocha `context` suite.
  const contextParam = /(?<![.\w$])context\s*=>|[(,]\s*context\s*[,)]\s*(?:=>|\{)|[(,]\s*context\s*\??\s*:/.test(text);
  const bases = BASES.filter(x => !(contextParam && x === 'context'));
  const call = extra.length || contextParam ? new RegExp(CALL.source.replace('describe|context)', contextParam ? 'describe)' : 'describe|context)').replace('(describe|it|test|suite|bench|context)', `(${[...bases, ...extra].map(x => x.replace(/\$/g, '\\$')).join('|')})`), 'g') : CALL;
  for (const m of text.matchAll(call)) {
    const chain = m[3] ?? '';
    // The modifiers without their arguments, and the arguments of each.
    const names = [...chain.matchAll(/\.\s*(\w+)\s*(\((?:[^()]|\([^()]*\))*\))?/g)].map(x => ({ name: x[1], args: x[2] }));
    const has = name => names.some(x => x.name === name);
    const table = has('each') || has('for');
    // A tagged-template table, ``test.each`a | b`('title', fn)``, only follows `.each`.
    if (m[4] && !table) continue;
    const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 400);
    const last = names.at(-1);
    // `skipIf(cond)` / `runIf(cond)` last take the condition here and the title in the next call.
    const guardLast = last && (last.name === 'skipIf' || last.name === 'runIf') && !last.args;
    // Where the call that takes the title starts: after the table or guard call, however long.
    const restStart = m.index + m[0].length;
    const close = (table && !m[4]) || guardLast ? scanArgs(text, restStart) : -2;
    const next = close >= 0 ? text.slice(close + 1, close + 20).match(/^\s*\(/) : null;
    const titleStart = close === -2 ? restStart : next ? close + 1 + next[0].length : -1;
    const titleMatch = titleStart >= 0 ? text.slice(titleStart, titleStart + 40).match(/^\s*'#(\d+)'(?=\s*[,)+])/) : null;
    // Playwright's `test.skip('why')` alone is a runtime skip with a description, not a title.
    const described = titleMatch && (m[2] === 'test' || extra.includes(m[2])) && last && ['skip', 'fixme', 'fail'].includes(last.name) && !last.args && !table && !nodeTest
      && /^\s*,?\s*\)/.test(text.slice(titleStart + titleMatch[0].length, titleStart + titleMatch[0].length + 20));
    const title = titleMatch && !described ? Object.assign(titleMatch, { at: titleStart + titleMatch[0].length }) : null;
    // A guard skips for sure only with a literal: `skipIf(true)` or `runIf(false)`.
    const guardText = x => (x.args ? x.args.slice(1, -1) : (callArgs(rest) ?? []).join(',')).replace(/,\s*$/, '').trim();
    const guardSkips = names.some(x => (x.name === 'skipIf' && guardText(x) === 'true') || (x.name === 'runIf' && guardText(x) === 'false'));
    // Playwright's runtime skip, `test.skip(browserName === 'webkit', REASON)`,
    // `test.skip(({ isMobile }) => isMobile, 'why')` or `test.skip(cond)`, skips only where
    // the condition holds, so it is no marker. A skipped test declaration has a title
    // first and a function after it; `test.skip()` and `test.skip(true)` still count.
    const callEnd = last && ['skip', 'fixme', 'fail'].includes(last.name) && !last.args && !table && !title ? scanArgs(text, restStart) : -1;
    const args = callEnd >= 0 ? callArgs(text.slice(restStart, callEnd + 1)) : null;
    // A function first is Playwright's condition callback: outside node:test a declaration always has a
    // title. In node:test, `test.skip(function pay() {…})` is a skipped test.
    const isCondition = arg => !nodeTest && isFunction(arg);
    const isFunction = arg => /^(?:async\s+)?(?:function\b|(?:\([^()]*\)|[\w$]+)\s*=>)/.test(arg);
    // A bare name first (`it.skip(title, run)`) is a title unless a string reason follows.
    const plainName = arg => /^[\w$]+(?:\s*\.\s*[\w$]+|\[[^\]]*\])*$/.test(arg);
    const isReason = arg => /^'#\d+'$|^`/.test(arg) || (plainName(arg) && !isFunction(arg));
    // After a bare name, a string or a member (`reasons.mobile`) is a reason; a bare second name is a function.
    // A title built with `+` from a string (`row.name + ' works'`), without a comparison, is a title.
    const builtTitle = arg => /'#\d+'|`/.test(arg) && /\+/.test(arg) && !/[=!<>&|?]/.test(arg);
    const conditional0 = !nodeTest && !!args && args.length >= 1 && !(args.length === 1 && reasons.has(args[0])) && args.length <= 2 && args[0] !== 'true' && !/^`|^'#\d+'$/.test(args[0]) && !builtTitle(args[0]) && !isFunction(args[0])
      && (args.length === 1 || (/^[\w$]+$/.test(args[0]) ? (/^'#\d+'$|^`|[.[]/.test(args[1]) || reasons.has(args[1])) && !isFunction(args[1]) : plainName(args[0]) ? /^'#\d+'$|^`/.test(args[1]) || reasons.has(args[1]) : isReason(args[1]))) || (!!args && args.length >= 1 && isCondition(args[0]));
    // `if (isMobile) test.skip()` (also `test.skip(true, 'why')`, in braces or an `else`, or `cond && test.skip()`) skips only where the condition holds.
    const guarded = !!args && isGuarded(text, m.index);
    const conditional = conditional0 || guarded;
    // `fails`, `failing` and `fail` expect the test to fail, so a broken one passes.
    const skip = has('skip') || has('fixme');
    const fails = has('fails') || has('failing') || (has('fail') && !conditional);
    // Vitest's options, `it('pay', { skip: true }, run)`, also after a table's title.
    // With a name or member as the title (`describe(course.key, { skip: true }, …)`) too.
    // Also after a built title (`'handles ' + name`): the options follow the whole first argument.
    const firstEnd = titleStart >= 0 ? scanArgs(text, titleStart, true) : -1;
    // Node's options first, `test({ skip: true }, function pay() {…})`, named by the function.
    const lead = !title && close === -2 ? optionFlag(text, restStart, strings, true) : undefined;
    const option = lead ?? (firstEnd >= 0 && text[firstEnd] === ',' ? optionFlag(text, firstEnd, strings) : undefined);
    const fnName = !title && close === -2 ? text.slice(restStart, restStart + 400).match(/^\s*(?:\{(?:[^{}]|\{[^{}]*\})*\}\s*,\s*)?(?:async\s+)?function\s*\*?\s*([\w$]+)/)?.[1] : undefined;
    // `test.todo('pay', run)` keeps a written test from failing; a bare `it.todo('pay')` is a placeholder.
    // An options object alone (`test.todo('pay', { timeout: 1 })`) is still a placeholder.
    const afterOptions = firstEnd >= 0 && text[firstEnd] === ',' && /^\s*\{/.test(text.slice(firstEnd + 1, firstEnd + 200)) ? scanArgs(text, firstEnd + 1, true) : firstEnd;
    const param = (afterOptions >= 0 && text[afterOptions] === ',' ? text.slice(afterOptions + 1, afterOptions + 120) : !title && close === -2 ? text.slice(restStart, restStart + 120) : '')
      .match(/^\s*(?:async\s+)?(?:function\b\s*\*?\s*[\w$]*\s*)?\(?\s*([\w$]+)\s*\??\s*[,)=:]/);
    // A table's callback takes the row first (`it.each(players)('next', player => …)`), not the context.
    const ctxName = param && !table && !['async', 'function'].includes(param[1]) ? param[1] : undefined;
    if (ctxName) contexts.add(ctxName);
    // `test.for(rows)('pay', (row, ctx) => …)` passes the context second; the row may be typed, `([a, b]: [number, number], ctx)`.
    const forText = table && has('for') && afterOptions >= 0 && text[afterOptions] === ',' ? text.slice(afterOptions + 1, afterOptions + 400) : '';
    const second = forText.match(/^\s*(?:async\s+)?(?:function\b\s*\*?\s*[\w$]*\s*)?\(\s*(?:[\w$]+|\[[^\[\]]*\]|\{[^{}]*\})\s*(?::\s*(?:[^,()[\]<>{}]|\[[^\[\]]*\]|<[^<>]*>|\{[^{}]*\})+)?,\s*(\{[^{}]*\}|[\w$]+)\s*\??\s*[,)=:]/);
    // `({ skip }) =>` on the test's own context, not a table row's `({ skip }) =>`.
    const paramText = afterOptions >= 0 && text[afterOptions] === ',' ? text.slice(afterOptions + 1, afterOptions + 400) : !title && close === -2 ? text.slice(restStart, restStart + 400) : '';
    const firstDestructure = !table ? paramText.match(/^\s*(?:async\s+)?(?:function\b\s*\*?\s*[\w$]*\s*)?\(\s*\{([^{}]*)\}/)?.[1] : undefined;
    // Playwright's TestInfo, `async ({ page }, info) => …`, by any name.
    const info = !table && !nodeTest ? paramText.match(/^\s*(?:async\s+)?\(\s*\{[^{}]*\}\s*(?::\s*[^,()]+)?,\s*([\w$]+)\s*\??\s*[,)=:]/)?.[1] : undefined;
    // A test with a callback is a declaration even with a computed title, `it(name, ctx => …)`.
    // Also with no parameter, `it.skip(name, () => check(spec))`.
    const decl = titleStart >= 0 && !title && (!!(ctxName || firstDestructure || info || second) || /^\s*(?:async\s+)?(?:function\b|\([^()]*\)\s*=>|[\w$]+\s*=>)/.test(paramText));
    const ownSkip = [firstDestructure, second?.[1]].some(d => d && /(?<![.\w$:])skip\b/.test(d.replace(/:\s*[\w$]+/g, '')));
    if (second && !second[1].startsWith('{')) contexts.add(second[1]);
    const ctx = ctxName ?? (second && !second[1].startsWith('{') ? second[1] : undefined);
    const todo = has('todo') && (!title && close === -2 && (/^\s*(?:async\s+)?(?:function\b|(?:\([^()]*\)|[\w$]+)\s*=>)/.test(text.slice(restStart, restStart + 200)) || (nodeTest && /^\s*[\w$]+\s*\)/.test(text.slice(restStart, restStart + 100)))) || afterOptions >= 0 && text[afterOptions] === ',' && !/^\s*\)/.test(text.slice(afterOptions + 1, afterOptions + 50)));
    const marker = m[1] === 'x' ? 'skip' : m[1] === 'f' || has('only') || option === 'only' ? 'only' : (skip && !conditional) || todo || guardSkips || (option && option !== 'fails') ? 'skip' : fails || option === 'fails' ? 'fails' : '';
    // `xit`/`fdescribe` are named as `it`/`describe`, so `xit` → `it.skip` is the same skip.
    const kind = m[2];
    calls.push({ name: `${kind} ${title ? strings[Number(title[1])] : fnName ?? ''}`, marker, at: m.index, end: scanArgs(text, titleStart >= 0 ? titleStart : restStart), ctx, ownSkip, info, decl });
  }
  // A runtime skip belongs to the test declared before it, so moving it to another test counts.
  const declared = calls.filter(c => !/ $/.test(c.name) || c.decl);
  // The innermost test whose call is still open there, so `t.skip()` after a closed subtest is the parent's.
  const enclosing = at => declared.filter(c => c.at < at && (c.end < 0 || at < c.end));
  const ownerOf = at => enclosing(at).at(-1) ?? declared.filter(c => c.at < at).at(-1);
  // A parent's context (`t.skip()` inside `t.test('inner', sub => …)`) still skips the parent.
  const ctxOf = (at, name, key = 'ctx') => [ownerOf(at), ...enclosing(at)].some(c => c?.[key] === name);
  // Named with its suites, so a skip moved between two `it('works')` in different suites counts.
  const owner = at => { const open = enclosing(at); return `context skip in ${open.length ? open.map(c => c.name).join(' > ') : ownerOf(at)?.name ?? ''}`; };
  // So does Playwright's untitled `test.skip()` inside a test.
  for (const c of calls) if (c.marker && / $/.test(c.name) && !c.decl) c.name = owner(c.at);
  for (const m of text.matchAll(HELPER)) calls.push({ name: 'helper', marker: m[1] === 'only' || m[2] === 'f' ? 'only' : /^fail/.test(m[1] ?? '') ? 'fails' : 'skip' });
  // Vitest's `ctx.skip()` / `ctx.skip('why')` inside a test always skips it; `ctx.skip(cond, 'why')` does not.
  // A lone name counts when the file sets it to a string: `const reason = 'flaky'; t.skip(reason)`.
  const own = new Set([...bases, ...extra]);
  const always = m => m.at(-1) === undefined || reasons.has(m.at(-1));
  // Node's `t.todo()` / `t.todo('why')` too: the test still runs, but its failure no longer counts.
  // Vitest's `beforeEach(ctx => ctx.skip())` skips each test it runs for.
  // Only inside the hook's own callback: a table row's `({ skip })` elsewhere is the row's.
  const hookRanges = [];
  for (const m of text.matchAll(/\bbeforeEach\s*\(\s*(?:async\s+)?(?:function\b\s*[\w$]*\s*)?(?:\(?\s*([\w$]+)\s*\??\s*[,)=:]|\(\s*\{([^{}]*)\})/g)) {
    if (m[1]) contexts.add(m[1]);
    const open = text.indexOf('(', m.index);
    hookRanges.push({ name: m[1], skip: !!m[2] && /(?<![.\w$:])skip\b/.test(m[2]), from: m.index, to: scanArgs(text, open + 1) });
  }
  const inHook = (at, test) => hookRanges.some(h => h.from < at && (h.to < 0 || at < h.to) && test(h));
  // Only on a test context: `player.skip()` or `task.todo()` in a test is the app's own method.
  // The context is the enclosing test's own parameter, so `task` in one test is not a local `task` in another.
  for (const m of text.matchAll(/(?<![.\w$])([\w$]+)\s*\.\s*(?:skip|todo)\s*\(\s*(?:\)|'#\d+'\s*,?\s*\)|true\b|([\w$]+)\s*,?\s*\))/g)) if (!own.has(m[1]) && (ctxOf(m.index, m[1]) || ctxOf(m.index, m[1], 'info') || inHook(m.index, h => h.name === m[1]) || m[1] === 'testInfo') && always(m) && !isGuarded(text, m.index)) calls.push({ name: owner(m.index), marker: 'skip' });
  const infoFromTest = [...text.matchAll(/\{[^{}]*(?<![.\w$:])info\b[^{}]*\}\s*=\s*([\w$]+)/g)].some(m => own.has(m[1]));
  // Playwright's `test.info().skip()` / `.fixme()` / `.fail()`, and `testInfo.fixme()` / `testInfo.fail()`.
  for (const m of text.matchAll(/(?:(?<![.\w$])(?:([\w$]+)\s*\.\s*)?info\s*\(\s*\)\s*\.\s*(skip|fixme|fail)|(?<![.\w$])([\w$]+)\s*\.\s*(fixme|fail))\s*\(\s*(?:\)|'#\d+'\s*,?\s*\)|true\b|([\w$]+)\s*,?\s*\))/g))
    // `test.info()` on the test object (or an alias), not an app's `logger.info().skip()`; bare `info()` after `const { info } = test`.
    if (((m[2] && (m[1] ? own.has(m[1]) : infoFromTest)) || m[3] === 'testInfo' || (!!m[3] && ctxOf(m.index, m[3], 'info'))) && always(m) && !isGuarded(text, m.index)) calls.push({ name: owner(m.index), marker: (m[2] ?? m[4]) === 'fail' ? 'fails' : 'skip' });
  // The same with `skip` taken from the context, `({ skip }) => { skip() }`.
  // Only from the context: `({ skip }) =>` or `const { skip } = ctx`, not `const { skip } = room`.
  // Scoped to the test (or hook) whose own context it destructures.
  const fromContext = new Set(), hookFrom = [];
  for (const m of text.matchAll(/\{[^{}]*(?<![.\w$:])skip\b[^{}]*\}\s*=\s*([\w$]+)/g)) {
    const o = ownerOf(m.index);
    if (o && o.ctx === m[1]) fromContext.add(o);
    for (const h of hookRanges) if (h.name === m[1] && h.from < m.index && (h.to < 0 || m.index < h.to)) hookFrom.push(h);
  }
  for (const m of text.matchAll(/(?<![.\w$])skip\s*\(\s*(?:\)|'#\d+'\s*,?\s*\)|true\b|([\w$]+)\s*,?\s*\))/g)) if ((fromContext.has(ownerOf(m.index)) || inHook(m.index, h => h.skip || hookFrom.includes(h)) || ownerOf(m.index)?.ownSkip) && always(m) && !isGuarded(text, m.index)) calls.push({ name: owner(m.index), marker: 'skip' });
  return calls.map(({ name, marker }) => ({ name, marker }));
}

// Test calls that gained a marker: calls are aligned by name in order (longest
// common subsequence), so a skip moved to another test of the same name counts,
// and a skipped test that only moved does not.
export function addedMarkers(before, after) {
  const n = before.length, m = after.length;
  const found = [];
  const unmatchedBefore = [], unmatchedAfter = [];
  if (n * m > 4_000_000) { unmatchedBefore.push(...before); unmatchedAfter.push(...after); }
  else {
    const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
      table[i][j] = before[i].name === after[j].name ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (before[i].name === after[j].name) {
        // Any new marker counts: `only` → `skip` skips the test.
        if (after[j].marker && after[j].marker !== before[i].marker) found.push(after[j]);
        i++; j++;
      } else if (table[i + 1][j] >= table[i][j + 1]) unmatchedBefore.push(before[i++]);
      else unmatchedAfter.push(after[j++]);
    }
    unmatchedBefore.push(...before.slice(i)); unmatchedAfter.push(...after.slice(j));
  }
  for (const call of unmatchedAfter) {
    if (!call.marker) continue;
    const same = unmatchedBefore.findIndex(x => x.name === call.name && x.marker === call.marker);
    if (same === -1) found.push(call); else unmatchedBefore.splice(same, 1);
  }
  // Tests with a computed title (`it(name, fn)`) share an empty name, so their order says nothing:
  // count them instead. A new `it.skip(name, fn)` counts; one that only moved past `it(title, fn)` does not.
  const count = (list, x) => list.filter(c => c.name === x.name && c.marker === x.marker).length;
  const seen = new Map();
  return found.filter(x => {
    if (!/ $/.test(x.name)) return true;
    const key = `${x.name}\0${x.marker}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    return seen.get(key) <= count(after, x) - count(before, x);
  });
}

// Parses `git diff --name-status -z -M` and `git diff --unified=0 -M` output. A
// patch is matched to its file by the exact `diff --git a/<from> b/<to>` header;
// a header it cannot match (a quoted path) comes back in `unmatched`.
export function parseDiff(nameStatus, patch) {
  const files = new Map(), headers = new Map(), unmatched = [];
  const parts = nameStatus.split('\0').filter(Boolean);
  for (let i = 0; i < parts.length;) {
    const status = parts[i++][0];
    const from = parts[i++];
    const to = status === 'R' || status === 'C' ? parts[i++] : from;
    const file = { status, from, path: to, added: [], removed: [] };
    files.set(to, file);
    headers.set(`diff --git a/${from} b/${to}`, file);
  }
  let current, hunk = false;
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) {
      current = headers.get(line); hunk = false;
      if (!current) unmatched.push(line);
    } else if (line.startsWith('@@')) hunk = true;
    else if (current && hunk && line.startsWith('+')) current.added.push(line.slice(1));
    else if (current && hunk && line.startsWith('-')) current.removed.push(line.slice(1));
  }
  return Object.assign([...files.values()], { unmatched });
}

// A helper can leave a test directory only when neither revision runs anything
// at load. Strip types with Node's parser, never import or evaluate PR code.
function declarationsOnly(source, path) {
  if (!source || /<!--|-->|\\u|[^\x00-\x7f]/.test(source)) return false;
  const js = path.endsWith('ts') ? nodeModule.stripTypeScriptTypes(source) : source;
  const tokens = [];
  for (const match of js.matchAll(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|[a-zA-Z_$][\w$]*|\d+(?:\.\d+)?|\S/g)) {
    const part = match[0];
    if (part.startsWith('//') || part.startsWith('/*')) continue;
    // Avoid mistaking braces in a regular expression for a function boundary.
    if (part === '/' && /^[^\r\n]*\//.test(js.slice(match.index + 1))) return false;
    if (part === '`' || part === '\\' || part === '"' || part === "'") return false;
    tokens.push(part);
  }
  let at = 0;
  const take = word => tokens[at] === word && ++at;
  const name = () => /^[a-zA-Z_$]/.test(tokens[at] ?? '') && ++at;
  const atom = () => /^['"\d]/.test(tokens[at] ?? '') && ++at;
  const literal = () => {
    if (take('-')) return /^\d/.test(tokens[at] ?? '') && ++at;
    if (atom() || take('true') || take('false') || take('null')) return true;
    const end = take('[') ? ']' : take('{') ? '}' : '';
    if (!end) return false;
    while (!take(end)) {
      if (end === '}' && (!(atom() || name()) || !take(':'))) return false;
      if (!literal() || (!take(',') && tokens[at] !== end)) return false;
    }
    return true;
  };
  const group = (open, close) => {
    if (!take(open)) return false;
    let depth = 1;
    while (depth && at < tokens.length) {
      const t = tokens[at++];
      if (t === open) depth++;
      if (t === close) depth--;
    }
    return depth === 0;
  };
  let declarations = 0;
  while (at < tokens.length) {
    if (take(';')) continue;
    take('export');
    if (take('function')) {
      if (!name() || !group('(', ')') || !group('{', '}')) return false;
    } else if (!take('const') || !name() || !take('=') || !literal()) return false;
    declarations++;
  }
  return declarations > 0;
}

// Read only leading static imports and re-exports. Stop at any other syntax,
// so text inside a template, expression or comment cannot supply an importer.
function* relativeImports(source) {
  const statement = /\s*(?:\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/|(?:import|export)\s+(?:([\w$*,\s{}]+?)\bfrom\s*)?(['"])([^'"\\\r\n]+)\2\s*;?)/y;
  let m;
  while ((m = statement.exec(source))) {
    const bindings = m[1]?.trim();
    if (!bindings || /^type[\s{*]/.test(bindings) || !/^\.\.?\//.test(m[3])) continue;
    if (bindings.startsWith('{') && !bindings.slice(1, -1).split(',').some(b => b.trim() && !/^type\s/.test(b.trim()))) continue;
    yield m[3];
  }
}

function importedFixture({ from, path, before, after }, head, cwd, show) {
  if (isTestFile(base(from)) || isNodeTsName(from)) return false;
  if (![from, path].every(p => /\.[cm]?[jt]s$/.test(p) && !/\.d\.[cm]?ts$/.test(p))) return false;
  try {
    if (!declarationsOnly(before, from) || !declarationsOnly(after, path)) return false;
    const tree = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).split('\0').filter(Boolean);
    const root = stem(path);
    const paths = new Set(tree('ls-tree', '-rz', '--name-only', head));
    const sibling = ['', '.js', '.jsx', '.ts', '.tsx', '.d.ts', '.mjs', '.mts', '.d.mts', '.cjs', '.cts', '.d.cts', '.json', '.node']
      .some(ext => root + ext !== path && paths.has(root + ext));
    const users = tree('grep', '-lzF', '--no-textconv', '-e', base(stem(path)), head, '--', '*.ts', '*.js', '*.mts', '*.cts', '*.mjs', '*.tsx', '*.jsx');
    for (const user of users) {
      const file = user.slice(head.length + 1);
      if (file === path || /\.d\.[cm]?ts$/.test(file)) continue;
      for (const spec of relativeImports(show(user))) {
        const target = posix.join(posix.dirname(file), spec);
        if (target === path && (path.endsWith('ts') || !sibling)) return true;
        if (sibling) continue;
        if (target === root && /\.(js|ts)$/.test(path)) return true;
        if (path.endsWith('ts') && target === path.replace(/(\.[cm]?)ts$/, '$1js')) return true;
      }
    }
  } catch { /* Missing parser, unsupported syntax or unreadable Git data. */ }
  return false;
}

export function findWeakening(files, fixture = () => false) {
  const findings = [];
  const add = (path, message) => findings.push({ path, message });
  for (const header of files.unmatched ?? []) add(header.slice('diff --git '.length), 'cannot match this diff to a file; rename it or review it by hand');
  const sideText = (f, side) => f[side] ?? (f[side === 'before' ? 'removed' : 'added'] ?? []).join('\n');
  const isTest = (path, ...texts) => isTestFile(path) || (isNodeTsName(path) && texts.some(importsNodeTest));
  const created = new Set(files.filter(f => (f.status === 'A' || f.status === 'R') && isTest(f.path, sideText(f, 'after'))).map(f => stem(f.path)));
  const deleted = new Set(files.filter(f => f.status === 'D').map(f => stem(f.from)));
  // A test deleted with the module it covers, or replaced by the same test under
  // another extension (`.ts` to `.tsx`), is not a lost check. The replacement is
  // compared as a new file, so a skip in it still counts.
  const replaced = from => created.has(stem(from)) || (subject(from) !== stem(from) && deleted.has(subject(from)));
  // Whole files when git gives them, so a value on a line apart from its key counts.
  // A YAML ESLint config writes severities bare (`no-console: error`, `- warn`): quote
  // them and fold a block list's first item into its key, as in JSON.
  const yaml = (path, text) => !/\.ya?ml$/.test(path) ? text : text
    .replace(/(^|\s)#.*$/gm, '$1')
    .replace(/:\s*\n\s*-\s*(error|warn|off|[012])\b/g, ': $1')
    .replace(/(:\s*\[?\s*)(error|warn|off)\b(?=\s*(?:$|,|\]))/gm, '$1"$2"');
  const chunks = (file, side) => file[side] !== undefined ? [wholeCode(yaml(file.path, file[side]))] : file[side === 'before' ? 'removed' : 'added'].map(line => ({ text: code(yaml(file.path, line)) }));
  for (const file of files) {
    const { status, from, path, added, removed } = file;
    if (CHECKER_FILES.includes(from) && (status === 'D' || status === 'R')) add(from, 'removes the weakened-checks check');
    // The workflow runs from the pull request (`pull_request`), so an edit of it could loosen the check it runs.
    else if (from === WORKFLOW && status === 'M') add(from, 'changes the weakened-checks workflow');
    const beforeText = sideText(file, 'before'), afterText = sideText(file, 'after');
    if (status === 'D' && isTest(from, beforeText)) { if (!replaced(from)) add(from, 'deletes a test file'); continue; }
    // `.test.`/`.spec.` is what the runners' default include matches, also under `tests/`.
    const named = p => /\.(test|spec)\.[cm]?[jt]sx?$/.test(p);
    // Runners often match only one of them (`testMatch: ['**/*.test.ts']`), so `.test` ↔ `.spec` counts too.
    const kindOf = p => p.match(/\.(test|spec)\.[cm]?[jt]sx?$/)?.[1];
    const test = isTest(path, afterText, beforeText);
    const moved = status === 'R' && isTest(from, beforeText) && (!test || (named(from) && kindOf(from) !== kindOf(path)));
    if (moved && !fixture(file)) add(from, `moves a test file out of the test paths (to ${path})`);
    for (const kind of [isCoverageConfig, isLintConfig, isTsconfig]) if (status === 'R' && kind(from) && !kind(path)) add(from, `renames a check config so it no longer applies (to ${path})`);
    if (test || moved) {
      // Whole files when git gives them, so a name on an unchanged line still counts.
      const fresh = addedMarkers(testCalls(file.before ?? removed.join('\n')), testCalls(file.after ?? added.join('\n')));
      if (fresh.length) add(path, `adds skipped or focused test(s): ${fresh.map(x => `${x.marker} "${x.name.replace(/^\S+ /, '')}"`).join(', ')}`);
    }
    if (isCoverageConfig(path)) {
      // Thresholds can sit in several scopes (global, per path): each side keeps
      // every value, compared highest first.
      const values = text => {
        const map = new Map();
        for (const { text: chunk, raw } of text) {
          const found = [...chunk.matchAll(COVERAGE), ...[...chunk.matchAll(SHORTHAND)].map(m => Object.assign([m[0], m[1], m[1]], { index: m.index }))]
            .sort((a, b) => a.index - b.index);
          const paths = keyPaths(chunk, found.map(m => m.index), raw);
          const consts = new Map([...chunk.matchAll(NUMBER_CONST)].map(m => [m[1], Number(m[2])]));
          // Keyed by scope (`global`, `./src/core/`, …), so a new scope cannot mask a lowered one.
          // The nearest named object only (`const thresholds = {` keeps `thresholds`).
          found.forEach((m, i) => {
            // Reporter options, `reporters: [['custom', { lines: 20 }]]`, are no threshold.
            if (paths[i].some(x => /^(?:coverageR|r)eporters?$/.test(x.key ?? ''))) return;
            const named = paths[i].filter(x => x.key).at(-1);
            const scope = named ? ` in ${named.key}` : '';
            // A value it cannot read (`lines: process.env.X`) is no threshold: losing a
            // readable one to it counts as removing it.
            const value = /^-?\d/.test(m[2]) ? Number(m[2]) : consts.get(m[2]);
            const set = (name, v) => map.set(name + scope, [...(map.get(name + scope) ?? []), v]);
            if (m[1] === '100') { if (m[2] === 'true') for (const name of METRICS) set(name, 100); }
            else if (value !== undefined) set(m[1], value);
          });
        }
        for (const list of map.values()) list.sort((a, b) => strength(b) - strength(a));
        return map;
      };
      // Jest reads a negative threshold as a most-uncovered count; 0 turns it off.
      const strength = v => v === 0 ? -Infinity : v;
      const before = values(chunks(file, 'before')), after = values(chunks(file, 'after'));
      // Vitest's `perFile: true` holds each file to the thresholds, not only the total.
      const perFile = side => chunks(file, side).map(c => c.text).join('\n').match(/\bperFile['"]?\s*:\s*true\b/g)?.length ?? 0;
      if (perFile('after') < perFile('before')) add(path, 'turns off per-file coverage thresholds');
      const metric = key => key.split(' ')[0];
      // Fails closed: a config file is code, so a scope may only keep or raise its
      // thresholds, and a new threshold (a new scope, a const, an override) for a
      // metric the file already guarded must be at least as strict as the strongest
      // old one. A per-path Jest threshold also takes its files out of `global`.
      for (const [key, was] of before) {
        const now = after.get(key) ?? [];
        if (now.length < was.length) add(path, `removes the coverage threshold ${key}: ${was.at(-1)}`);
        else { const i = was.findIndex((v, k) => strength(now[k]) < strength(v)); if (i !== -1) add(path, `lowers the coverage threshold ${key} from ${was[i]} to ${now[i]}`); }
      }
      const strongest = new Map();
      for (const [key, was] of before) if (strength(was[0]) > strength(strongest.get(metric(key)) ?? -Infinity)) strongest.set(metric(key), was[0]);
      for (const [key, now] of after) {
        const fresh = [...now];
        for (const v of before.get(key) ?? []) { const i = fresh.indexOf(v); if (i !== -1) fresh.splice(i, 1); }
        if (now.length <= (before.get(key) ?? []).length || !strongest.has(metric(key))) continue;
        const weak = fresh.find(v => strength(v) < strength(strongest.get(metric(key))));
        if (weak !== undefined) add(path, `adds the coverage threshold ${key}: ${weak} below ${strongest.get(metric(key))}`);
      }
      // Jest takes the files of a path threshold out of `global`, so a new path must
      // set every metric `global` sets.
      if (/^(jest\.config\.|package\.json$)/.test(base(path))) {
        const scopes = map => { const out = new Map(); for (const key of map.keys()) { const [m, , ...rest] = key.split(' '); const scope = rest.join(' '); out.set(scope, [...(out.get(scope) ?? []), m]); } return out; };
        // Every object directly under `coverageThreshold`, also an empty one (`'./src/': {}`).
        const paths = text => {
          const out = new Set();
          for (const { text: chunk, raw } of text) {
            const opens = [...chunk.matchAll(/\{/g)].map(m => m.index + 1);
            for (const stack of keyPaths(chunk, opens, raw)) {
              const [parent, self] = stack.slice(-2);
              if (parent?.key === 'coverageThreshold' && self?.by === ':' && self.key && self.key !== 'global') out.add(self.key);
            }
          }
          return out;
        };
        const was = scopes(before), now = scopes(after), wasPaths = paths(chunks(file, 'before'));
        const globalMetrics = now.get('global') ?? was.get('global') ?? [];
        for (const scope of paths(chunks(file, 'after'))) if (!wasPaths.has(scope) && !was.has(scope)) {
          const metrics = now.get(scope) ?? [];
          const missing = globalMetrics.filter(m => !metrics.includes(m));
          if (missing.length) add(path, `adds the Jest coverage path ${scope} without ${missing.join(', ')}, which global sets`);
        }
      }
    }
    if (isLintConfig(path)) {
      // Booleans count only for switches that turn whole rule sets on.
      // ESLint has no `info` level: there `info` is an option value (`allow: ['info']`).
      const level = (m, keys) => isEslint(path)
        ? (m[3] || m[2] === 'info' || !(isEslintRule(m[1]) || (isOxlint(path) && keys.includes('categories'))) ? undefined : SEVERITY[m[2]])
        : ((keys.length && !keys.includes('linter')) || (m[3] && !['recommended', 'enabled', 'all'].includes(m[1])) ? undefined : SEVERITY[m[2] ?? m[3]]);
      // Biome booleans count only under `linter` (not `vcs.enabled`, `formatter.enabled`, …);
      // a lone changed line, without its file, has no keys to tell.
      // Compare levels only within the same file scope.
      const levels = lines => {
        const map = new Map();
        const lint = isEslint(path) ? 'eslint' : 'biome';
        const put = (rule, level, parents) => {
          const entry = parents.findLast(x => lint === 'eslint' ? x.files || x.ignores : x.override);
          let scope = '';
          if (entry) scope = lint === 'eslint'
            ? [entry.files, entry.ignores && 'ignoring ' + entry.ignores].filter(Boolean).join(' ')
            : entry.includes ?? entry.include ?? 'override';
          const key = scope ? rule + ' in ' + scope : rule;
          map.set(key, [...(map.get(key) ?? []), level]);
        };
        // In ESLint, `'rule': [level, { option: … }]`: a key inside the options object
        // of a rule is no rule. `overrides: [{ rules: … }]` is no rule value.
        const inOptions = path => path.some((x, i) => x.type === '{' && path.slice(0, i).some((y, j) => y.type === '[' && y.by === ':' && isEslintRule(y.key) && path[j - 1]?.key === 'rules'));
        const collect = (pattern, read) => {
          for (const { text, raw } of lines) {
            const found = [...text.matchAll(pattern)];
            const paths = keyPaths(text, found.map(m => m.index), raw, raw && lint);
            found.forEach((m, i) => {
              if (lint === 'eslint' && inOptions(paths[i])) return;
              const keys = paths[i].map(x => x.key);
              const [rule, severity] = read(m, keys, raw?.get(m.index) ?? m[1]) ?? [];
              if (severity !== undefined) put(rule, severity, paths[i]);
            });
          }
        };
        if (lint === 'eslint') {
          collect(ESLINT_NUMBER, (m, keys, rule) => isEslintRule(m[1]) ? [rule, [0, 2, 3][m[2]]] : undefined);
        } else {
          // Biome's level belongs to the nearest named rule.
          collect(BIOME_LEVEL, (m, keys) => {
            const names = keys.filter(Boolean);
            if (!names.length || names.includes('linter')) return [names.at(-1) ?? '', SEVERITY[m[1]]];
          });
          const preset = name => name === 'all' ? SEVERITY.error + 1 : name === 'recommended' ? SEVERITY.error : SEVERITY.off;
          collect(/["']([\w-]+)["']\s*:\s*["'](all|recommended|none)["']/g, (m, keys, name) => {
            if (keys.includes('domains')) return ['domain ' + name, preset(m[2])];
          });
          collect(/["']preset["']\s*:\s*["'](\w+)["']/g, (m, keys) => {
            if (!keys.some(Boolean) || keys.includes('linter')) return ['recommended', preset(m[1])];
          });
        }
        collect(LINT, (m, keys, rule) => {
          if (lint === 'eslint' || !/level/.test(m[0])) return [rule, level(m, keys)];
        });
        for (const list of map.values()) list.sort((a, b) => b - a);
        return map;
      };
      const before = levels(chunks(file, 'before')), after = levels(chunks(file, 'after'));
      for (const [rule, was] of before) {
        const now = after.get(rule) ?? [];
        const kept = was.filter(v => v > 0);
        if (kept.length > now.length) add(path, `removes the lint setting ${rule}`);
        else if (kept.some((v, i) => now[i] < v)) add(path, `lowers the lint setting ${rule}`);
      }
      for (const [rule, now] of after) {
        const was = before.get(rule) ?? [];
        // What is left after taking out each level that was already there.
        const fresh = [...now];
        for (const v of was) { const i = fresh.indexOf(v); if (i !== -1) fresh.splice(i, 1); }
        if (now.length > was.length && fresh.some(v => v < SEVERITY.warn)) add(path, `adds the lint setting ${rule} below warn`);
      }
    }
    if (isTsconfig(path)) {
      // Whole files, so a flag whose value sits on the next line still counts.
      // Only the top-level `compilerOptions` (not `ts-node.compilerOptions`).
      const flags = side => {
        const map = new Map();
        for (const { text: chunk } of chunks(file, side)) {
          const found = [...chunk.matchAll(STRICT)];
          const paths = keyPaths(chunk, found.map(m => m.index));
          found.forEach((m, i) => { const keys = paths[i].map(x => x.key).filter(Boolean); if (!keys.length || keys.join('.') === 'compilerOptions') map.set(m[1], m[2] === 'true'); });
        }
        return map;
      };
      const before = flags('before'), after = flags('after');
      for (const [flag, on] of before) if (on && after.get(flag) !== true) add(path, `turns off the TypeScript flag ${flag}`);
      for (const [flag, on] of after) if (!on && !before.has(flag)) add(path, `turns off the TypeScript flag ${flag}`);
      const loose = side => {
        const map = new Map();
        for (const { text: chunk } of chunks(file, side)) {
          const found = [...chunk.matchAll(LOOSE)];
          const paths = keyPaths(chunk, found.map(m => m.index));
          found.forEach((m, i) => { const keys = paths[i].map(x => x.key).filter(Boolean); if (!keys.length || keys.join('.') === 'compilerOptions') map.set(m[1], m[2] === 'true'); });
        }
        return map;
      };
      // `allowUnreachableCode: false` makes an error of what is a hint when unset, so
      // each step from false to unset to true is weaker.
      // `noCheck` is off when unset, so only turning it on counts.
      const rank = (v, flag) => v === true ? 0 : v === false || flag === 'noCheck' ? 2 : 1;
      const wasLoose = loose('before'), nowLoose = loose('after');
      for (const flag of new Set([...wasLoose.keys(), ...nowLoose.keys()])) if (rank(nowLoose.get(flag), flag) < rank(wasLoose.get(flag), flag)) add(path, nowLoose.get(flag) ? `turns on the TypeScript flag ${flag}` : `removes the TypeScript flag ${flag}: false`);
    }
  }
  return findings;
}

export function weakenedChecks(baseRef, headRef = 'HEAD', cwd = process.cwd()) {
  // `--text`, `--no-textconv` and `--no-ext-diff` keep a pull request's
  // .gitattributes from hiding a patch or running a diff driver.
  const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--text', '-M', ...args, `${baseRef}...${headRef}`], { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const files = parseDiff(git('--name-status', '-z'), git('--unified=0'));
  const mergeBase = execFileSync('git', ['merge-base', baseRef, headRef], { cwd, encoding: 'utf8' }).trim();
  const show = spec => execFileSync('git', ['cat-file', 'blob', spec], { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  for (const file of files) if (!isTestFile(file.from) && file.status === 'D' && (isNodeTsName(file.from) || isLintConfig(file.from) || isCoverageConfig(file.from) || isTsconfig(file.from))) {
    // A deleted config (or Node test named like `test-pay.ts`) is read whole too, so a value on its own line still counts.
    file.before = show(`${mergeBase}:${file.from}`);
    file.after = '';
  }
  const testPath = path => isTestFile(path) || isNodeTsName(path);
  for (const file of files) {
    if (file.status === 'D') continue;
    // A rename out of test paths still needs both full versions for multiline skips.
    const movedTest = file.status === 'R' && testPath(file.from);
    if (!movedTest && !testPath(file.path) && !isLintConfig(file.path) && !isCoverageConfig(file.path) && !isTsconfig(file.path)) continue;
    file.after = show(`${headRef}:${file.path}`);
    file.before = file.status === 'A' ? '' : show(`${mergeBase}:${file.from}`);
  }
  return findWeakening(files, file => importedFixture(file, headRef, cwd, show));
}

if (process.argv[1] && realpathSync(resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  const [baseRef, headRef = 'HEAD'] = process.argv.slice(2);
  if (!baseRef || baseRef.startsWith('-')) {
    console.log('node scripts/weakened-checks.mjs <base> [head]  (WEAKENED_CHECKS_ALLOWED=true turns failures into warnings)');
    process.exit(baseRef === '--help' ? 0 : 1);
  }
  try {
    const findings = weakenedChecks(baseRef, headRef);
    const allowed = process.env.WEAKENED_CHECKS_ALLOWED === 'true';
    const annotate = process.env.GITHUB_ACTIONS === 'true';
    for (const { path, message } of findings)
      console.log(annotate ? `::${allowed ? 'warning' : 'error'} file=${path}::${message}` : `${allowed ? 'warn' : 'fail'}: ${path}: ${message}`);
    if (!findings.length) console.log('No weakened checks');
    else if (allowed) console.log(`The ${LABEL} label allows these changes.`);
    else console.log(`If a change is intended, explain it in the pull request and add the ${LABEL} label.`);
    process.exitCode = findings.length && !allowed ? 1 : 0;
  } catch (error) { console.error(`Weakened-checks check failed: ${error.message}`); process.exitCode = 1; }
}
