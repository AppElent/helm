import { fmt } from "@helm/core/i18n";
import {
	changedFields,
	draftProblem,
	type GoneValue,
	goneValues,
	missingGroups,
	type SourceDraftField,
} from "@helm/core/source-draft";
import type { SourceSection } from "@helm/core/sources";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useMemo, useRef, useState } from "react";
import {
	Alert,
	ScrollView,
	StyleSheet,
	Switch,
	TextInput,
	View,
} from "react-native";
import { type Messages, useMessages } from "../../../i18n";
import { showActionSheet } from "../../../ui/action-sheet";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { HeaderButton } from "../../../ui/header-button";
import { SegmentedControl } from "../../../ui/segmented-control";
import { SmallButton } from "../../../ui/small-button";
import { type as textStyles, useColors } from "../../../ui/theme";
import { openConnectionsOnWeb } from "../components/connections-web";
import { failureText, withSection } from "./source-draft";
import { showSourceFlash } from "./source-flash";
import { SourceFormRow } from "./source-form-row";
import {
	type PickerField,
	pickerSummary,
	pickerTitle,
	timeSummary,
} from "./source-picker-options";
import { useSourceEditor } from "./use-source-editor";

function fieldLabel(t: Messages, field: SourceDraftField): string {
	const form = t.sources.form;
	if (field === "unsureLabels" || field === "unsureMissing") return form.unsure;
	return field === "time" ? form.time : form[field];
}

function goneText(t: Messages, gone: GoneValue, provider: string): string {
	return fmt(t.sources.form.errors.gone, {
		field: t.sources.form.fieldNames[gone.kind],
		name: gone.id,
		provider,
	});
}

/**
 * The source form (V5), a modal: name, section, which issues, unsure and
 * row fields, then Test and delete. "Bewaar" is off while nothing changed;
 * leaving with changes asks first.
 */
