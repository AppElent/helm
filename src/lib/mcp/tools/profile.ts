import { FALLBACK_LOCALE, type Locale } from "@helm/core/i18n";
import { api } from "../../../../convex/_generated/api";
import type { ToolContext } from "./define";

export type ViewerProfile = {
	locale: Locale;
	name?: string;
	timeZone?: string;
	hasHelmAccess: boolean;
};

const cache = new WeakMap<ToolContext, Promise<ViewerProfile>>();

/**
 * The user's Helm profile, read at most once per request: views, prompts and
 * the elicitation form all speak `profiles.locale`.
 */
export function viewerProfile(context: ToolContext): Promise<ViewerProfile> {
	let profile = cache.get(context);
	if (!profile) {
		profile = context.backend.query(api.profiles.viewer, {}).then((viewer) => {
			const own = viewer.status === "allowed" ? viewer.profile : null;
			return {
				locale: own?.locale ?? FALLBACK_LOCALE,
				name: own?.name,
				timeZone: own?.timezone,
				hasHelmAccess: viewer.status === "allowed",
			};
		});
		cache.set(context, profile);
	}
	return profile;
}

/** The Helm web app: the MCP endpoint's own origin. */
export function helmUrl(context: Pick<ToolContext, "endpointUrl">): string {
	return new URL(context.endpointUrl).origin;
}

export function itemUrl(
	context: Pick<ToolContext, "endpointUrl">,
	itemId: string,
): string {
	return `${helmUrl(context)}/i/${encodeURIComponent(itemId)}`;
}
