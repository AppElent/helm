import { isInNow } from "@helm/core/phone-inbox";
import { SECTION_GROUPS, SECTION_SYMBOLS } from "@helm/core/sections";
import { useRouter } from "expo-router";
import { ScrollView, StyleSheet } from "react-native";
import { useItems, useSettings } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";

/** Secties (P5): the fixed list, grouped Beslissen · Doen · Bekijken. */
export function SectionsScreen() {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();
	const items = useItems() ?? [];
	const hidden = useSettings()?.hiddenSections ?? [];

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			{SECTION_GROUPS.map((group) => {
				const sections = group.sections.filter(
					(section) => !hidden.includes(section),
				);
				if (sections.length === 0) return null;
				return (
					<GroupedSection key={group.key} header={t.sectionGroups[group.key]}>
						{sections.map((section) => {
							const count = items.filter(
								(item) =>
									item.section === section &&
									(section === "triaged"
										? item.status === "open"
										: isInNow(item)),
							).length;
							return (
								<GroupedRow
									key={section}
									symbol={SECTION_SYMBOLS[section] as never}
									title={t.sections[section]}
									detail={count > 0 ? String(count) : undefined}
									onPress={() =>
										router.push({
											pathname: "/secties/[section]",
											params: { section },
										})
									}
								/>
							);
						})}
					</GroupedSection>
				);
			})}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 120, gap: 24 },
});
