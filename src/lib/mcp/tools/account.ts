import { api } from "../../../../convex/_generated/api";
import { defineTool } from "./define";
import { viewerProfile } from "./profile";

export const accountTools = [
	defineTool({
		name: "get_current_user",
		title: "Get current user",
		description:
			"Return who this connection acts for, the language Helm shows them (write item text in it), their time zone, the access granted, and the server's current time.",
		access: "read",
		input: {},
		async run(_, { access, backend, userInfo, now }) {
			const [viewer, info] = await Promise.all([
				backend.query(api.profiles.viewer, {}),
				userInfo().catch(() => undefined),
			]);
			const profile = viewer.status === "allowed" ? viewer.profile : null;
			return {
				name:
					profile?.name ??
					(typeof info?.name === "string" ? info.name : undefined),
				email: typeof info?.email === "string" ? info.email : undefined,
				hasHelmAccess: viewer.status === "allowed",
				locale: profile?.locale ?? "nl",
				timeZone: profile?.timezone,
				scopes: [...access.scopes].sort(),
				serverTime: now().toISOString(),
			};
		},
	}),
	defineTool({
		name: "get_profile",
		title: "Get profile",
		description:
			"Return the user's Helm language (nl or en) and time zone. Write every item's title, question, why and options in this language.",
		access: "read",
		input: {},
		async run(_, context) {
			const { locale, name, timeZone } = await viewerProfile(context);
			return { locale, name, timeZone };
		},
	}),
];
