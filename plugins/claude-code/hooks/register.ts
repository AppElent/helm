import type { EngineInterface, Register } from "claude-code";
import {
	appOf,
	Calls,
	decisionOf,
	dedupeKeyOf,
	folderOf,
	itemStateOf,
	LINES,
	type Locale,
	localeOf,
	mcpJson,
	type Prompt,
	pollDelaySeconds,
	promptOf,
	SESSION_CONTEXT,
} from "./core.ts";

/**
 * The Helm plugin for Claude Code (APP-1170): a plan review or permission
 * prompt that waits in the terminal is also asked in Helm, and whoever
 * answers first counts. Helm is reached through the plugin's MCP server
 * with short calls only; nothing waits on Helm for long.
 */

/** Items this session posted and has not closed, by item id. */
const open = new Set<string>();
/** The owner's Helm language, once Helm said it. */
let locale: Locale | undefined;
/** Tool calls in progress: how a prompt learns the terminal answered it. */
const calls = new Calls();

async function sleep($: EngineInterface, seconds: number, done: () => boolean) {
	// A process wait, not a clock wait: it does not count against the hook's
	// own budget, so a prompt can wait in Helm for as long as it is open.
	// A terminal "No" aborts the hook, and with it the running sleep: that is
	// a settled prompt, not a failure, so the caller still tidies Helm's copy.
	for (let left = seconds; left > 0 && !done(); left -= 1) {
		try {
			await $.process.run(["sleep", "1"]);
		} catch {
			return;
		}
	}
}

async function helm($: EngineInterface, server: string) {
	const connected = await $.mcp.connect(server);
	if (!connected.isConnected) throw new Error(connected.reason);
	const name = connected.server;
	return (tool: string, args: Record<string, unknown>) =>
		$.mcp.call(name, tool, args).then(mcpJson);
}

async function lines(call: Awaited<ReturnType<typeof helm>>) {
	if (!locale) {
		const profile = (await call("get_profile", {}).catch(() => undefined)) as
			| { locale?: string }
			| undefined;
		locale = localeOf(profile?.locale);
	}
	return { locale, text: LINES[locale] };
}

export const register: Register = (on, options) => {
	const server = String(options.server ?? "helm");
	const delaySeconds = Math.max(0, Number(options.delaySeconds ?? 20));

	on("classic.SessionStart", async ($, e, next) => {
		const result = await next(e);
		return {
			...result,
			additionalContext: [...(result.additionalContext ?? []), SESSION_CONTEXT],
		};
	}).catch(($, e, next) => next(e));

	on("tool.call", async ($, e, next) => {
		const id = calls.start(e.tool, e);
		try {
			return await next(e);
		} finally {
			calls.end(id);
		}
	});

	on("classic.PermissionRequest", async ($, e, next) => {
		const asked = promptOf(e.tool_name, e.tool_input);
		if (asked.type === "skip") return next(e);
		if (asked.type === "tooLong") {
			$.ui.log(LINES[locale ?? "nl"].tooLong);
			return next(e);
		}
		// The terminal settled the prompt: a "No" aborts this hook, a "Yes"
		// only lets the tool call run on and end.
		const callId = calls.find(e.tool_name, e.tool_input);
		const settled = () =>
			next.signal.aborted || (callId !== undefined && !calls.isRunning(callId));
		// Choice 1A: give the person at the keyboard a moment first.
		await sleep($, delaySeconds, settled);
		if (settled()) return next(e);

		let call: Awaited<ReturnType<typeof helm>>;
		let itemId: string;
		let text: (typeof LINES)[Locale];
		let language: Locale;
		try {
			call = await helm($, server);
			({ locale: language, text } = await lines(call));
			const prompt: Prompt = asked.prompt;
			const home = await $.env.get("HOME");
			const posted = (await call("post_prompt", {
				dedupeKey: dedupeKeyOf(e.session_id, crypto.randomUUID()),
				kind: prompt.kind,
				body: prompt.body,
				tool: prompt.tool,
				folder: folderOf(e.cwd, home),
				app: appOf(e.cwd),
				sessionId: e.session_id,
				agent: "Claude Code",
			})) as { item?: { id?: string } };
			if (typeof posted?.item?.id !== "string")
				throw new Error("post_prompt returned no item");
			itemId = posted.item.id;
		} catch (error) {
			$.ui.log(LINES[locale ?? "nl"].unreachable);
			$.ui.log(`helm: ${String(error)}`, { to: "debug" });
			return next(e);
		}
		open.add(itemId);
		$.ui.log(text.asked);

		for (let attempt = 0; !settled(); attempt += 1) {
			await sleep($, pollDelaySeconds(attempt), settled);
			if (settled()) break;
			let state: ReturnType<typeof itemStateOf>;
			try {
				state = itemStateOf(await call("get_item", { itemId }));
			} catch (error) {
				// One failed look is not the end: Helm may be back at the next.
				$.ui.log(`helm: get_item failed: ${String(error)}`, { to: "debug" });
				continue;
			}
			if (state.type === "closed") {
				open.delete(itemId);
				return next(e);
			}
			if (state.type === "answered") {
				open.delete(itemId);
				const decision = decisionOf(
					asked.prompt.kind,
					state.answer,
					e.tool_input,
					language,
				);
				$.ui.log(text.answered.replace("{choice}", state.answer.choice));
				void call("ack_answer", {
					answerId: state.answer.id,
					outcome: "done",
				}).catch(() => undefined);
				return { decision };
			}
		}
		// The terminal answered first, or the person interrupted: Helm's copy
		// goes, within the few seconds a hook may linger.
		const resolve = () =>
			call("resolve_item", {
				itemId,
				outcome: "answeredElsewhere",
				note: "Answered in the terminal.",
			}).then(() => {
				open.delete(itemId);
			});
		if (next.signal.aborted) {
			// A "No" aborted this hook, and the engine refuses its calls now:
			// tidy up once the dispatch has settled.
			$.clock.after(500, () => void resolve().catch(() => undefined));
		} else {
			await resolve().catch(() => undefined);
		}
		return next(e);
	}).catch(($, e, next) => {
		// A failing hook leaves the prompt in the terminal, as if unhooked.
		$.ui.log(LINES[locale ?? "nl"].unreachable);
		return next(e);
	});

	on("session.end", async ($, e, next) => {
		if (open.size > 0) {
			try {
				const call = await helm($, server);
				await Promise.all(
					[...open].map((itemId) =>
						call("resolve_item", {
							itemId,
							outcome: "obsolete",
							note: "The Claude Code session ended.",
						}).catch(() => undefined),
					),
				);
			} catch {
				// Helm is unreachable: the item stays open, answered to nothing.
			}
			open.clear();
		}
		return next(e);
	});
};