export function SourceFormScreen() {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();
	const editor = useSourceEditor();
	const nameRef = useRef<ComponentRef<typeof TextInput>>(null);
	const [saving, setSaving] = useState(false);
	// After a refused "Bewaar", rows without their label group say so.
	const [checked, setChecked] = useState(false);
	const { draft, initial, dirty, catalog, connection, source } = editor;
	const provider = connection?.provider ?? "";
	const account = connection?.account ?? "";
	const close = () => router.back();

	const cancel = () => {
		if (!dirty || !draft || !initial) return close();
		const fields = [
			...new Set(
				changedFields(initial, draft).map((field) =>
					fieldLabel(t, field).toLowerCase(),
				),
			),
		].join(", ");
		showActionSheet({
			title: t.sources.leave.title,
			message: fmt(t.sources.leave.body, { fields }),
			options: [t.sources.leave.discard, t.sources.leave.keep],
			destructiveIndex: 0,
			cancelIndex: 1,
			onSelect: (index) => {
				if (index === 0) close();
			},
		});
	};

	const save = async () => {
		if (!draft || saving) return;
		const problem = draftProblem(draft, catalog);
		if (problem) {
			setChecked(true);
			Alert.alert(
				problem.type === "name"
					? t.sources.form.errors.name
					: problem.type === "prefix"
						? t.sources.form.errors.prefix
						: problem.type === "group"
							? t.sources.form.errors.group
							: goneText(t, problem.value, provider),
				undefined,
				[
					{
						text: t.sourcesPhone.ok,
						onPress: () => {
							if (problem.type === "name") nameRef.current?.focus();
						},
					},
				],
			);
			return;
		}
		setSaving(true);
		try {
			await editor.save();
			showSourceFlash("saved");
			close();
		} catch (error) {
			Alert.alert(failureText(t, error, t.sources.form.errors.saveFailed));
		} finally {
			setSaving(false);
		}
	};

	const remove = () => {
		if (!source) return;
		Alert.alert(
			fmt(t.sources.remove.title, { name: source.name }),
			fmt(t.sources.remove.body, {
				n: source.openCount,
				section: t.sections[source.section],
				provider,
			}),
			[
				{ text: t.sources.remove.cancel, style: "cancel" },
				{
					text: t.sources.remove.confirm,
					style: "destructive",
					onPress: async () => {
						try {
							await editor.remove();
							showSourceFlash("deleted");
							close();
						} catch (error) {
							Alert.alert(failureText(t, error, t.common.error));
						}
					},
				},
			],
		);
	};

	// The header reads the newest handlers; the options object stays stable.
	const handlers = useRef({ cancel, save });
	handlers.current = { cancel, save };
	const options = useMemo(
		() => ({
			title: t.sources.source,
			headerLeft: () => (
				<HeaderButton
					label={t.sources.form.cancel}
					onPress={() => handlers.current.cancel()}
				/>
			),
			headerRight: () => (
				<HeaderButton
					primary
					label={saving ? t.sources.form.saving : t.sources.form.phoneSave}
					disabled={!dirty || saving}
					onPress={() => void handlers.current.save()}
				/>
			),
		}),
		[t, dirty, saving],
	);

	if (!draft) {
		return (
			<View style={[styles.fill, { backgroundColor: colors.bg }]}>
				<Stack.Screen options={options} />
			</View>
		);
	}

	const gone = goneValues(draft, catalog);
	const missing: SourceDraftField[] = checked ? missingGroups(draft) : [];
	const problemFor = (field: SourceDraftField) => {
		const first = gone.find((value) => value.field === field);
		if (first) return goneText(t, first, provider);
		return missing.includes(field) ? t.sources.form.errors.group : undefined;
	};
	const open = (field: PickerField) =>
		router.push({ pathname: "/instellingen/bron/kies", params: { field } });
	const row = (field: PickerField, problemField: SourceDraftField = field) => (
		<SourceFormRow
			key={field}
			label={pickerTitle(t, field)}
			value={pickerSummary(t, field, draft, catalog)}
			problem={problemFor(problemField)}
			onPress={() => open(field)}
		/>
	);
	const app = draft.fields?.app;
	const failure = editor.catalogFailure;

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			keyboardShouldPersistTaps="handled"
			automaticallyAdjustKeyboardInsets
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<Stack.Screen options={options} />
			<AppText variant="footnote" tone={dirty ? "accentText" : "text2"}>
				{dirty
					? t.sources.form.dirty
					: fmt(t.sources.form.subtitle, { provider, account })}
			</AppText>

			{failure ? (
				<Banner
					symbol="exclamationmark.circle"
					tone="danger"
					title={fmt(
						failure === "revoked"
							? t.sources.test.revokedTitle
							: t.sources.test.failedTitle,
						{ provider },
					)}
					body={
						failure === "revoked"
							? t.sources.test.revokedBody
							: t.sources.test.failedBody
					}
				>
					{failure === "revoked" ? (
						<SmallButton
							filled
							label={t.sources.test.reconnect}
							onPress={openConnectionsOnWeb}
						/>
					) : null}
				</Banner>
			) : null}

			<GroupedSection header={t.sources.form.name}>
				<View style={styles.inputRow}>
					<TextInput
						ref={nameRef}
						value={draft.name}
						onChangeText={(name) => editor.setDraft((d) => ({ ...d, name }))}
						placeholder={t.sources.form.namePlaceholder}
						placeholderTextColor={colors.text3}
						maxLength={60}
						returnKeyType="done"
						accessibilityLabel={t.sources.form.name}
						style={[textStyles.body, styles.input, { color: colors.text }]}
					/>
				</View>
				<GroupedRow
					title={t.sources.form.enabled}
					accessory={
						<Switch
							value={draft.enabled}
							onValueChange={(enabled) =>
								editor.setDraft((d) => ({ ...d, enabled }))
							}
							trackColor={{ true: colors.accent, false: colors.line2 }}
						/>
					}
				/>
			</GroupedSection>

			<GroupedSection
				header={t.sources.form.section}
				footer={t.sources.form.sectionHint}
			>
				<View style={styles.segmentRow}>
					<SegmentedControl<SourceSection>
						accessibilityLabel={t.sources.form.section}
						options={[
							{ value: "new", label: t.sections.new },
							{ value: "triaged", label: t.sections.triaged },
						]}
						value={draft.section}
						onChange={(section) =>
							editor.setDraft((d) => withSection(d, section))
						}
					/>
				</View>
			</GroupedSection>

			<GroupedSection
				header={t.sources.form.which}
				headerRight={t.sources.form.whichNote}
				footer={fmt(t.sources.form.timeHint, {
					section: t.sections[draft.section],
				})}
			>
				{row("team")}
				{row("project")}
				{row("labels")}
				{row("excludeLabels")}
				{row("states")}
				{row("assignee")}
				<SourceFormRow
					label={t.sources.form.time}
					value={timeSummary(t, draft)}
					onPress={() => router.push("/instellingen/bron/tijd")}
				/>
			</GroupedSection>

			{draft.section === "triaged" ? (
				<GroupedSection
					header={t.sources.form.unsure}
					headerRight={t.sources.form.unsureNote}
					footer={t.sources.form.unsureHint}
				>
					{row("unsureLabels")}
					{/* A gone unsure label shows on both Twijfel rows. */}
					{row("unsureMissing", "unsureLabels")}
				</GroupedSection>
			) : null}

			<GroupedSection
				header={t.sources.form.rowFields}
				headerRight={t.sources.form.rowFieldsNote}
			>
				{row("app")}
				{app?.from === "labelPrefix" ? (
					<View style={styles.inputRow}>
						<TextInput
							value={app.prefix ?? ""}
							onChangeText={(prefix) =>
								editor.setDraft((d) => ({
									...d,
									fields: { ...d.fields, app: { from: "labelPrefix", prefix } },
								}))
							}
							placeholder={t.sources.form.prefixExample}
							placeholderTextColor={colors.text3}
							autoCapitalize="none"
							autoCorrect={false}
							maxLength={40}
							accessibilityLabel={t.sources.form.prefix}
							style={[textStyles.body, styles.input, { color: colors.text }]}
						/>
					</View>
				) : null}
				<SourceFormRow
					label={t.sources.form.priority}
					value={fmt(t.sources.form.fromProvider, { provider })}
				/>
				{row("type")}
				{row("risk")}
			</GroupedSection>

			<GroupedSection footer={fmt(t.sources.test.idle, { provider })}>
				<GroupedRow
					symbol="play.circle"
					title={t.sources.form.test}
					onPress={() => router.push("/instellingen/bron/test")}
				/>
			</GroupedSection>

			{source ? (
				<GroupedSection>
					<GroupedRow
						title={t.sources.form.delete}
						tone="danger"
						onPress={remove}
						chevron={false}
					/>
				</GroupedSection>
			) : null}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	fill: { flex: 1 },
	content: { padding: 16, paddingBottom: 60, gap: 24 },
	inputRow: { minHeight: 44, paddingHorizontal: 16, justifyContent: "center" },
	input: { paddingVertical: 10 },
	segmentRow: { padding: 8 },
});
