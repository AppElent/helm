import { fmt } from "@helm/core/i18n";
import { SECTION_SYMBOLS } from "@helm/core/sections";
import type { SourceSection } from "@helm/core/sources";
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useConnections } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { SmallButton } from "../../../ui/small-button";
import { radius, useColors } from "../../../ui/theme";

/**
 * W9h: no enabled source fills Nieuw or Triaged. "Bron maken" opens the
 * issues connection; without one, "+ Verbinding" opens Verbindingen.
 */
export function SectionNoSource({ section }: { section: SourceSection }) {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();
	const copy = t.sources.sectionEmpty;
	// The phone's connections carry the provider's display name already.
	const connection = useConnections()?.connections.find(
		(c) => c.kind === "issues",
	);
	const provider = connection?.provider ?? t.providers.linear;
	return (
		<View
			style={[
				styles.card,
				{ backgroundColor: colors.surface, borderColor: colors.line },
			]}
		>
			<View style={[styles.icon, { backgroundColor: colors.surface2 }]}>
				<SymbolView
					name={SECTION_SYMBOLS[section] as never}
					size={26}
					tintColor={colors.accentText}
				/>
			</View>
			<AppText
				variant="headline"
				accessibilityRole="header"
				style={styles.center}
			>
				{fmt(copy.title, { section: t.sections[section] })}
			</AppText>
			<AppText variant="subheadline" tone="text2" style={styles.center}>
				{fmt(copy.body, { provider })}
			</AppText>
			<View style={styles.action}>
				<SmallButton
					filled
					label={connection ? copy.create : copy.connect}
					onPress={() =>
						connection
							? router.push({
									pathname: "/instellingen/verbindingen/[connectionId]",
									params: { connectionId: connection.id },
								})
							: router.push("/instellingen/verbindingen")
					}
				/>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	card: {
		alignItems: "center",
		gap: 6,
		paddingHorizontal: 24,
		paddingVertical: 32,
		borderRadius: radius.panel,
		borderWidth: StyleSheet.hairlineWidth,
	},
	icon: {
		width: 52,
		height: 52,
		borderRadius: 15,
		alignItems: "center",
		justifyContent: "center",
		marginBottom: 8,
	},
	center: { textAlign: "center" },
	action: { marginTop: 10 },
});
