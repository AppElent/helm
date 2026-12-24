import { serverErrorCode } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import {
	ActivityIndicator,
	Alert,
	Pressable,
	StyleSheet,
	Switch,
	View,
} from "react-native";
import {
	type HelmActions,
	type Rule,
	useRuleStats,
} from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { useColors } from "../../../ui/theme";

export function RuleCard({
	rule,
	enableRule,
	onPress,
}: {
	rule: Rule;
	enableRule: HelmActions["enableRule"];
	onPress?: () => void;
}) {
	const { messages: t, locale } = useI18n();
	const d = t.delegationMobile;
	const colors = useColors();

	const [busy, setBusy] = useState(false);
	const { answerer, match, enabled } = rule;
	const date = new Date(
		rule.disabledAt && !enabled ? rule.disabledAt : rule.createdAt,
	).toLocaleDateString(locale, { day: "numeric", month: "short" });
	const stats = useRuleStats(rule._id);
	const week = stats?.weeks[stats.weeks.length - 1];
	const count = (n: number, capped?: boolean) =>
		capped ? fmt(t.ruleStats.capped, { n }) : String(n);
	const toggle = async (value: boolean) => {
		if (busy) return;
		setBusy(true);
		try {
			await enableRule(rule, value, fmt(d.confirmRule, { name: rule.name }));
		} catch (error) {
			const code = serverErrorCode(error);
			Alert.alert(code ? t.serverErrors[code] : t.common.error);
		} finally {
			setBusy(false);
		}
	};
	const content = (
		<>
			<AppText variant="headline">{rule.name}</AppText>
			<View style={styles.wrap}>
				<SymbolView
					accessibilityElementsHidden
					size={16}
					tintColor={colors.text2}
					name={
						answerer.type === "agent"
							? "person.crop.circle.badge.checkmark"
							: "timer"
					}
				/>
				<AppText variant="subheadline" tone="text2" style={styles.line}>
					{answerer.type === "agent"
						? fmt(d.agentAnswers, { agent: answerer.name })
						: fmt(d.defaultAnswers, {
								wait: fmt(d.minutes, { n: answerer.afterMinutes }),
							})}
				</AppText>
			</View>
			<View style={styles.wrap}>
				{match.sections.map((section) => (
					<Chip key={section} label={t.sections[section]} />
				))}
				<Chip
					label={
						match.maxTier === "low"
							? d.lowOnly
							: fmt(d.upToTier, { tier: d[match.maxTier].toLowerCase() })
					}
				/>
				{(match.apps ?? [d.allApps]).map((app) => (
					<Chip key={app} label={app} />
				))}
			</View>
			<AppText variant="footnote" tone="text2">
				{!stats
					? fmt(enabled ? d.since : d.offSince, { date })
					: enabled
						? fmt(t.ruleStats.weekStats, {
								n: count(week?.answered ?? 0, week?.partial),
								r: week?.reversed ?? 0,
							})
						: fmt(t.ruleStats.offStats, {
								date,
								n: count(stats.answered, stats.capped),
								r: count(stats.reversed, stats.reversedCapped),
							})}
			</AppText>
		</>
	);
	return (
		<View style={styles.row}>
			{onPress ? (
				<Pressable
					accessibilityRole="button"
					onPress={onPress}
					style={({ pressed }) => [
						styles.content,
						(!enabled || pressed) && styles.dim,
					]}
				>
					{content}
				</Pressable>
			) : (
				<View style={styles.content}>{content}</View>
			)}
			{busy ? (
				<ActivityIndicator />
			) : (
				<Switch
					accessibilityLabel={fmt(d.enable, { name: rule.name })}
					value={enabled}
					onValueChange={toggle}
				/>
			)}
		</View>
	);
}
const styles = StyleSheet.create({
	row: { flexDirection: "row", alignItems: "center", padding: 16, gap: 12 },
	content: { flex: 1, gap: 8 },
	dim: { opacity: 0.65 },
	wrap: {
		flexDirection: "row",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 6,
	},
	line: { flex: 1 },
});
