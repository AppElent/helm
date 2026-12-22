#!/usr/bin/env node
// PreToolUse guard for local Convex commands (developer-home toolkit/standards/convex.md).
// The allow rules in .claude/settings.json only cover commands prefixed with
// CONVEX_AGENT_MODE=anonymous. This hook keeps them local-only: it lets through
// an allowlisted command shape against a local or anonymous deployment and
// denies everything else that runs the prefix, with the reason and the way to
// run it. It never asks: nobody answers a prompt in an unattended T3 thread
// (APP-1822, 18 Dec 2026, the same rule as the env guard since APP-1004).
import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PREFIX = /^\s*CONVEX_AGENT_MODE=anonymous\s+(?:npx|pnpm\s+exec)\s+convex(?!\S)/;
// The prefix with the word `convex` anywhere after it. Broad on purpose: a list
// of runners always misses one (`"npx" convex`, `convex dev`, `pnpm convex`). A
// read that only names the prefix (`grep CONVEX_AGENT_MODE=anonymous AGENTS.md`)
// or a path (`convex/schema.ts`) is left alone.
const RUNS = /CONVEX_AGENT_MODE=anonymous[\s\S]*?convex(?![\w./-])/;
const LOCAL = /^(?:anonymous|local):/;
// The wrappers agents put around a command: one leading `cd <plain path>;` (or
// `&&`), then a trailing `2>&1` and one `| tail`/`| head` with at most a line
// count. Nothing else is peeled off. The path starts with `/`, `./` or `../`,
// because CDPATH can send any other one to another folder.
const CD_PREFIX = /^\s*cd\s+(\.{0,2}\/[A-Za-z0-9_./@+-]*)\s*(;|&&)\s*/;
const READ_SUFFIX = /\s+(?:2>&1\s*)?(?:\|\s*(?:tail|head)(?:\s+(?:-n\s*[1-9][0-9]*|-[1-9][0-9]*))?\s*)?$/;
// Variables that select or authenticate a cloud or self-hosted target. Any of
// them can win over CONVEX_DEPLOYMENT, so their presence means "not local".
const CREDENTIALS = [
  "CONVEX_DEPLOY_KEY",
  "CONVEX_DEPLOYMENT_TOKEN",
  "CONVEX_SELF_HOSTED_URL",
  "CONVEX_SELF_HOSTED_ADMIN_KEY",
  "CONVEX_OVERRIDE_ACCESS_TOKEN",
];
// `convex dev` flags that only change local behaviour. Anything else (for
// example --configure, --prod, --env-file, --start, --run-sh) is refused.
const DEV_FLAGS = /^--(?:once|until-success|verbose|tail-logs(?:=[a-z-]+)?|typecheck=(?:enable|try|disable)|codegen=(?:enable|disable))$/;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const STANDALONE =
  "run it as its own Bash call from the app folder, without anything before or after it except `cd /full/path &&` and `2>&1 | tail -N`: `CONVEX_AGENT_MODE=anonymous npx convex dev --once` or `... convex env set NAME VALUE`";

function allowedShape(words) {
  const [command, sub, ...rest] = words;
  if (command === "dev") return words.slice(1).every((word) => DEV_FLAGS.test(word));
  if (command !== "env") return false;
  if (sub === "list") return rest.length === 0;
  if (sub === "get") return rest.length === 1 && NAME.test(rest[0]);
  if (sub === "set") return rest.length === 2 && NAME.test(rest[0]) && !rest[1].startsWith("-");
  return false;
}

