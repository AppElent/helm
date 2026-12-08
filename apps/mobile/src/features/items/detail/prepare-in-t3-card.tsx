import { serverErrorCode } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import type { Item } from "@helm/core/items";
import { type T3Ask, t3CardState } from "@helm/core/thread-start";
import * as Clipboard from "expo-clipboard";
import { useNetworkState } from "expo-network";
import { useRouter } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import {
	ActivityIndicator,
	Linking,
	Pressable,
	StyleSheet,
	View,
} from "react-native";
import { useHelmActions, useThreadStarts } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { useColors } from "../../../ui/theme";
import { CALLBACKS_FOCUS } from "../../settings/connections/connections-screen";
import { markThreadOpened } from "./opened-threads";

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
	const [asking, setAsking] = useState<T3Ask>(null);
	const [error, setError] = useState<string>();
	const [copied, setCopied] = useState(false);
	const [opened, setOpened] = useState(false);
	const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
	useEffect(() => () => timers.current.forEach(clearTimeout), []);

	if (!starts) return null;
	const state = t3CardState({
		item,
		start,
		connected: starts.connected,
		online: network.isConnected !== false,
		asking,
	});
	if (state === "hidden") return null;
	const app = item.app ?? copy.defaultApp;
	const ready =
		state === "ready" && start?.thread && start.prompt ? start : null;
	const preparing = state === "preparing";
	const showFailed = state === "failed";
	const title = ready ? copy.readyTitle : copy.title;

	const prepare = () => {
		if (preparing) return;
		setAsking("sent");
		setError(undefined);
		actions
			.prepareThread(item.id)
			// Busy until the live row shows this attempt: no idle frame between.
			.then((row) => setAsking(row.attempts))
			.catch((caught) => {
				setAsking(null);
				const code = serverErrorCode(caught);
				setError(code ? t.serverErrors[code] : copy.failedTitle);
			});
	};

	const flash = (set: (on: boolean) => void, ms: number) => {
		set(true);
		timers.current.push(setTimeout(() => set(false), ms));
	};

	const copyPrompt = async (prompt: string) => {
		await Clipboard.setStringAsync(prompt);
		flash(setCopied, 2000);
	};

	const copyAndOpen = async (prompt: string, url: string) => {
		await copyPrompt(prompt).catch(() => undefined);
		flash(setOpened, 4000);
		if (start?.thread) markThreadOpened(start.thread.id);
		// Without T3 on this phone the link has no handler; nothing to report.
		await Linking.openURL(url).catch(() => undefined);
	};

	const body = ready
		? fmt(copy.readyBody, { app })
		: preparing
			? fmt(copy.preparingBody, { app })
			: state === "offline"
				? copy.offline
				: state === "noConnection"
					? copy.noConnection
					: showFailed
						? null
						: fmt(copy.idleBody, { app });
	const tinted = ready || preparing;

	return (
		<View
			role="group"
			aria-label={title}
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
						<AppText variant="headline">{title}</AppText>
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
							onPress={() =>
								router.push({
									pathname: "/instellingen/verbindingen",
									params: { focus: CALLBACKS_FOCUS },
								})
							}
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
					style={[
						styles.callout,
						{
							borderColor: colors.danger,
							backgroundColor: `${colors.danger}14`,
						},
					]}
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
							<CardButton
								accent
								symbol="arrow.up.right.square"
								label={copy.copyAndOpen}
								onPress={() =>
									void copyAndOpen(ready.prompt ?? "", ready.thread?.url ?? "")
								}
							/>
						</View>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={copied ? copy.copied : copy.copy}
							onPress={() =>
								void copyPrompt(ready.prompt ?? "").catch(() => undefined)
							}
							style={[styles.iconButton, { borderColor: colors.line2 }]}
						>
							<SymbolView
								name={copied ? "checkmark" : "doc.on.doc"}
								size={16}
								tintColor={colors.text}
							/>
						</Pressable>
					</View>
					{opened ? (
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
				<View style={styles.block}>
					<CardButton
						symbol={showFailed ? "arrow.clockwise" : "apple.terminal"}
						label={
							preparing
								? copy.preparing
								: showFailed
									? copy.retry
									: copy.prepare
						}
						busy={preparing}
						disabled={state === "offline"}
						onPress={prepare}
					/>
					{error ? (
						<AppText
							variant="footnote"
							tone="danger"
							accessibilityLiveRegion="polite"
						>
							{error}
						</AppText>
					) : null}
				</View>
			)}
		</View>
	);
}

/** The card's button: neutral, or accent-outlined for "Kopieer en open thread". */
function CardButton({
	label,
	symbol,
	onPress,
	accent = false,
	busy = false,
	disabled = false,
}: {
	label: string;
	symbol: SymbolViewProps["name"];
	onPress: () => void;
	accent?: boolean;
	busy?: boolean;
	disabled?: boolean;
}) {
	const colors = useColors();
	const tint = accent ? colors.accentText : colors.text;
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityState={{ busy, disabled }}
			disabled={disabled || busy}
			onPress={onPress}
			style={({ pressed }) => [
				styles.button,
				{
					borderColor: accent ? colors.accent : colors.line2,
					backgroundColor: colors.surface,
					opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
				},
			]}
		>
			{busy ? (
				<ActivityIndicator color={colors.text2} />
			) : (
				<SymbolView name={symbol} size={15} tintColor={tint} />
			)}
			<AppText
				variant="subheadline"
				numberOfLines={1}
				style={[styles.buttonLabel, { color: tint }]}
			>
				{label}
			</AppText>
		</Pressable>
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
	block: { gap: 6, alignItems: "flex-start" },
	button: {
		minHeight: 44,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 6,
		paddingHorizontal: 14,
		borderRadius: 10,
		borderWidth: 1,
	},
	buttonLabel: { fontWeight: "600" },
	iconButton: {
		width: 44,
		height: 44,
		borderRadius: 10,
		borderWidth: 1,
		alignItems: "center",
		justifyContent: "center",
	},
});
