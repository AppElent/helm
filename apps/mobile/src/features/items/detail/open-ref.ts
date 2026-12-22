import { refLink } from "@helm/core/ref-url";

type Opener = (url: string) => Promise<unknown>;

/**
 * Opens a ref's link: a T3 thread link in the T3 app through `openApp`
 * (`Linking.openURL`), a web link in the in-app browser through `openWeb`.
 * Anything else, or an app that is not installed, does nothing (APP-1087).
 * The screen makes a row tappable only when `refLink` finds a link (APP-1940).
 */
export function openRef(
	ref: { kind: string; provider: string; url?: string },
	openers: { openApp: Opener; openWeb: Opener },
): void {
	const link = refLink(ref);
	if (!link) return;
	const open = link.opens === "app" ? openers.openApp : openers.openWeb;
	open(link.url).catch(() => {});
}
