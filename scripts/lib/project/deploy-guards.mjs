import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// deployments.md: every web deploy job's `Guard stale re-run` refuses a re-run that
// could deploy an older commit (APP-1916, APP-2254). The apps copy the guard from
// deploy-web.yml and own their copies, so check-project runs each copy against the
// simulated GitHub answers in SCENARIOS below instead of comparing text. A chained
// non-web job that follows deploy-chained.yml (mobile OTA) runs the same scenarios
// from Deploy, plus MANUAL_SCENARIOS for a manual run of its own workflow.
//
// A web deploy job is a job in a deploy*.yml workflow whose steps run
// `wrangler deploy`. It must carry the guard. Other guards, such as Convex dev's
// check of main's head or a mobile guard that predates deploy-chained.yml, are
// left alone.

const CURRENT = 'aaa1111';
const NEWER = 'bbb2222';
const OLDER = 'ccc3333';
const RUN = 10;
const run = (number, sha) => ({ run_number: number, head_sha: sha, event: 'push', head_branch: 'main' });

// Each scenario: what GitHub answers (`runs`: the push runs listing, null when the
// call fails; `head`: main's head commit, null when that call fails) and whether a
// re-run of run #10 on CURRENT may go on. A refusal must print a `::error::` that
// matches `reason`; `workflow` also requires it to name the listed workflow file.
export const SCENARIOS = [
  { name: 'a re-run of the current commit', runs: [run(RUN, CURRENT), run(9, OLDER)], allow: true },
  { name: 'a re-run when a newer run is of the same commit', runs: [run(11, CURRENT), run(RUN, CURRENT), run(9, OLDER)], allow: true },
  { name: 'a re-run when a newer commit has its own run', runs: [run(11, NEWER), run(RUN, CURRENT)], allow: false, reason: new RegExp(NEWER) },
  { name: 'a re-run when GitHub lists no push runs', runs: [], allow: false, reason: /no push runs|push history/i, workflow: true },
  { name: 'a re-run when the runs listing fails', runs: null, allow: false, reason: /could not (list|read)\b.*\bruns\b/i, workflow: true },
];

// A manual run of the chained workflow has no push runs of its own: only main's head
// decides. These keep that eligibility as deploy-chained.yml sets it.
export const MANUAL_SCENARIOS = [
  { name: 'a manual re-run at main\'s head, without push history', runs: [], head: CURRENT, allow: true },
  { name: 'a manual re-run once main has moved on', runs: [], head: NEWER, allow: false, reason: new RegExp(NEWER) },
  { name: 'a manual re-run when main\'s head cannot be read', runs: [], head: null, allow: false, reason: /could not\b.*\bhead\b/i },
];

const width = line => line.length - line.trimStart().length;
const isComment = line => line.trimStart().startsWith('#');
// A quoted YAML scalar's value: '' is one ' in single quotes.
const unquote = value => {
  const text = value.trim();
  if (/^'.*'$/s.test(text)) return text.slice(1, -1).replaceAll("''", "'");
  return text.replace(/^"(.*)"$/s, '$1');
};
const KEY = /^(\s*)(?:-\s+)?("[^"]*"|'[^']*'|[A-Za-z0-9_.-]+)\s*:(?:\s+(.*))?$/;

