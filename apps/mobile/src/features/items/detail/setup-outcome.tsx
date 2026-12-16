import { fmt, plural } from "@helm/core/i18n";
import type { SetupProposal } from "@helm/core/setup";
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { radius, tint, useColors } from "../../../ui/theme";

/**
 * What became of an answered setup proposal (APP-1176, states 6 and 9):
 * "Toegepast" with links to Verbindingen and Routes, or "Afgewezen".
 */
export function SetupOutcome({
	proposal,
	answeredAt,
}: {
	proposal: SetupProposal;
	answeredAt: number;
}) {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const router = useRouter();
	const applied = proposal.state === "applied" ? proposal.applied : undefined;
	if (!applied && proposal.state !== "rejected") return null;
	// Keep Instellingen underneath, so the screen in the sheet has a back button.
	const openSettings = (
		href: "/instellingen/verbindingen" | "/instellingen/routes",
	) => router.push(href, { withAnchor: true });
	const at = new Date(applied?.at ?? answeredAt);
	const when = {
		date: at.toLocaleDateString(locale, { day: "numeric", month: "short" }),
		time: at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }),
	};
	return (
		<View
			style={[
				styles.callout,
				applied
					? {
							backgroundColor: tint(colors.ok, 0.09),
							borderColor: tint(colors.ok, 0.35),
						}
					: { backgroundColor: colors.surface2, borderColor: colors.line },
			]}
		>
			<SymbolView
				name={applied ? "checkmark.circle" : "xmark"}
				size={18}
				tintColor={applied ? colors.ok : colors.text2}
			/>
			<AppText variant="subheadline" style={styles.text}>
				<AppText variant="subheadline" style={styles.bold}>
					{applied ? t.setup.appliedTitle : t.setup.rejectedTitle}
				</AppText>{" "}
				{applied
					? fmt(t.setup.applied, {
							...when,
							connections: plural(
								locale,
								applied.connections.length,
								t.setup.appliedConnections,
							),
							routes: plural(
								locale,
								applied.routes.length,
								t.setup.appliedRoutes,
							),
						})
					: fmt(t.setup.rejected, when)}
				{applied ? (
					<>
						{" "}
						<AppText
							variant="subheadline"
							tone="accentText"
							accessibilityRole="link"
							onPress={() => openSettings("/instellingen/verbindingen")}
						>
							{t.setup.connections}
						</AppText>
						{" · "}
						<AppText
							variant="subheadline"
							tone="accentText"
							accessibilityRole="link"
							onPress={() => openSettings("/instellingen/routes")}
						>
							{t.setup.routes}
						</AppText>
					</>
				) : null}
			</AppText>
		</View>
	);
}

const styles = StyleSheet.create({
	callout: {
		flexDirection: "row",
		alignItems: "flex-start",
		gap: 10,
		borderRadius: radius.card,
		borderWidth: 1,
		padding: 12,
	},
	text: { flex: 1 },
	bold: { fontWeight: "600" },
});
