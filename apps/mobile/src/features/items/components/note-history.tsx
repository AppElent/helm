import { fmt } from "@helm/core/i18n";
import type { ItemNote } from "@helm/core/view";
import { StyleSheet, View } from "react-native";
import { useItemNotes } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { radius, useColors } from "../../../ui/theme";

function stateChip(
	note: ItemNote,
	t: { handled: string; read: string; waiting: string },
) {
	if (note.ack) return <Chip label={t.handled} tone="ok" />;
	if (note.fetchedAt) return <Chip label={t.read} />;
	return <Chip label={t.waiting} tone="accent" />;
}

/**
 * The item's notes without an answer, oldest first, with what the agent did
 * with each: its history for notes. Hidden while there are none.
 */
export function NoteHistory({ itemId }: { itemId: string }) {
	const notes = useItemNotes(itemId);
	const { messages, locale } = useI18n();
	const colors = useColors();
	const t = messages.item.notes;
	if (!notes?.length) return null;
	return (
		<View style={styles.block} accessibilityLabel={t.title}>
			<AppText variant="footnote" tone="text2" style={styles.inset}>
				{t.title.toUpperCase()}
			</AppText>
			{notes.map((note) => (
				<View
					key={note.id}
					style={[
						styles.note,
						{ backgroundColor: colors.surface, borderColor: colors.line },
					]}
				>
					<AppText variant="body">{note.text}</AppText>
					<View style={styles.meta}>
						{stateChip(note, t)}
						<AppText variant="footnote" tone="text3">
							{new Date(note.at).toLocaleString(locale, {
								day: "numeric",
								month: "short",
								hour: "2-digit",
								minute: "2-digit",
							})}
						</AppText>
					</View>
					{note.ack?.result ? (
						<View style={[styles.reply, { borderColor: colors.line }]}>
							<AppText variant="subheadline" tone="text2">
								{fmt(t.reply, { result: note.ack.result })}
							</AppText>
						</View>
					) : null}
				</View>
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	block: { gap: 8 },
	inset: { paddingHorizontal: 4 },
	note: {
		borderRadius: radius.card,
		borderWidth: StyleSheet.hairlineWidth,
		padding: 12,
		gap: 6,
	},
	meta: { flexDirection: "row", alignItems: "center", gap: 8 },
	reply: { borderLeftWidth: 2, paddingLeft: 10 },
});
