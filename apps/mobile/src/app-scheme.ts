import Constants from "expo-constants";

/**
 * The URL scheme of the install that runs: `helm`, `helm-preview` or
 * `helm-dev` (app.config.ts). Each variant answers only its own scheme, so a
 * sign-in callback or Live Activity link built from it opens this app and
 * never another variant installed beside it. An update carries the scheme of
 * the channel it was published to, which is the same variant.
 */
export function schemeOf(scheme: string | string[] | undefined): string {
	const first = Array.isArray(scheme) ? scheme[0] : scheme;
	if (!first) throw new Error("app.config.ts sets no scheme");
	return first;
}

export const APP_SCHEME = schemeOf(Constants.expoConfig?.scheme);
