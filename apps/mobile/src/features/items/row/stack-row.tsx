import { fmt } from "@helm/core/i18n";
import type { Item } from "@helm/core/items";
import { stackWaitRange, stackWaitText } from "@helm/core/phone-inbox";
import type { SectionKey } from "@helm/core/sections";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { SectionTile } from "../../../ui/section-tile";
import { useColors } from "../../../ui/theme";
import { ItemRow } from "./item-row";

/**
 * Two or more items with the same section and app: one collapsed row. Each
 * child keeps its own buttons; there is no bulk "follow advice".
 */
export function StackRow({
	section,
	app,
	items,
	now,
}: {
	section: SectionKey;
	app: string;
	items: Item[];
	now: number;
}) {
	const t = useMessages();
	const colors = useColors();
	const [open, setOpen] = useState(false);
	const wait = stackWaitText(stackWaitRange(items, now), t.inbox);
	const first = items[0];
	const recommended =
		first?.recommended !== undefined
			? first.options[first.recommended]?.label
			: undefined;
	const statuses = new Set(items.map((item) => item.pr?.status));
	const [status] = statuses;
	const summary =
		section === "merge" && statuses.size === 1 && status
			? t.item.prStatus[status]
			: t.sections[section];
	const title =
		section === "merge"
			? fmt(t.inbox.stackMerge, { n: items.length, app })
			: fmt(t.inbox.stackOther, {
					n: items.length,
					section: t.sections[section],
					app,
				});

	return (
		<View>
			<Pressable
				accessibilityRole="button"
				accessibilityState={{ expanded: open }}
				accessibilityHint={
					open
						? t.inbox.stackCollapse
						: fmt(t.inbox.stackExpand, { n: items.length })
				}
				onPress={() => setOpen((value) => !value)}
				style={({ pressed }) => [
					styles.row,
					{ backgroundColor: pressed ? colors.surface2 : colors.surface },
				]}
			>
				<View>
					<SectionTile
						section={section}
						accent={items.some((item) => item.blocksWork)}
					/>
					<View style={[styles.count, { backgroundColor: colors.accent }]}>
						<AppText variant="footnote" style={{ color: colors.onAccent }}>
							{items.length}
						</AppText>
					</View>
				</View>
				<View style={styles.body}>
					<AppText variant="headline" numberOfLines={1}>
						{title}
					</AppText>
					<AppText variant="subheadline" tone="text2" numberOfLines={2}>
						{recommended
							? fmt(t.inbox.stackSubline, { summary, label: recommended, wait })
							: fmt(t.inbox.stackSublineNoAdvice, { summary, wait })}
					</AppText>
				</View>
				<SymbolView
					name={open ? "chevron.up" : "chevron.down"}
					size={13}
					tintColor={colors.text3}
				/>
			</Pressable>
			{open
				? items.map((item) => (
						<View key={item.id}>
							<View
								style={[styles.separator, { backgroundColor: colors.line }]}
							/>
							<ItemRow item={item} now={now} stacked />
						</View>
					))
				: null}
		</View>
	);
}

const styles = StyleSheet.create({
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		paddingHorizontal: 16,
		paddingVertical: 12,
	},
	body: { flex: 1, gap: 2 },
	count: {
		position: "absolute",
		right: -6,
		top: -6,
		minWidth: 18,
		height: 18,
		borderRadius: 9,
		alignItems: "center",
		justifyContent: "center",
		paddingHorizontal: 4,
	},
	separator: { height: StyleSheet.hairlineWidth, marginLeft: 32 },
});
