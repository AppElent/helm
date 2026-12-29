// The opt-in environment and local Convex guards (developer-home
// toolkit/standards/agent-permissions/environment-guards.md). `agent-settings.mjs`
// installs them with --environment-guards and keeps an app's existing copies current
// on every run; `check-project.mjs` warns when an existing copy drifts.

export const ENV_GUARDS = [
  { file: '.claude/hooks/env-guard.mjs', source: 'docs/standards/environments/env-guard.mjs' },
  { file: '.claude/hooks/convex-local-guard.mjs', source: 'docs/standards/convex/convex-local-guard.mjs' },
];

export const envGuardCommand = file => `node "$CLAUDE_PROJECT_DIR/${file}"`;

// A command argument that names the guard at the project root, as written
// (`.claude/...`, `./.claude/...`, `"$CLAUDE_PROJECT_DIR"/.claude/...`), quotes aside; a guard
// in a nested package does not count.
const rootPath = arg => arg.replace(/["']/g, '').replace(/^(\$\{?CLAUDE_PROJECT_DIR\}?\/|\.\/)/, '');

// The guard files that some hook command in the settings runs from the project
// root, under any event or matcher.
export function registeredEnvGuards(settings) {
  const commands = Object.values(settings?.hooks ?? {})
    .flatMap(entries => Array.isArray(entries) ? entries : [])
    .flatMap(entry => Array.isArray(entry?.hooks) ? entry.hooks : [])
    .filter(hook => hook?.type === 'command' && typeof hook.command === 'string')
    .map(hook => hook.command);
  const args = new Set(commands.flatMap(command => command.split(/\s+/)).map(rootPath));
  return new Set(ENV_GUARDS.map(x => x.file).filter(file => args.has(file)));
}

// Returns check-project findings. `settingsText` is the text of .claude/settings.json
// (null when absent); `guards` holds each guard's `file` and `source` with the
// installed and distributed texts (`installedText`, `sourceText`, null when absent).
// An app that has neither copy nor registration gets no finding: the guards are opt-in.
export function environmentGuardFindings({ settingsText, guards }) {
  let settings = null;
  try { settings = settingsText === null ? null : JSON.parse(settingsText); }
  catch { /* agentPermissionFindings already reports invalid JSON */ }
  const registered = registeredEnvGuards(settings);
  const findings = [];
  for (const { file, source, installedText, sourceText } of guards) {
    if (installedText === null) {
      if (registered.has(file)) findings.push({ level: 'warn', message: `${file}: registered but missing; run node scripts/agent-settings.mjs` });
    } else if (sourceText !== null && installedText !== sourceText) {
      findings.push({ level: 'warn', message: `${file}: differs from ${source}; run node scripts/agent-settings.mjs` });
    } else if (sourceText !== null) findings.push({ level: 'pass', message: `${file}: matches ${source}` });
  }
  return findings;
}
