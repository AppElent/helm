/**
 * An external link from an agent or a provider, or `undefined` when it is not
 * an absolute http(s) address. Without an href the anchor renders as plain
 * text, so a `javascript:` or app-protocol link can never be followed.
 */
export function safeExternalUrl(url: string | undefined): string | undefined {
	if (!url) return undefined;
	try {
		const parsed = new URL(url);
		return parsed.protocol === "https:" || parsed.protocol === "http:"
			? parsed.href
			: undefined;
	} catch {
		return undefined;
	}
}
