#!/usr/bin/env node
// PreToolUse guard for irreversible commands (developer-home toolkit/standards/agent-permissions.md).
// The `permissions.deny` baseline in .claude/settings.json matches commands as
// written, so `npx eas-cli submit`, `sh -c '…'` or `git -C x push -f` slip past
// it. This hook reads every command in a Bash call, also inside `sh -c`,
// `eval`, `$(…)`, backticks and wrappers such as `timeout`, `env` or `npx`,
// and denies the irreversible ones:
// - recursive `rm` of the project root, an ancestor, or anything outside the
//   project, its additionalDirectories and the temp folders
// - force push or branch delete on `main`/`master`
// - `convex deploy`, any Convex command with `--prod` or a deploy key
// - `eas submit`, `--auto-submit`, production `eas build` (the default
//   profile), `eas update`/`channel`/`branch`/`env` writes on production,
//   and `eas update` with `--auto` or without an explicit `--channel`
// - `wrangler deploy`/`secret`/`versions deploy`/`rollback` without a
//   non-production `--env`
// - `wrangler pages deploy` without a preview `--branch`, Pages secrets and
//   deletes, and remote D1 writes (`d1 execute|migrations apply --remote`,
//   `d1 delete`, `d1 time-travel restore`) without a non-production `--env`
// - `eas workflow:run`, `npm`/`pnpm`/`yarn`/`bun publish` (except `--dry-run`)
// - `git clean` with `-x`/`-X` (it deletes ignored files such as `.env`)
// - `find … -delete` or `find … -exec rm` outside the project, or on a project
//   root without a name or path filter
// - package scripts that deploy or ship (`deploy`, `deploy:*`, `ship:*`
//   except `:dev`, any script ending in `:prod`/`:production`, and any
//   with such a segment inside, such as `mobile:update:production:ios`)
// - recursive `rm` of a target built from a shell variable or substitution
//   (`rm -rf "$S/dh"`), with the way out in the reason: a prompt stalls an
//   unattended run
// - `simlock nuke`, `simlock release --all`, and `simctl` on Simlock's device
//   set (`~/.simlock`), with the T3 way out in the reason (mobile-run.md)
// - a PR merge (`gh pr merge`, `gh api …/pulls/N/merge`, and the MCP merge
//   tools in MERGE_TOOL, registered under their own matcher) unless every
//   required check on the head is green, or every check where the repo
//   requires none, or a lockfile PR behind its base (see "merge gate" below)
// It asks before `asc screenshots delete` and `asc screenshots upload
// --replace`, which need Eric's go (mobile-run/store-screenshots.md).
// It asks when it cannot tell what runs: a shell reading its script from a
// pipe other than `echo`, `printf` or a heredoc (`curl … | sh`), a shell
// reading a script file it cannot read (`bash < missing.sh`; a readable one is
// checked), an interpreter reading its program from such a pipe
// (`curl … | node`, `| python3`), a recursive `rm` whose targets come from
// `xargs`, or a command name built by substitution (`$(echo eas) submit`)
// whose arguments would be denied for one of the guarded programs.
// Everything else exits silently and keeps the normal permission flow. An
// unreadable hook input asks. Approved irreversible steps run in their CI
// workflow or by Eric himself, never through this agent.
//
// With `--codex` it runs as a Codex PreToolUse hook (~/.codex/hooks.json,
// written by developer-home `pnpm codex-guard`). Codex sends the same input
// but rejects an `ask` decision and runs the command anyway, so every ask
// becomes a deny there, and its workspace root stands in for the project.
// Codex has no rules for reading files either, so in this mode a command
// that names a secret file from the deny list (`cat .env.local`,
// `source .env`, `cp ~/.ssh/id_ed25519 x`, `grep X < .env`) is refused too;
// Claude Code enforces those with its own `Read(...)` rules (APP-1979).
//
// With `--antigravity` it runs as an Antigravity (`agy`) plugin PreToolUse
// hook (written by developer-home `pnpm antigravity-guard`). The input is
// camelCase (`toolCall.args.CommandLine`), the answer is
// `{"decision":"deny","reason":…}` or nothing, and every ask becomes a deny,
// as for Codex, and secret files are refused as for Codex. Input a tool sends to a running task (`Input`) is checked as a
// command too, since it may go to a shell; it must end a line, so a command
// cannot be sent in pieces.
import { execFileSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

class Decision {
  constructor(kind, reason) {
    this.kind = kind;
    this.reason = reason;
  }
}
const deny = (reason) => {
  throw new Decision("deny", `${reason} It is on the agent deny list (developer-home toolkit/standards/agent-permissions.md): it runs in CI or by Eric, not by an agent.`);
};
const ask = (reason) => {
  throw new Decision("ask", reason);
};
// Stands in for words xargs reads from stdin. The NUL byte keeps a command
// from spelling it (a shell word cannot hold one), and `$` keeps it
// unresolvable. Built from its code, because `gh` rewrites the JSON escape of
// a control character and the toolkit sync then stops on the hash.
const XARGS = `$${String.fromCharCode(0)}XARGS`;
// A deny that is not an irreversible action, only one the agent must spell
// differently: the reason names the way out.
const refuse = (reason) => {
  throw new Decision("deny", reason);
};

// ---------------------------------------------------------------- parsing

// Splits a shell string into simple commands (arrays of words). Separators:
// ; & && | || newline ( ) and the bodies of $(…) / `…` (also inside double
// quotes), which become commands of their own. Quotes are removed; a word that
// held an unquoted expansion keeps its `$`/`~` so path checks can see it.
export function parse(source) {
  const commands = [];
  let words = [];
  let word = "";
  let inWord = false;
  const heredocs = [];
  // Here-strings (`bash <<< 'eas submit'`): a shell recipient runs the word.
  const hereStrings = [];
  let hereString = false;
  // A redirect target is not an argument, but its $(…) and backticks still run.
  let redirectTarget = false;
  // An input redirect (`bash < script.sh`): its target is the command's stdin.
  let redirectInput = false;
  // Any `<` redirect, on any descriptor (`3< file`, `<> file`): the file is read.
  let redirectReads = false;
  // The command before a `|`; the next command gets it as `pipedFrom`, so a
  // shell that reads its script from the pipe can be checked.
  let pendingPipe = null;
  const endWord = () => {
    if (inWord && redirectTarget) {
      if (redirectInput) words.stdinFile = word;
      if (redirectReads) (words.inputs ??= []).push(word);
      redirectTarget = false;
      redirectInput = false;
      redirectReads = false;
    }
    else if (inWord && hereString) hereStrings.push(word);
    else if (inWord) words.push(word);
    if (inWord) hereString = false;
    word = "";
    inWord = false;
  };
  const endCommand = () => {
    endWord();
    hereString = false;
    redirectTarget = false;
    redirectInput = false;
    redirectReads = false;
    if (hereStrings.length) {
      const recipient = words.length ? unwrap(words).words?.[0] : undefined;
      // Checked as `<recipient> -c <body>`, so wrappers such as `env -C` apply.
      if (recipient !== undefined && SHELLS.has(programName(recipient))) for (const body of hereStrings) commands.push([...words, "-c", body]);
      hereStrings.length = 0;
    }
    // A redirect alone (`$(<.env)`) still reads its file, so it is kept.
    if (words.length || words.inputs) {
      if (pendingPipe) words.pipedFrom = pendingPipe;
      pendingPipe = null;
      commands.push(words);
    }
    words = [];
  };
  // Returns the index just past the matching `)` for a `$(` at i.
  const closeParen = (i) => {
    let depth = 1;
    let quote = null;
    for (let j = i; j < source.length; j++) {
      const c = source[j];
      if (quote) {
        if (c === "\\" && quote === '"') j++;
        else if (c === quote) quote = null;
      } else if (c === "'" || c === '"') quote = c;
      else if (c === "\\") j++;
      else if (c === "(") depth++;
      else if (c === ")" && --depth === 0) return j;
    }
    return source.length;
  };
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === "\\") {
      if (source[i + 1] === "\n") { i += 2; continue; }
      word += source[i + 1] ?? "";
      inWord = true;
      i += 2;
    } else if (c === "'") {
      const end = source.indexOf("'", i + 1);
      const stop = end === -1 ? source.length : end;
      word += source.slice(i + 1, stop);
      inWord = true;
      i = stop + 1;
    } else if (c === '"') {
      inWord = true;
      i++;
      while (i < source.length && source[i] !== '"') {
        // Inside double quotes a backslash escapes only $ ` " \ and a newline;
        // before anything else it stays (`"a\n"` is `a\n`, which printf reads).
        if (source[i] === "\\" && i + 1 < source.length && '$`"\\\n'.includes(source[i + 1])) {
          if (source[i + 1] !== "\n") word += source[i + 1];
          i += 2;
          continue;
        }
        if (source[i] === "$" && source[i + 1] === "(") {
          const end = closeParen(i + 2);
          commands.push(...parse(source.slice(i + 2, end)));
          word += "$";
          i = end + 1;
          continue;
        }
        if (source[i] === "`") {
          const end = source.indexOf("`", i + 1);
          const stop = end === -1 ? source.length : end;
          commands.push(...parse(source.slice(i + 1, stop)));
          word += "$";
          i = stop + 1;
          continue;
        }
        word += source[i];
        i++;
      }
      i++;
    } else if (c === "$" && source[i + 1] === "'") {
      // ANSI-C quoting: `$'eas'` is the word eas.
      let j = i + 2;
      let text = "";
      while (j < source.length && source[j] !== "'") {
        if (source[j] === "\\" && j + 1 < source.length) {
          const rest = source.slice(j + 1);
          const hex = /^x([0-9a-fA-F]{1,2})/.exec(rest);
          const uni = /^u([0-9a-fA-F]{1,4})/.exec(rest) ?? /^U([0-9a-fA-F]{1,8})/.exec(rest);
          const oct = /^([0-7]{1,3})/.exec(rest);
          const simple = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", v: "\v" };
          if (hex) { text += String.fromCharCode(parseInt(hex[1], 16)); j += 1 + hex[0].length; }
          else if (uni) { text += String.fromCodePoint(Math.min(parseInt(uni[1], 16), 0x10ffff)); j += 1 + uni[0].length; }
          else if (oct) { text += String.fromCharCode(parseInt(oct[1], 8)); j += 1 + oct[0].length; }
          else if (source[j + 1] in simple) { text += simple[source[j + 1]]; j += 2; }
          else { text += source[j + 1]; j += 2; }
        } else text += source[j++];
      }
      word += text;
      inWord = true;
      i = j + 1;
    } else if (c === "$" && source[i + 1] === "(") {
      const end = closeParen(i + 2);
      commands.push(...parse(source.slice(i + 2, end)));
      word += "$";
      inWord = true;
      i = end + 1;
    } else if (c === "`") {
      const end = source.indexOf("`", i + 1);
      const stop = end === -1 ? source.length : end;
      commands.push(...parse(source.slice(i + 1, stop)));
      word += "$";
      inWord = true;
      i = stop + 1;
    } else if (c === "|" && source[i + 1] !== "|") {
      // A pipe (`|` or `|&`); `||` is a plain separator below.
      const from = words;
      endCommand();
      pendingPipe = from;
      i += source[i + 1] === "&" ? 2 : 1;
    } else if (c === "|") {
      endCommand();
      i += 2;
    } else if (";&()\n".includes(c) && !(c === "\n" && heredocs.length)) {
      endCommand();
      i++;
    } else if (c === "<" && source[i + 1] === "<" && source[i + 2] === "<") {
      endWord();
      hereString = true;
      i += 3;
    } else if (c === "<" && source[i + 1] === "<") {
      // Heredoc: its body is data (a commit message, a PR body), except when
      // a shell reads it as a script (`sh <<EOF`).
      endWord();
      i += 2;
      if (source[i] === "-") i++;
      while (source[i] === " " || source[i] === "\t") i++;
      let j = i;
      while (j < source.length && !" \t\n;&|()<>".includes(source[j])) j++;
      const raw = source.slice(i, j);
      heredocs.push({ delimiter: raw.replace(/["'\\]/g, ""), quoted: /["'\\]/.test(raw), words });
      i = j;
    } else if (c === "\n" && heredocs.length) {
      // Skip each pending heredoc body up to its delimiter line.
      let at = i + 1;
      for (const doc of heredocs) {
        const lines = [];
        while (at <= source.length) {
          const end = source.indexOf("\n", at);
          const line = source.slice(at, end === -1 ? source.length : end);
          at = end === -1 ? source.length + 1 : end + 1;
          if (line.replace(/^\t+/, "") === doc.delimiter) break;
          lines.push(line);
        }
        const body = lines.join("\n");
        // What the command writes to a pipe (`cat <<EOF | sh`).
        doc.words.stdin = body;
        // The recipient may sit behind a wrapper (`env bash <<EOF`).
        const recipient = doc.words.length ? unwrap(doc.words).words?.[0] : undefined;
        if (recipient !== undefined && SHELLS.has(programName(recipient))) commands.push([...doc.words, "-c", body]);
        // An unquoted body still runs its $(…) and backticks.
        else if (!doc.quoted) commands.push(...parse(`"${body.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`));
      }
      heredocs.length = 0;
      endCommand();
      i = at;
    } else if (c === "<" || c === ">") {
      // A redirect and its target (and a leading fd number) are not arguments.
      let fd = "";
      if (inWord && /^\d+$/.test(word)) { fd = word; word = ""; inWord = false; }
      endWord();
      // `<` reads a file; `<&` duplicates a descriptor and `<>` opens read-write.
      const reads = c === "<" && source[i + 1] !== "&";
      const input = reads && source[i + 1] !== ">" && (fd === "" || fd === "0");
      i++;
      while (source[i] === ">" || source[i] === "&") i++;
      while (source[i] === " " || source[i] === "\t") i++;
      redirectTarget = true;
      redirectInput = input;
      redirectReads = reads;
    } else if (c === " " || c === "\t") {
      endWord();
      i++;
    } else if (c === "#" && !inWord) {
      while (i < source.length && source[i] !== "\n") i++;
    } else {
      word += c;
      inWord = true;
      i++;
    }
  }
  endCommand();
  return commands;
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
// `/usr/bin/rm` -> rm, `eas-cli@latest` -> eas-cli.
const programName = (word) => basename(word).replace(/(.)@[^/]*$/, "$1");
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);
// Interpreters that read their program from stdin when given no script, and
// the options that give them an inline program instead (`node -e`, `python -c`).
const INTERPRETERS = [
  [/^(node|nodejs)$/, /^(-[a-zA-Z]*[ep]|--(eval|print)(=.*)?)$/],
  [/^python[0-9.]*$/, /^-[a-zA-Z]*[cm]/],
  [/^perl$/, /^-[a-zA-Z]*[eE]/],
  [/^ruby$/, /^-[a-zA-Z]*e/],
  [/^php$/, /^(-[a-zA-Z]*[rf]|--run)/],
];
// Words that start a compound or negated command; the command follows them.
const KEYWORDS = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{", "}", "time"]);
const WRAPPER_VALUE_FLAGS = {
  sudo: ["-u", "-g", "-C", "-D", "-h", "-p", "-r", "-t", "-U", "--user", "--group"],
  doas: ["-u", "-C"],
  nice: ["-n", "--adjustment"],
  nohup: [],
  command: [],
  exec: ["-a"],
  caffeinate: ["-t", "-w"],
};
const PACKAGE_MANAGERS = new Set(["pnpm", "npm", "yarn", "bun"]);
const PACKAGE_VALUE_FLAGS = ["--filter", "--filter-prod", "-F", "-C", "--dir", "--prefix", "--workspace", "--cwd", "--reporter", "--loglevel", "--workspace-concurrency", "--resume-from", "--test-pattern", "--changed-files-ignore-pattern"];
// Variables named by `export NAME=value` earlier in the same Bash call.
let exported = {};

// Drops leading flags; a flag in `valueFlags` also drops its value.
function skipFlags(rest, valueFlags) {
  while (rest.length && rest[0].startsWith("-") && rest[0] !== "--") {
    const flag = rest.shift();
    if (valueFlags.includes(flag)) rest.shift();
  }
  if (rest[0] === "--") rest.shift();
}

// Index of the subcommand after a package manager's global flags.
function packageCommandIndex(words) {
  let j = 1;
  while (j < words.length && words[j].startsWith("-")) {
    if (PACKAGE_VALUE_FLAGS.includes(words[j]) && !(programName(words[0]) === "pnpm" && words[j] === "-w")) j++;
    j++;
  }
  return j;
}

// Strips assignments and wrappers. Returns { env, words } for the real command,
// or a list of nested commands for `sh -c` / `eval`.
function unwrap(words) {
  const env = {};
  // Directories a wrapper switches to before running the command
  // (`env -C dir`, `sudo -D dir`, `pnpm -C dir exec`).
  const chdir = [];
  // Files a wrapper reads itself (`xargs -a FILE`).
  const reads = [];
  let rest = [...words];
  for (;;) {
    while (rest.length && ASSIGNMENT.test(rest[0])) {
      const [name, ...value] = rest.shift().split("=");
      env[name] = value.join("=");
    }
    if (!rest.length) {
      // A bare `CDPATH=/x` sets a shell variable that later `cd`s use.
      if (env.CDPATH !== undefined) exported.CDPATH = env.CDPATH;
      return { env, words: rest, chdir, reads };
    }
    const program = programName(rest[0]);
    if (KEYWORDS.has(rest[0])) {
      // `time -p cmd`: drop the keyword's own options too.
      if (rest.shift() === "time") while (rest[0] === "-p" || rest[0] === "--") rest.shift();
    } else if (rest[0] === "function") {
      // `function name { body; }`: the body's first command follows the name.
      rest.splice(0, 2);
    } else if (rest[0] === "export" || rest[0] === "declare" || rest[0] === "local" || rest[0] === "readonly") {
      // `export NAME=value` keeps NAME for the rest of the call.
      rest.shift();
      for (const token of rest) {
        if (ASSIGNMENT.test(token)) {
          const [name, ...value] = token.split("=");
          exported[name] = value.join("=");
        } else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(token)) {
          // `X=…; export X`: the value was set earlier; treat it as present.
          exported[token] = exported[token] || "(set earlier)";
        }
      }
      return { env, words: [], chdir, reads };
    } else if (WRAPPER_VALUE_FLAGS[program]) {
      rest.shift();
      // Walk the options as the wrapper does, so `sudo -u root -D /x` finds -D.
      for (let j = 0; j < rest.length && rest[j].startsWith("-") && rest[j] !== "--"; j++) {
        const word = rest[j];
        if (program === "sudo" && (word === "-D" || word === "--chdir")) chdir.push(rest[j + 1]);
        else if (program === "sudo" && word.startsWith("--chdir=")) chdir.push(word.slice(8));
        else if (program === "sudo" && /^-D./.test(word)) chdir.push(word.slice(2));
        if (WRAPPER_VALUE_FLAGS[program].includes(word)) j++;
      }
      skipFlags(rest, WRAPPER_VALUE_FLAGS[program]);
    } else if (program === "env") {
      rest.shift();
      while (rest.length && (rest[0].startsWith("-") || ASSIGNMENT.test(rest[0]))) {
        const token = rest.shift();
        if (token === "-S" || token === "--split-string") return { env, nested: parse(rest.join(" ")), subshell: true, chdir, reads };
        // Attached forms: `--split-string='eas submit'`, `-S'eas submit'`, `-iS…`.
        if (token.startsWith("--split-string=")) return { env, nested: parse([token.slice(15), ...rest].join(" ")), subshell: true, chdir, reads };
        const cluster = /^-[a-zA-Z]*S(.*)$/.exec(token);
        if (cluster && !token.startsWith("--")) return { env, nested: parse((cluster[1] ? [cluster[1], ...rest] : rest).join(" ")), subshell: true, chdir, reads };
        if (token === "-C" || token === "--chdir") chdir.push(rest.shift());
        else if (token.startsWith("--chdir=")) chdir.push(token.slice("--chdir=".length));
        // Attached or clustered: `-C/dir`, `-iC/dir`, `-iC /dir`.
        else if (/^-[a-zA-Z]*C/.test(token) && !token.startsWith("--")) {
          const value = token.slice(token.indexOf("C") + 1);
          chdir.push(value || rest.shift());
        }
        else if (token === "-u" || token === "--unset") rest.shift();
        else if (ASSIGNMENT.test(token)) {
          const [name, ...value] = token.split("=");
          env[name] = value.join("=");
        }
      }
    } else if (program === "timeout") {
      rest.shift();
      skipFlags(rest, ["-s", "--signal", "-k", "--kill-after"]);
      rest.shift(); // duration
    } else if (program === "xargs") {
      rest.shift();
      // xargs adds words read from stdin (`find … | xargs rm -rf`); the guard
      // cannot see them, so they stand in as an unresolvable XARGS token.
      let replace;
      while (rest.length && rest[0].startsWith("-") && rest[0] !== "--") {
        const flag = rest.shift();
        // `xargs -a FILE` reads its arguments from FILE.
        if (flag === "-a" || flag === "--arg-file") reads.push(rest.shift());
        else if (/^-a./.test(flag)) reads.push(flag.slice(2));
        else if (flag.startsWith("--arg-file=")) reads.push(flag.slice(11));
        else if (flag === "-I") replace = rest.shift();
        else if (flag.startsWith("-I")) replace = flag.slice(2);
        else if (flag === "-i" || flag === "--replace") replace = "{}";
        else if (flag.startsWith("-i") || flag.startsWith("--replace=")) replace = flag.slice(flag.startsWith("-i") ? 2 : 10);
        else if (/^-[adEnLPs]$/.test(flag)) rest.shift();
      }
      if (rest[0] === "--") rest.shift();
      if (replace) rest = rest.map((word) => word.split(replace).join(XARGS));
      else rest.push(XARGS);
    } else if (program === "npx" || program === "bunx") {
      rest.shift();
      const call = shellCall(rest);
      if (call !== undefined) return { env, nested: parse(call), subshell: true, chdir, reads };
      while (rest.length && rest[0].startsWith("-")) {
        const flag = rest.shift();
        if (flag === "-p" || flag === "--package") rest.shift();
      }
    } else if (PACKAGE_MANAGERS.has(program) && ["exec", "dlx", "x"].includes(rest[packageCommandIndex(rest)])) {
      const globals = rest.slice(1, packageCommandIndex(rest));
      for (let j = 0; j < globals.length; j++) {
        if (["-C", "--dir", "--prefix", "--cwd"].includes(globals[j])) chdir.push(globals[j + 1]);
      }
      rest.splice(0, packageCommandIndex(rest) + 1);
      // `pnpm -c exec 'eas submit'`: shell mode set before `exec`.
      const globalShell = globals.some((word) => word === "-c" || word === "--shell-mode");
      const call = globalShell ? rest.join(" ") : shellCall(rest);
      if (call !== undefined) return { env, nested: parse(call), subshell: true, chdir, reads };
      skipFlags(rest, PACKAGE_VALUE_FLAGS);
    } else if (rest[0] === "--") {
      rest.shift();
    } else if (SHELLS.has(program)) {
      const flagIndex = rest.findIndex((word, index) => index > 0 && /^-[a-z]*c[a-z]*$/.test(word));
      if (flagIndex === -1) return { env, words: rest, chdir, reads };
      // `bash -c -- 'script'`: the terminator comes before the script.
      const scriptIndex = rest[flagIndex + 1] === "--" ? flagIndex + 2 : flagIndex + 1;
      const script = rest[scriptIndex];
      // The words after the script become $0, $1, … (`sh -c 'cat "$1"' sh .env`).
      return { env, nested: script === undefined ? [] : parse(script), args: rest.slice(scriptIndex + 1), subshell: true, chdir, reads };
    } else if (program === "eval") {
      return { env, nested: parse(rest.slice(1).join(" ")), chdir, reads };
    } else {
      return { env, words: rest, chdir, reads };
    }
  }
}

// `npm exec -c 'eas submit'`, `npx --call …`, `pnpm exec -c eas submit` run
// their argument through a shell. Returns that script, or undefined.
function shellCall(words) {
  const at = words.findIndex((word) => word === "-c" || word === "--call" || word === "--shell-mode" || word.startsWith("--call="));
  if (at === -1) return undefined;
  const flag = words[at];
  // Keep the command's own flags (`--prod`): they belong to the script.
  const tail = words.slice(at + 1);
  return flag.startsWith("--call=") ? flag.slice(7) : tail.join(" ");
}

// ----------------------------------------------------------------- checks

const PROTECTED_BRANCHES = new Set(["main", "master"]);
const PRODUCTION = /^(prod|production)$/;

function branchName(ref) {
  return ref.replace(/^\+/, "").replace(/^refs\/heads\//, "");
}

function isDirectory(path) {
  try { return statSync(path).isDirectory(); } catch { return false; }
}

function currentBranch(dir) {
  try {
    return execFileSync("git", ["-C", dir, "rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

function gitConfig(dir, ...args) {
  try {
    return execFileSync("git", ["-C", dir, "config", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return ""; // exit 1: no such key
  }
}

// True when push destinations may come from config (`remote.<name>.push`)
// rather than the current branch name.
function pushMapped(dir) {
  return gitConfig(dir, "--get-regexp", "^remote\\..*\\.push$") !== "";
}

// Where a refspec-less push goes under the saved push.default:
// "all" for matching, the upstream branch for upstream/tracking, else the branch itself.
function implicitTarget(dir, branch) {
  const mode = gitConfig(dir, "--get", "push.default").toLowerCase();
  if (mode === "matching") return "all";
  if (mode === "upstream" || mode === "tracking") {
    const merge = gitConfig(dir, "--get", `branch.${branch}.merge`);
    return merge ? branchName(merge) : branch;
  }
  return branch;
}

function checkGit(args, context, env = {}) {
  let dir = context.cwd;
  let i = 0;
  let configured = false;
  while (i < args.length && args[i].startsWith("-")) {
    const flag = args[i++];
    // Each relative -C builds on the previous one (`git -C sub -C child`).
    if (flag === "-C") {
      const next = args[i++] ?? "";
      dir = isAbsolute(next) || /^[~$]/.test(next) ? context.resolvePath(next) : dir === undefined ? undefined : join(dir, next);
    }
    else if (flag === "-c") { if (/^(remote\..*\.push|push\.)/i.test(args[i] ?? "")) configured = true; i++; }
    else if (/^--config-env/.test(flag) || /^-c./.test(flag)) configured = true;
    else if (flag === "--git-dir" || flag === "--work-tree") { configured = true; i++; }
    else if (flag.startsWith("--git-dir=") || flag.startsWith("--work-tree=")) configured = true;
    else if (flag === "--namespace") i++;
  }
  if (args[i] === "clean") return checkGitClean(args.slice(i + 1));
  if (args[i] !== "push") return;
  const rest = args.slice(i + 1);
  let force = false;
  let remove = false;
  let all = false;
  const positional = [];
  let repoOption = false;
  for (let j = 0; j < rest.length; j++) {
    const word = rest[j];
    if (word === "--") { positional.push(...rest.slice(j + 1)); break; }
    if (/^--force(-with-lease(=.*)?)?$/.test(word)) force = true;
    else if (word === "--mirror") { force = true; all = true; }
    else if (word === "--delete") remove = true;
    else if (word === "--all" || word === "--branches") all = true;
    else if (word === "--repo") { repoOption = true; j++; }
    else if (word.startsWith("--repo=")) repoOption = true;
    else if (["-o", "--push-option", "--receive-pack", "--exec"].includes(word)) j++;
    else if (/^-[a-zA-Z]+$/.test(word)) {
      if (word.includes("f")) force = true;
      if (word.includes("d")) remove = true;
    } else if (!word.startsWith("-")) positional.push(word);
  }
  const refspecs = positional.slice(repoOption ? 0 : 1);
  if (refspecs.some((ref) => ref.startsWith("+"))) force = true;
  if (refspecs.some((ref) => ref.startsWith(":") && ref !== ":")) remove = true;
  if ((force || remove) && refspecs.some((ref) => ref.includes("$"))) ask("could not tell which branch this force push or delete targets.");
  if (!force && !remove) return;
  // `+:` pushes every matching branch; `refs/heads/*:refs/heads/*` every branch.
  if (refspecs.some((ref) => { const spec = ref.replace(/^\+/, ""); return spec === ":" || spec.includes("*"); })) all = true;
  if (all) deny("A force push or delete of all branches can overwrite main.");
  const targets = refspecs.map((ref) => branchName(ref.includes(":") ? ref.slice(ref.indexOf(":") + 1) : ref));
  if (!refspecs.length || targets.includes("HEAD")) {
    // `-c remote.origin.push=HEAD:main` or a saved push mapping can redirect it.
    // --git-dir/--work-tree or GIT_DIR point at another repository.
    const elsewhere = configured || ["GIT_DIR", "GIT_WORK_TREE", "GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM"].some((name) => env[name] ?? exported[name]);
    if (elsewhere || (!refspecs.length && (!dir || pushMapped(dir)))) ask("could not tell which branch this force push targets: another repository or a push mapping may apply.");
    const branch = dir ? currentBranch(dir) : null;
    if (branch === null) ask("could not tell which branch this force push targets.");
    targets.push(branch);
    // Without a refspec, push.default decides: `matching` pushes every branch, `upstream` the tracked one.
    if (!refspecs.length) {
      const implicit = implicitTarget(dir, branch);
      if (implicit === "all") deny("A force push under push.default=matching pushes every branch, main too.");
      targets.push(implicit);
    }
  }
  const hit = targets.find((target) => PROTECTED_BRANCHES.has(target));
  if (hit) deny(`${remove ? "Deleting" : "Force pushing"} ${hit} rewrites shared history.`);
}

// `git clean -x`/`-X` also deletes ignored files: `.env` files, local
// secrets and build caches that git cannot restore.
function checkGitClean(args) {
  let ignored = false;
  let dryRun = false;
  for (let j = 0; j < args.length; j++) {
    const word = args[j];
    if (word === "--") break;
    if (word === "--dry-run") dryRun = true;
    else if (word === "-e" || word === "--exclude") j++;
    else if (/^-[a-zA-Z]+$/.test(word)) {
      // `-e` takes the rest of the cluster (or the next word) as its pattern.
      const flags = word.includes("e") ? word.slice(1, word.indexOf("e")) : word.slice(1);
      if (/[xX]/.test(flags)) ignored = true;
      if (flags.includes("n")) dryRun = true;
      if (word.endsWith("e")) j++;
    }
  }
  if (ignored && !dryRun) deny("git clean -x deletes ignored files such as .env files and local secrets, which git cannot restore.");
}

// Expands an absolute glob the way bash does, following symlinked folders.
// Returns undefined when there are too many matches to check.
function expand(pattern) {
  const toRegex = (segment) => new RegExp(`^${segment.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);
  let paths = ["/"];
  for (const segment of pattern.split("/").filter(Boolean)) {
    if (!/[*?[]/.test(segment)) { paths = paths.map((path) => join(path, segment)); continue; }
    // Character classes (`[!a]`, `[[:alpha:]]`) are not translated; ask instead.
    if (segment.includes("[")) return undefined;
    const regex = toRegex(segment);
    const next = [];
    for (const path of paths) {
      let entries = [];
      try { entries = readdirSync(path); } catch { continue; }
      for (const entry of entries) {
        if (entry.startsWith(".") && !segment.startsWith(".")) continue;
        if (regex.test(entry)) next.push(join(path, entry));
      }
    }
    if (next.length > 2000) return undefined;
    paths = next;
  }
  // Bash keeps only matches that exist.
  return paths.filter((path) => { try { lstatSync(path); return true; } catch { return false; } });
}

function checkRm(args, context) {
  let recursive = false;
  const targets = [];
  let options = true;
  for (const word of args) {
    if (options && word === "--") options = false;
    else if (options && /^--recursive$/.test(word)) recursive = true;
    else if (options && /^-[a-zA-Z]+$/.test(word)) { if (/[rR]/.test(word)) recursive = true; }
    else if (!(options && word.startsWith("--"))) targets.push(word);
  }
  if (!recursive) return;
  for (const target of targets) {
    // Bash splits `{a,b}` and `{1..3}` into separate targets.
    if (/\{[^}]*(,|\.\.)[^}]*\}/.test(target)) ask(`could not tell which folders the rm target "${target}" expands to.`);
    const globAt = target.search(/[*?[]/);
    // `apps/*/../../x` climbs out after the wildcard; the prefix proves nothing.
    if (globAt !== -1 && target.slice(globAt).split("/").includes("..")) ask(`could not tell where the rm target "${target}" ends up.`);
    const literal = globAt === -1 ? target : dirname(target.slice(0, globAt) + "x");
    // A `cd` inside `( … )` or `$( … )` does not move this shell, so after any
    // `cd` a target that climbs with `..` cannot be placed reliably.
    if (context.cdSeen && !isAbsolute(target) && target.split("/").includes("..")) ask(`could not tell where the rm target "${target}" ends up after a cd.`);
    const path = context.resolvePath(literal);
    if (path === undefined) {
      // `rm -rf "$S/dh"`: nobody answers the prompt in an unattended run, which
      // stalled runs for an hour or more (lessons 1-5 Dec 2026), so a target
      // built from a shell variable or substitution is refused with the way
      // out. Words xargs reads from stdin keep their prompt.
      if (/[$`]/.test(target.split(XARGS).join(""))) refuse(`Recursive rm of "${target}": the target is a shell variable or substitution the guard cannot resolve (a literal \`$\` in a file name counts too), and a prompt stalls an unattended run. Leave a \`mktemp -d\` folder in place, or name the literal path.`);
      ask(target.includes(XARGS) ? "could not resolve the rm targets xargs reads from stdin." : `could not resolve the rm target "${target}".`);
    }
    if (globAt !== -1) {
      // Check every match too: a wildcard can pass through a symlinked folder.
      let matches;
      matches = expand(context.resolvePath(target));
      // `apps/*/` follows a matched symlink, like `linked/` below.
      if (matches && /\/\.?$/.test(target)) matches = matches.map((match) => `${match}/`);
      if (matches === undefined) ask(`could not expand the rm target "${target}".`);
      for (const match of matches) {
        const full = isAbsolute(match) ? match : join(context.cwd ?? "/", match);
        if (!context.isDeletable(full)) deny(`Recursive rm of "${target}" reaches ${full}, outside the project.`);
      }
    }
    // `rm -rf dist*` in a root only reaches named children; `rm -rf *` or `.*`
    // reaches everything in it, which counts as deleting the root.
    const named = globAt !== -1 && !target.slice(0, globAt).includes("/") && !/^[.*?]*$/.test(basename(target));
    const ok = context.isDeletable(path) || (named && context.isRoot(path));
    if (!ok) deny(`Recursive rm of "${target}" (${path}) reaches outside the project, or deletes a project root.`);
  }
}

function checkConvex(args, env) {
  const key = env.CONVEX_DEPLOY_KEY ?? exported.CONVEX_DEPLOY_KEY;
  if (key) deny("A Convex command with CONVEX_DEPLOY_KEY targets a cloud deployment.");
  const sub = args.find((word) => !word.startsWith("-"));
  if (sub === "deploy") deny("convex deploy ships the backend; merges deploy it through CI.");
  const name = optionValue(args, ["--deployment-name", "--deployment"]);
  if (args.some((word) => word === "--prod" || word.startsWith("--prod=")) || (name && /^prod/.test(name))) deny("Convex commands against the production deployment are not run by agents.");
}

function optionValue(args, names) {
  for (let j = 0; j < args.length; j++) {
    for (const name of names) {
      if (args[j] === name) return args[j + 1] ?? "";
      if (name.startsWith("--") && args[j].startsWith(`${name}=`)) return args[j].slice(name.length + 1);
    }
  }
  return undefined;
}

function checkEas(args) {
  const sub = args.find((word) => !word.startsWith("-")) ?? "";
  if (sub === "submit" || sub.startsWith("submit:")) deny("eas submit uploads to the App Store or Play Store; that stays with Eric.");
  if (args.some((word) => word === "--auto-submit" || word.startsWith("--auto-submit-with-profile"))) deny("--auto-submit uploads to the App Store or Play Store; that stays with Eric.");
  if (sub === "deploy" && args.some((word) => word === "--prod" || word === "--production")) deny("eas deploy --prod ships the production web app.");
  if (sub === "workflow:run") deny("eas workflow:run starts an EAS workflow, which can build, submit or update production.");
  if (sub === "build") {
    if (args.includes("--local")) return;
    const profile = optionValue(args, ["--profile", "-e"]);
    if (profile === undefined) deny("eas build without --profile builds the production profile; store builds ship only after Eric's card.");
    if (/prod/.test(profile)) deny("Production store builds ship only after Eric's card.");
    return;
  }
  // A published update must name its channel: --auto names the EAS branch after
  // the git branch, and a channel mapped to that branch (or to a bare --branch)
  // may be production (APP-1998).
  // oclif shows help, without running the command, for --help or -h before any `--`.
  const end = args.indexOf("--");
  const help = (end < 0 ? args : args.slice(0, end)).some((word) => word === "--help" || word === "-h");
  if ((sub === "update" || sub === "update:roll-back-to-embedded") && !help) {
    if (args.some((word) => word === "--auto" || (word.startsWith("--auto=") && word !== "--auto=false"))) deny("eas update --auto names the update branch after the git branch, which a production channel may map to; publish with an explicit preview --channel.");
    const channel = optionValue(args, ["--channel"]);
    if (!channel || channel.startsWith("-")) deny("eas update without an explicit --channel may reach a production channel through its branch; publish with an explicit preview --channel.");
  }
  const writes = /^(update|channel|branch|env:(create|update|delete|push|unset))/;
  if (writes.test(sub) && args.some((word) => /(^|[=:/])prod(uction)?$/.test(word))) {
    deny("Production OTA updates and production EAS settings run only through the gated job.");
  }
}

const nonProduction = (environment) => environment !== undefined && environment !== "" && !PRODUCTION.test(environment);

function checkWrangler(args) {
  const words = args.filter((word) => !word.startsWith("-"));
  const [sub, second, third] = words;
  const environment = optionValue(args, ["--env", "-e"]);
  if (sub === "pages") {
    if (second === "deploy" || second === "publish") {
      // Without --branch, Pages uses the checked-out git branch, which may be the production one.
      const branch = optionValue(args, ["--branch"]);
      if (!branch || PROTECTED_BRANCHES.has(branch) || PRODUCTION.test(branch)) deny(`wrangler pages ${second} without a preview --branch publishes the production site.`);
    }
    if (second === "secret" && ["put", "delete", "bulk"].includes(third) && environment !== "preview") deny(`wrangler pages secret ${third} without --env preview changes the production site.`);
    if ((second === "project" || second === "deployment") && third === "delete") deny(`wrangler pages ${second} delete cannot be taken back.`);
    return;
  }
  if (sub === "d1") {
    const remoteWrite = args.includes("--remote") && (second === "execute" || (second === "migrations" && third === "apply"));
    const destructive = second === "delete" || (second === "time-travel" && third === "restore");
    if ((remoteWrite || destructive) && !nonProduction(environment)) deny(`wrangler d1 ${second}${third && second !== "execute" && second !== "delete" ? ` ${third}` : ""} against the remote database without a non-production --env changes production data.`);
    return;
  }
  const shipping = sub === "deploy" || sub === "publish" || sub === "rollback" || (sub === "versions" && second === "deploy") || (sub === "secret" && ["put", "delete", "bulk"].includes(second));
  if (!shipping) return;
  if (!nonProduction(environment)) {
    deny(`wrangler ${sub}${second && sub !== "deploy" ? ` ${second}` : ""} without a non-production --env changes the production Worker.`);
  }
}

// A `prod`/`production` segment after a colon, or a name ending in one; a
// leading `production:` (the local build `production:ios:build:local`) is not
// a release.
const SHIP_SCRIPT = /^(deploy|ship)(:(?!dev$).+)?$|(^|:)(prod|production)$|:(prod|production):/;

function checkScript(program, args) {
  const skip = (from) => {
    let j = from;
    while (j < args.length && args[j].startsWith("-")) {
      if ((PACKAGE_VALUE_FLAGS.includes(args[j]) || (program !== "pnpm" && args[j] === "-w")) ) j++;
      j++;
    }
    return j;
  };
  let j = skip(0);
  let script = args[j];
  // `pnpm recursive run x` and `pnpm recursive publish`.
  if (program === "pnpm" && (script === "recursive" || script === "multi" || script === "m")) {
    j = skip(j + 1);
    script = args[j];
  }
  // `npm publish`, `pnpm -r publish`, `yarn npm publish`: a published version cannot be taken back.
  if (script === "publish" || (program === "yarn" && script === "npm" && args[j + 1] === "publish")) {
    if (!args.includes("--dry-run")) deny(`${program} publish releases a package version to the registry, which cannot be taken back.`);
    return undefined;
  }
  if (script === "run" || script === "run-script") {
    j = skip(j + 1);
    script = args[j];
  } else if (program === "npm") return undefined; // npm runs scripts only through `run`
  if (program === "yarn" && script === "workspace") script = args[j + 2] === "run" ? args[j + 3] : args[j + 2];
  if (script && SHIP_SCRIPT.test(script)) deny(`The "${script}" script deploys or ships; merges deploy through CI.`);
  // `pnpm convex deploy` runs the package bin directly.
  if (script && BINS.has(script)) return { program: script, args: args.slice(j + 1) };
  return undefined;
}

const BINS = new Set(["convex", "eas", "eas-cli", "wrangler", "rm", "git", "simlock", "asc"]);

// mobile-run.md: Simlock owns its leased simulators and cleans them up itself.
// Only a whole-pool cleanup is refused; leasing, `release <id>`, `status` and
// `doctor` pass. The subcommand is the first known command word, so a global
// flag's value (`--token "$T" nuke`) is not mistaken for it.
const SIMLOCK_COMMANDS = new Set(["lease", "release", "status", "list", "catalog", "cleanup", "doctor", "nuke", "events", "stats", "update", "daemon", "config", "token", "whoami", "worker", "alerts", "seed", "warm", "component", "baseline", "device", "rotate", "simctl"]);
function checkSimlock(args) {
  // Help prints usage before any cleanup runs.
  if (args.some((word) => word === "--help" || word === "-h" || word === "help")) return;
  const sub = args.find((word) => SIMLOCK_COMMANDS.has(word));
  if (sub === "nuke") refuse("simlock nuke deletes every leased simulator, other agents' too. Return your own lease through T3 (device_close); `simlock status` lists leases.");
  if (sub === "release" && args.some((word) => /^(--all|-a)(=(?!false$).*)?$/i.test(word))) refuse("simlock release --all ends every agent's lease. Release only your own, through T3 (device_close).");
}

// mobile-run.md: simctl cannot see a Simlock lease, so it never touches
// Simlock's device set. Only the device-set selector (`--set`) is inspected:
// plain simctl on Xcode's own set passes, whatever paths its other words name.
function checkSimctl(args, context, home) {
  for (let j = 0; j < args.length; j++) {
    let raw;
    if (args[j] === "--set") raw = args[++j];
    else if (args[j].startsWith("--set=")) raw = args[j].slice(6);
    else continue;
    if (raw === undefined) return;
    const path = context.resolvePath(raw);
    if (path === undefined) ask(`could not tell which device set simctl --set "${raw}" names; Simlock's (~/.simlock) is off limits.`);
    const simlock = resolve(home, ".simlock");
    if (resolve(path) === simlock || resolve(path).startsWith(`${simlock}/`)) refuse("simctl on Simlock's device set (~/.simlock) bypasses its leases. Drive a leased simulator only through the agent-device command T3's device_open returns (developer-home toolkit/standards/mobile-run.md).");
  }
}

// mobile-run/store-screenshots.md: deleting or replacing store screenshots needs
// Eric's go; `list`, `upload`/`apply` without --replace, `--dry-run` and help pass.
// Flags take one or two dashes and an optional `=value`, as Go's flag package
// reads them, and the last occurrence wins. A risky flag counts unless its value
// is plainly off; a safe one (help, dry run) only when it is plainly on, so
// `--dry-run="$X"` does not pass.
const ascLast = (args, name) => {
  let value = null;
  for (const word of args) {
    const match = new RegExp(`^--?${name}(?:=(.*))?$`, "i").exec(word);
    if (match) value = match[1] ?? "true";
  }
  return value;
};
const ascRisky = (args, name) => { const value = ascLast(args, name); return value !== null && !/^(false|0)$/i.test(value); };
const ascSafe = (args, name) => /^(true|1)$/i.test(ascLast(args, name) ?? "");
function checkAsc(args) {
  // The command is the first word that is not a flag or a flag's value: a
  // global flag before it may take one (`--error-format json screenshots …`).
  let at = -1;
  for (let j = 0; j < args.length; j++) {
    if (args[j].startsWith("-")) continue;
    const previous = args[j - 1];
    if (previous?.startsWith("-") && !previous.includes("=") && args[j] !== "screenshots") continue;
    at = j;
    break;
  }
  if (args[at] !== "screenshots" || ascSafe(args, "help") || ascSafe(args, "h") || ascSafe(args, "dry-run")) return;
  const sub = args.slice(at + 1).find((word) => !word.startsWith("-"));
  if (sub === "delete") ask("asc screenshots delete removes App Store screenshots; it needs Eric's go.");
  if ((sub === "upload" || sub === "apply") && ascRisky(args, "replace")) ask(`asc screenshots ${sub} --replace deletes the existing set first; it needs Eric's go. Without a go, use --skip-existing.`);
}

// ------------------------------------------------------------- merge gate
// A PR merges only when its checks are green (APP-1889). Private repos on
// GitHub's free plan have no branch rules, so nothing else stops a red merge.
// The checks are the head's required checks where the repo names any, else
// every check on the head. `--auto` with required checks is left to GitHub,
// which then waits for them. Eric's emergency way past it: he merges on
// GitHub or in his own terminal, never through an agent.
const refuseMerge = (reason) => {
  throw new Decision("deny", `merge refused: ${reason} Wait for CI and fix what fails (RUNBOOK § Delivery: never bypass checks). In an emergency Eric merges on GitHub himself.`);
};

// Two green PRs can silently duplicate lockfile entries when merged in sequence.
function checkLockfileBase({ headRefOid, baseRefName, url, author, changedFiles }, read, auto) {
  const match = PR_URL.exec(url);
  if (!match) refuseMerge("could not identify the PR.");
  const repo = `repos/${match[1]}`;
  // Include renamed files and reject incomplete lists, including GitHub's file cap.
  const files = read(["api", "--paginate", `${repo}/pulls/${match[2]}/files?per_page=100`, "--jq", ".[] | [.filename, .previous_filename] | @json"]).trim();
  const paths = files ? files.split("\n").map(line => JSON.parse(line)) : [];
  const valid = path => typeof path === "string" && path.length > 0;
  const complete = pair => Array.isArray(pair) && valid(pair[0]) && (pair[1] === null || valid(pair[1]));
  if (paths.length !== changedFiles || !paths.every(complete)) refuseMerge(`could not read all changed files for ${url}.`);
  if (!paths.flat().some(path => /(^|\/)pnpm-lock\.yaml$/.test(path))) return;

  // A PR can retain the SHA of an older base. Resolve the branch at comparison time.
  if (!valid(baseRefName) || !/^[0-9a-f]{40}$/i.test(headRefOid)) refuseMerge(`could not read base and head for ${url}.`);
  const behind = read(["api", `${repo}/compare/${encodeURIComponent(baseRefName)}...${headRefOid}?per_page=1`, "--jq", ".behind_by"]).trim();
  if (!/^\d+$/.test(behind)) refuseMerge(`could not compare the base for ${url}.`);
  if (Number(behind) > 0) {
    const action = /^(?:app\/)?dependabot(?:\[bot\])?$/i.test(author?.login) ? "Request @dependabot rebase" : "Update the branch with a rebase";
    refuseMerge(`${url} changes pnpm-lock.yaml and the base moved. ${action} first, then wait for green checks on the new head.`);
  }
  if (auto) refuseMerge(`Merge ${url} without --auto so the lockfile base is checked at merge time.`);
}

// `{ required, checks: [{ name, bucket }], headSha }` from gh: the required checks when
// the repo has any, else every check. Throws when gh cannot tell.
export function ghMergeChecks({ selector, repo, cwd, auto }, deadline = Date.now() + 20000) {
  // Antigravity ignores a timed-out hook. All reads must finish inside its 30s limit.
  const read = (args) => {
    const timeout = deadline - Date.now();
    if (timeout <= 0) throw new Error("GitHub check deadline exceeded");
    return execFileSync("gh", args, { cwd, encoding: "utf8", timeout, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "pipe"] });
  };
  const base = ["pr", "checks", ...(selector === undefined ? [] : [String(selector)]), ...(repo ? ["--repo", repo] : []), "--json", "name,bucket"];
  const run = (extra) => {
    try {
      return { status: 0, stdout: read([...base, ...extra]), stderr: "" };
    } catch (error) {
      // gh exits non-zero while a check fails (1) or is pending (8) but still prints the JSON.
      return { status: error.status ?? 1, stdout: String(error.stdout ?? ""), stderr: String(error.stderr || error.message || "") };
    }
  };
  const list = (result) => {
    try {
      const value = JSON.parse(result.stdout);
      return Array.isArray(value) ? value : null;
    } catch {
      return null;
    }
  };
  const why = (result) => result.stderr.trim().split("\n")[0] || `gh exited with ${result.status}`;
  let pr;
  try {
    pr = JSON.parse(read(["pr", "view", ...base.slice(2, base.indexOf("--json")), "--json", "url,author,headRefOid,baseRefName,changedFiles"]));
  } catch (error) {
    throw new Error(String(error.stderr || error.message || "").trim().split("\n")[0] || "gh pr view failed");
  }
  checkLockfileBase(pr, read, auto);
  const headSha = pr.headRefOid;
  const required = run(["--required"]);
  const requiredChecks = list(required);
  if (requiredChecks?.length) return { required: true, checks: requiredChecks, headSha };
  if (!requiredChecks && !/no required checks reported/.test(required.stderr)) throw new Error(why(required));
  const all = run([]);
  const checks = list(all);
  if (checks) return { required: false, checks, headSha };
  if (/no checks reported/.test(all.stderr)) return { required: false, checks: [], headSha };
  throw new Error(why(all));
}

// Refuses the merge unless every check that counts is green.
export function gateMerge(target, options) {
  let result;
  try {
    if (typeof options.mergeChecks !== "function") throw new Error("no way to read checks");
    result = options.mergeChecks(target);
  } catch (error) {
    if (error instanceof Decision) throw error;
    refuseMerge(`could not read the checks on the PR head (${error.message}).`);
  }
  if (target.auto && !target.admin && result.required) return;
  const checks = Array.isArray(result?.checks) ? result.checks : [];
  if (!checks.length) refuseMerge("no checks are reported on the PR head yet.");
  // Without required checks, CI's `check` job (baseline.md) must be there too, so a
  // quick side job that reports first cannot stand in for CI.
  if (!result.required && !checks.some((check) => check?.name === "check")) refuseMerge(`CI's check job is not reported on the PR head yet. Found: ${checks.map((check) => check?.name).join(", ")}.`);
  const open = checks.filter((check) => check?.bucket !== "pass" && check?.bucket !== "skipping");
  if (open.length) refuseMerge(`not every ${result.required ? "required " : ""}check on the PR head is green: ${open.map((check) => `${check?.name} (${check?.bucket})`).join(", ")}.`);
  // Bind the merge to the head whose checks were read, so a later push cannot ride along.
  if (target.bind === undefined) return;
  const head = typeof result.headSha === "string" && /^[0-9a-f]{40}$/i.test(result.headSha) ? result.headSha : undefined;
  if (!head) refuseMerge("could not read the PR head the checks belong to.");
  if (!target.bind.value) refuseMerge(`the checks are green on ${head}; bind the merge to that head with ${target.bind.how.replace("SHA", head)}.`);
  if (target.bind.value.toLowerCase() !== head.toLowerCase()) refuseMerge(`the PR head is ${head}, not ${target.bind.value}; read it again before merging.`);
}

const GH_MERGE_VALUE_FLAGS = new Set(["-R", "--repo", "-b", "--body", "-F", "--body-file", "-t", "--subject", "-A", "--author-email", "--match-head-commit"]);
const PR_URL = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/;

// Short gh flags that take a value (`pr merge` and `api`); others are switches.
const GH_SHORT_VALUES = new Set(["R", "b", "F", "t", "A", "X", "H", "f", "q", "p"]);
// Splits grouped short flags as gh does: `-sR o/r` is `-s -R o/r`, `-iXPUT` is `-i -X PUT`.
function splitShortFlags(args) {
  const out = [];
  for (const word of args) {
    if (!/^-[A-Za-z]{2,}/.test(word) || word.includes("=")) { out.push(word); continue; }
    for (let k = 1; k < word.length; k++) {
      out.push(`-${word[k]}`);
      if (GH_SHORT_VALUES.has(word[k])) {
        if (k + 1 < word.length) out.push(word.slice(k + 1));
        break;
      }
    }
  }
  return out;
}

function checkGh(rawArgs, context, env, options) {
  const args = splitShortFlags(rawArgs);
  // `-R`/`--repo` may stand anywhere: `gh -R o/r pr merge 7`, `gh pr -R o/r merge 7`.
  let repo = env?.GH_REPO ?? exported.GH_REPO;
  const words = [];
  for (let j = 0; j < args.length; j++) {
    const word = args[j];
    if (word === "-R" || word === "--repo") repo = args[++j];
    else if (/^(-R|--repo)=/.test(word)) repo = word.slice(word.indexOf("=") + 1);
    else if (/^-R./.test(word)) repo = word.slice(2);
    else if (GH_MERGE_VALUE_FLAGS.has(word)) words.push(word, args[++j]);
    else words.push(word);
  }
  if (words[0] === "pr" && words[1] === "merge") {
    let selector;
    let auto = false;
    let disableAuto = false;
    let admin = false;
    const enabled = word => !word.includes("=") || /=(1|t|true)$/i.test(word);
    let match = "";
    for (let j = 2; j < words.length; j++) {
      const word = words[j];
      if (/^--disable-auto(?:=|$)/.test(word)) disableAuto = enabled(word);
      else if (/^--auto(?:=|$)/.test(word)) auto = enabled(word);
      // `--admin` merges past the repo's requirements, so GitHub would not wait for them.
      else if (/^--admin(?:=|$)/.test(word)) admin = enabled(word);
      else if (word === "--match-head-commit") match = words[++j] ?? "";
      else if (word.startsWith("--match-head-commit=")) match = word.slice(20);
      else if (GH_MERGE_VALUE_FLAGS.has(word)) j++;
      else if (word !== undefined && !word.startsWith("-") && selector === undefined) selector = word;
    }
    if (disableAuto) return;
    const url = selector?.match(PR_URL);
    if (url) [repo, selector] = [url[1], url[2]];
    // An unresolved cd would otherwise make execFileSync use the hook's own repository.
    if (!repo && (!context.cwd || context.uncertainMergeDir)) refuseMerge("could not resolve the working directory. Name the repository with -R or a PR URL.");
    if (/[$`]/.test(`${repo ?? ""}${selector ?? ""}`)) refuseMerge("could not tell which PR it merges.");
    return gateMerge({ selector, repo, auto, admin, cwd: context.cwd, bind: { value: match, how: "--match-head-commit SHA" } }, options);
  }
  if (words[0] === "api") {
    const text = words.join(" ");
    if (/mergePullRequest|enablePullRequestAutoMerge/.test(text)) refuseMerge("a GraphQL merge cannot be checked; use gh pr merge or pull_request_merge.");
    const path = words.slice(1).map((word) => word?.match(/^\/?repos\/([^/]+\/[^/]+)\/pulls\/(\d+)\/merge\/?$/)).find(Boolean);
    if (!path) return;
    let method = "GET";
    for (let j = 1; j < words.length; j++) {
      const word = words[j] ?? "";
      if (word === "-X" || word === "--method") method = words[++j] ?? "";
      else if (/^(-X|--method)=/.test(word)) method = word.slice(word.indexOf("=") + 1);
      else if (/^-X./.test(word)) method = word.slice(2);
    }
    if (!/^put$/i.test(method)) return;
    let sha = "";
    for (let j = 1; j < words.length; j++) {
      const word = words[j] ?? "";
      const field = word === "-f" || word === "-F" || word === "--field" || word === "--raw-field" ? words[++j] ?? "" : /^--(raw-)?field=/.test(word) ? word.slice(word.indexOf("=") + 1) : undefined;
      if (field?.startsWith("sha=")) sha = field.slice(4);
    }
    return gateMerge({ selector: path[2], repo: path[1], auto: false, cwd: context.cwd, bind: { value: sha, how: "-f sha=SHA" } }, options);
  }
}

// Merge tools an MCP server offers, by the end of their name.
export const MERGE_TOOL = /(^|__|^mcp_.+_)(pull_request_merge|(github_)?merge_pull_request|MergePullRequest)$/;

// The decision for a merge through an MCP tool, like `evaluate` for a command.
export function evaluateMergeTool(name, input, options) {
  try {
    const args = input && typeof input === "object" ? input : {};
    if (/MergePullRequest$/.test(name)) refuseMerge("this tool merges by a Linear PR id the guard cannot check; use pull_request_merge or gh pr merge.");
    if (/pull_request_merge$/.test(name)) {
      if (args.stack) refuseMerge("a stack merge also merges the layers below, whose checks the guard does not read; merge each PR on its own.");
      if (args.repository == null && (args.owner != null || args.repo != null) && !(args.owner && args.repo)) refuseMerge("name both owner and repo.");
      const repository = args.repository ?? (args.owner && args.repo ? `${args.owner}/${args.repo}` : undefined);
      if (repository !== undefined && (typeof repository !== "string" || !repository.trim())) refuseMerge("could not tell which repository it merges.");
      if (args.environmentId && (args.number === undefined || !repository)) refuseMerge("on another machine, pass number and repository so the guard can read the checks.");
      const local = repository && isAbsolute(repository);
      gateMerge({ selector: args.number, repo: local ? undefined : repository, auto: args.auto === true, cwd: local ? repository : options.cwd, bind: { value: typeof args.expectedHeadSha === "string" ? args.expectedHeadSha : "", how: "expectedHeadSha SHA" } }, options);
    } else {
      const number = args.pullNumber ?? args.pull_number ?? args.pr_number;
      const repo = typeof args.repository_full_name === "string" ? args.repository_full_name : typeof args.owner === "string" && typeof args.repo === "string" ? `${args.owner}/${args.repo}` : undefined;
      if (!repo || number === undefined) refuseMerge("could not tell which PR it merges.");
      // A merge that cannot name its head could take a push made after the check read.
      const sha = [args.sha, args.expected_head_sha, args.expectedHeadSha, args.head_sha].find((value) => typeof value === "string" && value) ?? "";
      if (!sha) refuseMerge("this tool cannot bind the merge to the head whose checks were read; use pull_request_merge with expectedHeadSha, or gh pr merge --match-head-commit.");
      gateMerge({ selector: number, repo, auto: false, cwd: options.cwd, bind: { value: sha, how: "sha SHA" } }, options);
    }
    return null;
  } catch (error) {
    if (error instanceof Decision) return { decision: error.kind, reason: error.reason };
    return { decision: "deny", reason: `merge refused: could not check it (${error.message}).` };
  }
}

const XCRUN_VALUE_FLAGS = new Set(["--sdk", "-sdk", "--toolchain", "-toolchain"]);

// The secret files of the `Read(...)` rules in BASELINE_DENY
// (toolkit/scripts/lib/project/agent-permissions.mjs; a test keeps them in
// step): file names anywhere, and paths under the home folder. Checked only
// with `secretReads` (Codex and Antigravity), which have no read rules.
export const SECRET_NAMES = [".env", ".env.*", ".dev.vars", ".dev.vars.*", "*.pem", "*.key", "*.p8", "*.p12", "*.jks", "*.keystore", "credentials.json"];
export const SECRET_HOME = [".ssh/", ".aws/", ".gnupg/", ".config/gh/", ".convex/", ".expo/", ".netrc", ".npmrc"];
const SECRET_NAME_RE = new RegExp(`^(${SECRET_NAMES.map((name) => name.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*")).join("|")})$`);
// Programs that take a file name without reading the file.
const NAME_ONLY = new Set(["ls", "test", "[", "stat", "touch", "rm", "chmod", "echo", "printf"]);
const GIT_NAME_ONLY = new Set(["check-ignore", "status", "rm"]);
const GIT_VALUE_OPTIONS = new Set(["-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix", "--config-env", "--list-cmds", "--attr-source"]);
// A name for each secret pattern, to test a wildcard the guard cannot expand.
const SECRET_SAMPLES = SECRET_NAMES.map((name) => name.replace("*", "x"));
// Bash brace expansion of one word (`a{b,c}d`, `x{1..3}`), innermost first;
// undefined past 256 words, which then counts as a secret.
function expandBraces(word) {
  let words = [word];
  for (let round = 0; round < 16; round++) {
    let changed = false;
    const next = [];
    for (const one of words) {
      const match = /\{([^{}]*)\}/.exec(one);
      const body = match?.[1];
      const range = body === undefined ? null : /^(-?\w+)\.\.(-?\w+)$/.exec(body);
      let parts;
      if (range) {
        const [a, z] = [range[1], range[2]];
        const numeric = /^-?\d+$/.test(a) && /^-?\d+$/.test(z);
        const [from, to] = numeric ? [Number(a), Number(z)] : [a.charCodeAt(0), z.charCodeAt(0)];
        if (Math.abs(to - from) > 256 || (!numeric && (a.length !== 1 || z.length !== 1))) return undefined;
        parts = Array.from({ length: Math.abs(to - from) + 1 }, (_, n) => (from <= to ? from + n : from - n)).map((v) => (numeric ? String(v) : String.fromCharCode(v)));
      } else if (body !== undefined && body.includes(",")) parts = body.split(",");
      if (!parts) { next.push(one); continue; }
      changed = true;
      for (const part of parts) next.push(one.slice(0, match.index) + part + one.slice(match.index + match[0].length));
      if (next.length > 256) return undefined;
    }
    words = next;
    if (!changed) return words;
  }
  return undefined;
}
// A shell glob as a regex (`[!a]` is `[^a]`), to test it against a literal name.
function globRegex(glob) {
  return new RegExp(`^${glob.replace(/\[!?\^?[^\]]*\]|[*?]|[.+^${}()|\\]/g, (part) => (part === "*" ? ".*" : part === "?" ? "." : part.startsWith("[") ? `[${/^\[[!^]/.test(part) ? "^" : ""}${part.slice(/^\[[!^]/.test(part) ? 2 : 1, -1).replace(/[\\\]]/g, "\\$&")}]` : `\\${part}`))}$`);
}
// Whether a file-name glob with character classes (`.en[v].local`) could name
// a secret file: each plain class is tried with each of its characters (up to
// 256 names, else it counts), and the glob is tested against a sample name for
// each pattern, with a class as any character.
function globCouldBeSecret(name) {
  const asRegex = new RegExp(`^${name.replace(/\[[^\]]*\]|[*?]|[.+^${}()|\\]/g, (part) => (part === "*" ? ".*" : part === "?" || part.startsWith("[") ? "." : `\\${part}`))}$`);
  if (SECRET_SAMPLES.some((sample) => asRegex.test(sample))) return true;
  let names = [""];
  for (const part of name.split(/(\[[^\]]*\])/)) {
    if (!part.startsWith("[")) { names = names.map((prefix) => prefix + part); continue; }
    const body = part.slice(1, -1);
    if (/^[!^]/.test(body)) return true; // a negated class can be almost anything
    const chars = body.replace(/(.)-(.)/g, (_, a, z) => String.fromCharCode(...Array.from({ length: Math.max(0, z.charCodeAt(0) - a.charCodeAt(0) + 1) }, (__, n) => a.charCodeAt(0) + n)));
    names = names.flatMap((prefix) => [...chars].map((c) => prefix + c));
    if (names.length > 256) return true;
  }
  return names.some((candidate) => SECRET_NAME_RE.test(candidate.replace(/\*/g, "x").replace(/\?/g, "x")) || (/[*?]/.test(candidate) && SECRET_SAMPLES.some((sample) => new RegExp(`^${candidate.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`).test(sample))));
}
const SEARCHES = new Set(["grep", "egrep", "fgrep", "rg", "ag"]);
// The short options of each search that take a value (GNU and BSD grep, ripgrep).
const GREP_SHORTS = "ABCDdefm";
const SEARCH_LONG_VALUES = new Set(["--glob", "--iglob", "--type", "--type-not", "--type-add", "--type-clear", "--max-depth", "--max-count", "--context", "--after-context", "--before-context", "--replace", "--max-filesize", "--threads", "--encoding", "--sort", "--sortr", "--color", "--colors", "--pre", "--pre-glob", "--path-separator", "--engine", "--max-columns", "--include", "--exclude", "--exclude-dir", "--label", "--binary-files", "--devices", "--directories", "--group-separator", "--context-separator", "--field-match-separator", "--field-context-separator", "--dfa-size-limit", "--regex-size-limit"]);
const SEARCH_LONG_FILES = new Set(["--ignore-file", "--exclude-from"]);
const SEARCH_VALUE_SHORTS = { grep: GREP_SHORTS, egrep: GREP_SHORTS, fgrep: GREP_SHORTS, rg: "ABCdEefgjMmrTt" };
const FIND_NAMES = /^-(i?name|i?path|i?wholename|i?regex|i?lname)$/;
// Programs a substituted command name (`$(echo eas) submit`) is tried as.
const GUARDED = ["rm", "git", "convex", "eas", "wrangler", "pnpm", "npm", "yarn", "find", "sh", "simlock", "simctl", "asc", "xcrun", "gh"];
const FIND_EXEC = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
// Tests that narrow what `find` deletes in a project root (`-name '*.log'`).
const FIND_FILTER = /^-(i?name|i?path|i?wholename|i?regex|empty|newer\w*|[acm](time|min))$/;

// The script a shell reads from a pipe: a heredoc body or the words of `echo`
// or `printf`. Undefined when it cannot be known (`curl … | sh`).
function pipedScript(from) {
  if (typeof from.stdin === "string") return from.stdin;
  const { words } = unwrap(from);
  if (!words?.length) return undefined;
  const program = programName(words[0]);
  let args = words.slice(1);
  if (program === "echo") while (args.length && /^-[neE]+$/.test(args[0])) args = args.slice(1);
  else if (program !== "printf") return undefined;
  // A `$` marks an expansion whose value the guard cannot see.
  if (args.some((word) => word.includes("$"))) return undefined;
  return program === "printf" ? printfOutput(args) : args.join(" ");
}

// Backslash escapes `printf` reads alike in its format and in `%b` arguments.
// `\"` and `\'` are left out: bash drops the backslash in a format but keeps it
// in `%b`, and dash keeps it in both, so they make the shell ask.
const PRINTF_ESCAPES = { n: "\n", t: "\t", r: "\r", "\\": "\\", a: "\x07", b: "\b", f: "\f", v: "\v" };

// Replaces the escapes in `text`. Undefined for an escape it does not know (`\0101`, `\x41`).
function printfEscapes(text) {
  let unknown = false;
  const out = text.replace(/\\(.?)/gs, (_, char) => {
    if (char in PRINTF_ESCAPES) return PRINTF_ESCAPES[char];
    unknown = true;
    return "";
  });
  return unknown ? undefined : out;
}

// What `printf format args…` prints: the format is applied to the arguments and
// reused while arguments remain. Undefined for a conversion other than `%s`,
// `%b` and `%%`, an unknown escape, or an option (`printf -v name …` prints nothing).
function printfOutput(args) {
  if (args[0] === "--") args = args.slice(1);
  const [format, ...rest] = args;
  if (format === undefined) return "";
  if (format.startsWith("-")) return undefined;
  let output = "";
  let index = 0;
  do {
    const start = index;
    let unknown = false;
    const text = format.replace(/%(.?)|\\(.?)/gs, (_, conversion, escape) => {
      if (escape !== undefined) return printfEscapes(`\\${escape}`) ?? ((unknown = true), "");
      if (conversion === "%") return "%";
      if (conversion === "s") return rest[index++] ?? "";
      if (conversion === "b") return printfEscapes(rest[index++] ?? "") ?? ((unknown = true), "");
      unknown = true;
      return "";
    });
    if (unknown) return undefined;
    output += text;
    if (index === start) break;
  } while (index < rest.length);
  return output;
}

// True when a shell's words (`bash`, `sh -s -- x`) make it read its script
// from stdin rather than from `-c` or a script file.
function readsStdin(args) {
  for (let j = 0; j < args.length; j++) {
    const word = args[j];
    if (word === "--") return args[j + 1] === undefined;
    if (/^[-+]o$/.test(word) || word === "--rcfile" || word === "--init-file") { j++; continue; }
    if (/^-[a-zA-Z]*s[a-zA-Z]*$/.test(word)) return true;
    if (!word.startsWith("-") && !word.startsWith("+")) return false;
  }
  return true;
}

// True when an interpreter (`node`, `python3 -u`, `perl -`) reads its program
// from stdin rather than from an inline option or a script file.
function interpreterReadsStdin(program, args) {
  const inline = INTERPRETERS.find(([name]) => name.test(program))?.[1];
  if (!inline) return false;
  for (let j = 0; j < args.length; j++) {
    const word = args[j];
    if (word === "-") return true;
    if (word === "--") return args[j + 1] === undefined || args[j + 1] === "-";
    if (inline.test(word) || !word.startsWith("-")) return false;
  }
  return true;
}

export function check(command, options) {
  const cwdStart = options.cwd;
  const home = options.home;
  // The first ask a guarded program raised; thrown once no command is denied.
  let pendingAsk = null;
  const project = options.projectDir;
  const extraRoots = options.additionalDirectories ?? [];
  const tempRoots = options.tempRoots ?? [];
  let cwd = cwdStart;
  exported = {};

  const resolvePath = (raw) => {
    let path = raw;
    if (path === "~" || path.startsWith("~/")) path = home + path.slice(1);
    path = path.replace(/^\$\{?HOME\}?(?=\/|$)/, home);
    if (cwd !== undefined) path = path.replace(/^\$\{?PWD\}?(?=\/|$)/, cwd);
    if (options.tmpdir) path = path.replace(/^\$\{?TMPDIR\}?(?=\/|$)/, options.tmpdir);
    if (/[$~`]/.test(path)) return undefined;
    if (isAbsolute(path)) return path;
    if (cwd === undefined) return undefined;
    return `${cwd}/${path}`;
  };
  const inside = (path, root) => {
    const rel = relative(root, path);
    return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
  };
  // Compares real locations: a symlinked folder inside the project that points
  // elsewhere does not make its target deletable. The last part stays as is,
  // since `rm -rf link` removes only the link.
  // Walks the path in filesystem order, so `linked/../x` climbs from the
  // symlink's target the way the kernel does.
  // A trailing slash (`linked/`) makes rm follow the last part too.
  const real = (path) => {
    const parts = path.split("/").filter((part) => part !== "" && part !== ".");
    const last = /\/\.?$/.test(path) ? undefined : parts.pop();
    let current = "/";
    for (const part of parts) {
      if (part === "..") { current = dirname(current); continue; }
      const next = join(current, part);
      let link = false;
      try { link = lstatSync(next).isSymbolicLink(); } catch { /* missing: keep lexical */ }
      if (link) {
        try { current = realpathSync(next); } catch { current = next; }
      } else current = next;
    }
    if (last === undefined) return current;
    return last === ".." ? dirname(current) : join(current, last);
  };
  // Resolves a root the same way as a target, so a root that does not exist
  // yet under a symlinked folder (macOS `/tmp` -> `/private/tmp`) still
  // matches the target it names.
  const realRoot = (root) => real(`${resolve(root)}/`);
  const roots = [project, ...extraRoots, ...tempRoots].filter(Boolean).map(realRoot);
  // A root itself or a folder holding one (a checkout under /tmp) is never
  // deletable, even when another allowed root contains it.
  const isDeletable = (path) => {
    const target = real(path);
    if (roots.some((root) => root === target || inside(root, target))) return false;
    return roots.some((root) => inside(target, root));
  };
  const isRoot = (path) => roots.some((root) => root === real(path));
  let cdSeen = false;
  // Folders a `mkdir` earlier in this call creates, so a later `cd` into one succeeds.
  const created = new Set();
  const hasSubshell = /[()`]/.test(command);
  // Script files a `bash < file` is reading, so a file that feeds itself stops.
  const reading = new Set();
  // The parser flattens pipelines and conditionals. Only a plain && chain
  // guarantees that a preceding cd took effect in the shell running gh.
  const uncertainMergeDir = /(?:\b(?:pushd|popd|chdir|builtin\s+cd)|!\s*cd)\b/.test(command)
    || (/\bcd\b/.test(command) && /[;|\n]|(?<![&>])&(?!&)/.test(command.trim()));
  const context = { uncertainMergeDir, get cwd() { return cwd; }, get cdSeen() { return cdSeen; }, resolvePath, isDeletable, isRoot };

  // A secret file from the deny list, by name anywhere or by place under home.
  // A symlink counts by its target too.
  const homeSecret = (path) => SECRET_HOME.some((entry) => {
    const target = join(home, entry);
    return entry.endsWith("/") ? path === target.slice(0, -1) || path.startsWith(target) : path === target;
  });
  // `~/.s[s]h/id_ed25519`: a wildcard path under home that could reach a protected folder or file.
  const homeSecretGlob = (path) => {
    if (!path.startsWith(`${home}/`)) return false;
    const parts = path.slice(home.length + 1).split("/");
    return SECRET_HOME.some((entry) => {
      const folder = entry.endsWith("/");
      const names = entry.replace(/\/$/, "").split("/");
      if (folder ? parts.length < names.length : parts.length !== names.length) return false;
      return names.every((name, n) => globRegex(parts[n]).test(name));
    });
  };
  const isSecret = (path) => {
    if (SECRET_NAME_RE.test(basename(path)) || homeSecret(resolve(path))) return true;
    let target;
    try { target = realpathSync(path); } catch { return false; }
    return SECRET_NAME_RE.test(basename(target)) || homeSecret(target);
  };
  // `colon`: also a `rev:path` or `host:path` word (`git show HEAD:.env`);
  // left out for flag values such as `--grep=fix:.env`.
  const secretRead = (word, colon = true) => {
    // Bash splits `.env{,.local}` and `x{1..3}` into separate words first.
    if (/\{[^}]*(,|\.\.)[^}]*\}/.test(word)) {
      const words = expandBraces(word);
      return words === undefined || words.some((one) => !/\{[^}]*(,|\.\.)[^}]*\}/.test(one) && secretRead(one, colon));
    }
    const raw = word.replace(/\/+$/, "");
    if (raw === "") return false;
    if (SECRET_NAME_RE.test(basename(raw))) return true;
    if (colon && raw.includes(":") && SECRET_NAME_RE.test(basename(raw.slice(raw.lastIndexOf(":") + 1)))) return true;
    const path = resolvePath(raw);
    if (path === undefined) return false;
    if (isSecret(path)) return true;
    // `cat .env*`, `cat ~/.ssh/*`: check what the wildcard reaches. One the
    // guard cannot expand (`.en[v]*`) counts when it could name a secret file.
    if (/[*?[]/.test(raw)) {
      const matches = expand(resolve(path));
      if (matches !== undefined) return matches.some(isSecret);
      return globCouldBeSecret(basename(raw)) || homeSecretGlob(resolve(path));
    }
    return false;
  };
  const checkSecretReads = (program, allArgs, inputs) => {
    let args = allArgs;
    let positional = [];
    const values = [];
    // Git's global options come before its subcommand (`git -C status rm x`).
    let gitAt = 0;
    const gitDirs = [];
    if (program === "git") {
      for (; gitAt < args.length && args[gitAt].startsWith("-"); gitAt++) {
        if (args[gitAt] === "-C") gitDirs.push(args[++gitAt]);
        else if (GIT_VALUE_OPTIONS.has(args[gitAt])) gitAt++;
      }
      args = args.slice(gitAt);
    }
    if (!NAME_ONLY.has(program) && !(program === "git" && GIT_NAME_ONLY.has(args[0]))) {
      const shorts = SEARCH_VALUE_SHORTS[program];
      let patternGiven = false;
      let operands = false;
      for (let k = 0; k < args.length; k++) {
        const word = args[k];
        // After `--` every word is an operand (`rg -- -e .env`).
        if (operands) { positional.push(word); continue; }
        if (word === "--") { operands = true; continue; }
        if (shorts && /^-[a-zA-Z0-9]/.test(word)) {
          // A short-option cluster (`-rfe x`): the first option that takes a
          // value takes the rest of the word, or the next word. A -e pattern is
          // text; a -f file is read; other values (`-A 3`, `-g '*.ts'`) are neither.
          const at = [...word.slice(1)].findIndex((c) => shorts.includes(c));
          if (at === -1) continue;
          const flag = word[at + 1];
          let value = word.slice(at + 2);
          if (value === "") value = args[++k] ?? "";
          if (flag === "e" || flag === "f") patternGiven = true;
          if (flag === "f") values.push(value);
          continue;
        }
        // A long option's separate value (`rg --glob '*.ts' .env src`); one naming a file it reads is checked.
        // (grep's `--color` takes its value only after `=`.)
        if (shorts && !word.includes("=") && (SEARCH_LONG_VALUES.has(word) || SEARCH_LONG_FILES.has(word)) && !(word === "--color" && program !== "rg")) {
          const value = args[++k] ?? "";
          if (SEARCH_LONG_FILES.has(word)) values.push(value);
          continue;
        }
        if (shorts && /^--(regexp|file)(=|$)/.test(word)) {
          patternGiven = true;
          const value = word.includes("=") ? word.slice(word.indexOf("=") + 1) : args[++k] ?? "";
          if (word.startsWith("--file")) values.push(value);
          continue;
        }
        // An attached filter value (`--exclude=.env`, `--glob=.env`) is not a file the search reads.
        if (shorts && word.includes("=") && SEARCH_LONG_VALUES.has(word.slice(0, word.indexOf("=")))) continue;
        // `find . -name .env` prints names; with -exec or -ok the file is opened, so the name counts.
        if (program === "find" && FIND_NAMES.test(word) && !args.some((other) => FIND_EXEC.has(other))) { k++; continue; }
        // `--env-file=.env` names the file in its value.
        if (!word.startsWith("-")) {
          positional.push(word);
          // `dd if=.env`: a `key=value` operand names its file in the value.
          if (/^[A-Za-z_][\w.-]*=./.test(word)) values.push(word.slice(word.indexOf("=") + 1));
        }
        else if (/^--?[^=]+=/.test(word)) values.push(word.slice(word.indexOf("=") + 1));
        // `curl -T.env`, `-sT.env`: an attached short-option value may start after any letter of the cluster.
        else if (/^-[A-Za-z]./.test(word)) {
          for (let i = 2; i < word.length && /[A-Za-z]/.test(word[i - 1]); i++) values.push(word.slice(i));
        }
      }
      // A search's first word is its pattern (`rg -F .env src`), unless -e/-f gave it.
      if (SEARCHES.has(program) && !patternGiven) positional = positional.slice(1);
    }
    // Git reads its operands in the folder its `-C` options name.
    const before = cwd;
    for (const dir of gitDirs) cwd = dir === undefined || (cwd === undefined && !isAbsolute(dir)) ? undefined : resolvePath(dir);
    let secret;
    try {
      // `curl -d @.env`, `-F file=@.env`: a leading @ names a file to read.
      const at = (word) => word.length > 1 && word.startsWith("@") ? [word, word.slice(1)] : [word];
      secret = positional.flatMap(at).find((word) => secretRead(word)) ?? values.flatMap(at).find((word) => secretRead(word, false));
    } finally {
      cwd = before;
    }
    secret ??= inputs.find((word) => secretRead(word));
    if (secret !== undefined) refuse(`"${secret}" is a secret file on the agent deny list (developer-home toolkit/standards/agent-permissions.md), so a command may not read, print, copy or load it. Read env.manifest.ts for variable names, and use the repo env scripts that write values without printing them.`);
  };

  // `inherited` holds variables set for a wrapping command (`KEY=x sh -c '…'`).
  const visit = (commands, inherited = {}) => {
    for (const raw of commands) {
      const before = cwd;
      // An ask waits for the rest of the call: a later command may be denied
      // outright, and approving the ask must not let that one through.
      try {
        (() => {
          const unwrapped = unwrap(raw);
          // The shell opens redirects before a wrapper changes folder (`env -C /tmp cat < .npmrc`).
          if (options.secretReads) checkSecretReads("", [], raw.inputs ?? []);
          const scoped = { ...inherited, ...(unwrapped.env ?? {}) };
          const saved = cwd;
          for (const dir of unwrapped.chdir ?? []) cwd = dir === undefined ? undefined : resolvePath(dir);
          // `sh -c 'cat "$1"' sh .env` passes the file as a positional word, so a
          // shell's arguments after its script are checked too; the script text
          // itself is checked through its parsed commands.
          if (options.secretReads) {
            // A wrapper's own reads (`env -C ~/.ssh xargs -a id_ed25519`) happen in its folder.
            checkSecretReads("", [], unwrapped.reads ?? []);
            if (unwrapped.nested) checkSecretReads("", unwrapped.args ?? [], []);
            else {
              const own = unwrapped.words ?? [];
              checkSecretReads(own.length ? programName(own[0]) : "", own.slice(1), []);
            }
          }
          // A child shell or a wrapper's directory change does not reach the
          // commands after it; `eval` runs in the current shell, so its `cd` does.
          const restore = unwrapped.subshell || (unwrapped.chdir ?? []).length > 0;
          if (unwrapped.nested) {
            visit(unwrapped.nested, scoped);
            if (restore) cwd = saved;
            return;
          }
          const { words } = unwrapped;
          const env = scoped;
          if (!words.length) { if (restore) cwd = saved; return; }
          const program = programName(words[0]);
          const args = words.slice(1);
          if (program === "cd") {
            cdSeen = true;
            const target = args.find((word) => !word.startsWith("-"));
            // CDPATH can send a relative `cd build` to /elsewhere/build.
            const cdpath = env.CDPATH ?? exported.CDPATH ?? options.cdpath;
            const searched = cdpath && target !== undefined && !isAbsolute(target) && !/^\.\.?(\/|$)/.test(target);
            if (restore) cwd = saved;
            // The parser flattens `( … )`, `$( … )` and backticks, so with any of
            // them in the command a cd may or may not reach later commands.
            else if (searched || hasSubshell) cwd = undefined;
            // `cd -` goes to OLDPWD; a cd into a missing folder fails and stays put.
            else if (args.includes("-")) cwd = undefined;
            else {
              const next = target === undefined ? home : resolvePath(target);
              // (Only when the current folder exists, so a missing target means a failed cd.)
              const failed = next === undefined || (!isDirectory(next) && !created.has(resolve(next)) && (cwd === undefined || isDirectory(cwd)));
              cwd = failed ? undefined : next;
            }
            return;
          }
          if (/\$/.test(words[0])) {
            // `$(echo eas) submit`, `$CMD -rf /`: the guard cannot see which
            // program runs, so it asks when any guarded program would be denied.
            for (const candidate of [args, ...GUARDED.map((name) => [name, ...args])]) {
              if (!candidate.length) continue;
              const before = cwd;
              try {
                visit([candidate], env);
              } catch (error) {
                if (error instanceof Decision) ask(`could not tell which program "${words[0]}" runs, and with these arguments it may be irreversible.`);
                throw error;
              } finally {
                cwd = before;
              }
            }
            if (restore) cwd = saved;
            return;
          }
          if (SHELLS.has(program) && raw.stdinFile !== undefined && readsStdin(args)) {
            // `bash < script.sh`: the file is the script, so its commands are checked.
            const path = resolvePath(raw.stdinFile);
            const key = path === undefined ? undefined : resolve(path);
            let script;
            try { if (key !== undefined && !reading.has(key)) script = readFileSync(key, "utf8"); } catch { /* unreadable: ask below */ }
            if (script === undefined) ask(`could not tell what ${program} runs: it reads its script from "${raw.stdinFile}".`);
            const before = cwd;
            reading.add(key);
            visit(parse(script), env);
            reading.delete(key);
            cwd = before;
            if (restore) cwd = saved;
            return;
          }
          if (raw.pipedFrom && interpreterReadsStdin(program, args) && pipedScript(raw.pipedFrom) === undefined) {
            // `curl … | node`: like `node -e`, a visible program passes; an unknown one asks.
            ask(`could not tell what ${program} runs: it reads its program from a pipe.`);
          }
          if (SHELLS.has(program) && raw.pipedFrom && readsStdin(args)) {
            // `echo 'eas submit' | sh`, `cat <<EOF | bash`: the pipe is the script.
            const script = pipedScript(raw.pipedFrom);
            if (script === undefined) ask(`could not tell what ${program} runs: it reads its script from a pipe.`);
            const before = cwd;
            visit(parse(script), env);
            cwd = before;
            if (restore) cwd = saved;
            return;
          }
          if (program === "mkdir") {
            // `mkdir -p a/b` creates `a` too; without `-p` it fails unless `a` exists.
            const parents = args.some((word) => word === "--parents" || /^-[a-zA-Z]*p/.test(word));
            for (let j = 0; j < args.length; j++) {
              if (args[j] === "-m" || args[j] === "--mode") { j++; continue; }
              if (args[j].startsWith("-")) continue;
              const path = resolvePath(args[j]);
              if (path === undefined) continue;
              const dir = resolve(path);
              if (parents) for (let up = dir; up !== dirname(up); up = dirname(up)) created.add(up);
              else if (isDirectory(dirname(dir)) || created.has(dirname(dir))) created.add(dir);
            }
          }
          dispatch(program, args, env);
          if (restore) cwd = saved;
        })();
      } catch (error) {
        if (!(error instanceof Decision) || error.kind !== "ask") throw error;
        pendingAsk ??= error;
        cwd = before;
      }
    }
  };
  // `find … -delete` and `find … -exec rm`: every start folder must be
  // deletable, or a project root with a name or path filter.
  const checkFind = (args, env) => {
    let j = 0;
    while (j < args.length && (/^-[HLP]$/.test(args[j]) || /^-O\d*$/.test(args[j]) || args[j] === "-D")) j += args[j] === "-D" ? 2 : 1;
    const starts = [];
    while (j < args.length && !args[j].startsWith("-") && args[j] !== "(" && args[j] !== "!") starts.push(args[j++]);
    const expression = args.slice(j);
    let deletes = expression.includes("-delete");
    for (let k = 0; k < expression.length; k++) {
      if (!FIND_EXEC.has(expression[k])) continue;
      const end = expression.findIndex((word, n) => n > k && (word === ";" || word === "+"));
      const command = expression.slice(k + 1, end === -1 ? undefined : end);
      if (command.length) {
        visit([command], env);
        const inner = unwrap(command).words;
        if (inner?.length && programName(inner[0]) === "rm") deletes = true;
      }
      k = end === -1 ? expression.length : end;
    }
    if (!deletes) return;
    const filtered = expression.some((word) => FIND_FILTER.test(word));
    for (const start of starts.length ? starts : ["."]) {
      if (/[*?[{]/.test(start)) ask(`could not tell which folders the find start "${start}" expands to.`);
      const path = context.resolvePath(start);
      if (path === undefined) ask(`could not resolve the find start "${start}".`);
      if (!(isDeletable(path) || (filtered && isRoot(path)))) deny(`find ${start} with -delete or -exec rm reaches outside the project, or empties a project root.`);
    }
  };
  const dispatch = (program, args, env) => {
    if (program === "rm") checkRm(args, context);
    else if (program === "git") checkGit(args, context, env);
    else if (program === "convex") checkConvex(args, env);
    else if (program === "eas" || program === "eas-cli") checkEas(args);
    else if (program === "wrangler") checkWrangler(args);
    else if (program === "find") checkFind(args, env);
    else if (program === "simlock") checkSimlock(args);
    else if (program === "simctl") checkSimctl(args, context, home);
    else if (program === "asc") checkAsc(args);
    else if (program === "gh") checkGh(args, context, env, options);
    else if (program === "xcrun") {
      let j = 0;
      while (j < args.length && args[j].startsWith("-")) j += XCRUN_VALUE_FLAGS.has(args[j]) ? 2 : 1;
      if (args[j] !== undefined) dispatch(programName(args[j]), args.slice(j + 1), env);
    }
    else if (["pnpm", "npm", "yarn", "bun"].includes(program)) {
      const bin = checkScript(program, args);
      if (bin) dispatch(bin.program, bin.args, env);
    }
  };
  visit(parse(command));
  if (pendingAsk) throw pendingAsk;
}

// Returns null when the command may go on to the normal permission flow, or
// { decision: "deny" | "ask", reason } otherwise.
export function evaluate(command, options) {
  try {
    check(command, options);
    return null;
  } catch (error) {
    if (error instanceof Decision) return { decision: error.kind, reason: error.reason };
    return { decision: "ask", reason: `could not check the command (${error.message}).` };
  }
}

// ------------------------------------------------------------------- main

function additionalDirectories(projectDir) {
  try {
    const settings = JSON.parse(readFileSync(join(projectDir, ".claude", "settings.json"), "utf8"));
    const dirs = settings?.permissions?.additionalDirectories;
    return Array.isArray(dirs) ? dirs.filter((dir) => typeof dir === "string").map((dir) => resolve(projectDir, dir)) : [];
  } catch {
    return [];
  }
}

// Codex has no `ask`: a PreToolUse hook that answers it fails and the command
// runs. Nobody answers a prompt in an unattended run either, so deny instead.
export function forCodex(result) {
  if (!result || result.decision !== "ask") return result;
  return { decision: "deny", reason: `${result.reason} Codex cannot ask for approval, so this is denied; spell the command so it can be checked, or leave it to Eric.` };
}

// Antigravity: what a PreToolUse payload asks to run. `run_command` gives
// `CommandLine` (and maybe `Cwd`); a tool that sends input to a running task
// gives `Input`. The task's own folder is unknown (`cwd: null`), so a
// relative path in its input cannot be resolved and asks. `projectCwd` is the session folder, never the command's `Cwd`, so
// a `Cwd` cannot widen the project. null when the tool runs nothing.
export function antigravityCall(input) {
  const call = input?.toolCall;
  const args = call?.args && typeof call.args === "object" ? call.args : {};
  const projectCwd = typeof input?.cwd === "string" && isAbsolute(input.cwd) ? input.cwd : undefined;
  const roots = Array.isArray(input?.workspacePaths) ? input.workspacePaths.filter((dir) => typeof dir === "string" && isAbsolute(dir)) : [];
  if (call?.name === "run_command" && typeof args.CommandLine === "string") {
    const cwd = typeof args.Cwd === "string" && isAbsolute(args.Cwd) ? args.Cwd : projectCwd;
    return { command: args.CommandLine, cwd, projectCwd, roots };
  }
  if (typeof args.Input === "string" && (args.Action === undefined || args.Action === "send_input")) return { command: args.Input, cwd: null, projectCwd, roots, taskInput: true };
  return null;
}

// A shell keeps input that does not end a line and runs it with the next
// input, so a command could be sent in pieces that each look harmless
// (`npx convex ` then `deploy\n`). Task input must therefore end a line, and
// not continue it with a backslash.
export function unfinishedTaskInput(text) {
  return !/\n$/.test(text) || /(^|[^\\])(\\\\)*\\\r?\n$/.test(text);
}

// An unattended Antigravity run cannot answer a prompt either (headless runs
// deny it, T3 threads stall on it), so an ask is a deny.
export function forAntigravity(result) {
  if (!result || result.decision !== "ask") return result;
  return { decision: "deny", reason: `${result.reason} An unattended Antigravity run cannot ask for approval, so this is denied; spell the command so it can be checked, or leave it to Eric.` };
}

function emitAntigravity(result) {
  // Nothing on stdout keeps Antigravity's own permission flow; `{}` would deny.
  if (!result) process.exit(0);
  // Antigravity lets a hook through when its output is not valid JSON, so the
  // reason stays short and stdout is flushed before exiting.
  const reason = `irreversible-guard: ${result.reason}`;
  const answer = JSON.stringify({ decision: result.decision, reason: reason.length > 2000 ? `${reason.slice(0, 2000)}…` : reason });
  process.stdout.write(answer, () => process.exit(0));
}

function emit(result) {
  if (!result) process.exit(0);
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: result.decision,
        permissionDecisionReason: `irreversible-guard: ${result.reason}`,
      },
    }),
    // Flush before exiting: a long reason past the pipe buffer would be cut off.
    () => process.exit(0),
  );
}

// realpath on both sides: run through a symlinked path (macOS /tmp) the guard must still run, not exit silently.
const realPath = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
};
function runHook() {
  const deadline = Date.now() + 20000;
  const mergeChecks = (target) => ghMergeChecks(target, deadline);
  const codex = process.argv.includes("--codex");
  const antigravity = process.argv.includes("--antigravity");
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    const unread = { decision: "ask", reason: "could not read the tool input." };
    if (antigravity) return emitAntigravity(forAntigravity(unread));
    return emit(codex ? forCodex(unread) : unread);
  }
  const call = antigravity ? antigravityCall(input) : undefined;
  let tool = antigravity ? input?.toolCall?.name : input?.tool_name;
  let args = antigravity ? input?.toolCall?.args : input?.tool_input;
  if (antigravity && tool === "call_mcp_tool") {
    tool = args?.ToolName;
    args = args?.Arguments;
    if (typeof tool !== "string") return emitAntigravity({ decision: "deny", reason: "missing MCP tool name" });
  }
  if (typeof tool === "string" && MERGE_TOOL.test(tool)) {
    if (typeof args === "string") {
      try { args = JSON.parse(args); } catch { args = null; }
    }
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      const bad = { decision: "deny", reason: "cannot read MCP merge arguments" };
      return antigravity ? emitAntigravity(bad) : emit(bad);
    }
    const cwd = typeof input.cwd === "string" ? input.cwd : process.cwd();
    const result = evaluateMergeTool(tool, args, { cwd, mergeChecks });
    if (antigravity) return emitAntigravity(result);
    return emit(result);
  }
  const command = antigravity ? call?.command : input?.tool_input?.command;
  if (typeof command !== "string") process.exit(0);
  // A running Antigravity task's folder is unknown (null): left undefined, relative paths ask.
  const cwd = antigravity && call.cwd === null ? undefined : ((antigravity ? call.cwd : typeof input.cwd === "string" ? input.cwd : undefined) ?? process.cwd());
  const roots = antigravity ? call.roots : codex && Array.isArray(input.workspace_roots) ? input.workspace_roots.filter((dir) => typeof dir === "string" && isAbsolute(dir)) : [];
  const projectDir = (codex || antigravity ? roots[0] : process.env.CLAUDE_PROJECT_DIR) || (antigravity ? call.projectCwd ?? process.cwd() : cwd);
  if (antigravity && call.taskInput && unfinishedTaskInput(command)) {
    return emitAntigravity({ decision: "deny", reason: "input sent to a running task must end a line (a newline, not after a backslash): a shell would keep it and run it together with the next input, which the guard cannot check. Send the whole line at once." });
  }
  const temp = [tmpdir(), "/tmp", "/private/tmp", "/var/folders", "/private/var/folders"];
  const result = evaluate(command, {
    cwd,
    home: homedir(),
    projectDir,
    additionalDirectories: [...roots.slice(1), ...additionalDirectories(projectDir)],
    tempRoots: [...new Set(temp.map((dir) => resolve(dir)))].filter((dir) => dir !== sep),
    tmpdir: tmpdir(),
    cdpath: process.env.CDPATH,
    secretReads: codex || antigravity,
    mergeChecks,
  });
  if (antigravity) return emitAntigravity(forAntigravity(result));
  return emit(codex ? forCodex(result) : result);
}
if (process.argv[1] && realPath(process.argv[1]) === realPath(fileURLToPath(import.meta.url))) runHook();
