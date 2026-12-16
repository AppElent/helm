import { serverErrorCode } from "@helm/core/errors";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, StyleSheet } from "react-native";
import { useHelmData } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";
import { RuleCard } from "./rule-card";

export function RuleDetailScreen({ id }: { id: string }) {
	const data = useHelmData();
	const rules = data.useRules();
	const options = data.useRuleOptions();
	const actions = data.useActions();
	const answers = data
		.useAnswers()
		?.filter((answer) => answer.rule?.id === id)
		.slice(0, 5);
	const rule = rules?.find((r) => r._id === id);
	const [busy, setBusy] = useState(false);
	const t = useMessages();
	const d = t.delegationMobile;
	const colors = useColors();
	const router = useRouter();
	if (!rule)
		return (
			<AppText>{rules ? t.serverErrors.notFound : t.common.loading}</AppText>
		);
	const remove = () =>
		Alert.alert(rule.name, d.deleteFoot, [
			{ text: d.cancel, style: "cancel" },
			{
				text: d.delete,
				style: "destructive",
				onPress: async () => {
					setBusy(true);
					try {
						await actions.removeRule(rule._id);
						router.back();
					} catch (error) {
						const code = serverErrorCode(error);
						Alert.alert(code ? t.serverErrors[code] : t.common.error);
						setBusy(false);
					}
				},
			},
		]);
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<GroupedSection>
				<RuleCard rule={rule} enableRule={actions.enableRule} />
				{rule.answerer.type === "agent" ? (
					<GroupedRow title={d.anAgent} subtitle={rule.answerer.clientId} />
				) : null}
				<GroupedRow
					title={d.askers}
					subtitle={
						rule.match.askers
							?.map(
								(clientId) =>
									options?.agents.find((a) => a.clientId === clientId)?.name ??
									clientId,
							)
							.join(", ") ?? d.anyAgent
					}
				/>
				{rule.allowHighMerge ? (
					<GroupedRow symbol="checkmark" title={d.highMerge} />
				) : null}
			</GroupedSection>
			{answers?.length ? (
				<GroupedSection header={d.lastAnswers}>
					{answers.map((answer) => (
						<GroupedRow
							key={answer.id}
							title={answer.item.title}
							subtitle={answer.choice}
							onPress={() =>
								router.push({
									pathname: "/beantwoord/[id]",
									params: { id: answer.id },
								})
							}
						/>
					))}
				</GroupedSection>
			) : null}
			<GroupedSection footer={d.deleteFoot}>
				<GroupedRow
					title={d.edit}
					symbol="pencil"
					onPress={
						busy
							? undefined
							: () =>
									router.push({
										pathname: "/instellingen/namens-jou/regel",
										params: { id },
									})
					}
				/>
				<GroupedRow
					title={busy ? t.common.loading : d.delete}
					tone="danger"
					symbol="trash"
					chevron={false}
					onPress={busy ? undefined : remove}
				/>
			</GroupedSection>
		</ScrollView>
	);
}
const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 24 },
});
