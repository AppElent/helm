import { serverErrorCode } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import {
	DEFAULT_MAX_MINUTES,
	DEFAULT_MIN_MINUTES,
	LIMITS,
	SECTIONS,
	type Section,
	TIERS,
	type Tier,
} from "@helm/core/model";
import { needsConfirmationSection } from "@helm/core/sections";
import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { type ComponentRef, useMemo, useRef, useState } from "react";
import {
	Alert,
	Pressable,
	ScrollView,
	StyleSheet,
	Switch,
	TextInput,
	View,
} from "react-native";
import {
	type Rule,
	type RuleOptions,
	useHelmActions,
	useHelmData,
} from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { HeaderButton } from "../../../ui/header-button";
import { SegmentedControl } from "../../../ui/segmented-control";
import { type as textStyles, useColors } from "../../../ui/theme";

export function RuleFormScreen({ id }: { id?: string }) {
	const data = useHelmData();
	const rules = data.useRules();
	const options = data.useRuleOptions();
	const t = useMessages();
	if (!rules || !options) return <AppText>{t.common.loading}</AppText>;
	const rule = rules.find((r) => r._id === id);
	if (id !== undefined && !rule)
		return <AppText>{t.serverErrors.notFound}</AppText>;
	return <RuleEditor rule={rule} options={options} />;
}

function initialDraft(rule?: Rule) {
	return {
		name: rule?.name ?? "",
		kind: rule?.answerer.type ?? "agent",
		clientId: rule?.answerer.type === "agent" ? rule.answerer.clientId : "",
		wait: String(
			rule?.answerer.type === "default"
				? rule.answerer.afterMinutes
				: DEFAULT_MIN_MINUTES,
		),
		sections: rule?.match.sections ?? [],
		maxTier: rule?.match.maxTier ?? "low",
		apps: rule?.match.apps ?? [],
		askers: rule?.match.askers ?? [],
		allowHighMerge: rule?.allowHighMerge ?? false,
	};
}
function toggle<T>(values: T[], value: T) {
	return values.includes(value)
		? values.filter((v) => v !== value)
		: [...values, value];
}

function Choice({
	title,
	subtitle,
	checked,
	onPress,
}: {
	title: string;
	subtitle?: string;
	checked: boolean;
	onPress: () => void;
}) {
	const colors = useColors();
	return (
		<Pressable
			accessibilityRole="checkbox"
			accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
			accessibilityState={{ checked }}
			onPress={onPress}
		>
			<GroupedRow
				title={title}
				subtitle={subtitle}
				chevron={false}
				accessory={
					<SymbolView
						name={checked ? "checkmark.circle.fill" : "circle"}
						size={22}
						tintColor={checked ? colors.accentText : colors.text3}
					/>
				}
			/>
		</Pressable>
	);
}

