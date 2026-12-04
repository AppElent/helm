import { fmt } from "@helm/core/i18n";
import { SOURCE_EXAMPLES, type SourceView } from "@helm/core/sources";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
	Alert,
	RefreshControl,
	ScrollView,
	StyleSheet,
	View,
} from "react-native";
import {
	useConnections,
	useHelmActions,
	useSources,
} from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { showActionSheet } from "../../../ui/action-sheet";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { SmallButton } from "../../../ui/small-button";
import { useColors } from "../../../ui/theme";
import { openConnectionsOnWeb } from "../components/connections-web";
import { failureText } from "./source-draft";
import { useSourceFlash } from "./source-flash";
import { sourceTime } from "./source-time";

/** The newest successful fetch over the connection's sources. */
function lastFetched(sources: readonly SourceView[]): number | undefined {
	const times = sources
		.map((source) => source.lastSyncAt)
		.filter((at): at is number => at !== undefined);
	return times.length ? Math.max(...times) : undefined;
}

/**
 * An issues connection (V4): its sources for Nieuw and Triaged, adding one
 * (empty or from an example), and removing the connection.
 */
export function ConnectionSourcesScreen({
	connectionId,
}: {
	connectionId: string;
}) {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const router = useRouter();
	const actions = useHelmActions();
	const flash = useSourceFlash();
	const [removing, setRemoving] = useState(false);
	const [syncing, setSyncing] = useState(false);
	// Pull to fetch every source of this account again.
	const sync = () => {
		setSyncing(true);
		actions
			.syncNow()
			.catch((error: unknown) =>
				Alert.alert(failureText(t, error, t.common.error)),
			)
			.finally(() => setSyncing(false));
	};
	const overview = useConnections();
	const all = useSources();
	if (!overview || !all)
		return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
	const connection = overview.connections.find((c) => c.id === connectionId);
	if (!connection)
		return (
			<View style={[styles.content, { flex: 1, backgroundColor: colors.bg }]}>
				<AppText tone="text2">{t.sources.connection.notFound}</AppText>
			</View>
		);
	const sources = all.filter((source) => source.connectionId === connectionId);
	const { provider, account } = connection;
	const time = (at: number) => sourceTime(at, locale);
	const fetched = lastFetched(sources);

	const openForm = (params: { sourceId?: string; example?: string }) =>
		router.push({
			pathname: "/instellingen/bron",
			params: { connectionId, ...params },
		});

	const addSource = () => {
		const options = [
			t.sources.empty.blank,
			...SOURCE_EXAMPLES.map((example) => t.sources.examples[example.key].name),
			t.sources.form.cancel,
		];
		showActionSheet({
			title: t.sourcesPhone.addSource,
			message: t.sources.addRowHint,
			options,
			cancelIndex: options.length - 1,
			onSelect: (index) => {
				if (index === 0) openForm({});
				const example = SOURCE_EXAMPLES[index - 1];
				if (example) openForm({ example: example.key });
			},
		});
	};

	const removeConnection = () => {
		const confirm = t.sources.connection.remove;
		showActionSheet({
			title: fmt(t.sources.connection.removeTitle, { provider }),
			message: fmt(t.sources.connection.removeBody, { provider }),
			options: [confirm, t.sources.form.cancel],
			destructiveIndex: 0,
			cancelIndex: 1,
			onSelect: async (index) => {
				if (index !== 0) return;
				setRemoving(true);
				try {
					await actions.removeConnection(connectionId);
					router.back();
				} catch (error) {
					setRemoving(false);
					Alert.alert(failureText(t, error, t.common.error));
				}
			},
		});
	};

	const sourceRow = (source: SourceView) => {
		const failed = source.lastError !== undefined;
		const counts = [
			fmt(t.sources.sectionLine, {
				section: t.sections[source.section],
				n: source.openCount,
			}),
			...(source.section === "triaged" && (source.lastUnsureCount ?? 0) > 0
				? [fmt(t.sources.unsureCount, { n: source.lastUnsureCount ?? 0 })]
				: []),
		].join(" · ");
		return (
			<GroupedRow
				key={source.id}
				symbol={
					failed
						? "exclamationmark.triangle"
						: source.section === "new"
							? "tray"
							: "checklist"
				}
				symbolTint={failed ? colors.danger : undefined}
				title={
					<AppText tone={source.enabled ? "text" : "text2"} numberOfLines={1}>
						{source.name}
					</AppText>
				}
				subtitle={
					failed ? (
						<AppText variant="footnote" tone="danger">
							{fmt(t.sources.syncFailedAt, {
								time: time(source.lastSyncAt ?? source.createdAt),
							})}
						</AppText>
					) : (
						counts
					)
				}
				detail={source.enabled ? undefined : t.sources.off}
				onPress={() => openForm({ sourceId: source.id })}
			/>
		);
	};

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
			refreshControl={<RefreshControl refreshing={syncing} onRefresh={sync} />}
		>
			<AppText variant="subheadline" tone="text2" style={styles.inset}>
				{fetched
					? fmt(t.sources.connection.phoneSub, { account, time: time(fetched) })
					: fmt(t.sources.connection.phoneSubNever, { account })}
			</AppText>

			{connection.status === "revoked" ? (
				<Banner
					symbol="exclamationmark.circle"
					tone="danger"
					title={fmt(t.sources.test.revokedTitle, { provider })}
					body={t.sources.test.revokedBody}
				>
					<SmallButton
						filled
						label={t.sources.test.reconnect}
						onPress={openConnectionsOnWeb}
					/>
				</Banner>
			) : null}

			{flash ? (
				<Banner
					symbol="checkmark.circle"
					tone="neutral"
					body={
						flash === "saved" ? t.sources.form.saved : t.sources.form.deleted
					}
				/>
			) : null}

			<GroupedSection
				header={t.sources.title}
				footer={
					sources.length === 0
						? t.sources.empty.footnote
						: t.sources.connection.phoneFooter
				}
			>
				{sources.length === 0
					? [
							<GroupedRow
								key="empty"
								symbol="line.3.horizontal.decrease.circle"
								symbolTint={colors.text3}
								title={
									<AppText variant="headline">{t.sources.empty.title}</AppText>
								}
								subtitle={t.sources.empty.body}
							/>,
							...SOURCE_EXAMPLES.map((example) => (
								<GroupedRow
									key={example.key}
									symbol={example.section === "new" ? "tray" : "checklist"}
									title={t.sources.examples[example.key].name}
									subtitle={`${t.sections[example.section]} · ${t.sources.examples[example.key].body}`}
									onPress={() => openForm({ example: example.key })}
								/>
							)),
							<GroupedRow
								key="blank"
								symbol="plus"
								tone="accentText"
								title={t.sources.empty.blank}
								onPress={() => openForm({})}
								chevron={false}
							/>,
						]
					: [
							...sources.map(sourceRow),
							<GroupedRow
								key="add"
								symbol="plus"
								tone="accentText"
								title={t.sources.addRow}
								onPress={addSource}
								chevron={false}
							/>,
						]}
			</GroupedSection>

			<GroupedSection header={t.sources.connection.group}>
				<GroupedRow
					title={t.sources.connection.account}
					detail={`${provider} · ${account}`}
				/>
				<GroupedRow
					title={t.sources.connection.remove}
					tone="danger"
					onPress={removing ? undefined : removeConnection}
					chevron={false}
				/>
			</GroupedSection>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 24 },
	inset: { paddingHorizontal: 4, marginBottom: -8 },
});
