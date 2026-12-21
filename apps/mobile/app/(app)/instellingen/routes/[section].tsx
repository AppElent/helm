import { isSectionKey } from "@helm/core/sections";
import { Redirect, useLocalSearchParams } from "expo-router";
import { RouteDetailScreen } from "../../../../src/features/settings/routes/route-detail-screen";

export default function RouteDetailRoute() {
	const { section } = useLocalSearchParams<{ section: string }>();
	if (!isSectionKey(section)) return <Redirect href="/instellingen/routes" />;
	return <RouteDetailScreen section={section} />;
}
