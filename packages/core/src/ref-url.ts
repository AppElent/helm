import { LIMITS } from "./model.ts";

/**
 * Which URL a ref or link may carry (APP-1087). Convex refuses what this
 * refuses; web, MCP views and iOS only make a link of what it allows, so a
 * `javascript:` or other app-protocol URL never becomes clickable.
 */

/** A T3 thread link exactly as T3 hands it out: `t3-thread://v2/<environment>/<threadId>`. */
const T3_THREAD_URL = /^t3-thread:\/\/v2\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.:-]+$/;

/**
 * The WHATWG URL global: Convex, browsers, Workers and Expo all have it; core
 * compiles without the DOM lib, so it is declared here.
 */
declare const URL: new (
	input: string,
) => { readonly protocol: string; readonly href: string };

type RefTarget = { kind: string; provider: string };

/** An absolute http(s) URL, normalized, or `undefined`. */
export function webUrl(value: string | undefined): string | undefined {
	if (!value || value.length > LIMITS.url) return undefined;
	try {
		const url = new URL(value);
		return url.protocol === "https:" || url.protocol === "http:"
			? url.href
			: undefined;
	} catch {
		return undefined;
	}
}

/** A `t3-thread://v2/<environment>/<threadId>` link as given, or `undefined`. */
export function t3ThreadUrl(value: string | undefined): string | undefined {
	if (!value || value.length > LIMITS.url) return undefined;
	return T3_THREAD_URL.test(value) ? value : undefined;
}

/** A `thread` ref from T3: the only ref that may carry a T3 thread link. */
export function isT3ThreadRef(ref: RefTarget): boolean {
	return ref.kind === "thread" && ref.provider.toLowerCase() === "t3";
}

/** The T3 thread link of a T3 thread ref, or `undefined` for any other ref. */
export function t3ThreadRefUrl(
	ref: RefTarget & { url?: string },
): string | undefined {
	return isT3ThreadRef(ref) ? t3ThreadUrl(ref.url) : undefined;
}

/**
 * The URL this ref may carry, or `undefined` when it may not: http(s) on any
 * ref, and a T3 thread link on a T3 thread ref only.
 */
export function refUrl(
	ref: RefTarget,
	value: string | undefined,
): string | undefined {
	return webUrl(value) ?? (isT3ThreadRef(ref) ? t3ThreadUrl(value) : undefined);
}

/**
 * Where tapping a ref goes: a T3 thread link opens the T3 app, an http(s) link
 * the browser. `undefined` when the ref has no link it may carry, such as a T3
 * thread ref posted without its `url`: web and iOS then show it as plain text,
 * not as a link that leads nowhere (APP-1940).
 */
export function refLink(
	ref: RefTarget & { url?: string },
): { url: string; opens: "app" | "web" } | undefined {
	const thread = t3ThreadRefUrl(ref);
	if (thread) return { url: thread, opens: "app" };
	const web = webUrl(ref.url);
	return web ? { url: web, opens: "web" } : undefined;
}
