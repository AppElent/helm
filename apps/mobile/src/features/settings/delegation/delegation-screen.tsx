import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { useHelmData } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";
import { RuleCard } from "./rule-card";

export function DelegationScreen() {
	const t = useMessages();
	const d = t.delegationMobile;
	const colors = useColors();
	const router = useRouter();
	const data = useHelmData();
	const rules = data.useRules();
	const { enableRule } = data.useActions();
	const create = () => router.push("/instellingen/namens-jou/regel");
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			{!rules ? (
				<View
					accessible
					accessibilityLabel={t.common.loading}
					style={[styles.loading, { backgroundColor: colors.surface }]}
				>
					{[65, 95, 50].map((width) => (
						<View
							key={width}
							style={{
								width: `${width}%`,
								height: 16,
								backgroundColor: colors.surface2,
								borderRadius: 8,
							}}
						/>
					))}
				</View>
			) : rules.length === 0 ? (
				<GroupedSection>
					<GroupedRow
						symbol="person.crop.circle.badge.checkmark"
						title={d.emptyTitle}
						subtitle={d.emptyBody}
					/>
					<GroupedRow
						symbol="plus"
						title={d.emptyAction}
						tone="accentText"
						onPress={create}
					/>
				</GroupedSection>
			) : (
				<>
					<AppText variant="subheadline" tone="text2">
						{d.intro}
					</AppText>
					{(["agent", "default"] as const).map((kind) => {
						const group = rules.filter((rule) => rule.answerer.type === kind);
						return (
							<GroupedSection
								key={kind}
								header={kind === "agent" ? d.agents : d.defaults}
								headerRight={String(group.length)}
								footer={kind === "agent" ? d.agentsFoot : d.defaultsFoot}
							>
								{group.map((rule) => (
									<RuleCard
										key={rule._id}
										rule={rule}
										enableRule={enableRule}
										onPress={() =>
											router.push({
												pathname: "/instellingen/namens-jou/[id]",
												params: { id: rule._id },
											})
										}
									/>
								))}
							</GroupedSection>
						);
					})}
					<GroupedSection>
						<GroupedRow
							symbol="plus"
							title={d.add}
							tone="accentText"
							onPress={create}
						/>
					</GroupedSection>
				</>
			)}
		</ScrollView>
	);
}
const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 24 },
	loading: { padding: 16, gap: 12, borderRadius: 14 },
});