function RuleEditor({ rule, options }: { rule?: Rule; options: RuleOptions }) {
	const t = useMessages();
	const d = t.delegationMobile;
	const actions = useHelmActions();
	const router = useRouter();
	const colors = useColors();
	// Keep the original version with the draft so a live update cannot silently authorize an overwrite.
	const [initial] = useState(() => ({
		draft: initialDraft(rule),
		updatedAt: rule?.updatedAt,
	}));
	const [draft, setDraft] = useState(initial.draft);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string>();
	const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
	const dirty = JSON.stringify(initial.draft) !== JSON.stringify(draft);
	function change(patch: Partial<typeof draft>) {
		setError(undefined);
		setDraft((prev) => ({ ...prev, ...patch }));
	}
	const agent = options.agents.find((a) => a.clientId === draft.clientId);
	const byAgent = draft.kind === "agent";
	const afterMinutes = Number(draft.wait);
	const waitValid =
		/^\d+$/.test(draft.wait) &&
		afterMinutes >= DEFAULT_MIN_MINUTES &&
		afterMinutes <= DEFAULT_MAX_MINUTES;
	const valid =
		dirty &&
		draft.name.trim().length > 0 &&
		draft.sections.length > 0 &&
		(byAgent ? !!agent : waitValid);
	const sensitive = draft.sections.some(needsConfirmationSection);
	const cancel = () => {
		if (!dirty) return router.back();
		Alert.alert(d.discard, undefined, [
			{ text: d.cancel, style: "cancel" },
			{
				text: t.sources.leave.discard,
				style: "destructive",
				onPress: () => router.back(),
			},
		]);
	};
	const save = async () => {
		if (!valid || saving) return;
		setSaving(true);
		try {
			const name = draft.name.trim();
			const saved = await actions.saveRule(
				{
					...(rule && { id: rule._id, updatedAt: initial.updatedAt }),
					name,
					answerer:
						byAgent && agent
							? { type: "agent", clientId: agent.clientId, name: agent.name }
							: { type: "default", afterMinutes },
					match: {
						sections: draft.sections,
						maxTier: draft.maxTier,
						...(draft.apps.length && { apps: draft.apps }),
						...(draft.askers.length && { askers: draft.askers }),
					},
					allowHighMerge:
						byAgent && draft.sections.includes("merge") && draft.allowHighMerge,
				},
				fmt(d.confirmRule, { name }),
			);
			if (saved) router.back();
		} catch (caught) {
			const code = serverErrorCode(caught);
			setError(code ? t.serverErrors[code] : t.common.error);
			scroll.current?.scrollTo({ y: 0 });
		} finally {
			setSaving(false);
		}
	};
	const handlers = useRef({ save, cancel });
	handlers.current = { save, cancel };
	const header = useMemo(
		() => ({
			title: rule ? d.edit : d.newTitle,
			gestureEnabled: !dirty && !saving,
			headerLeft: () => (
				<HeaderButton
					label={d.cancel}
					disabled={saving}
					onPress={() => handlers.current.cancel()}
				/>
			),
			headerRight: () => (
				<HeaderButton
					primary
					label={saving ? t.sources.form.saving : d.save}
					disabled={!valid || saving}
					onPress={() => void handlers.current.save()}
				/>
			),
		}),
		[d, t, dirty, valid, saving, rule],
	);
	const chooseSection = (section: Section) =>
		change({
			sections: toggle(draft.sections, section),
			...(section === "merge" && { allowHighMerge: false }),
		});
	const inputStyle = [textStyles.body, styles.field, { color: colors.text }];
	return (
		<ScrollView
			ref={scroll}
			pointerEvents={saving ? "none" : "auto"}
			contentInsetAdjustmentBehavior="automatic"
			automaticallyAdjustKeyboardInsets
			keyboardDismissMode="interactive"
			keyboardShouldPersistTaps="handled"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<Stack.Screen options={header} />
			{error ? (
				<AppText accessibilityRole="alert" tone="danger">
					{error}
				</AppText>
			) : null}
			<View style={styles.group}>
				<AppText variant="footnote" tone="text2">
					{d.who}
				</AppText>
				<SegmentedControl
					wrap
					accessibilityLabel={d.who}
					options={[
						{ value: "agent", label: d.anAgent },
						{ value: "default", label: d.defaults },
					]}
					value={draft.kind}
					onChange={(kind: "agent" | "default") =>
						change({
							kind,
							...(kind === "default" && {
								allowHighMerge: false,
								sections: draft.sections.filter(
									(s) => !needsConfirmationSection(s),
								),
							}),
						})
					}
				/>
			</View>
			{byAgent ? (
				<GroupedSection header={d.agents} footer={d.agentFoot}>
					{options.agents.length ? (
						options.agents.map((a) => (
							<Choice
								key={a.clientId}
								title={a.name}
								subtitle={a.clientId}
								checked={draft.clientId === a.clientId}
								onPress={() => change({ clientId: a.clientId })}
							/>
						))
					) : (
						<GroupedRow title={d.noAgent} />
					)}
				</GroupedSection>
			) : (
				<GroupedSection
					header={d.waitLabel}
					footer={[d.defaultsFoot, d.later].join(" ")}
				>
					<TextInput
						accessibilityLabel={d.waitLabel}
						style={inputStyle}
						keyboardType="number-pad"
						value={draft.wait}
						onChangeText={(wait) => change({ wait })}
					/>
					<GroupedRow
						title={
							<AppText variant="footnote" tone={waitValid ? "text2" : "danger"}>
								{d.waitBounds}
							</AppText>
						}
					/>
				</GroupedSection>
			)}
			<GroupedSection
				header={d.sections}
				headerRight={fmt(d.sectionsCount, { n: draft.sections.length })}
				footer={sensitive ? d.lockFoot : undefined}
			>
				{SECTIONS.filter((s) => byAgent || !needsConfirmationSection(s)).map(
					(s) => (
						<Choice
							key={s}
							title={t.sections[s]}
							checked={draft.sections.includes(s)}
							onPress={() => chooseSection(s)}
						/>
					),
				)}
			</GroupedSection>
			<View style={styles.group}>
				<AppText variant="footnote" tone="text2">
					{d.tier}
				</AppText>
				<SegmentedControl
					wrap
					accessibilityLabel={d.tier}
					options={TIERS.map((value) => ({ value, label: d[value] }))}
					value={draft.maxTier}
					onChange={(maxTier: Tier) =>
						change({
							maxTier,
							allowHighMerge: maxTier === "high" && draft.allowHighMerge,
						})
					}
				/>
				<AppText variant="footnote" tone="text2">
					{d.noTier}
				</AppText>
			</View>
			<GroupedSection header={d.apps}>
				<Choice
					title={d.all}
					checked={!draft.apps.length}
					onPress={() => change({ apps: [] })}
				/>
				{[...new Set([...options.apps, ...draft.apps])].map((app) => (
					<Choice
						key={app}
						title={app}
						checked={draft.apps.includes(app)}
						onPress={() => {
							const apps = toggle(draft.apps, app);
							if (apps.length) change({ apps });
						}}
					/>
				))}
			</GroupedSection>
			<GroupedSection header={d.askers}>
				<Choice
					title={d.anyAgent}
					checked={!draft.askers.length}
					onPress={() => change({ askers: [] })}
				/>
				{[
					...new Set([
						...options.agents.map((a) => a.clientId),
						...draft.askers,
					]),
				].map((id) => (
					<Choice
						key={id}
						title={options.agents.find((a) => a.clientId === id)?.name ?? id}
						subtitle={id}
						checked={draft.askers.includes(id)}
						onPress={() => {
							const askers = toggle(draft.askers, id);
							if (askers.length) change({ askers });
						}}
					/>
				))}
			</GroupedSection>
			{byAgent && draft.sections.includes("merge") ? (
				<GroupedSection
					header={t.sections.merge}
					footer={draft.maxTier !== "high" ? d.highHint : undefined}
				>
					<GroupedRow
						title={d.highMerge}
						accessory={
							<Switch
								accessibilityLabel={d.highMerge}
								value={draft.allowHighMerge}
								disabled={draft.maxTier !== "high"}
								onValueChange={(allowHighMerge) => change({ allowHighMerge })}
							/>
						}
					/>
				</GroupedSection>
			) : null}
			<GroupedSection header={d.name}>
				<TextInput
					accessibilityLabel={d.name}
					style={inputStyle}
					maxLength={LIMITS.name}
					value={draft.name}
					onChangeText={(name) => change({ name })}
					returnKeyType="done"
				/>
			</GroupedSection>
		</ScrollView>
	);
}
const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 24 },
	group: { gap: 8 },
	field: { paddingHorizontal: 16, paddingVertical: 12, minHeight: 44 },
});
