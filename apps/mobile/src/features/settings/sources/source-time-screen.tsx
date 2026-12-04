import { SOURCE_LIMITS, type SourceAge } from "@helm/core/sources";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import {
	Pressable,
	ScrollView,
	StyleSheet,
	TextInput,
	View,
} from "react-native";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { GroupedSection } from "../../../ui/grouped-list";
import { SegmentedControl } from "../../../ui/segmented-control";
import { type as textStyles, useColors } from "../../../ui/theme";
import { ageHours, ageParts, DEFAULT_AGE } from "./source-draft";
import { timeSummary } from "./source-picker-options";
import { useSourceEditor } from "./use-source-editor";

type Unit = "hours" | "days";

/**
 * Tijd (V7): [Aangemaakt / Bijgewerkt] [in de laatste / langer dan] a whole
 * number of [uur / dagen], or no time rule at all. Edits go straight into
 * the form's draft; an amount that is not a whole number above 0 is kept as
 * typed and not applied.
 */
export function SourceTimeScreen() {
	const t = useMessages();
	const colors = useColors();
	const editor = useSourceEditor();
	const age = editor.draft?.filter.age;
	const start = ageParts((age ?? DEFAULT_AGE).hours);
	const [text, setText] = useState(String(start.amount));
	const [unit, setUnit] = useState<Unit>(start.unit);
	const draft = editor.draft;
	if (!draft)
		return <View style={[styles.flex, { backgroundColor: colors.bg }]} />;
	const form = t.sources.form;
	const hours = ageHours(text, unit, SOURCE_LIMITS.ageHours);

	const setAge = (patch: Partial<SourceAge>) =>
		editor.setDraft((d) => ({
			...d,
			filter: {
				...d.filter,
				age: {
					...(d.filter.age ?? { ...DEFAULT_AGE, hours: hours ?? 24 }),
					...patch,
				},
			},
		}));
	const setAmount = (next: string, nextUnit: Unit) => {
		setText(next);
		setUnit(nextUnit);
		const parsed = ageHours(next, nextUnit, SOURCE_LIMITS.ageHours);
		if (parsed !== null) setAge({ hours: parsed });
	};
	const current = age ?? DEFAULT_AGE;

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			keyboardShouldPersistTaps="handled"
			automaticallyAdjustKeyboardInsets
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<GroupedSection>
				<Pressable
					accessibilityRole="button"
					accessibilityState={{ selected: !age }}
					onPress={() =>
						editor.setDraft((d) => ({
							...d,
							filter: { ...d.filter, age: undefined },
						}))
					}
					style={styles.row}
				>
					<AppText style={styles.flex}>{form.noTime}</AppText>
					{!age ? (
						<SymbolView
							name="checkmark"
							size={17}
							tintColor={colors.accentText}
						/>
					) : null}
				</Pressable>
			</GroupedSection>

			<GroupedSection
				header={form.time}
				footer={
					<AppText
						variant="footnote"
						tone={hours === null ? "danger" : "text2"}
						style={styles.footer}
					>
						{hours === null ? form.errors.hours : timeSummary(t, draft)}
					</AppText>
				}
			>
				<View style={styles.control}>
					<SegmentedControl
						accessibilityLabel={t.sourcesPhone.field}
						options={[
							{ value: "created", label: form.created },
							{ value: "updated", label: form.updated },
						]}
						value={current.field}
						onChange={(field) => setAge({ field })}
					/>
				</View>
				<View style={styles.control}>
					<SegmentedControl
						accessibilityLabel={t.sourcesPhone.op}
						options={[
							{ value: "within", label: form.within },
							{ value: "olderThan", label: form.olderThan },
						]}
						value={current.op}
						onChange={(op) => setAge({ op })}
					/>
				</View>
				<View style={[styles.control, styles.amount]}>
					<TextInput
						value={text}
						onChangeText={(next) => setAmount(next, unit)}
						keyboardType="number-pad"
						returnKeyType="done"
						maxLength={4}
						accessibilityLabel={t.sourcesPhone.amount}
						style={[
							textStyles.body,
							styles.input,
							{
								color: colors.text,
								backgroundColor: colors.surface2,
								borderColor: hours === null ? colors.danger : colors.line,
							},
						]}
					/>
					<View style={styles.flex}>
						<SegmentedControl<Unit>
							accessibilityLabel={t.sourcesPhone.unit}
							options={[
								{ value: "hours", label: form.hoursUnit },
								{ value: "days", label: form.daysUnit },
							]}
							value={unit}
							onChange={(next) => setAmount(text, next)}
						/>
					</View>
				</View>
			</GroupedSection>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 24 },
	flex: { flex: 1 },
	row: {
		minHeight: 44,
		paddingHorizontal: 16,
		paddingVertical: 10,
		flexDirection: "row",
		alignItems: "center",
	},
	control: { padding: 8 },
	amount: { flexDirection: "row", alignItems: "center", gap: 8 },
	input: {
		width: 72,
		paddingVertical: 6,
		paddingHorizontal: 10,
		borderRadius: 8,
		borderWidth: StyleSheet.hairlineWidth,
		textAlign: "center",
	},
	footer: { paddingHorizontal: 16 },
});