const valueOf = line => (KEY.exec(line)?.[3] ?? '').replace(/(^|\s+)#.*$/, '').trim();

// The lines after `lines[i]` that are deeper than it (blank and comment lines kept).
// YAML lets a key's sequence put its dashes at the key's own indentation.
function childLines(lines, i) {
  const out = [];
  const indent = width(lines[i]);
  const sequence = KEY.test(lines[i]) && !valueOf(lines[i]);
  for (const line of lines.slice(i + 1)) {
    const content = line.trim() && !isComment(line);
    if (content && width(line) < indent) break;
    if (content && width(line) === indent && !(sequence && /^\s*-(\s|$)/.test(line))) break;
    out.push(line);
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out;
}

// The keys at the first indentation of `lines`, each with its inline value and its
// child lines. A `- ` item counts its first key at the item's key column.
function mapping(lines) {
  const out = new Map();
  const first = lines.find(line => line.trim() && !isComment(line));
  if (!first) return out;
  const indent = width(first.replace(/^(\s*)-\s+/, (_, s) => `${s}  `));
  lines = lines.map((line, i) => (i === lines.indexOf(first) ? line.replace(/^(\s*)-\s+/, (_, s) => `${s}  `) : line));
  lines.forEach((line, i) => {
    if (!line.trim() || isComment(line) || width(line) !== indent) return;
    const match = KEY.exec(line);
    if (match) out.set(unquote(match[2]), { value: valueOf(line), children: childLines(lines, i) });
  });
  return out;
}

// A literal block scalar's text (`|`, `|-`), dedented, or the inline value. A folded
// one (`>`) joins its lines, so it is never run as written: callers reject it.
function scalarText(entry) {
  if (!entry) return undefined;
  if (!/^\|/.test(entry.value)) return unquote(entry.value);
  const body = entry.children;
  const indent = Math.min(...body.filter(line => line.trim()).map(width));
  return body.map(line => line.slice(indent)).join('\n');
}

// A condition's text, also folded (`>`, `>-`) or a plain or quoted scalar that
// continues on the next lines, whose line breaks are only spaces to an expression.
function conditionText(entry) {
  if (!entry || /^\|/.test(entry.value)) return scalarText(entry);
  const lines = entry.children.filter(line => line.trim() && !isComment(line)).map(line => line.trim());
  if (/^>/.test(entry.value)) return lines.join(' ');
  return lines.length ? unquote([entry.value, ...lines].join(' ')) : scalarText(entry);
}

// A block scalar's value as YAML gives it, line breaks and chomping included:
// `|` keeps breaks, `>` folds lines into spaces (blank lines stay breaks), and the
// value ends in one newline unless `-` strips it.
function blockValue(entry) {
  const header = /^([|>])\d?([+-]?)\d?/.exec(entry.value);
  const body = entry.children.filter(line => !isComment(line) || !line.trim());
  const indent = Math.min(...body.filter(line => line.trim()).map(width));
  const lines = body.map(line => line.slice(indent));
  let text = header[1] === '|' ? lines.join('\n') : lines.reduce((out, line, i) => {
    if (i === 0) return line;
    if (!line.trim()) return `${out}\n`;
    return out.endsWith('\n') || /^\s/.test(line) || /^\s/.test(lines[i - 1]) ? `${out}${out.endsWith('\n') ? '' : '\n'}${line}` : `${out} ${line}`;
  }, '');
  if (header[2] !== '-') text += '\n';
  return text;
}

// `{ A: b, C: d }` or a block mapping, as plain strings.
function envOf(entry) {
  const env = {};
  if (!entry) return env;
  if (entry.value.startsWith('{')) {
    for (const part of entry.value.replace(/^\{|\}$/g, '').split(',')) {
      const at = part.indexOf(':');
      if (at > 0) env[unquote(part.slice(0, at))] = unquote(part.slice(at + 1));
    }
    return env;
  }
  for (const [key, child] of mapping(entry.children)) env[key] = /^[|>]/.test(child.value) ? blockValue(child) : scalarText(child) ?? '';
  return env;
}

// The `- ` items of a block sequence under a key.
function items(lines) {
  const first = lines.find(line => line.trim() && !isComment(line));
  if (!first) return [];
  const dash = width(first);
  const out = [];
  for (const line of lines) {
    if (line.trim() && !isComment(line) && width(line) === dash && /^\s*-(\s|$)/.test(line)) out.push([line]);
    else if (out.length) out[out.length - 1].push(line);
  }
  return out;
}

// deployments.md: `Guard ref` checks the ref in the shell (APP-2331). GitHub
// expressions compare strings ignoring case, so `if: github.ref != 'refs/heads/main'`
// lets a branch named `Main` skip it, and `github.ref == 'refs/heads/main'` in a
// concurrency group puts that branch's run in main's queue unless the group also
// requires `github.ref_protected`.
// Each ref on a first attempt and a re-run: only main passes.
export const REF_SCENARIOS = ['refs/heads/main', 'refs/heads/Main', 'refs/heads/MAIN', 'refs/heads/feature', 'refs/heads/feature/main', 'refs/tags/main']
  .flatMap(ref => ['1', '2'].map(attempt => ({ name: `${ref} (attempt ${attempt})`, ref, attempt, runs: [], allow: ref === 'refs/heads/main' })));
// An expression on github.ref or github.ref_name against main, either way round.
const REF = String.raw`github\.ref(?:_name)?\b`;
const MAIN = String.raw`['"](?:refs/heads/)?main['"]`;
const compare = op => new RegExp(String.raw`${REF}\s*${op}\s*${MAIN}|${MAIN}\s*${op}\s*${REF}`, 'i');
const IS_MAIN = compare('==');
// An expression without its ${{ }} wrapper and parentheses, so `(github.ref)` and
// `!(a == b)` read as `github.ref` and `! a == b`.
const flat = text => text.replace(/^\s*\$\{\{([\s\S]*)\}\}\s*$/, '$1').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
// A step condition that refuses: != main, or a negated == main.
const REFUSES = new RegExp(`${compare('!=').source}|!\\s*(?:${IS_MAIN.source})`, 'i');

// Problems with one job's ref guards: every step named `Guard ref`, and any other
// step whose `if:` compares github.ref with main and whose run fails the job.
function refGuardProblems(steps) {
  const problems = [];
  for (const step of steps) {
    const named = step.name === 'Guard ref';
    if (!named && !(step.if && REFUSES.test(flat(step.if)) && /\bexit\s+[1-9]|^\s*(['"]?)false\1\s*$/m.test(step.runText ?? ''))) continue;
    const label = `"${step.name ?? 'a ref guard'}"`;
    if (step.if !== undefined) {
      problems.push(`${label} runs only if ${step.if}; expressions compare strings ignoring case, so a branch named Main skips it. Drop the if: and check "$GITHUB_REF" in the shell, as deploy-web.yml does`);
      continue;
    }
    if (step.folded) { problems.push(`${label} uses a folded run: >, which joins its lines; use run: |`); continue; }
    if (step.continueOnError && step.continueOnError !== 'false') problems.push(`${label} sets continue-on-error; a refusal must stop the job`);
    if (!tools()) { problems.push(`${label} cannot run without bash and jq on PATH`); continue; }
    for (const scenario of REF_SCENARIOS) {
      const outcome = runGuard(step.run ?? '', step.env, scenario, 'deploy.yml');
      if (outcome.error) problems.push(`${label} could not run for ${scenario.name} (${outcome.error.code ?? outcome.error.message})`);
      else if (scenario.allow && outcome.status !== 0) problems.push(`${label} refuses ${scenario.name}`);
      else if (!scenario.allow && outcome.status === 0) problems.push(`${label} lets ${scenario.name} through`);
      else if (!scenario.allow && !outcome.stdout.split('\n').some(line => line.startsWith('::error::'))) problems.push(`${label} fails ${scenario.name} without a ::error:: line`);
    }
    // One line per ref, not per attempt, when both attempts agree.
    for (let i = problems.length - 1; i > 0; i--) {
      const same = problems[i].replace(/ \(attempt 2\)/, '') === problems[i - 1].replace(/ \(attempt 1\)/, '');
      if (same) { problems[i - 1] = problems[i - 1].replace(/ \(attempt 1\)/, ''); problems.splice(i, 1); }
    }
  }
  return problems;
}

// Concurrency groups that send a run to main's group on a case-insensitive compare.
// Each group's whole expression is read: inline, flow-style or a block scalar.
export function concurrencyProblems(yaml) {
  const problems = [];
  const lines = yaml.replace(/^\uFEFF/, '').split(/\r?\n/);
  const groups = [];
  lines.forEach((line, i) => {
    if (isComment(line)) return;
    const key = KEY.exec(line);
    if (key && unquote(key[2]) === 'group') {
      const value = valueOf(line);
      groups.push(/^[>|]/.test(value) ? childLines(lines, i).filter(l => l.trim() && !isComment(l)).map(l => l.trim()).join(' ') : unquote(value));
    }
    for (const [, value] of line.matchAll(/[{,]\s*['"]?group['"]?\s*:\s*(\$\{\{.*?\}\}|'[^']*'|"[^"]*"|[^,}]+)/g)) groups.push(unquote(value));
  });
  for (const group of groups) {
    const expression = group.replace(/\s+/g, ' ').trim();
    const code = flat(expression);
    if (!IS_MAIN.test(code)) continue;
    // Protected only as a top-level conjunct, between && or first, read with its
    // parentheses kept: `(github.ref_protected || x)` lets x bypass it. Never
    // negated or compared, other than == true.
    const top = expression.replace(/^\s*\$\{\{([\s\S]*)\}\}\s*$/, '$1').trim().replace(/github\.ref_protected\s*==\s*true\b|\btrue\s*==\s*github\.ref_protected\b/g, 'github.ref_protected');
    const guarded = /(?:^|&&)\s*github\.ref_protected\s*&&/.test(top) && !/!\s*github\.ref_protected\b|\bgithub\.ref_protected\s*[!=]=|[!=]=\s*github\.ref_protected\b/.test(top.replace(/[()]/g, ' '));
    if (!guarded) problems.push(`concurrency group ${expression} compares github.ref ignoring case, so a branch named Main joins main's group; add && github.ref_protected, as deploy.yml does`);
  }
  return [...new Set(problems)];
}

// Every job with its if, environment, uses, with and steps: name, if, run, env,
// continue-on-error.
export function workflowSteps(yaml) {
  const lines = yaml.replace(/^\uFEFF/, '').split(/\r?\n/);
  const at = lines.findIndex(line => /^("jobs"|'jobs'|jobs)\s*:/.test(line));
  if (at < 0) return [];
  // A flow-style `jobs: {...}` is not read: one stand-in job carries its text, so the
  // unreadable-steps check below sees it.
  if (valueOf(lines[at])) return [{ job: 'jobs', text: lines.slice(at).join('\n'), env: {}, steps: [] }];
  return [...mapping(childLines(lines, at))].map(([job, entry]) => {
    const settings = mapping(entry.children);
    const steps = settings.has('steps') ? items(settings.get('steps').children).map(item => {
      const step = mapping(item);
      return {
        name: scalarText(step.get('name')),
        if: conditionText(step.get('if')),
        run: scalarText(step.get('run')),
        runText: [step.get('run')?.value ?? '', ...(step.get('run')?.children ?? [])].join('\n'),
        folded: /^>/.test(step.get('run')?.value ?? ''),
        uses: conditionText(step.get('uses')),
        command: conditionText(step.get('run')),
        id: scalarText(step.get('id')),
        env: envOf(step.get('env')),
        continueOnError: scalarText(step.get('continue-on-error')),
      };
    }) : [];
    return {
      job,
      text: [entry.value, ...entry.children].join('\n'),
      env: envOf(settings.get('env')),
      continueOnError: scalarText(settings.get('continue-on-error')),
      if: conditionText(settings.get('if')),
      environment: settings.has('environment'),
      uses: conditionText(settings.get('uses')),
      with: envOf(settings.get('with')),
      steps,
    };
  });
}

const DEPLOYS = /\b(wrangler\s+deploy|convex\s+deploy)\b/;
const WEB = /\bwrangler\s+deploy\b(?![^\n]*--dry-run)/;
const GUARD = 'Guard stale re-run';

// bash and jq from the host, found once. Nothing else from the host's PATH reaches a
// guard: it runs with a PATH of these, a fake `gh` and a failing `git`, an empty HOME
// and no inherited env, so a guard that calls pnpm, wrangler or curl by name fails
// here instead of acting. It is still the repository's own code, as CI runs it.
let hostTools;
function tools() {
  if (hostTools !== undefined) return hostTools;
  const found = spawnSync('bash', ['--noprofile', '--norc', '-c', 'command -v bash && command -v jq'], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } });
  const [bash, jq] = (found.stdout ?? '').trim().split('\n');
  hostTools = found.status === 0 && bash?.startsWith('/') && jq?.startsWith('/') ? { bash, jq } : null;
  return hostTools;
}

// Runs one guard script against one scenario with a fake `gh` and returns what it did.
// The fake answers the runs listing only for `workflowFile`, as GitHub would for the
// caller's file, and fails a listing of any other workflow.
export function runGuard(script, env, scenario, workflowFile) {
  const { bash, jq } = tools();
  const dir = mkdtempSync(join(tmpdir(), 'deploy-guard-'));
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    symlinkSync(bash, join(bin, 'bash'));
    symlinkSync(jq, join(bin, 'jq'));
    writeFileSync(join(dir, 'runs.json'), JSON.stringify({ total_count: scenario.runs?.length ?? 0, workflow_runs: scenario.runs ?? [] }));
    if (scenario.runs === null) writeFileSync(join(dir, 'runs-fail'), '');
    if (scenario.head === null) writeFileSync(join(dir, 'head-fail'), '');
    // `gh api ENDPOINT [--jq FILTER]`: the caller's push-runs listing and main's head
    // commit answer as GitHub would, with --jq applied; anything else is a 404.
    writeFileSync(join(dir, 'commit.json'), JSON.stringify({ sha: scenario.head ?? CURRENT }));
    writeFileSync(join(bin, 'gh'), `#!${bash}
printf '%s\\n' "$*" >> "${dir}/calls"
[ "$1" = api ] || { echo "unexpected gh call: $*" >&2; exit 9; }
endpoint=$2; shift 2; filter=
while [ $# -gt 0 ]; do case $1 in --jq) filter=$2; shift 2 ;; *) shift ;; esac; done
case "$endpoint" in
  "repos/AppElent/example/actions/workflows/${workflowFile}/runs?"*) [ -e "${dir}/runs-fail" ] && { echo "HTTP 403" >&2; exit 1; }; body="$(< "${dir}/runs.json")" ;;
  repos/AppElent/example/commits/main) [ -e "${dir}/head-fail" ] && { echo "HTTP 403" >&2; exit 1; }; body="$(< "${dir}/commit.json")" ;;
  *) echo "HTTP 404: Not Found ($endpoint)" >&2; exit 1 ;;
esac
if [ -n "$filter" ]; then jq -r "$filter" <<< "$body"; else printf '%s\\n' "$body"; fi
`);
    chmodSync(join(bin, 'gh'), 0o755);
    writeFileSync(join(bin, 'git'), `#!${bash}\necho "unexpected git call: $*" >&2\nexit 9\n`);
    chmodSync(join(bin, 'git'), 0o755);
    // Expressions have no value here: `${{ x }}` becomes a plain stand-in.
    const resolved = Object.fromEntries(Object.entries(env).map(([key, value]) => [key, String(value).replace(/\$\{\{[^}]*\}\}/g, 'value')]));
    const result = spawnSync(join(bin, 'bash'), ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
      cwd: dir,
      env: {
        ...resolved,
        PATH: bin,
        HOME: dir,
        GH_TOKEN: 'token',
        GITHUB_REPOSITORY: 'AppElent/example',
        GITHUB_WORKFLOW_REF: `AppElent/example/.github/workflows/${workflowFile}@refs/heads/main`,
        GITHUB_RUN_NUMBER: String(RUN),
        GITHUB_RUN_ATTEMPT: scenario.attempt ?? '2',
        GITHUB_SHA: CURRENT,
        GITHUB_REF: scenario.ref ?? 'refs/heads/main',
        GITHUB_REF_NAME: (scenario.ref ?? 'refs/heads/main').replace(/^refs\/(heads|tags)\//, ''),
        GITHUB_REF_TYPE: (scenario.ref ?? 'refs/heads/main').startsWith('refs/tags/') ? 'tag' : 'branch',
        GITHUB_OUTPUT: join(dir, 'output'),
        GITHUB_STEP_SUMMARY: join(dir, 'summary'),
        RUNNER_TEMP: dir,
      },
      encoding: 'utf8',
      timeout: 10_000,
    });
    let calls = [];
    try { calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').filter(Boolean); } catch {}
    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '', error: result.error, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// What is wrong with one scenario's outcome, or null.
function verdict(scenario, outcome, workflowFile) {
  if (outcome.error) return `could not run (${outcome.error.code ?? outcome.error.message})`;
  const errors = outcome.stdout.split('\n').filter(line => line.startsWith('::error::')).join('\n');
  if (scenario.allow) return outcome.status === 0 ? null : `refuses it${errors ? `: ${errors.slice(9, 160)}` : ''}`;
  if (outcome.status === 0) return 'lets it deploy';
  if (!errors) return 'fails it without a ::error:: line';
  if (!scenario.reason.test(errors)) return `fails it without naming the reason (${scenario.reason})`;
  if (scenario.workflow && !errors.includes(workflowFile)) return `fails it without naming ${workflowFile}`;
  return null;
}

// deployments.md: a job that deploys or publishes checks the ref in a shell
// `Guard ref` step (APP-2348). A job-level `if: github.ref == 'refs/heads/main'`
// compares strings ignoring case, so on its own it lets a branch named `Main` deploy.
// A job deploys when it uses a deployed GitHub Environment (production, staging,
// dev), runs a deploy or publish command (also the mobile-baseline publish-update.mjs),
// or calls a local workflow with such a job.
const DEPLOY_COMMAND = /\b(?:eas(?:-cli)?\s+update\b|node\s+(?:-(?!-?(?:c|check)\b)[-\w]+(?:=\S+)?\s+)*["']?[^\s"']*\b(?:publish-update|ota-publish)\.mjs\b|pnpm\s+(?:run\s+)?(?:deploy|ship|mobile:update)[:\w-]*(?=\s|$))/;
const DEPLOY_ACTION = /^cloudflare\/wrangler-action@/;
const DEPLOYED_ENVIRONMENT = /^(?:production|staging|dev)$|\$\{\{/i;
// `$NAME` and `${NAME}` from the step's env, so a preview Worker's name is read.
const expand = (text, env) => text.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (whole, key) => env[key] ?? whole);
// Whether one shell line deploys. A dry run, a pull-request Worker (`--name
// <worker>-pr-<n>`) and a Convex preview deployment do not.
function deployLine(line, env) {
  const wrangler = /\bwrangler\s+deploy\b(.*)$/.exec(line);
  if (wrangler && !/(?:^|\s)--dry-run\b/.test(wrangler[1])) {
    const name = /(?:^|\s)--name(?:=|\s+)(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(wrangler[1]);
    if (!name || !/-pr-/.test(expand(name[1] ?? name[2] ?? name[3], env))) return true;
  }
  const convex = /\bconvex\s+deploy\b(.*)$/.exec(line);
  if (convex && !/(?:^|\s)--preview-(?:create|name)\b/.test(convex[1])) return true;
  return DEPLOY_COMMAND.test(line);
}
// A step's commands, a folded or plain multiline run read as YAML gives it and
// backslash continuations joined.
const deploys = step => DEPLOY_ACTION.test(step.uses ?? '') || (step.command ?? '').replace(/\\\n\s*/g, ' ').split('\n').some(line => deployLine(line, step.env ?? {}));
// A status function makes a step run after a failed guard, unless it also needs
// success(), or a step after the guard that cannot run after a failure to have
// succeeded, and has no || alternative.
const AFTER_FAILURE = /\b(?:always|failure|cancelled)\s*\(/;
function runsAfterFailure(step, steps, guard) {
  const condition = step.if ?? '';
  if (!AFTER_FAILURE.test(condition)) return false;
  if (/\|\|/.test(condition)) return true;
  if (/(?:^|[^!\w.])success\s*\(\s*\)/.test(condition)) return false;
  const needed = [...condition.matchAll(/\bsteps\.([\w-]+)\.(?:outcome|conclusion)\s*==\s*'success'/g)].map(match => match[1]);
  return !steps.some((other, i) => i > guard && other.id && needed.includes(other.id) && !AFTER_FAILURE.test(other.if ?? ''));
}
const LOCAL_CALL = /^\.\/\.github\/workflows\/([\w.-]+\.ya?ml)$/;
const gatedOnMain = condition => condition !== undefined && IS_MAIN.test(flat(condition)) && !REFUSES.test(flat(condition));

// A job's environment name, with the caller's literal inputs filled in.
function environmentName(text, inputs) {
  const entry = mapping(text.split('\n')).get('environment');
  if (!entry) return undefined;
  const name = entry.value ? scalarText(entry) : scalarText(mapping(entry.children).get('name')) ?? '';
  return withInputs(name, inputs);
}
// `${{ inputs.x }}` replaced by the caller's literal value for x.
const withInputs = (text, inputs) => String(text).replace(/\$\{\{\s*inputs\.([\w-]+)\s*\}\}/g, (whole, key) => (inputs[key] !== undefined && !/\$\{\{/.test(inputs[key]) ? inputs[key] : whole));

// Whether a step named as a ref guard refuses every ref but main in the shell, each
// refusal with a ::error:: line. Without bash and jq its name stands in;
// refGuardProblems reports that.
const guardRuns = new Map();
function shellRefGuard(step) {
  if (!/^Guard\b.*\bref\b/i.test(step.name ?? '')) return false;
  if (step.if !== undefined || step.folded || (step.continueOnError && step.continueOnError !== 'false')) return false;
  if (!tools()) return true;
  const key = JSON.stringify([step.run ?? '', step.env]);
  if (!guardRuns.has(key)) {
    guardRuns.set(key, REF_SCENARIOS.every(scenario => {
      const outcome = runGuard(step.run ?? '', step.env, scenario, 'deploy.yml');
      if (outcome.error) return false;
      return scenario.allow ? outcome.status === 0 : outcome.status !== 0 && outcome.stdout.split('\n').some(line => line.startsWith('::error::'));
    }));
  }
  return guardRuns.get(key);
}

// For one job: null when it neither deploys nor calls a workflow that does, else
// the jobs that deploy without a shell ref guard ([] when all have one). `inputs`
// are the caller's `with:` values; `seen` stops a cycle of calls.
function unguardedDeploys(job, file, workflows, inputs = {}, seen = new Set([file])) {
  const callee = LOCAL_CALL.exec(job.uses ?? '')?.[1];
  if (callee) {
    const text = workflows?.get(callee);
    if (text === undefined || seen.has(callee)) return null;
    const passed = Object.fromEntries(Object.entries(job.with).map(([key, value]) => [key, withInputs(value, inputs)]));
    const found = workflowSteps(text).map(inner => unguardedDeploys(inner, callee, workflows, passed, new Set([...seen, callee]))).filter(Boolean);
    return found.length ? found.flat() : null;
  }
  const resolve = env => Object.fromEntries(Object.entries(env).map(([key, value]) => [key, withInputs(value, inputs)]));
  const steps = job.steps.map(step => ({ ...step, env: resolve({ ...job.env, ...step.env }) }));
  const first = steps.findIndex(deploys);
  const environment = environmentName(job.text, inputs);
  if (first < 0 && !(environment !== undefined && DEPLOYED_ENVIRONMENT.test(environment))) return null;
  const guard = steps.slice(0, first < 0 ? steps.length : first).findIndex(shellRefGuard);
  const runsAnyway = guard >= 0 && steps.some((step, i) => i > guard && deploys(step) && runsAfterFailure(step, steps, guard));
  return guard >= 0 && !runsAnyway ? [] : [{ file, job: job.job }];
}

// Jobs whose only ref check is a job-level positive `if:` on github.ref.
function jobRefGateProblems(jobs, file, workflows) {
  const problems = [];
  for (const job of jobs) {
    if (!gatedOnMain(job.if)) continue;
    const unguarded = unguardedDeploys(job, file, workflows);
    if (!unguarded?.length) continue;
    const gate = `its only ref check is if: ${job.if.trim()}, and expressions compare strings ignoring case, so a branch named Main passes it`;
    const how = 'that checks "$GITHUB_REF" in the shell, as deploy-web.yml does';
    if (!job.uses) { problems.push(`job ${job.job}: deploys, but ${gate}. Add a "Guard ref" step before it deploys ${how}`); continue; }
    const names = unguarded.map(found => `${found.file} job ${found.job}`).join(', ');
    problems.push(`job ${job.job}: calls ${names}, which deploys without a "Guard ref" step, and ${gate}. Add one to ${names} before it deploys ${how}`);
  }
  return problems;
}

const RERUN_ONLY = "github.run_attempt != '1'";
const condition = text => text.trim().replace(/^\$\{\{([\s\S]*)\}\}$/, '$1').replace(/\s+/g, ' ').trim();

// Problems with the guards of one workflow file, as `job x: ...` strings. An empty
// list means every guard did what deploy-web.yml and deploy-chained.yml promise.
// `callers` are the entry workflows whose runs this file's jobs see as their own:
// the file itself when it starts on push or dispatch, and the workflows that call it
// (check-project reads them from `uses: ./.github/workflows/...`). Unknown callers
// fall back to deploy.yml, the templates' caller. `workflows` maps every workflow
// file of the repository to its text, so a job that calls one is checked through it.
// `bash` and `jq` must be on PATH, as on GitHub's runners.
export function deployGuardProblems(yaml, file, { callers, workflows } = {}) {
  const problems = [];
  const deployWorkflow = /^deploy[\w.-]*\.ya?ml$/.test(file);
  const known = callers?.length ? callers : null;
  const jobs = workflowSteps(yaml);
  problems.push(...concurrencyProblems(yaml));
  problems.push(...jobRefGateProblems(jobs, file, workflows));
  for (const { job, text, env: jobEnv, steps } of jobs) {
    for (const problem of refGuardProblems(steps.map(step => ({ ...step, env: { ...jobEnv, ...step.env } })))) problems.push(`job ${job}: ${problem}`);
    const index = steps.findIndex(step => step.name === GUARD);
    const guard = steps[index];
    const web = deployWorkflow && steps.some(step => WEB.test(step.run ?? ''));
    const code = text.split('\n').filter(line => !isComment(line)).join('\n');
    // Text this parser did not read as steps must not pass unchecked.
    if ((!guard && code.includes(GUARD)) || (deployWorkflow && !web && WEB.test(code))) {
      problems.push(`job ${job}: could not read its steps; write them as block YAML, as deploy-web.yml does`);
      continue;
    }
    // deploy-chained.yml names the caller in DEPLOY_WORKFLOW: setting it, or using it
    // in the guard, marks a chained guard whatever the rest of the script does.
    const chainedMark = /\bDEPLOY_WORKFLOW\b/;
    if (!guard) {
      if (web) problems.push(`job ${job}: deploys a Worker without a "${GUARD}" step; copy it from deploy-web.yml`);
      else if (chainedMark.test(code)) problems.push(`job ${job}: names DEPLOY_WORKFLOW without a "${GUARD}" step; copy it from deploy-chained.yml`);
      continue;
    }
    const env = { ...jobEnv, ...guard.env };
    const chained = 'DEPLOY_WORKFLOW' in env || chainedMark.test(guard.run ?? '');
    const say = message => problems.push(`job ${job}: "${GUARD}" ${message}`);
    // A non-web guard written before deploy-chained.yml keeps its own rules until
    // the app adopts the template; this check never changes mobile eligibility.
    if (!web && !chained) continue;
    if (guard.folded) { say('uses a folded run: >, which joins its lines; use run: |'); continue; }
    if (chained && !unquote(env.DEPLOY_WORKFLOW ?? '')) { say('uses DEPLOY_WORKFLOW without setting it; set it to the calling workflow file, as deploy-chained.yml does'); continue; }
    if (!/actions\/workflows\//.test(guard.run ?? '')) { say("does not list the workflow's push runs on main; copy it from " + (chained ? 'deploy-chained.yml' : 'deploy-web.yml')); continue; }
    if (!tools()) { say('cannot run without bash and jq on PATH'); continue; }
    if (guard.if === undefined || condition(guard.if) !== RERUN_ONLY) say(`${guard.if === undefined ? 'runs on every attempt' : `runs only if ${guard.if}`}; use if: ${RERUN_ONLY}, so a first attempt is never blocked`);
    if (guard.continueOnError && guard.continueOnError !== 'false') say('sets continue-on-error; a refusal must stop the job');
    const deploysFirst = steps.slice(0, index).find(step => DEPLOYS.test(step.run ?? ''));
    if (deploysFirst) say(`comes after "${deploysFirst.name ?? deploysFirst.run.split('\n')[0]}", which deploys; move it before every deploy step`);
    // The workflows whose runs a re-run of this job lists: the real callers when
    // known. A chained guard's own file is its manual case, checked below.
    let froms;
    if (chained) {
      const named = unquote(env.DEPLOY_WORKFLOW);
      const others = known?.filter(caller => caller !== file);
      if (others?.length && !others.includes(named)) say(`sets DEPLOY_WORKFLOW to ${named}, but ${file} is called from ${others.join(', ')}`);
      froms = others?.length ? others : [named];
    } else froms = known ?? ['deploy.yml'];
    for (const from of froms) {
      for (const scenario of SCENARIOS) {
        const outcome = runGuard(guard.run ?? '', env, scenario, from);
        const wrong = verdict(scenario, outcome, from);
        const via = froms.length > 1 ? ` (run from ${from})` : '';
        if (wrong) { say(`${wrong} for ${scenario.name}${via}`); continue; }
        if (scenario.runs?.length && !outcome.calls.some(call => /actions\/workflows\/[^/]+\/runs\?/.test(call) && /[?&]branch=main(&|\s|$)/.test(call) && /[?&]event=push(&|\s|$)/.test(call))) say(`does not list only push runs on main for ${scenario.name}${via}`);
      }
    }
    if (chained) {
      const own = froms.includes(file) ? `manual-${file}` : file;
      for (const scenario of MANUAL_SCENARIOS) {
        const wrong = verdict(scenario, runGuard(guard.run ?? '', env, scenario, own), own);
        if (wrong) say(`${wrong} for ${scenario.name}`);
      }
    }
  }
  return problems;
}

// The entry workflows each workflow file runs under, from every file's events and its
// `uses: ./.github/workflows/<file>` calls, followed through nested calls. `files`
// maps a file name to its text and `events` returns a text's trigger events.
export function workflowCallers(files, events) {
  const calls = new Map();
  const entry = new Map();
  for (const [name, text] of files) {
    entry.set(name, events(text).some(event => event !== 'workflow_call'));
    // Quoted keys and flow mappings count too; a stray match only adds a caller to test.
    const code = text.split('\n').filter(line => !/^\s*#/.test(line)).join('\n');
    for (const [, callee] of code.matchAll(/(?:^|[\s{,])['"]?uses['"]?\s*:\s*['"]?\.\/\.github\/workflows\/([\w.-]+\.ya?ml)\b/gm)) {
      if (!calls.has(callee)) calls.set(callee, new Set());
      calls.get(callee).add(name);
    }
  }
  const callers = new Map();
  const walk = (name, seen) => {
    const found = new Set(entry.get(name) ? [name] : []);
    for (const caller of calls.get(name) ?? []) if (!seen.has(caller)) for (const top of walk(caller, new Set([...seen, caller]))) found.add(top);
    return found;
  };
  for (const name of files.keys()) callers.set(name, [...walk(name, new Set([name]))].sort());
  return callers;
}
