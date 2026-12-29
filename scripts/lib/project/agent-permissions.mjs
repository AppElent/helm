// Baseline Claude Code deny rules (developer-home toolkit/standards/agent-permissions.md) and the
// drift check that `check-project.mjs` runs on `.claude/settings.json`.
// Every rule here passes the reversibility test: if an agent got it wrong once,
// it could not be taken back. Projects add their own rules next to these; they
// never drop one.

const branches = ['main', 'master'];

export const BASELINE_DENY = Object.freeze([
  // Secrets: dotenv files, Wrangler local secrets, signing keys, CLI sessions.
  'Read(**/.env)',
  'Read(**/.env.*)',
  'Read(**/.dev.vars)',
  'Read(**/.dev.vars.*)',
  'Read(**/*.pem)',
  'Read(**/*.key)',
  'Read(**/*.p8)',
  'Read(**/*.p12)',
  'Read(**/*.jks)',
  'Read(**/*.keystore)',
  'Read(**/credentials.json)',
  'Read(~/.ssh/**)',
  'Read(~/.aws/**)',
  'Read(~/.gnupg/**)',
  'Read(~/.config/gh/**)',
  'Read(~/.convex/**)',
  'Read(~/.expo/**)',
  'Read(~/.netrc)',
  'Read(~/.npmrc)',
  // Deleting a home or system folder.
  'Bash(rm -rf /)',
  'Bash(rm -rf ~)',
  'Bash(rm -rf ~/)',
  'Bash(rm -rf $HOME)',
  'Bash(rm -rf ..)',
  // Rewriting or deleting the default branch.
  ...branches.flatMap(branch => [
    `Bash(git push --force * ${branch})`,
    `Bash(git push -f * ${branch})`,
    `Bash(git push --force-with-lease * ${branch})`,
    `Bash(git push * +${branch})`,
    `Bash(git push * :${branch})`,
    `Bash(git push * --delete ${branch})`,
  ]),
  // Production Convex.
  'Bash(convex deploy*)',
  'Bash(npx convex deploy*)',
  'Bash(pnpm exec convex deploy*)',
  'Bash(pnpm convex deploy*)',
  'Bash(npx convex * --prod*)',
  'Bash(pnpm exec convex * --prod*)',
  // Store submissions, production store builds, production OTA.
  'Bash(eas submit*)',
  'Bash(npx eas submit*)',
  'Bash(npx eas-cli submit*)',
  'Bash(pnpm exec eas submit*)',
  'Bash(eas build * --auto-submit*)',
  'Bash(eas build * --profile production*)',
  'Bash(eas update * --channel production*)',
  'Bash(eas update * --branch production*)',
  // Production Worker.
  'Bash(wrangler deploy)',
  'Bash(npx wrangler deploy)',
  'Bash(pnpm exec wrangler deploy)',
  'Bash(wrangler deploy --env production*)',
  // Package scripts that deploy or ship.
  'Bash(pnpm deploy)',
  'Bash(pnpm run deploy)',
  'Bash(pnpm deploy:prod*)',
  'Bash(pnpm run deploy:prod*)',
  'Bash(pnpm ship:production*)',
  'Bash(pnpm run ship:production*)',
  'Bash(pnpm mobile:update:production*)',
  'Bash(pnpm run mobile:update:production*)',
]);

// App-only deny rules: agents may not edit the files the toolkit installs, so a
// session cannot weaken its own hooks or deny list. `/` anchors a path at the
// project root. Claude Code reads only Edit(path) for file writes (it covers
// Write and NotebookEdit too). `scripts/agent-settings.mjs` updates these files
// as a script, which the rules do not block. developer-home is the source and
// keeps them editable.
export const APP_DENY = Object.freeze([
  'Edit(/.claude/hooks/**)',
  'Edit(/.claude/settings.json)',
]);

// A direct Convex CLI allow rule without the anonymous prefix (APP-2010). The
// local Convex guard only checks commands that run `CONVEX_AGENT_MODE=anonymous`,
// so such a rule would auto-approve a push or `env set` to whatever cloud
// deployment is selected. `convex-local-guard` and the local backend standard
// allow only the prefixed forms. A path before `convex` is the executable's own
// (`node_modules/.bin/convex`), never an option value such as `--dir=apps/convex`.
export const CONVEX_ALLOW_PREFIX = 'Bash(CONVEX_AGENT_MODE=anonymous ';
const CONVEX_CLI_RULE = /^Bash\((?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*(?:(?:npx|bunx|yarn|pnpm(?:\s+(?:exec|dlx))?)\s+)?(?:[^\s=-][^\s=]*\/)?convex(?=[\s)*]|:\*\)|$)/;
export function isUnguardedConvexAllow(rule) {
  return typeof rule === 'string' && !rule.startsWith(CONVEX_ALLOW_PREFIX) && CONVEX_CLI_RULE.test(rule);
}

export const GUARD_FILE = '.claude/hooks/irreversible-guard.mjs';
export const GUARD_COMMAND = 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/irreversible-guard.mjs"';
export const GUARD_SOURCE = 'docs/standards/agent-permissions/irreversible-guard.mjs';
// The MCP merge tools the guard checks (MERGE_TOOL in the guard), APP-1889.
export const MERGE_MATCHER = 'mcp__.*__(pull_request_merge|(github_)?merge_pull_request|MergePullRequest)';
export const QUESTION_GUARD_FILE = '.claude/hooks/unattended-question-guard.mjs';
export const QUESTION_GUARD_COMMAND = 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/unattended-question-guard.mjs"';
export const QUESTION_GUARD_SOURCE = 'docs/standards/agent-permissions/unattended-question-guard.mjs';

