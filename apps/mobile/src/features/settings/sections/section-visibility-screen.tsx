import { SECTION_GROUPS, SECTION_SYMBOLS } from "@helm/core/sections";
import { Alert, ScrollView, StyleSheet, Switch, View } from "react-native";
import { useHelmActions, useSettings } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";

/** Secties: show or hide each section. Hidden items still exist and reach agents. */
export function SectionVisibilityScreen() {
	const t = useMessages();
	const colors = useColors();
	const settings = useSettings();
	const actions = useHelmActions();
	if (!settings)
		return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
	const hidden = settings.hiddenSections;

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<AppText variant="footnote" tone="text2" style={styles.inset}>
				{t.sectionSettings.hint}
			</AppText>
			{SECTION_GROUPS.map((group) => (
				<GroupedSection key={group.key} header={t.sectionGroups[group.key]}>
					{group.sections.map((section) => (
						<GroupedRow
							key={section}
							symbol={SECTION_SYMBOLS[section] as never}
							title={t.sections[section]}
							accessory={
								<Switch
									accessibilityLabel={t.sections[section]}
									value={!hidden.includes(section)}
									trackColor={{ true: colors.accent, false: colors.line2 }}
									onValueChange={(show) =>
										void actions
											.saveSettings({
												hiddenSections: show
													? hidden.filter((key) => key !== section)
													: [...hidden, section],
											})
											.catch(() => Alert.alert(t.common.error))
									}
								/>
							}
						/>
					))}
				</GroupedSection>
			))}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 24 },
	inset: { paddingHorizontal: 4 },
});
