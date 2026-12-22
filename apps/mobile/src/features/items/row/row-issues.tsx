import { moreText, rowIssues, rowIssuesLabel } from "@helm/core/issue-refs";
import type { ItemRef } from "@helm/core/items";
import { StyleSheet, View } from "react-native";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { useColors } from "../../../ui/theme";

/**
 * A row's issues (APP-1993): the first key and "+3" in one chip. The count
 * never shrinks; a long key truncates first, so the count always shows.
 */
export function RowIssues({ refs }: { refs: readonly ItemRef[] }) {
	const t = useMessages();
	const colors = useColors();
	const issues = rowIssues(refs);
	if (!issues) return null;
	return (
		<View
			testID="row-issues"
			accessible
			accessibilityLabel={rowIssuesLabel(issues, t.issueRefs)}
			style={[
				styles.chip,
				{ backgroundColor: colors.surface2, borderColor: colors.line },
			]}
		>
			<AppText
				variant="footnote"
				mono
				numberOfLines={1}
				style={[styles.key, { color: colors.text2 }]}
			>
				{issues.first}
			</AppText>
			{issues.more > 0 ? (
				<AppText
					variant="footnote"
					mono
					numberOfLines={1}
					style={[styles.more, { color: colors.text2 }]}
				>
					{moreText(issues.more, t.issueRefs)}
				</AppText>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	chip: {
		flexDirection: "row",
		alignItems: "center",
		alignSelf: "flex-start",
		gap: 6,
		maxWidth: "100%",
		flexShrink: 1,
		borderRadius: 999,
		borderWidth: StyleSheet.hairlineWidth,
		paddingHorizontal: 8,
		paddingVertical: 2,
	},
	key: { flexShrink: 1 },
	more: { flexShrink: 0 },
});
