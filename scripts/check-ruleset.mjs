#!/usr/bin/env node
// Compares a repository's live protection of `main` with the `main` ruleset template from the
// deployments standard: `main` is the default branch, exactly one ruleset applies to it, with the
// template's bypass actors, conditions, rules and required checks, and no classic branch protection
// sits beside it. Needs `gh` signed in as a repository admin.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BRANCH = 'main';
export const TEMPLATE_PATHS = ['docs/standards/deployments/templates/main-ruleset.json', 'toolkit/standards/deployments/templates/main-ruleset.json'];
export const WEAKENED_WORKFLOW = '.github/workflows/weakened-checks.yml';
export const WEAKENED_CHECK = 'weakened-checks';
// Parameters GitHub adds to a rule created from the template, with the values it gives them.
// Any other value, or a parameter in neither list, is drift.
export const GITHUB_DEFAULTS = {
  pull_request: { require_extra_approval_for_unattributed_changes: [true], required_reviewers: [[]] },
};

const json = value => JSON.stringify(value);
const sorted = values => [...values].sort();
const actorKey = actor => `${actor.actor_type}:${actor.actor_id ?? ''}:${actor.bypass_mode}`;
const checkKey = check => `${check.context}@${check.integration_id ?? 'any'}`;
const sameSet = (a = [], b = []) => json(sorted(a)) === json(sorted(b));

/**
 * Lists every way the live protection of `main` differs from the template. `rulesets` holds the full
 * rulesets that apply to `main` (as `gh api repos/<repo>/rulesets/<id>` returns them), `classic`
 * the classic branch protection of `main` or null, and `weakenedWorkflow` whether the repository has
 * the weakened-checks workflow, whose job the ruleset then also requires.
 */
export function rulesetProblems({ template, defaultBranch, rulesets, classic, weakenedWorkflow }) {
  const problems = [];
  if (defaultBranch !== BRANCH) problems.push(`The default branch is ${defaultBranch}, not ${BRANCH}; the template protects the default branch, so ${BRANCH} is checked as it stands`);
  const live = rulesets.find(ruleset => ruleset.name === template.name);
  for (const other of rulesets) if (other !== live) problems.push(`Another ruleset applies to ${BRANCH}: ${other.name} (${other.id})`);
  if (!live) {
    problems.push(`No ruleset named ${template.name} applies to ${BRANCH}; create it from the template`);
    if (classic) problems.push(classicProblem(false));
    return problems;
  }
  const before = problems.length;
  if (live.enforcement !== template.enforcement) problems.push(`Enforcement is ${live.enforcement}, the template has ${template.enforcement}`);
  const actors = (live.bypass_actors ?? []).map(actorKey);
  const expectedActors = template.bypass_actors.map(actorKey);
  if (!sameSet(actors, expectedActors)) problems.push(`Bypass actors ${json(sorted(actors))} differ from the template's ${json(sorted(expectedActors))}`);
  const include = live.conditions?.ref_name?.include ?? [], exclude = live.conditions?.ref_name?.exclude ?? [];
  if (!sameSet(include, template.conditions.ref_name.include) || !sameSet(exclude, template.conditions.ref_name.exclude))
    problems.push(`Conditions ${json({ include, exclude })} differ from the template's ${json(template.conditions.ref_name)}`);
  const types = live.rules.map(rule => rule.type), expectedTypes = template.rules.map(rule => rule.type);
  for (const type of expectedTypes) if (!types.includes(type)) problems.push(`Missing rule: ${type}`);
  for (const type of types) if (!expectedTypes.includes(type)) problems.push(`Rule not in the template: ${type}`);
  for (const expected of template.rules) {
    const rule = live.rules.find(candidate => candidate.type === expected.type);
    if (!rule) continue;
    const parameters = rule.parameters ?? {}, wantedParameters = expected.parameters ?? {}, defaults = GITHUB_DEFAULTS[expected.type] ?? {};
    for (const [key, value] of Object.entries(parameters)) {
      if (key in wantedParameters) continue;
      if (!(key in defaults)) problems.push(`${expected.type}.${key} is not in the template: ${json(value)}`);
      else if (!defaults[key].some(allowed => json(allowed) === json(value))) problems.push(`${expected.type}.${key} is ${json(value)}, not a GitHub default (${defaults[key].map(json).join(' or ')})`);
    }
    for (const [key, value] of Object.entries(wantedParameters)) {
      if (key === 'required_status_checks') continue;
      const actual = parameters[key];
      const same = Array.isArray(value) ? Array.isArray(actual) && sameSet(actual, value) : actual === value;
      if (!same) problems.push(`${expected.type}.${key} is ${json(actual)}, the template has ${json(value)}`);
    }
    if (expected.type !== 'required_status_checks') continue;
    const checks = (parameters.required_status_checks ?? []).map(checkKey);
    const wanted = wantedParameters.required_status_checks.map(checkKey);
    const weakened = checkKey({ context: WEAKENED_CHECK, integration_id: wantedParameters.required_status_checks[0]?.integration_id });
    if (weakenedWorkflow) wanted.push(weakened);
    for (const check of wanted) if (!checks.includes(check)) problems.push(`Missing required check: ${check}${check === weakened ? ` (${WEAKENED_WORKFLOW} exists)` : ''}`);
    for (const check of checks) if (!wanted.includes(check)) problems.push(`Required check not in the template: ${check}`);
  }
  if (classic) problems.push(classicProblem(problems.length === before));
  return problems;
}

