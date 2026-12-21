import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useConnections } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { SmallButton } from "../../../ui/small-button";
import { radius, useColors } from "../../../ui/theme";

const SETUP_HELP = "https://helm.appelent.nl/instellingen?tab=connections";

/** O1/O2: shown in Nu until the first item arrives. Only step 2 is needed. */
export function OnboardingCard() {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();
	const connections = useConnections();
	const mcpUrl = connections?.mcpUrl ?? "";
	const hasIssues =
		connections?.connections.some(
			(c) => c.kind === "issues" && c.status !== "revoked",
		) ?? false;

	const step = (
		n: number,
		current: boolean,
		title: string,
		body?: string,
		actions?: ReactNode,
	) => (
		<View
			key={n}
			style={[
				styles.step,
				{
					backgroundColor: colors.surface,
					borderColor: current ? colors.accent : colors.line,
				},
			]}
		>
			<View
				style={[
					styles.number,
					{ backgroundColor: current ? colors.accent : colors.surface2 },
				]}
			>
				<AppText
					variant="footnote"
					style={{ color: current ? colors.onAccent : colors.text2 }}
				>
					{n}
				</AppText>
			</View>
			<View style={styles.stepBody}>
				<AppText variant="headline">{title}</AppText>
				{body ? (
					<AppText variant="subheadline" tone="text2">
						{body}
					</AppText>
				) : null}
				{actions ? <View style={styles.actions}>{actions}</View> : null}
			</View>
		</View>
	);

	return (
		<View style={styles.wrap}>
			<AppText variant="title" accessibilityRole="header">
				{t.onboarding.title}
			</AppText>
			<AppText tone="text2">{t.onboarding.intro}</AppText>
			{step(
				1,
				false,
				t.onboarding.connectTitle,
				t.onboarding.connectBody,
				hasIssues ? (
					<AppText variant="footnote" tone="ok">
						{t.onboarding.done}
					</AppText>
				) : (
					<SmallButton
						label={t.connections.connect}
						onPress={() => router.push("/instellingen/verbindingen")}
					/>
				),
			)}
			{step(
				2,
				true,
				t.onboarding.agentsTitle,
				undefined,
				<>
					<AppText
						variant="footnote"
						mono
						tone="text2"
						style={styles.flex}
						selectable
					>
						{mcpUrl}
					</AppText>
					<SmallButton
						label={t.item.copy}
						onPress={() => void Clipboard.setStringAsync(mcpUrl)}
					/>
					<SmallButton
						label={t.onboarding.how}
						onPress={() => void WebBrowser.openBrowserAsync(SETUP_HELP)}
					/>
				</>,
			)}
			{step(
				3,
				false,
				t.onboarding.answersTitle,
				undefined,
				<SmallButton
					label={t.onboarding.later}
					onPress={() => router.push("/instellingen/routes")}
				/>,
			)}
			<AppText variant="footnote" tone="text2">
				{t.onboarding.footer}
			</AppText>
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: 12 },
	step: {
		flexDirection: "row",
		gap: 12,
		padding: 14,
		borderRadius: radius.panel,
		borderWidth: 1,
	},
	number: {
		width: 24,
		height: 24,
		borderRadius: 12,
		alignItems: "center",
		justifyContent: "center",
	},
	stepBody: { flex: 1, gap: 6 },
	actions: {
		flexDirection: "row",
		gap: 8,
		alignItems: "center",
		flexWrap: "wrap",
	},
	flex: { flexShrink: 1 },
});
