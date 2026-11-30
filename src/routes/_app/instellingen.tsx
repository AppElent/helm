import { createFileRoute } from "@tanstack/react-router";
import {
	SETTINGS_TABS,
	Settings,
	type SettingsTab,
} from "../../features/settings/Settings";

export const Route = createFileRoute("/_app/instellingen")({
	validateSearch: (search: Record<string, unknown>): { tab?: SettingsTab } =>
		SETTINGS_TABS.includes(search.tab as SettingsTab)
			? { tab: search.tab as SettingsTab }
			: {},
	component: SettingsPage,
});

/** Instellingen: notifications, connections, routes, sections and account. */
function SettingsPage() {
	const { tab = "notifications" } = Route.useSearch();
	return <Settings tab={tab} />;
}
