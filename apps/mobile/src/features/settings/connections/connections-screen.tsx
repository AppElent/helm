import {
	type CleanupSwitch,
	CONNECTION_KINDS,
	type Connection,
} from "@helm/core/connections";
import { serverErrorCode } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Switch, View } from "react-native";
import {
	useConnections,
	useHelmActions,
	useSettings,
	useSources,
} from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { SmallButton } from "../../../ui/small-button";
import { useColors } from "../../../ui/theme";
import { openConnectionsOnWeb } from "../components/connections-web";

/**
 * Verbindingen (V1): by kind; adding or reconnecting opens Helm on the web.
 * An issues connection opens its page with its sources (V4).
 */
export function ConnectionsScreen() {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const router = useRouter();
	const overview = useConnections();
	const sources = useSources() ?? [];
	if (!overview)
		return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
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

	const callbackFooter = (rows: Connection[], perItem: number) => {
		const lines: string[] = [];
		if (perItem > 0)
			lines.push(fmt(t.connections.perItemCallbacks, { n: perItem }));
		if (rows.some((connection) => connection.cleanup?.length))
			lines.push(t.connections.cleanupHint);
		return lines.length ? lines.join("\n\n") : undefined;
	};

	const subtitle = (connection: Connection) => {
		const lines: string[] = [];
		if (connection.sharedGrant) lines.push(t.connections.viaGithub);
		if (connection.kind === "code") lines.push(t.connections.codeHint);
		if (connection.status === "revoked" && connection.revokedAt)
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

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			{CONNECTION_KINDS.map((kind) => {
				const rows = overview.connections.filter(
					(connection) => connection.kind === kind,
				);
				return (
					<GroupedSection
						key={kind}
						header={t.connections.kinds[kind]}
						headerRight={t.connections.kindHints[kind]}
						footer={
							kind === "callback"
								? callbackFooter(rows, overview.perItemCallbacks)
								: undefined
						}
					>
						{rows.length === 0 ? (
							<GroupedRow title={t.connections.add} onPress={openWeb} />
						) : null}
						{rows.flatMap((connection) => [
							<GroupedRow
								key={connection.id}
								title={`${connection.provider} · ${connection.account}`}
								subtitle={subtitle(connection) || undefined}
								accessory={status(connection)}
								onPress={
									connection.kind === "issues"
										? () =>
												router.push({
													pathname: "/instellingen/verbindingen/[connectionId]",
													params: { connectionId: connection.id },
												})
										: undefined
								}
							/>,
							...(connection.cleanup ?? []).map((agent) => (
								<CleanupRow
									key={`${connection.id}:${agent.clientId}`}
									connection={connection}
									agent={agent}
								/>
							)),
						])}
					</GroupedSection>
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

			<T3Section />

			<View style={styles.add}>
				<SmallButton label={t.connections.add} grow onPress={openWeb} />
				<AppText variant="footnote" tone="text2">
					{t.connections.addHint}
				</AppText>
			</View>
		</ScrollView>
	);
}

/**
 * A "Mag opruimen" switch under an active callback (APP-2173,
 * designs/connections/cleanup_final.md). The switch moves at once and is
 * disabled while it saves; a failed save moves it back and says so.
 */
function CleanupRow({
	connection,
	agent,
}: {
	connection: Connection;
	agent: CleanupSwitch;
}) {
	const { messages: t } = useI18n();
	const colors = useColors();
	const actions = useHelmActions();
	const [optimistic, setOptimistic] = useState<boolean>();
	const toggle = (on: boolean) => {
		if (optimistic !== undefined) return;
		setOptimistic(on);
		actions
			.setCleanupAgent(connection.id, agent.clientId, on)
			.catch((caught: unknown) => {
				const code = serverErrorCode(caught);
				Alert.alert(code ? t.serverErrors[code] : t.common.error);
			})
			.finally(() => setOptimistic(undefined));
	};
	const label = fmt(t.connections.cleanupLabel, {
		agent: agent.label,
		callback: connection.account,
	});
	return (
		<GroupedRow
			symbol="cpu"
			// Every line: two agents of one name differ only in their client id.
			title={<AppText>{agent.label}</AppText>}
			subtitle={t.connections.cleanupSubtitle}
			accessory={
				<Switch
					accessibilityLabel={label}
					value={optimistic ?? agent.on}
					disabled={optimistic !== undefined}
					trackColor={{ true: colors.accent, false: colors.line2 }}
					onValueChange={toggle}
				/>
			}
		/>
	);
}

/**
 * "Open in T3" (APP-1960): off, its prompt names no runbook, secret store or
 * repository; on, it adds the factory's. The switch moves at once and is
 * disabled while it saves, so two saves never overlap; a failed save moves it
 * back and says so.
 */
function T3Section() {
	const { messages: t } = useI18n();
	const colors = useColors();
	const settings = useSettings();
	const actions = useHelmActions();
	const [optimistic, setOptimistic] = useState<boolean>();
	if (!settings) return null;
	const toggle = (on: boolean) => {
		if (optimistic !== undefined) return;
		setOptimistic(on);
		actions
			.saveSettings({ t3Factory: on })
			.catch(() => Alert.alert(t.common.error))
			.finally(() => setOptimistic(undefined));
	};
	return (
		<GroupedSection
			header={t.connections.t3}
			footer={t.connections.t3FactoryHint}
		>
			<GroupedRow
				title={t.connections.t3FactoryRow}
				accessory={
					<Switch
						accessibilityLabel={t.connections.t3FactoryRow}
						value={optimistic ?? settings.t3Factory}
						disabled={optimistic !== undefined}
						trackColor={{ true: colors.accent, false: colors.line2 }}
						onValueChange={toggle}
					/>
				}
			/>
		</GroupedSection>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 24 },
	add: { gap: 8, paddingHorizontal: 4 },
});
