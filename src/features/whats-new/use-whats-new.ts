/**
 * The release notes from appelent.nl (APP-1958), loaded at most once per page
 * load and shared by the notice and the "Wat is er nieuw" tab. The feed is a
 * public file, not account data, so it stays out of Convex. A failed load is
 * forgotten, so opening the tab tries again. Nothing waits for it.
 */
import {
	fetchWhatsNewFeed,
	type WhatsNewFeed,
	type WhatsNewReader,
} from "@helm/core/whats-new";
import { useEffect, useState } from "react";

/** The web deploys every merge, so it runs the newest release on the web. */
export const WEB_READER: WhatsNewReader = { platform: "web" };

/** localStorage: the release the notice last showed (`seenReleaseKey`). */
export const SEEN_KEY = "helm:whats-new-seen";

/**
 * Gives up after ten seconds, so a slow network shows nothing. The body is
 * read inside the same window, so a stalled body is cut off too.
 */
async function fetchWithTimeout(url: string) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 10_000);
	try {
		const response = await fetch(url, {
			signal: controller.signal,
			headers: { accept: "application/json" },
		});
		if (!response.ok) return { ok: false, json: async () => null };
		const body: unknown = await response.json();
		return { ok: true, json: async () => body };
	} finally {
		clearTimeout(timer);
	}
}

let pending: Promise<WhatsNewFeed | null> | null = null;

export function loadWhatsNew(): Promise<WhatsNewFeed | null> {
	if (!pending) {
		pending = fetchWhatsNewFeed(fetchWithTimeout).then((feed) => {
			if (!feed) pending = null;
			return feed;
		});
	}
	return pending;
}

/** Test seam: forget the loaded feed. */
export function resetWhatsNewForTests() {
	pending = null;
}

export type WhatsNewState =
	| { status: "loading" }
	| { status: "failed" }
	| { status: "ready"; feed: WhatsNewFeed };

export function useWhatsNew(): WhatsNewState {
	const [state, setState] = useState<WhatsNewState>({ status: "loading" });
	useEffect(() => {
		let live = true;
		void loadWhatsNew().then((feed) => {
			if (live)
				setState(feed ? { status: "ready", feed } : { status: "failed" });
		});
		return () => {
			live = false;
		};
	}, []);
	return state;
}

/** The stored value, or null where storage is blocked (private mode, SSR). */
export function readSeen(): string | null {
	try {
		return window.localStorage.getItem(SEEN_KEY);
	} catch {
		return null;
	}
}

export function writeSeen(value: string): boolean {
	try {
		window.localStorage.setItem(SEEN_KEY, value);
		return true;
	} catch {
		return false;
	}
}
