import { msLeft } from "@helm/core/behalf";
import { fmt } from "@helm/core/i18n";
import type { Item } from "@helm/core/items";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useHelmData } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { useNow } from "../../../ui/use-now";
import { span, timeText } from "../behalf-text";

/**
 * D1 (APP-1623): an open item whose recommendation Helm will apply. It names
 * the answer, the moment, a live countdown and the rule that allows it.
 */
export function DefaultCallout({ item }: { item: Item }) {
	const { messages: t, locale } = useI18n();
	const rules = useHelmData().useRules();
	const now = useNow(15_000);
	const at = item.defaultAnswer?.at;
	const ruleId = item.defaultAnswer?.ruleId;
	const answer =
		item.recommended === undefined
			? undefined
			: item.options[item.recommended]?.label;
	if (!at || !ruleId || !answer || at <= now) return null;
	const rule = rules?.find((entry) => entry._id === ruleId)?.name;
	return (
		<View testID="default-callout">
			<Banner
				symbol="timer"
				tone="neutral"
				body={fmt(t.behalf.defaultRunning, {
					answer,
					time: timeText(at, locale),
					left: span(msLeft(at, now), t),
					rule: rule ?? t.delegationMobile.ruleDeleted,
				})}
			/>
		</View>
	);
}

/**
 * D2: the agent asked for a default answer but no rule allows it, so Helm
 * waits. A footnote under the options with a way to make that rule.
 */
export function DefaultIgnored({ item }: { item: Item }) {
	const { messages: t } = useI18n();
	const router = useRouter();
	const defaults = item.defaultAnswer;
	if (defaults?.ignored !== "noRule") return null;
	return (
		<View testID="default-ignored" style={styles.foot}>
			<AppText variant="footnote" tone="text3">
				{fmt(t.behalf.defaultIgnored, {
					wait: span(defaults.afterMinutes * 60_000, t),
				})}
			</AppText>
			<Pressable
				accessibilityRole="link"
				hitSlop={8}
				onPress={() => router.push("/instellingen/namens-jou/regel")}
			>
				<AppText variant="footnote" tone="accentText">
					{t.behalf.createRule}
				</AppText>
			</Pressable>
		</View>
	);
}

const styles = StyleSheet.create({
	foot: { gap: 4, paddingHorizontal: 4 },
});
