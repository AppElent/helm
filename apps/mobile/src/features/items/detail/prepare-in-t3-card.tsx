import { fmt } from "@helm/core/i18n";
import type { Item } from "@helm/core/items";
import { t3CardState } from "@helm/core/thread-start";
import * as Clipboard from "expo-clipboard";
import { useNetworkState } from "expo-network";
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { useHelmActions, useThreadStarts } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { SmallButton } from "../../../ui/small-button";
import { useColors } from "../../../ui/theme";
import { useNow } from "../../../ui/use-now";

/**
 * "Samen afmaken in T3" (designs/item/prepare-in-t3_final.md): asks the T3
 * task for an idle thread with the standard prompt, then copies the prompt
 * and opens the thread. Nothing reaches an agent until Eric sends it.
 */
export function PrepareInT3Card({ item }: { item: Item }) {
	const { messages: t } = useI18n();
	const copy = t.t3;
	const colors = useColors();
	const router = useRouter();
	const actions = useHelmActions();
	const starts = useThreadStarts();
	const network = useNetworkState();
	const start = starts?.starts[item.id] ?? null;
	const now = useNow(start?.state === "pending" ? 1_000 : undefined);
	const [asking, setAsking] = useState(false);
	const [failed, setFailed] = useState(false);
	const [copied, setCopied] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);

	if (!starts) return null;
	const state = t3CardState({
		item,
		start,
		connected: starts.connected,
		online: network.isConnected !== false,
		now,
	});
	if (state === "hidden") return null;
	const app = item.app ?? copy.defaultApp;
	const ready =
		state === "ready" && start?.thread && start.prompt ? start : null;
	const preparing = state === "preparing" || asking;
	const showFailed = state === "failed" || (failed && state === "idle");

	const prepare = () => {
		if (preparing) return;
		setAsking(true);
		setFailed(false);
		actions
			.prepareThread(item.id)
			.catch(() => setFailed(true))
			.finally(() => setAsking(false));
	};

	const copyPrompt = async (prompt: string) => {
		await Clipboard.setStringAsync(prompt);
		setCopied(true);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setCopied(false), 2000);
	};

	const body = ready
		? fmt(copy.readyBody, { app })
		: state === "preparing"
			? fmt(copy.preparingBody, { app })
			: state === "offline"
				? copy.offline
				: state === "noConnection"
					? copy.noConnection
					: showFailed
						? null
						: fmt(copy.idleBody, { app });
	const tinted = ready || state === "preparing";

	return (
		<View
			testID="prepare-in-t3"
			style={[
				styles.card,
				{ backgroundColor: colors.surface, borderColor: colors.line2 },
			]}
		>
			<View style={styles.header}>
				<View
					style={[
						styles.tile,
						{ backgroundColor: tinted ? colors.selected : colors.surface2 },
					]}
				>
					<SymbolView
						name={state === "noConnection" ? "powerplug" : "apple.terminal"}
						size={16}
						weight="medium"
						tintColor={tinted ? colors.accentText : colors.text2}
					/>
				</View>
				<View style={styles.headerText}>
					<View style={styles.titleRow}>
						<AppText variant="headline">
							{ready ? copy.readyTitle : copy.title}
						</AppText>
						{ready ? <Chip tone="ok" label={copy.readyChip} /> : null}
					</View>
					{body ? (
						<AppText
							variant="subheadline"
							tone="text2"
							accessibilityLiveRegion="polite"
						>
							{body}
						</AppText>
					) : null}
					{state === "noConnection" ? (
						<Pressable
							accessibilityRole="link"
							hitSlop={10}
							onPress={() => router.push("/instellingen/verbindingen")}
						>
							<AppText
								variant="subheadline"
								tone="accentText"
								style={styles.link}
							>
								{copy.connect}
							</AppText>
						</Pressable>
					) : null}
				</View>
			</View>

			{showFailed ? (
				<View
					accessibilityLiveRegion="polite"
					style={[styles.callout, { borderColor: colors.danger }]}
				>
					<AppText variant="subheadline">
						<AppText variant="subheadline" style={{ color: colors.danger }}>
							{copy.failedTitle}
						</AppText>{" "}
						{copy.failedBody}
					</AppText>
				</View>
			) : null}

			{ready ? (
				<>
					<View style={[styles.preview, { backgroundColor: colors.surface2 }]}>
						<AppText mono variant="footnote" tone="text2" numberOfLines={3}>
							{ready.prompt}
						</AppText>
					</View>
					<View style={styles.row}>
						<View style={styles.grow}>
							<SmallButton
								grow
								label={copy.copyAndOpen}
								onPress={() =>
									void copyPrompt(ready.prompt ?? "").then(() =>
										Linking.openURL(ready.thread?.url ?? ""),
									)
								}
							/>
						</View>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={copied ? copy.copied : copy.copy}
							onPress={() => void copyPrompt(ready.prompt ?? "")}
							style={[styles.iconButton, { borderColor: colors.line2 }]}
						>
							<SymbolView
								name={copied ? "checkmark" : "doc.on.doc"}
								size={16}
								tintColor={colors.text}
							/>
						</Pressable>
					</View>
					{copied ? (
						<AppText
							variant="footnote"
							tone="text2"
							accessibilityLiveRegion="polite"
						>
							{`${copy.copiedToast}. ${copy.copiedToastBody}`}
						</AppText>
					) : null}
				</>
			) : state === "noConnection" ? null : (
				<SmallButton
					label={
						preparing ? copy.preparing : showFailed ? copy.retry : copy.prepare
					}
					busy={preparing}
					disabled={state === "offline"}
					onPress={prepare}
				/>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	card: {
		borderWidth: StyleSheet.hairlineWidth * 2,
		borderRadius: 14,
		padding: 14,
		gap: 12,
	},
	header: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
	tile: {
		width: 30,
		height: 30,
		borderRadius: 8,
		alignItems: "center",
		justifyContent: "center",
	},
	headerText: { flex: 1, gap: 2 },
	titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
	link: { fontWeight: "600" },
	callout: { borderWidth: 1, borderRadius: 10, padding: 10 },
	preview: { borderRadius: 10, padding: 10 },
	row: { flexDirection: "row", gap: 8, alignItems: "center" },
	grow: { flex: 1 },
	iconButton: {
		width: 44,
		height: 44,
		borderRadius: 10,
		borderWidth: 1,
		alignItems: "center",
		justifyContent: "center",
	},
});
