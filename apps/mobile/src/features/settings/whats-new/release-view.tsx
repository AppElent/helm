import { fmt } from "@helm/core/i18n";
import {
	type WhatsNewItem,
	type WhatsNewRelease,
	type WhatsNewScreenshot,
	whatsNewDate,
} from "@helm/core/whats-new";
import { Image, StyleSheet, View } from "react-native";
import { type Locale, type Messages, useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { radius, useColors } from "../../../ui/theme";

/** "21 december 2026" / "21 December 2026". */
export function releaseDate(date: string, locale: Locale): string {
	return whatsNewDate(date).toLocaleDateString(
		locale === "nl" ? "nl-NL" : "en-GB",
		{ day: "numeric", month: "long", year: "numeric" },
	);
}

/** "Versie 1.1.0", or "Op het web" for a web-only release. */
export function releaseName(release: WhatsNewRelease, t: Messages): string {
	return release.version
		? fmt(t.whatsNew.version, { version: release.version })
		: t.whatsNew.webRelease;
}

/** A release's updates, newest first, each under its date. */
export function ReleaseView({ release }: { release: WhatsNewRelease }) {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	return (
		<View>
			{release.updates.map((update, i) => (
				<View
					// biome-ignore lint/suspicious/noArrayIndexKey: feed entries are positional and never reorder; text may repeat
					key={i}
					style={[
						styles.update,
						i > 0 && [styles.divided, { borderTopColor: colors.line }],
					]}
				>
					<AppText variant="footnote" tone="text2" accessibilityRole="header">
						{releaseDate(update.date, locale)}
					</AppText>
					{update.new.map((item, j) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: feed entries are positional and never reorder; text may repeat
						<NewItem key={j} item={item} locale={locale} />
					))}
					{update.fixed.length > 0 ? (
						<View style={styles.item}>
							<AppText variant="headline">{t.whatsNew.fixed}</AppText>
							{update.fixed.map((line, k) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: feed entries are positional and never reorder; text may repeat
								<View key={k} style={styles.bullet}>
									<AppText
										variant="subheadline"
										tone="text2"
										importantForAccessibility="no"
										accessibilityElementsHidden
									>
										•
									</AppText>
									<AppText
										variant="subheadline"
										tone="text2"
										style={styles.flex}
									>
										{line[locale]}
									</AppText>
								</View>
							))}
						</View>
					) : null}
				</View>
			))}
		</View>
	);
}

function NewItem({ item, locale }: { item: WhatsNewItem; locale: Locale }) {
	return (
		<View style={styles.item}>
			<AppText variant="headline">{item.title[locale]}</AppText>
			<AppText variant="subheadline" tone="text2">
				{item.body[locale]}
			</AppText>
			{item.screenshots.length > 0 ? (
				<View style={styles.shots}>
					{item.screenshots.map((shot) => (
						<Screenshot key={shot.url} shot={shot} locale={locale} />
					))}
				</View>
			) : null}
		</View>
	);
}

/** Laid out at the feed's aspect ratio before the image loads. */
function Screenshot({
	shot,
	locale,
}: {
	shot: WhatsNewScreenshot;
	locale: Locale;
}) {
	const colors = useColors();
	return (
		<Image
			source={{ uri: shot.url }}
			accessible
			accessibilityRole="image"
			accessibilityLabel={shot.alt[locale]}
			resizeMode="contain"
			style={[
				styles.shot,
				{
					aspectRatio: shot.width / shot.height,
					backgroundColor: colors.surface2,
				},
			]}
		/>
	);
}

const styles = StyleSheet.create({
	update: { gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
	divided: { borderTopWidth: StyleSheet.hairlineWidth },
	item: { gap: 4 },
	shots: {
		flexDirection: "row",
		alignItems: "flex-start",
		gap: 8,
		marginTop: 8,
	},
	shot: { flex: 1, borderRadius: radius.card },
	bullet: { flexDirection: "row", gap: 8 },
	flex: { flex: 1 },
});
