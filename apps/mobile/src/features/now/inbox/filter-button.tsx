import { activeFilterCount } from "@helm/core/filters";
import type { InboxLane } from "@helm/core/inbox";
import { SymbolView } from "expo-symbols";
import { Pressable } from "react-native";
import { useMessages } from "../../../i18n";
import { useColors } from "../../../ui/theme";
import { setFilterSheet, useFilters } from "./filter-store";

/** The navigation bar's filter icon; filled while filters are on. */
export function FilterHeaderButton({ lane }: { lane: InboxLane }) {
	const t = useMessages();
	const colors = useColors();
	const [filters] = useFilters(lane);
	const count = activeFilterCount(filters);
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={
				count > 0 ? `${t.inboxFilters.title}, ${count}` : t.inboxFilters.title
			}
			hitSlop={10}
			onPress={() => setFilterSheet(lane, true)}
		>
			<SymbolView
				name={
					count > 0
						? "line.3.horizontal.decrease.circle.fill"
						: "line.3.horizontal.decrease.circle"
				}
				size={22}
				tintColor={colors.accentText}
			/>
		</Pressable>
	);
}
