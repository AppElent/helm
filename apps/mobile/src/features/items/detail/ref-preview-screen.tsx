import { fmt } from "@helm/core/i18n";
import {
	previewKey,
	previewTarget,
	type RefPreview,
} from "@helm/core/ref-preview";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useHelmActions, usePreviewCache } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip, type ChipTone } from "../../../ui/chip";
import { deviceOpeners } from "../../../ui/device-openers";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { openLink } from "../../../ui/open-link";
import { PrimaryButton } from "../../../ui/primary-button";
import { useColors } from "../../../ui/theme";

export type PreviewRef = {
	kind: string;
	url: string;
	/** "APP-1944" or "AppElent/helm#94", shown while the preview loads. */
	externalId: string;
	/** The issue state the item already knows. */
	state?: string;
};

const CHECK_TONE: Record<
	NonNullable<Extract<RefPreview, { kind: "pr" }>["checks"]>,
	ChipTone
> = {
	passing: "ok",
	failing: "danger",
	running: "neutral",
};

/**
 * The link preview sheet (APP-1944, designs/item/link-preview_round1.html):
 * what a Linear issue or GitHub PR is, with one button to its app. It reads
 * through the session cache; when Helm cannot read the link it closes and
 * opens the link in the app instead.
 */
export function RefPreviewScreen({ preview: ref }: { preview: PreviewRef }) {
	const { messages } = useI18n();
	const t = messages.refPreview;
	const colors = useColors();
	const router = useRouter();
	const actions = useHelmActions();
	const cache = usePreviewCache();
	const key = previewKey(ref);
	const [preview, setPreview] = useState<RefPreview | null | undefined>(() =>
		cache.peek(key),
	);
	const [copied, setCopied] = useState(false);
	const target = previewTarget(ref);
	const provider = target?.provider === "github" ? "GitHub" : "Linear";
	const readable = Boolean(target);

	useEffect(() => {
		// The route takes any params (a deep link too): only a Linear issue
		// or GitHub PR link is read or opened from here.
		if (!readable) {
			router.back();
			return;
		}
		let live = true;
		const fallback = () => {
			if (!live) return;
			router.back();
			openLink(ref.url, deviceOpeners);
		};
		cache
			.read(key, () => actions.refPreview({ kind: ref.kind, url: ref.url }))
			.then((value) => {
				if (!live) return;
				if (value) setPreview(value);
				else fallback();
			}, fallback);
		return () => {
			live = false;
		};
	}, [actions, cache, key, ref.kind, ref.url, router, readable]);

	const open = () => {
		router.back();
		// The link as the item has it, so a PR's /files or a comment anchor
		// survives; the preview's canonical URL would drop it.
		openLink(ref.url, deviceOpeners);
	};
	const copy = async () => {
		await Clipboard.setStringAsync(ref.url);
		setCopied(true);
	};

	const loading = <AppText tone="text3">…</AppText>;
	const fields: { label: string; value: ReactNode }[] =
		preview?.kind === "pr"
			? [
					{
						label: t.status,
						value: (
							<Chip
								label={t.prStates[preview.state]}
								tone={preview.state === "open" ? "ok" : "neutral"}
							/>
						),
					},
					...(preview.checks
						? [
								{
									label: t.checks,
									value: (
										<Chip
											label={t.checkStates[preview.checks]}
											tone={CHECK_TONE[preview.checks]}
										/>
									),
								},
							]
						: []),
					...(preview.review
						? [{ label: t.review, value: t.reviewStates[preview.review] }]
						: []),
					{
						label: t.commit,
						value: (
							<AppText variant="subheadline" style={styles.mono}>
								{preview.headSha.slice(0, 7)}
							</AppText>
						),
					},
				]
			: target?.provider === "github"
				? [{ label: t.status, value: loading }]
				: [
						{
							label: t.status,
							value:
								preview?.state || ref.state ? (
									<Chip
										label={preview?.state ?? ref.state ?? ""}
										tone={
											preview?.stateType === "started" ? "accent" : "neutral"
										}
									/>
								) : (
									loading
								),
						},
						{
							label: t.assignee,
							value: preview ? (preview.assignee ?? t.unassigned) : loading,
						},
						...(preview?.project || !preview
							? [{ label: t.project, value: preview?.project ?? loading }]
							: []),
						{
							label: t.priority,
							value: preview
								? (t.priorities[preview.priority] ?? t.priorities[0])
								: loading,
						},
					];

	const heading =
		preview?.kind === "pr"
			? `${preview.repo} #${preview.number} · GitHub`
			: preview?.kind === "issue"
				? `${preview.key} · Linear`
				: `${ref.externalId} · ${provider}`;

	return (
		<ScrollView
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
			contentInsetAdjustmentBehavior="automatic"
		>
			<View style={styles.head}>
				<AppText variant="footnote" tone="text2" style={styles.mono}>
					{heading}
				</AppText>
				<AppText variant="question" accessibilityRole="header">
					{preview?.title ?? "…"}
				</AppText>
			</View>
			<GroupedSection>
				{fields.map((field) => (
					<GroupedRow
						key={field.label}
						title={field.label}
						accessory={
							typeof field.value === "string" ? (
								<AppText tone="text">{field.value}</AppText>
							) : (
								field.value
							)
						}
					/>
				))}
			</GroupedSection>
			<View style={styles.actions}>
				<PrimaryButton label={fmt(t.openIn, { provider })} onPress={open} />
				<PrimaryButton
					variant="secondary"
					label={copied ? t.copied : t.copyLink}
					onPress={() => void copy()}
				/>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { paddingVertical: 16, gap: 16 },
	head: { paddingHorizontal: 20, gap: 4 },
	actions: { paddingHorizontal: 16, gap: 8 },
	mono: { fontFamily: "Menlo" },
});
