import { fmt } from "@helm/core/i18n";
import { isInNow } from "@helm/core/phone-inbox";
import type { SectionKey } from "@helm/core/sections";
import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { useAnswers, useItems } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { SmallButton } from "../../../ui/small-button";
import { radius, useColors } from "../../../ui/theme";
import { useNow } from "../../../ui/use-now";
import { ItemRow } from "../../items/row/item-row";
import { TriagedList } from "../triaged/triaged-list";

/** One section: its open items, oldest first, then the answered link. */
export function SectionScreen({ section }: { section: SectionKey }) {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();
	const now = useNow();
	const items = useItems();
	const answered = (useAnswers() ?? []).filter(
		(answer) => answer.item.section === section,
	).length;
	const open = (items ?? [])
		.filter(
			(item) =>
				item.section === section &&
				(section === "triaged" ? item.status === "open" : isInNow(item)),
		)
		.sort((a, b) => a.createdAt - b.createdAt);

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<AppText variant="subheadline" tone="text2" style={styles.inset}>
				{t.sectionSubtitles[section]}
			</AppText>
			{section === "triaged" ? (
				<TriagedList items={open} now={now} />
			) : open.length === 0 ? (
				<AppText tone="text2" style={styles.inset}>
					{fmt(t.sectionList.empty, { section: t.sections[section] })}
				</AppText>
			) : (
				<View
					style={[
						styles.card,
						{ backgroundColor: colors.surface, borderColor: colors.line },
					]}
				>
					{open.map((item, index) => (
						<View key={item.id}>
							{index > 0 ? (
								<View
									style={[styles.separator, { backgroundColor: colors.line }]}
								/>
							) : null}
							<ItemRow item={item} now={now} />
						</View>
					))}
				</View>
			)}
			{answered > 0 ? (
				<View style={styles.inset}>
					<SmallButton
						label={fmt(t.sectionList.answeredEarlier, { n: answered })}
						onPress={() =>
							router.push({ pathname: "/beantwoord", params: { section } })
						}
					/>
				</View>
			) : null}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 120, gap: 16 },
	inset: { paddingHorizontal: 4, alignItems: "flex-start" },
	card: {
		borderRadius: radius.panel,
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	separator: { height: StyleSheet.hairlineWidth, marginLeft: 58 },
});