// Classic protection may be the only thing still guarding main, so removal waits for a matching ruleset.
const classicProblem = rulesetMatches => rulesetMatches
  ? `Classic branch protection is set on ${BRANCH} beside the ruleset; remove it (\`gh api -X DELETE repos/<repo>/branches/${BRANCH}/protection\`)`
  : `Classic branch protection is set on ${BRANCH}; fix the ruleset first, then remove it (\`gh api -X DELETE repos/<repo>/branches/${BRANCH}/protection\`)`;

/** Calls `gh api`; returns null only for a 404 whose message is one of `notFound`. */
export function ghApi(args, { notFound = [] } = {}) {
  try { return JSON.parse(execFileSync('gh', ['api', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })); }
  catch (error) {
    let message;
    try { message = JSON.parse(String(error.stdout ?? '')).message; } catch { /* not a JSON error body */ }
    if (notFound.includes(message) && /HTTP 404/.test(String(error.stderr))) return null;
    throw new Error(`gh api ${args.join(' ')} failed: ${String(error.stderr || error.message).trim()}`);
  }
}

/** Reads the default branch, every ruleset that applies to `main` (inherited ones too) and its classic protection. */
export function readLive(repo, api = ghApi) {
  const defaultBranch = api([`repos/${repo}`]).default_branch;
  const ids = new Set(api(['--paginate', '--slurp', `repos/${repo}/rules/branches/${BRANCH}?per_page=100`]).flat().map(rule => rule.ruleset_id));
  const rulesets = [...ids].map(id => api([`repos/${repo}/rulesets/${id}`]));
  const classic = api([`repos/${repo}/branches/${BRANCH}/protection`], { notFound: ['Branch not protected'] });
  return { defaultBranch, rulesets, classic };
}

function main(argv) {
  const option = name => { const index = argv.indexOf(name); return index === -1 ? undefined : argv[index + 1]; };
  const root = resolve(option('--path') ?? '.');
  const repo = option('--repo') ?? execFileSync('gh', ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'], { cwd: root, encoding: 'utf8' }).trim();
  const templatePath = option('--template') ?? TEMPLATE_PATHS.map(path => resolve(root, path)).find(existsSync);
  if (!templatePath) throw new Error(`No ruleset template found in ${TEMPLATE_PATHS.join(' or ')}`);
  const template = JSON.parse(readFileSync(templatePath, 'utf8'));
  const problems = rulesetProblems({ template, ...readLive(repo), weakenedWorkflow: existsSync(resolve(root, WEAKENED_WORKFLOW)) });
  if (!problems.length) { console.log(`${repo}: ${BRANCH} protection matches the template`); return 0; }
  for (const problem of problems) console.log(`${repo}: ${problem}`);
  return 1;
}

if (process.argv[1] && realpathSync(resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 2; }
}
