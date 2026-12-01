import { fmt } from "@helm/core/i18n";
import type { SectionKey } from "@helm/core/sections";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { useHelmActions, useRoutes } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { SmallButton } from "../../../ui/small-button";
import { useColors } from "../../../ui/theme";
import { routeActionKey, routeActionLabel } from "./route-action-label";

const WEB_ROUTES = "https://helm.appelent.nl/instellingen?tab=routes";

/** Route detail (V3): ordered actions, a test delivery, last 7 days. Editing is on the web. */
export function RouteDetailScreen({ section }: { section: SectionKey }) {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();
	const actions = useHelmActions();
	const route = (useRoutes() ?? []).find(
		(candidate) => candidate.section === section,
	);
	const [trying, setTrying] = useState(false);
	if (!route) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
	const openWeb = () => void WebBrowser.openBrowserAsync(WEB_ROUTES);

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<GroupedSection header={t.sections[section]} footer={t.routes.editOnWeb}>
				{route.actions.map((action, index) => (
					<GroupedRow
						key={routeActionKey(action)}
						title={`${index + 1}. ${routeActionLabel(t, action)}`}
						subtitle={
							action.kind === "callback.notify"
								? t.routes.callbackNote
								: action.template
						}
						accessory={<SmallButton label={t.routes.edit} onPress={openWeb} />}
					/>
				))}
				<GroupedRow
					symbol="plus"
					title={t.routes.addAction}
					onPress={openWeb}
				/>
			</GroupedSection>

			<View style={styles.block}>
				<SmallButton
					grow
					label={t.routes.tryLast}
					busy={trying}
					onPress={async () => {
						setTrying(true);
						try {
							await actions.tryRoute(section);
							Alert.alert(t.routes.trySent);
						} catch {
							Alert.alert(t.common.error);
						} finally {
							setTrying(false);
						}
					}}
				/>
				<AppText
					variant="footnote"
					tone={route.failed7d > 0 ? "danger" : "text2"}
					onPress={
						route.failed7d > 0
							? () =>
									router.push({ pathname: "/beantwoord", params: { section } })
							: undefined
					}
				>
					{fmt(t.routes.last7, { n: route.delivered7d, m: route.failed7d })}
				</AppText>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 24 },
	block: { gap: 10, paddingHorizontal: 4 },
});