// Fails closed. A credential name anywhere in the file (comments included)
// counts as a cloud target, so no dotenv parsing quirk can hide one. Lines are
// split on CR, LF or CRLF like dotenv, and every non-comment line that names
// CONVEX_DEPLOYMENT must plainly select an anonymous or local deployment.
function checkEnvFile(dir, file, read) {
  const text = read(join(dir, file));
  if (text === null) return null;
  const credential = CREDENTIALS.find((name) => text.includes(name));
  if (credential) return `${credential} appears in ${file}; it can point the CLI at a cloud deployment. Remove it for local work, or ask Eric.`;
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (!line.includes("CONVEX_DEPLOYMENT") || /^\s*#/.test(line)) continue;
    const local = /^\s*(?:export\s+)?CONVEX_DEPLOYMENT\s*[=:]\s*["'`]?(?:anonymous|local):[\w-]+["'`]?\s*(?:#.*)?$/.test(line);
    if (!local) return `CONVEX_DEPLOYMENT in ${file} is not a local or anonymous deployment. Use a worktree without a cloud .env.local, or ask Eric.`;
  }
  return null;
}

function readOrNull(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

// Decides a Bash command: { action: "deny" | "allow", reason } or null to
// leave it to the allow rules and the normal permission flow.
export function decide(command, { cwd = process.cwd(), env = process.env, read = readOrNull } = {}) {
  if (typeof command !== "string" || !RUNS.test(command)) return null;
  const deny = (reason) => ({ action: "deny", reason });
  // `\s` below also matches a newline, which ends a command in the shell, so
  // only spaces and tabs may separate words.
  if (/[^\S \t]/.test(command)) return deny(`local Convex commands are auto-allowed only on one line; ${STANDALONE}.`);
  let inner = command;
  let dirs = [cwd];
  const cd = CD_PREFIX.exec(inner);
  if (cd) {
    inner = inner.slice(cd[0].length);
    const dir = resolve(cwd, cd[1]);
    // After a failed `cd x;` the command still runs in the old folder.
    dirs = cd[2] === ";" ? [dir, cwd] : [dir];
  }
  const suffix = READ_SUFFIX.exec(inner);
  if (suffix && suffix[0].trim()) inner = inner.slice(0, suffix.index);
  const wrapped = inner !== command;

  // The allow rules also match subcommands of a compound command (`a && b`)
  // or a wrapper (`timeout 5 ...`), so any other placement is refused.
  if (!PREFIX.test(inner)) return deny(`local Convex commands are auto-allowed only on their own; ${STANDALONE}.`);
  // Only plain words the shell passes through unchanged: no chaining, pipes,
  // subshells, redirects, quoting, escapes, expansions or globs.
  if (/[;&|`<>'"\\$(){}*?[\]~!#]/.test(inner)) return deny(`only plain, unquoted Convex commands are auto-allowed; ${STANDALONE}.`);
  const words = inner.replace(PREFIX, "").trim().split(/\s+/).filter(Boolean);
  if (words[0] === "deploy") return deny("convex deploy is never auto-allowed. Ask Eric.");
  if (!allowedShape(words)) return deny("only `dev` with local-only flags (--once, --until-success, --verbose, --tail-logs, --typecheck=…, --codegen=…) and `env list|get NAME|set NAME VALUE` are auto-allowed. Anything else (--configure, --start, --env-file, a cloud deployment) is Eric's to run; ask him.");

  const deployment = env.CONVEX_DEPLOYMENT;
  if (deployment && !LOCAL.test(deployment)) return deny(`CONVEX_DEPLOYMENT in the shell is "${deployment}", not a local or anonymous deployment. Ask Eric.`);
  const credential = CREDENTIALS.find((name) => name in env);
  if (credential) return deny(`${credential} is set in the shell; it can point the CLI at a cloud deployment. Unset it for local work, or ask Eric.`);
  for (const dir of dirs) {
    const reason = checkEnvFile(dir, ".env.local", read) ?? checkEnvFile(dir, ".env", read);
    if (reason) return deny(dirs.length > 1 && dir === cwd ? `${reason} The command runs in ${cwd} if the \`cd\` fails; use \`&&\` instead of \`;\`.` : reason);
  }
  // The allow rules match the bare command only, so a wrapped one is allowed here.
  return wrapped ? { action: "allow", reason: "a local Convex command inside the allowed `cd`/`tail` wrappers." } : null;
}

function answer(action, reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: action,
        permissionDecisionReason: `convex-local-guard: ${reason}`,
      },
    }),
  );
  process.exit(0);
}

// realpath on both sides: run through a symlinked path (macOS /tmp) the guard must still run, not exit silently.
const realPath = (path) => {
	try {
		return realpathSync(path);
	} catch {
		return resolve(path);
	}
};
if (process.argv[1] && realPath(process.argv[1]) === realPath(fileURLToPath(import.meta.url))) {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    answer("deny", "could not read the tool input."); // fail closed
  }
  const cwd = typeof input?.cwd === "string" ? input.cwd : process.cwd();
  const result = decide(input?.tool_input?.command, { cwd });
  if (result) answer(result.action, result.reason);
  process.exit(0);
}
