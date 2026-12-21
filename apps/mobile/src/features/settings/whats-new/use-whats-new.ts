/**
 * The release notes from appelent.nl (APP-1958), loaded at most once per
 * launch and shared by Nu (the sheet after an update), the sheet itself and
 * the list in Instellingen. The feed is a public file, not account data, so
 * it stays out of Convex. A failed fetch is forgotten, so the list tries again
 * when it opens. Nothing waits for it.
 */
import {
	fetchWhatsNewFeed,
	type WhatsNewFeed,
	type WhatsNewReader,
} from "@helm/core/whats-new";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";

/** The release the sheet last showed (`seenReleaseKey`), on this phone only. */
export const SEEN_KEY = "helm.whats-new-seen";

/** This build, as the feed knows it: the version in its app config. */
export function phoneReader(): WhatsNewReader {
	return { platform: "mobile", version: Constants.expoConfig?.version };
}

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
/** The feed once it has loaded, so a screen opened later renders it at once. */
let loaded: WhatsNewFeed | null = null;

export function loadWhatsNew(): Promise<WhatsNewFeed | null> {
	if (!pending) {
		pending = fetchWhatsNewFeed(fetchWithTimeout).then((feed) => {
			if (feed) loaded = feed;
			else pending = null;
			return feed;
		});
	}
	return pending;
}

/** Test seam: forget the loaded feed. */
export function resetWhatsNewForTests() {
	pending = null;
	loaded = null;
}

export type WhatsNewState =
	| { status: "loading" }
	| { status: "failed" }
	| { status: "ready"; feed: WhatsNewFeed };

export function useWhatsNew(): WhatsNewState {
	const [state, setState] = useState<WhatsNewState>(() =>
		loaded ? { status: "ready", feed: loaded } : { status: "loading" },
	);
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

/** The stored marker, or null when nothing is stored or the store fails. */
export function readSeen(): string | null {
	try {
		return SecureStore.getItem(SEEN_KEY);
	} catch {
		return null;
	}
}

export function writeSeen(value: string): boolean {
	try {
		SecureStore.setItem(SEEN_KEY, value);
		return true;
	} catch {
		return false;
	}
}
