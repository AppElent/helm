import { CONNECTION_KINDS, type Connection } from "@helm/core/connections";
import { fmt } from "@helm/core/i18n";
import * as Clipboard from "expo-clipboard";
import { useNetworkState } from "expo-network";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
	ActivityIndicator,
	Pressable,
	ScrollView,
	type ScrollViewInstance,
	StyleSheet,
	Switch,
	View,
} from "react-native";
import {
	type T3StartChange,
	useConnections,
	useHelmActions,
	useSources,
} from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { Chip } from "../../../ui/chip";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { SmallButton } from "../../../ui/small-button";
import { useColors } from "../../../ui/theme";
import { openConnectionsOnWeb } from "../components/connections-web";
import { type T3StartNotice, T3StartToast } from "./t3-start-toast";

/** The route param card state 7 passes to outline Callbacks (V8). */
export const CALLBACKS_FOCUS = "callbacks";
/** How long the Callbacks group stays outlined after that link. */
const HIGHLIGHT_MS = 2000;

/**
 * Verbindingen (V1): by kind; adding or reconnecting opens Helm on the web.
 * An issues connection opens its page with its sources (V4). Each callback
 * has a "T3-start" switch row under it (APP-1209, V8).
 */
export function ConnectionsScreen() {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const router = useRouter();
	const overview = useConnections();
	const sources = useSources() ?? [];
	const actions = useHelmActions();
	const online = useNetworkState().isConnected !== false;
	const { focus } = useLocalSearchParams<{ focus?: string }>();
	const scroll = useRef<ScrollViewInstance>(null);
	const [highlight, setHighlight] = useState(focus === CALLBACKS_FOCUS);
	const [saving, setSaving] = useState<Record<string, boolean>>({});
	const [notice, setNotice] = useState<T3StartNotice | null>(null);
	const loaded = overview !== undefined;
	useEffect(() => {
		// The 2 seconds count from when the group shows, not while it loads.
		if (!highlight || !loaded) return;
		const timer = setTimeout(() => setHighlight(false), HIGHLIGHT_MS);
		return () => clearTimeout(timer);
	}, [highlight, loaded]);
	if (!overview)
		return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
	const t3 = t.prefs.connections.t3Start;
	const callbacks = overview.connections.filter((c) => c.kind === "callback");
	const hasT3Start = callbacks.some((c) => c.t3Start && c.status !== "revoked");
	const nameOf = (connection: Pick<Connection, "provider" | "account">) =>
		`${connection.provider} · ${connection.account}`;
	const failed = () =>
		setNotice({
			id: Date.now(),
			title: t3.failed,
			body: t3.failedBody,
			danger: true,
		});
	// `mark`: the T3 start as the undone save left it. The server ignores the
	// undo once that has changed, here or in another app.
	const undo = (id: string, mark: string) => ({
		label: t3.undo,
		run: () => void actions.setThreadStart(id, true, mark).catch(failed),
	});
	// The toast names, and undo restores, the callback the server says it
	// replaced in this save: other switches stay usable while one saves, so
	// the list rendered before the save can be out of date (APP-1209).
	const saveT3Start = async (connection: Connection, on: boolean) => {
		setSaving((s) => ({ ...s, [connection.id]: true }));
		let change: T3StartChange;
		try {
			change = await actions.setThreadStart(connection.id, on);
		} catch {
			failed();
			return;
		} finally {
			setSaving((s) => ({ ...s, [connection.id]: false }));
		}
		// Every saved change supersedes the previous notice, also one that
		// replaced nothing: its undo would override this newer choice.
		const { replaced, mark } = change;
		if (!replaced) {
			setNotice(null);
			return;
		}
		setNotice(
			on
				? {
						id: Date.now(),
						title: fmt(t3.moved, { name: nameOf(connection) }),
						body: fmt(t3.movedBody, { previous: nameOf(replaced) }),
						undo: undo(replaced.id, mark),
					}
				: {
						id: Date.now(),
						title: t3.off,
						body: t3.offBody,
						undo: undo(replaced.id, mark),
					},
		);
	};
	const date = (at: number) =>
		new Date(at).toLocaleString(locale, {
			day: "numeric",
			month: "short",
			hour: "2-digit",
			minute: "2-digit",
		});
	const openWeb = openConnectionsOnWeb;

	const status = (connection: Connection) =>
		connection.status === "revoked" ? (
			<SmallButton label={t.connections.connect} onPress={openWeb} />
		) : connection.status === "error" ? (
			<Chip label={t.connections.status.error} tone="danger" />
		) : (
			<Chip
				label={
					connection.kind === "callback"
						? t.connections.status.active
						: t.connections.status.connected
				}
				tone="ok"
			/>
		);

	const subtitle = (connection: Connection) => {
		const lines: string[] = [];
		if (connection.sharedGrant) lines.push(t.connections.viaGithub);
		if (connection.kind === "code") lines.push(t.connections.codeHint);
		if (
			connection.status === "revoked" &&
			connection.revokedAt &&
			!(connection.kind === "callback" && connection.t3Start)
		)
			lines.push(
				fmt(t.connections.revoked, { date: date(connection.revokedAt) }),
			);
		if (connection.syncFailed) lines.push(t.connections.syncFailed);
		if (connection.secretLast4)
			lines.push(fmt(t.connections.secret, { last4: connection.secretLast4 }));
		if (connection.lastDeliveryAt)
			lines.push(
				fmt(t.connections.lastDelivery, {
					time: date(connection.lastDeliveryAt),
				}),
			);
		if (connection.kind === "issues")
			for (const source of sources)
				if (source.connectionId === connection.id && source.enabled)
					lines.push(
						fmt(t.connections.fetches, {
							section: t.sections[source.section],
							filter: source.name,
						}),
					);
		// Error connections still describe their pull as text.
		for (const source of connection.sources ?? [])
			lines.push(
				fmt(t.connections.fetches, {
					section: t.sections[source.section],
					filter: source.filter,
				}),
			);
		return lines.join("\n");
	};

	/** The callback's own row: a revoked T3 start says so in red (V8e). */
	const callbackSubtitle = (connection: Connection) => {
		const text = subtitle(connection);
		if (
			connection.status !== "revoked" ||
			!connection.t3Start ||
			!connection.revokedAt
		)
			return text || undefined;
		return (
			<View>
				<AppText variant="footnote" tone="danger">
					{fmt(t3.wasRevoked, { date: date(connection.revokedAt) })}
				</AppText>
				{text ? (
					<AppText variant="footnote" tone="text2">
						{text}
					</AppText>
				) : null}
			</View>
		);
	};

	/** The indented "T3-start" row, one switch as a whole, under an active callback (V8, V8b, V8f). */
	const t3Row = (connection: Connection) => {
		const on = !!connection.t3Start;
		const busy = !!saving[connection.id];
		return (
			<Pressable
				key={`${connection.id}:t3`}
				accessibilityRole="switch"
				accessibilityLabel={t3.label}
				accessibilityHint={fmt(t3.a11yHint, { name: nameOf(connection) })}
				accessibilityState={{ checked: on, disabled: busy || !online }}
				disabled={busy || !online}
				onPress={() => void saveT3Start(connection, !on)}
				style={[styles.t3Row, !online && styles.offline]}
			>
				<View style={styles.flex}>
					<AppText>{t3.label}</AppText>
					{on ? (
						<AppText variant="footnote" tone="accentText">
							{t3.line}
						</AppText>
					) : null}
				</View>
				{busy ? <ActivityIndicator /> : null}
				<Switch
					value={on}
					disabled={busy || !online}
					trackColor={{ true: colors.ok, false: colors.line2 }}
					onValueChange={(next) => void saveT3Start(connection, next)}
				/>
			</Pressable>
		);
	};

	const callbackFooter = [
		callbacks.length > 0 && !hasT3Start ? t3.none : null,
		overview.perItemCallbacks > 0
			? fmt(t.connections.perItemCallbacks, { n: overview.perItemCallbacks })
			: null,
	]
		.filter(Boolean)
		.join("\n\n");

	return (
		<View style={{ flex: 1, backgroundColor: colors.bg }}>
			<ScrollView
				ref={scroll}
				contentInsetAdjustmentBehavior="automatic"
				style={{ backgroundColor: colors.bg }}
				contentContainerStyle={styles.content}
			>
				{online ? null : (
					<Banner symbol="wifi.slash" tone="neutral" body={t.inbox.offline} />
				)}
				{CONNECTION_KINDS.map((kind) => {
					const rows = overview.connections.filter(
						(connection) => connection.kind === kind,
					);
					const isCallbacks = kind === "callback";
					const section = (
						<GroupedSection
							key={kind}
							header={t.connections.kinds[kind]}
							headerRight={t.connections.kindHints[kind]}
							footer={isCallbacks ? callbackFooter || undefined : undefined}
						>
							{rows.length === 0 && isCallbacks ? (
								<GroupedRow
									symbol="apple.terminal"
									title={t3.emptyTitle}
									subtitle={t3.emptyBody}
									accessory={
										<SmallButton label={t3.emptyActionIos} onPress={openWeb} />
									}
								/>
							) : rows.length === 0 ? (
								<GroupedRow title={t.connections.add} onPress={openWeb} />
							) : null}
							{rows.flatMap((connection) => [
								<GroupedRow
									key={connection.id}
									symbol={isCallbacks ? "apple.terminal" : undefined}
									title={`${connection.provider} · ${connection.account}`}
									subtitle={
										isCallbacks
											? callbackSubtitle(connection)
											: subtitle(connection) || undefined
									}
									accessory={status(connection)}
									onPress={
										connection.kind === "issues"
											? () =>
													router.push({
														pathname:
															"/instellingen/verbindingen/[connectionId]",
														params: { connectionId: connection.id },
													})
											: undefined
									}
								/>,
								...(isCallbacks && connection.status !== "revoked"
									? [t3Row(connection)]
									: []),
							])}
						</GroupedSection>
					);
					return isCallbacks ? (
						<View
							key={kind}
							onLayout={(event) => {
								if (focus === CALLBACKS_FOCUS)
									scroll.current?.scrollTo({
										y: event.nativeEvent.layout.y,
										animated: true,
									});
							}}
							style={[
								styles.focus,
								highlight && {
									borderColor: colors.accent,
									backgroundColor: colors.accentSoft,
								},
							]}
						>
							{section}
						</View>
					) : (
						section
					);
				})}

				<GroupedSection header={t.connections.agents}>
					{overview.agents.map((agent) => (
						<GroupedRow
							key={agent.id}
							symbol="cpu"
							title={agent.name}
							subtitle={fmt(t.connections.agentStats, {
								n: agent.itemCount,
								time: date(agent.lastAt),
							})}
						/>
					))}
					<GroupedRow
						title={t.connections.linkAgent}
						subtitle={
							<AppText variant="footnote" mono tone="text2" selectable>
								{overview.mcpUrl}
							</AppText>
						}
						accessory={
							<SmallButton
								label={t.item.copy}
								onPress={() => void Clipboard.setStringAsync(overview.mcpUrl)}
							/>
						}
					/>
				</GroupedSection>

				<View style={styles.add}>
					<SmallButton label={t.connections.add} grow onPress={openWeb} />
					<AppText variant="footnote" tone="text2">
						{t.connections.addHint}
					</AppText>
				</View>
			</ScrollView>
			{notice ? (
				<T3StartToast notice={notice} onDone={() => setNotice(null)} />
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 24 },
	add: { gap: 8, paddingHorizontal: 4 },
	flex: { flex: 1, gap: 2 },
	t3Row: {
		minHeight: 44,
		paddingLeft: 48,
		paddingRight: 16,
		paddingVertical: 10,
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
	},
	offline: { opacity: 0.45 },
	focus: {
		borderRadius: 14,
		borderWidth: 2,
		borderColor: "transparent",
		margin: -4,
		padding: 2,
	},
});
