import { activeFilterCount } from "@helm/core/filters";
import { SymbolView } from "expo-symbols";
import { Pressable } from "react-native";
import { useMessages } from "../../../i18n";
import { useColors } from "../../../ui/theme";
import { type FilterList, setFilterSheet, useFilters } from "./filter-store";

/** The navigation bar's filter icon; filled while filters are on. */
export function FilterHeaderButton({ list }: { list: FilterList }) {
	const t = useMessages();
	const colors = useColors();
	const [filters] = useFilters(list);
	const count = activeFilterCount(filters);
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={
				count > 0 ? `${t.inboxFilters.title}, ${count}` : t.inboxFilters.title
			}
			hitSlop={10}
			onPress={() => setFilterSheet(list, true)}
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
