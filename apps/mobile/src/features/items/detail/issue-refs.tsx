import { issueRefKey, issueRefs } from "@helm/core/issue-refs";
import type { Item, ItemRef } from "@helm/core/items";
import {
	canPreview,
	previewKey,
	type RefPreview,
} from "@helm/core/ref-preview";
import { refLink } from "@helm/core/ref-url";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
	useConnections,
	useHelmActions,
	usePreviewCache,
} from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";

type Previews = Record<string, RefPreview | null | undefined>;

/**
 * The previews of the open item's issues, through the session cache
 * (APP-1944), so Linear is read for this item only and not for every row.
 * `undefined` while one loads, `null` when Helm cannot read it.
 */
function useIssuePreviews(
	targets: readonly { kind: string; url: string }[],
): Previews {
	const actions = useHelmActions();
	const cache = usePreviewCache();
	const keys = targets.map((ref) => `${ref.kind}\n${ref.url}`).join("\n\n");
	const [previews, setPreviews] = useState<Previews>(() =>
		Object.fromEntries(
			targets.map((ref) => [previewKey(ref), cache.peek(previewKey(ref))]),
		),
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `keys` names the targets
	useEffect(() => {
		let live = true;
		for (const ref of targets) {
			const key = previewKey(ref);
			cache
				.read(key, () => actions.refPreview({ kind: ref.kind, url: ref.url }))
				.then(
					(value) => value,
					() => null,
				)
				.then((value) => {
					if (live) setPreviews((all) => ({ ...all, [key]: value }));
				});
		}
		return () => {
			live = false;
		};
	}, [actions, cache, keys]);
	return previews;
}

/**
 * The Issues section under the question (APP-1993): every linked issue with
 * key, title and status. A row opens the link preview sheet. Each row keeps
 * its height while the title loads, so the answer buttons never move; when
 * Helm cannot read an issue, its key and link stay.
 */
export function IssueRefs({
	item,
	onOpen,
}: {
	item: Item;
	onOpen: (ref: ItemRef) => void;
}) {
	const { messages: t } = useI18n();
	const connections = useConnections();
	const rows = issueRefs(item.refs).map((ref) => ({
		ref,
		target: { kind: ref.kind, url: ref.url },
		preview:
			refLink(ref)?.opens === "web" &&
			canPreview(ref, connections?.connections ?? []),
	}));
	const previews = useIssuePreviews(
		rows.filter((row) => row.preview).map((row) => row.target),
	);
	if (rows.length === 0) return null;
	return (
		<GroupedSection header={t.issueRefs.heading}>
			{rows.map(({ ref, target, preview }) => {
				const read = preview ? previews[previewKey(target)] : null;
				const loaded = read?.kind === "issue" ? read : undefined;
				const state = loaded?.state ?? ref.state;
				const subtitle = loaded
					? loaded.title
					: read === undefined
						? "…"
						: preview
							? `${ref.provider} · ${t.issueRefs.unread}`
							: ref.provider;
				return (
					<GroupedRow
						key={issueRefKey(ref)}
						accessibilityLabel={[ref.externalId, state, subtitle]
							.filter((part) => part && part !== "…")
							.join(", ")}
						title={
							<View style={styles.title}>
								<AppText mono numberOfLines={1} style={styles.key}>
									{ref.externalId}
								</AppText>
								{state ? (
									<Chip
										label={state}
										tone={
											loaded?.stateType === "started" ? "accent" : "neutral"
										}
									/>
								) : null}
							</View>
						}
						subtitle={
							<AppText
								variant="footnote"
								tone={loaded ? "text" : "text3"}
								numberOfLines={1}
							>
								{subtitle}
							</AppText>
						}
						onPress={refLink(ref) ? () => onOpen(ref) : undefined}
					/>
				);
			})}
		</GroupedSection>
	);
}

const styles = StyleSheet.create({
	title: { flexDirection: "row", alignItems: "center", gap: 8 },
	key: { flexShrink: 1 },
});
