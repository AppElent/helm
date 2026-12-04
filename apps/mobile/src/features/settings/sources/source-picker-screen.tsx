import { fmt } from "@helm/core/i18n";
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import {
	ActivityIndicator,
	Pressable,
	ScrollView,
	StyleSheet,
	TextInput,
	View,
} from "react-native";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { GroupedSection } from "../../../ui/grouped-list";
import { radius, type as textStyles, useColors } from "../../../ui/theme";
import {
	isMulti,
	type PickerField,
	type PickerOption,
	pickerListHeader,
	pickerOptions,
	pickerValues,
	withPickerValues,
} from "./source-picker-options";
import { useSourceEditor } from "./use-source-editor";

/** Fields whose choices come from the provider's catalog. */
const FROM_CATALOG: readonly PickerField[] = [
	"team",
	"project",
	"labels",
	"excludeLabels",
	"states",
	"assignee",
	"unsureLabels",
	"type",
	"risk",
];

function PickerRow({
	option,
	selected,
	onPress,
}: {
	option: PickerOption;
	selected: boolean;
	onPress: () => void;
}) {
	const colors = useColors();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ selected }}
			onPress={onPress}
			style={({ pressed }) => [
				styles.row,
				pressed && { backgroundColor: colors.surface2 },
			]}
		>
			{option.color ? (
				<View style={[styles.dot, { backgroundColor: option.color }]} />
			) : null}
			<View style={styles.flex}>
				<AppText numberOfLines={1}>{option.title}</AppText>
				{option.subtitle ? (
					<AppText variant="footnote" tone="text2" numberOfLines={1}>
						{option.subtitle}
					</AppText>
				) : null}
			</View>
			{selected ? (
				<SymbolView name="checkmark" size={17} tintColor={colors.accentText} />
			) : null}
		</Pressable>
	);
}

/**
 * A pushed picker (V7): search, then the chosen values and everything else
 * with checkmarks. Multi pickers (labels, states, unsure) toggle; single
 * pickers choose and go back.
 */
export function SourcePickerScreen({ field }: { field: PickerField }) {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();
	const editor = useSourceEditor();
	const [query, setQuery] = useState("");
	const { draft, catalog, connection } = editor;
	if (!draft)
		return <View style={[styles.flex, { backgroundColor: colors.bg }]} />;
	const provider = connection?.provider ?? "";
	const account = connection?.account ?? provider;
	const multi = isMulti(field);
	const options = pickerOptions(t, field, draft, catalog);
	const values = pickerValues(field, draft);
	const needle = query.trim().toLowerCase();
	const matches = (option: PickerOption) =>
		!needle ||
		option.title.toLowerCase().includes(needle) ||
		Boolean(option.subtitle?.toLowerCase().includes(needle));
	const waiting = FROM_CATALOG.includes(field) && !catalog;

	const choose = (id: string) => {
		if (!multi) {
			editor.setDraft((d) => withPickerValues(field, d, id ? [id] : []));
			router.back();
			return;
		}
		editor.setDraft((d) => {
			const current = pickerValues(field, d);
			return withPickerValues(
				field,
				d,
				current.includes(id)
					? current.filter((value) => value !== id)
					: [...current, id],
			);
		});
	};

	// Chosen values first, also ones the catalog no longer has (W9e).
	const chosen = multi
		? values.map(
				(id): PickerOption =>
					options.find((option) => option.id === id) ?? { id, title: id },
			)
		: [];
	const rest = options.filter(
		(option) => matches(option) && !(multi && values.includes(option.id)),
	);

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			keyboardShouldPersistTaps="handled"
			automaticallyAdjustKeyboardInsets
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			{options.length > 6 || FROM_CATALOG.includes(field) ? (
				<View
					style={[
						styles.search,
						{ backgroundColor: colors.surface2, borderColor: colors.line },
					]}
				>
					<SymbolView
						name="magnifyingglass"
						size={15}
						tintColor={colors.text3}
					/>
					<TextInput
						value={query}
						onChangeText={setQuery}
						placeholder={t.sources.form.search}
						placeholderTextColor={colors.text3}
						autoCapitalize="none"
						autoCorrect={false}
						clearButtonMode="while-editing"
						returnKeyType="search"
						accessibilityLabel={t.sources.form.search}
						style={[
							textStyles.body,
							styles.searchInput,
							{ color: colors.text },
						]}
					/>
				</View>
			) : null}

			{chosen.length > 0 ? (
				<GroupedSection header={t.sourcesPhone.selected}>
					{chosen.map((option) => (
						<PickerRow
							key={option.id}
							option={option}
							selected
							onPress={() => choose(option.id)}
						/>
					))}
				</GroupedSection>
			) : null}

			<GroupedSection header={pickerListHeader(t, field, draft, account)}>
				{waiting ? (
					<View style={styles.row}>
						{editor.catalogFailure ? (
							<AppText tone="danger" style={styles.flex}>
								{fmt(
									editor.catalogFailure === "revoked"
										? t.sources.test.revokedTitle
										: t.sources.test.failedTitle,
									{ provider },
								)}
							</AppText>
						) : (
							<>
								<ActivityIndicator />
								<AppText tone="text2">
									{fmt(t.sources.form.loadingOptions, { provider })}
								</AppText>
							</>
						)}
					</View>
				) : null}
				{rest.map((option) => (
					<PickerRow
						key={option.id || "none"}
						option={option}
						selected={
							!multi &&
							(option.id ? values.includes(option.id) : values.length === 0)
						}
						onPress={() => choose(option.id)}
					/>
				))}
				{!waiting && rest.length === 0 ? (
					<View style={styles.row}>
						<AppText tone="text2">{t.sources.form.noMatches}</AppText>
					</View>
				) : null}
			</GroupedSection>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 20 },
	flex: { flex: 1 },
	row: {
		minHeight: 44,
		paddingHorizontal: 16,
		paddingVertical: 10,
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
	},
	dot: { width: 10, height: 10, borderRadius: 5 },
	search: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		paddingHorizontal: 10,
		borderRadius: radius.control + 2,
		borderWidth: StyleSheet.hairlineWidth,
	},
	searchInput: { flex: 1, paddingVertical: 8 },
});
