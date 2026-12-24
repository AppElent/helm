import { serverErrorCode } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import type { ItemNote } from "@helm/core/view";
import { useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { useHelmActions, useItemNotes } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { SmallButton } from "../../../ui/small-button";
import { radius, useColors } from "../../../ui/theme";

/**
 * "Alleen notitie sturen" (APP-1833, designs/item/notes_final.md): sends the
 * note field's text without an answer. The item stays open. The parent owns
 * the draft and the sending state: it locks the answer buttons while the
 * note is on its way, and clears the field only if it still holds the sent
 * text. When sending fails, the text stays.
 */
export function SendNoteOnly({
	itemId,
	text,
	sending,
	onSendingChange,
	onSent,
}: {
	itemId: string;
	text: string;
	sending: boolean;
	onSendingChange: (sending: boolean) => void;
	onSent: (sentText: string) => void;
}) {
	const actions = useHelmActions();
	const { messages } = useI18n();
	const t = messages.item.notes;
	const [error, setError] = useState<string | null>(null);
	const send = async () => {
		const sent = text;
		onSendingChange(true);
		setError(null);
		try {
			await actions.addNote({ itemId, text: sent });
			onSent(sent);
			AccessibilityInfo.announceForAccessibility(t.sent);
		} catch (caught) {
			const code = serverErrorCode(caught);
			setError(code ? messages.serverErrors[code] : t.failed);
		} finally {
			onSendingChange(false);
		}
	};
	return (
		<View style={styles.send}>
			<SmallButton
				label={sending ? t.sending : t.sendOnly}
				busy={sending}
				disabled={sending || !text.trim()}
				onPress={() => void send()}
			/>
			<AppText variant="footnote" tone="text3" style={styles.hint}>
				{t.sendOnlyHint}
			</AppText>
			{error ? (
				<AppText
					variant="footnote"
					tone="danger"
					accessibilityRole="alert"
					style={styles.full}
				>
					{error}
				</AppText>
			) : null}
		</View>
	);
}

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
	send: {
		flexDirection: "row",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 8,
	},
	hint: { flexShrink: 1, flexGrow: 1, flexBasis: 160 },
	full: { flexBasis: "100%" },
	note: {
		borderRadius: radius.card,
		borderWidth: StyleSheet.hairlineWidth,
		padding: 12,
		gap: 6,
	},
	meta: { flexDirection: "row", alignItems: "center", gap: 8 },
	reply: { borderLeftWidth: 2, paddingLeft: 10 },
});
