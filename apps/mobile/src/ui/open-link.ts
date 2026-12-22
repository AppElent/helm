import { nativeAppUrl, refLink, webUrl } from "@helm/core/ref-url";

type Opener = (url: string) => Promise<unknown>;

/**
 * How a link leaves Helm: `openApp` hands it to iOS (`Linking.openURL`),
 * `openWeb` opens the in-app browser. `device-openers.ts` has the real ones.
 */
export type Openers = { openApp: Opener; openWeb: Opener };

/**
 * Opens a web link. A Linear or GitHub link goes to iOS, which gives it to the
 * Linear or GitHub app when installed and to Safari otherwise: the in-app
 * browser is not signed in there (APP-1944). Every other http(s) link opens in
 * the in-app browser. Anything else does nothing.
 */
export function openLink(url: string | undefined, openers: Openers): void {
	const app = nativeAppUrl(url);
	if (app) {
		openers.openApp(app).catch(() => openers.openWeb(app).catch(() => {}));
		return;
	}
	const web = webUrl(url);
	if (web) openers.openWeb(web).catch(() => {});
}

/**
 * Opens a ref's link: a T3 thread link in the T3 app, a web link through
 * `openLink`. A T3 app that is not installed does nothing (APP-1087). The
 * screen makes a row tappable only when `refLink` finds a link (APP-1940).
 */
export function openRef(
	ref: { kind: string; provider: string; url?: string },
	openers: Openers,
): void {
	const link = refLink(ref);
	if (!link) return;
	if (link.opens === "app") openers.openApp(link.url).catch(() => {});
	else openLink(link.url, openers);
}
