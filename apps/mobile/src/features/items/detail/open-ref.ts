import { isT3ThreadRef, t3ThreadUrl, webUrl } from "@helm/core/ref-url";

type Opener = (url: string) => Promise<unknown>;

/**
 * Opens a ref's link: a T3 thread link in the T3 app through `openApp`
 * (`Linking.openURL`), a web link in the in-app browser through `openWeb`.
 * Anything else, or an app that is not installed, does nothing (APP-1087).
 */
export function openRef(
	ref: { kind: string; provider: string; url?: string },
	openers: { openApp: Opener; openWeb: Opener },
): void {
	const thread = isT3ThreadRef(ref) ? t3ThreadUrl(ref.url) : undefined;
	if (thread) {
		openers.openApp(thread).catch(() => {});
		return;
	}
	const web = webUrl(ref.url);
	if (web) openers.openWeb(web).catch(() => {});
}
