import { fmt } from "@helm/core/i18n";
import { nativeApplicationVersion, nativeBuildVersion } from "expo-application";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { StyleSheet } from "react-native";
import { formatOtaLabel } from "../../../../../../docs/standards/releases/ota-label.mjs";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";

/**
 * The running over-the-air update, or undefined on the embedded bundle.
 * `publish-update.mjs` puts the commit in the bundle; an update published
 * without it is named by its EAS update ID.
 */
function runningUpdate(): string | undefined {
	if (Updates.isEmbeddedLaunch || !Updates.updateId) return undefined;
	const version = Constants.expoConfig?.version;
	const sha = process.env.EXPO_PUBLIC_GIT_SHA;
	if (!version || !sha || !Updates.createdAt) {
		return Updates.updateId.slice(0, 8);
	}
	return formatOtaLabel(version, Updates.createdAt, sha);
}

/**
 * Which build and update is running: `Versie 1.0.0 (12) · update <label> ·
 * <channel>` (docs/standards/releases.md § OTA label). Local builds have no
 * channel.
 */
export function AppVersion() {
	const t = useMessages().settings.version;
	const update = runningUpdate();
	const parts = [
		fmt(t.app, {
			version: nativeApplicationVersion ?? "?",
			build: nativeBuildVersion ?? "?",
		}),
		update ? fmt(t.update, { label: update }) : t.noUpdate,
		Updates.channel,
	];
	return (
		<AppText variant="footnote" tone="text2" selectable style={styles.version}>
			{parts.filter(Boolean).join(" · ")}
		</AppText>
	);
}

const styles = StyleSheet.create({
	version: { paddingHorizontal: 16, textAlign: "center" },
});