// Returns check-project findings for one project. `settingsText` is the text
// of .claude/settings.json (null when absent); `guardText` and `sourceText` are
// the installed hook and the distributed copy (null when absent). `toolkitSource`
// is true in developer-home, which skips the app-only rules. `synced` is true when
// the project holds a toolkit sync receipt; it then must have settings.
export function agentPermissionFindings({ settingsText, guardText, sourceText, questionGuardText = null, questionSourceText = null, toolkitSource = false, synced = false }) {
  if (settingsText === null) return [synced
    ? { level: 'fail', message: '.claude/settings.json: missing in a project that syncs the toolkit; run node scripts/agent-settings.mjs' }
    : { level: 'info', message: 'No .claude/settings.json; agent deny baseline not checked' }];
  let settings;
  try { settings = JSON.parse(settingsText); }
  catch { return [{ level: 'fail', message: '.claude/settings.json: not valid JSON' }]; }
  const findings = [];
  const deny = Array.isArray(settings?.permissions?.deny) ? settings.permissions.deny : [];
  const missing = BASELINE_DENY.filter(rule => !deny.includes(rule));
  findings.push(missing.length
    ? { level: 'fail', message: `.claude/settings.json: permissions.deny lacks ${missing.length} baseline rule(s): ${missing.join(', ')}` }
    : { level: 'pass', message: '.claude/settings.json: permissions.deny has the agent baseline' });
  if (!toolkitSource) {
    const appMissing = APP_DENY.filter(rule => !deny.includes(rule));
    findings.push(appMissing.length
      ? { level: 'fail', message: `.claude/settings.json: permissions.deny lacks app rule(s) ${appMissing.join(', ')}; run node scripts/agent-settings.mjs` }
      : { level: 'pass', message: '.claude/settings.json: permissions.deny protects the installed hooks and settings' });
  }
  const allow = Array.isArray(settings?.permissions?.allow) ? settings.permissions.allow : [];
  const shadowed = allow.filter(rule => BASELINE_DENY.includes(rule) || APP_DENY.includes(rule));
  if (shadowed.length) findings.push({ level: 'warn', message: `.claude/settings.json: allow repeats denied rule(s): ${shadowed.join(', ')}` });
  const unguarded = allow.filter(isUnguardedConvexAllow);
  if (unguarded.length) findings.push({ level: 'fail', message: `.claude/settings.json: allow runs the Convex CLI without CONVEX_AGENT_MODE=anonymous, which can reach a cloud deployment: ${unguarded.join(', ')}; run node scripts/agent-settings.mjs` });
  const entries = Array.isArray(settings?.hooks?.PreToolUse) ? settings.hooks.PreToolUse : [];
  const registered = entries.some(entry =>
    entry?.matcher === 'Bash' && Array.isArray(entry.hooks) && entry.hooks.some(hook => hook?.type === 'command' && hook.command === GUARD_COMMAND));
  findings.push(registered
    ? { level: 'pass', message: `.claude/settings.json: ${GUARD_FILE} runs as a Bash PreToolUse hook` }
    : { level: 'fail', message: `.claude/settings.json: register ${GUARD_COMMAND} as a Bash PreToolUse hook` });
  // A warning, not a failure, so apps synced before APP-1889 keep passing until agent-settings runs.
  const gated = entries.some(entry =>
    entry?.matcher === MERGE_MATCHER && Array.isArray(entry.hooks) && entry.hooks.some(hook => hook?.type === 'command' && hook.command === GUARD_COMMAND));
  findings.push(gated
    ? { level: 'pass', message: `.claude/settings.json: ${GUARD_FILE} checks MCP merges` }
    : { level: 'warn', message: `.claude/settings.json: register ${GUARD_COMMAND} under the matcher ${MERGE_MATCHER}; run node scripts/agent-settings.mjs` });
  if (guardText === null) findings.push({ level: 'fail', message: `${GUARD_FILE}: missing; copy it from ${GUARD_SOURCE}` });
  else if (sourceText !== null && guardText !== sourceText) findings.push({ level: 'warn', message: `${GUARD_FILE}: differs from ${GUARD_SOURCE}; copy the current version` });
  const asks = entries.some(entry =>
    entry?.matcher === 'AskUserQuestion' && Array.isArray(entry.hooks) && entry.hooks.some(hook => hook?.type === 'command' && hook.command === QUESTION_GUARD_COMMAND));
  findings.push(asks
    ? { level: 'pass', message: `.claude/settings.json: ${QUESTION_GUARD_FILE} runs as an AskUserQuestion PreToolUse hook` }
    : { level: 'fail', message: `.claude/settings.json: register ${QUESTION_GUARD_COMMAND} as an AskUserQuestion PreToolUse hook` });
  if (questionGuardText === null) findings.push({ level: 'fail', message: `${QUESTION_GUARD_FILE}: missing; copy it from ${QUESTION_GUARD_SOURCE}` });
  else if (questionSourceText !== null && questionGuardText !== questionSourceText) findings.push({ level: 'warn', message: `${QUESTION_GUARD_FILE}: differs from ${QUESTION_GUARD_SOURCE}; copy the current version` });
  return findings;
}
