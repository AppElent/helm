#!/usr/bin/env node
// PreToolUse guard for AskUserQuestion (developer-home toolkit/standards/agent-permissions.md).
// A question card in T3 blocks its thread until someone opens T3, and nobody
// does for a turn that no person started. This hook denies AskUserQuestion
// when the session's latest prompt came from T3 Code itself: a message another
// agent sent (factory owner and triage briefs, operator wakes), a scheduled
// task, a delegated task or a pull-request update. The deny reason tells the
// agent to ask in Helm instead. Eric's own prompts carry no such marker, so
// his sessions keep the question tool, also in a thread an agent started once
// he replies there while it is idle; a reply queued during an agent turn is
// not seen. `FACTORY_UNATTENDED=1` in the
// environment denies it regardless of the transcript.

import { closeSync, fstatSync, openSync, readFileSync, readSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The first line of a prompt that no person typed in this chat.
const UNATTENDED = [
  /^\[T3 Code: [^\n]*\bnot (from )?the user\b/, // agent message, scheduled task, T3 tools
  /^Delegated task node:delegated-task:/,
  /^Update on pull request #\d+/,
  /^Pull request #\d+ [^\n]*\bT3 Code stopped watching\b/,
];

// A T3 context handoff to another provider quotes the thread's original
// prompt after a `[Historical user; …]` header line; that prompt decides.
const HANDOFF = /^Context handoff \(/;
const HISTORICAL_USER = "[Historical user;";

// Entries that look like prompts but say nothing about who is present.
const NOT_A_PROMPT = [
  /^This session is being continued from a previous conversation/,
  /^\[Request interrupted by user/,
  /^<local-command-(stdout|stderr|caveat)>/,
  /^<command-name>\/compact<\/command-name>/, // a slash command a person types does count
  /^<system-reminder>/,
  /^<task-notification>/,
  /^Continue where you left off\.$/, // T3 resuming a thread
];

export const REASON =
  "no person answers a question in this session: its latest prompt came from an agent, a scheduled task, a delegation or a pull-request update, and a T3 question would block the thread. " +
  "Choose the sensible default where RUNBOOK.md § Decisions allows it. Otherwise post the question to Helm with post_item " +
  "(blocksWork when it blocks you, a stable dedupeKey, links to the issue and PR), record it on the Linear issue, and end the turn.";

function texts(entry) {
  const content = entry?.message?.content;
  if (typeof content === "string") return [content];
  if (!Array.isArray(content)) return [];
  if (content.some((block) => block?.type === "tool_result")) return [];
  return content.filter((block) => block?.type === "text" && typeof block.text === "string").map((block) => block.text);
}

function promptOf(line) {
  if (!line.includes('"type":"user"')) return null; // cheap pre-filter before JSON.parse
  let entry;
  try {
    entry = JSON.parse(line);
  } catch {
    return null;
  }
  if (entry?.type !== "user" || entry.isMeta || entry.isSidechain || entry.isCompactSummary || entry.toolUseResult) return null;
  const blocks = texts(entry)
    .map((text) => text.trimStart())
    .filter((text) => text && !NOT_A_PROMPT.some((pattern) => pattern.test(text)));
  return blocks.length ? blocks : null;
}

// The text blocks of the latest prompt in a JSONL transcript, or null when
// there is none: user entries that are not tool results, skill bodies,
// subagent turns or harness notes.
export function latestPrompt(transcript) {
  const lines = transcript.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const prompt = promptOf(lines[i]);
    if (prompt) return prompt;
  }
  return null;
}

// Reads a transcript from its end in growing chunks until the latest prompt
// turns up, so a long session costs little more than its last turn.
export function latestPromptInFile(path, chunk = 1 << 20) {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    for (let length = Math.min(chunk, size); ; length = Math.min(length * 2, size)) {
      const buffer = Buffer.alloc(length);
      readSync(fd, buffer, 0, length, size - length);
      let text = buffer.toString("utf8");
      if (length < size) text = text.slice(text.indexOf("\n") + 1); // drop the cut-off first line
      const prompt = latestPrompt(text);
      if (prompt || length === size) return prompt;
    }
  } finally {
    closeSync(fd);
  }
}

function speaker(text) {
  if (!HANDOFF.test(text)) return text;
  const at = text.lastIndexOf(HISTORICAL_USER);
  if (at < 0) return text;
  const end = text.indexOf("\n", at);
  return end < 0 ? "" : text.slice(end + 1).trimStart();
}

export function isUnattended({ env = {}, prompt = null } = {}) {
  if (env.FACTORY_UNATTENDED === "1") return true;
  return Array.isArray(prompt) && prompt.some((text) => UNATTENDED.some((pattern) => pattern.test(speaker(text))));
}

// Returns a deny decision for an unattended AskUserQuestion call, else null.
export function evaluate(input, env = {}, read = latestPromptInFile) {
  if (input?.tool_name !== "AskUserQuestion") return null;
  let prompt = null;
  if (typeof input.transcript_path === "string") {
    try {
      prompt = read(input.transcript_path);
    } catch {
      prompt = null; // no transcript: leave the call to the normal flow
    }
  }
  return isUnattended({ env, prompt }) ? { decision: "deny", reason: REASON } : null;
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
  let input = null;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    process.exit(0);
  }
  const result = evaluate(input, process.env);
  if (result)
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: result.decision,
          permissionDecisionReason: `unattended-question-guard: ${result.reason}`,
        },
      }),
    );
  process.exit(0);
}
