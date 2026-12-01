import { createFileRoute, redirect } from "@tanstack/react-router";
import { settingsTabFromSlug } from "../features/settings/settings-path";

/**
 * `/instellingen/verbindingen` and friends: the iOS app links here, so send
 * each one to its tab on `/instellingen` (APP-1093). Outside `_app`, so the
 * redirect happens before the sign-in gate, which then guards the target.
 */
export const Route = createFileRoute("/instellingen/$tab")({
	beforeLoad: ({ params }) => {
		const tab = settingsTabFromSlug(params.tab);
		throw redirect({
			to: "/instellingen",
			search: tab ? { tab } : {},
			replace: true,
		});
	},
});
