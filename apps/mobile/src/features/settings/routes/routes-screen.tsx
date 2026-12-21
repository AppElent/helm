import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { useRoutes } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";
import { routeActionKey, routeActionLabel } from "./route-action-label";

/** Routes (V2): one route per section, its actions as chips. */
export function RoutesScreen() {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();
	const routes = useRoutes() ?? [];

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<AppText variant="footnote" tone="text2" style={styles.inset}>
				{t.routes.alwaysMcp}
			</AppText>
			<GroupedSection>
				{routes.map((route) => (
					<GroupedRow
						key={route.section}
						title={t.sections[route.section]}
						subtitle={
							<View style={styles.chips}>
								{route.fixed ? (
									<AppText variant="footnote" tone="text2">
										{t.routes.fixed}
									</AppText>
								) : (
									route.actions.map((action) => (
										<Chip
											key={routeActionKey(action)}
											label={routeActionLabel(t, action)}
										/>
									))
								)}
							</View>
						}
						onPress={
							route.fixed
								? undefined
								: () =>
										router.push({
											pathname: "/instellingen/routes/[section]",
											params: { section: route.section },
										})
						}
					/>
				))}
			</GroupedSection>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 12 },
	inset: { paddingHorizontal: 4 },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
});
