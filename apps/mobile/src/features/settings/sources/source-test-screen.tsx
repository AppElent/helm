import { fmt } from "@helm/core/i18n";
import type { SourceTestRow } from "@helm/core/sources";
import { type ReactNode, useEffect } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { Chip } from "../../../ui/chip";
import { GroupedSection } from "../../../ui/grouped-list";
import { SmallButton } from "../../../ui/small-button";
import { useColors } from "../../../ui/theme";
import {
	priorityName,
	riskName,
	unsureChip,
} from "../../items/row/triage-meta";
import { openConnectionsOnWeb } from "../components/connections-web";
import { moreCount, testGroups, testOutcome } from "./source-draft";
import { sourceTime } from "./source-time";
import { useSourceEditor } from "./use-source-editor";

/** A matching issue as Triaged or Nieuw would show it. */
function TestRow({ row }: { row: SourceTestRow }) {
	const { messages: t } = useI18n();
	const chip = unsureChip(t, row.uncertainty);
	const meta = [
		row.app,
		priorityName(t, row.priority),
		riskName(t, row.tier),
		row.state,
		row.type,
	].filter(Boolean);
	return (
		<View style={styles.row}>
			<AppText variant="subheadline" numberOfLines={1}>
				{row.title}
			</AppText>
			<View style={styles.meta}>
				{chip ? <Chip label={chip} tone="accent" /> : null}
				{meta.length ? (
					<AppText variant="footnote" tone="text2" numberOfLines={1}>
						{meta.join(" · ")}
					</AppText>
				) : null}
				<AppText variant="footnote" tone="text3" mono>
					{row.key}
				</AppText>
			</View>
		</View>
	);
}

function SkeletonRow() {
	const colors = useColors();
	return (
		<View style={styles.row}>
			<View style={[styles.bar, { backgroundColor: colors.surface2 }]} />
			<View
				style={[styles.bar, styles.short, { backgroundColor: colors.surface2 }]}
			/>
		</View>
	);
}

/**
 * Test (V6), a sheet over the form: runs the unsaved rule against the
 * provider when it opens and on "Test opnieuw", and stores nothing.
 */
export function SourceTestScreen() {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const editor = useSourceEditor();
	const { test, runTest, draft, connection } = editor;
	const provider = connection?.provider ?? "";

	useEffect(() => {
		runTest();
	}, [runTest]);

	if (!draft)
		return <View style={[styles.flex, { backgroundColor: colors.bg }]} />;
	const section = t.sections[draft.section];

	const header = (title: string, sub?: string) => (
		<View style={styles.header}>
			<AppText variant="title">{title}</AppText>
			{sub ? (
				<AppText variant="footnote" tone="text2">
					{sub}
				</AppText>
			) : null}
		</View>
	);

	let body: ReactNode = null;
	if (test.status === "loading" || test.status === "idle") {
		body = (
			<>
				{header(
					t.sources.test.loading,
					fmt(t.sources.test.asking, { provider }),
				)}
				<GroupedSection>
					<SkeletonRow />
					<SkeletonRow />
					<SkeletonRow />
				</GroupedSection>
			</>
		);
	} else if (test.status === "failed") {
		const revoked = test.failure === "revoked";
		const words =
			test.failure === "revoked"
				? [t.sources.test.revokedTitle, t.sources.test.revokedBody]
				: test.failure === "invalid"
					? [t.sources.test.invalidTitle, t.sources.test.invalidBody]
					: [t.sources.test.failedTitle, t.sources.test.failedBody];
		body = (
			<Banner
				symbol="exclamationmark.circle"
				tone="danger"
				title={fmt(words[0] ?? "", { provider })}
				body={words[1]}
			>
				<SmallButton
					filled={revoked}
					label={revoked ? t.sources.test.reconnect : t.sources.test.retry}
					onPress={revoked ? openConnectionsOnWeb : runTest}
				/>
			</Banner>
		);
	} else {
		const { result, at } = test;
		const outcome = testOutcome(result);
		const more = moreCount(result);
		const tested =
			draft.section === "triaged"
				? fmt(t.sources.test.testedAt, {
						time: sourceTime(at, locale),
						k: result.unsure,
					})
				: fmt(t.sources.test.testedAtPlain, { time: sourceTime(at, locale) });
		body =
			outcome === "none" ? (
				<>
					{header(t.sources.test.none, tested)}
					<AppText variant="subheadline" tone="text2" style={styles.inset}>
						{t.sources.test.noneBody}
					</AppText>
				</>
			) : (
				<>
					{header(
						outcome === "broad"
							? fmt(t.sources.test.capped, { n: result.total })
							: result.total === 1
								? t.sources.test.matchOne
								: fmt(t.sources.test.match, { n: result.total }),
						tested,
					)}
					{outcome === "broad" ? (
						<Banner
							symbol="exclamationmark.triangle"
							title={fmt(t.sources.test.broadTitle, { n: result.total })}
							body={t.sources.test.broadBody}
						/>
					) : null}
					{testGroups(result, draft.section).map((group) => (
						<GroupedSection
							key={group.key}
							header={t.sources.test[`${group.key}Group`]}
						>
							{group.rows.map((row) => (
								<TestRow key={row.key} row={row} />
							))}
						</GroupedSection>
					))}
					<AppText variant="footnote" tone="text2" style={styles.inset}>
						{[
							more > 0 ? fmt(t.sourcesPhone.more, { n: more }) : null,
							t.sourcesPhone.savesNothing,
						]
							.filter(Boolean)
							.join(" ")}
					</AppText>
					<AppText variant="footnote" tone="text3" style={styles.inset}>
						{fmt(t.sources.test.under, { section })}
					</AppText>
				</>
			);
	}

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			{body}
			<SmallButton
				grow
				label={t.sources.test.again}
				disabled={test.status === "loading"}
				onPress={runTest}
			/>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	content: { padding: 16, paddingBottom: 60, gap: 16 },
	header: { gap: 4, paddingHorizontal: 4 },
	inset: { paddingHorizontal: 4 },
	row: { paddingHorizontal: 16, paddingVertical: 10, gap: 6 },
	meta: {
		flexDirection: "row",
		alignItems: "center",
		flexWrap: "wrap",
		gap: 8,
	},
	bar: { height: 14, borderRadius: 4, width: "80%" },
	short: { width: "45%" },
});
