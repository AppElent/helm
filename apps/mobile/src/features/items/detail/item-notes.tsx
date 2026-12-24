import { serverErrorCode } from "@helm/core/errors";
import { useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { useHelmActions } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { SmallButton } from "../../../ui/small-button";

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
	onFailed,
}: {
	itemId: string;
	text: string;
	sending: boolean;
	onSendingChange: (sending: boolean) => void;
	onSent: (sentText: string) => void;
	/** The send failed: the parent keeps the text, also after the screen closed. */
	onFailed: (sentText: string) => void;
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
			onFailed(sent);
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

const styles = StyleSheet.create({
	send: {
		flexDirection: "row",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 8,
	},
	hint: { flexShrink: 1, flexGrow: 1, flexBasis: 160 },
	full: { flexBasis: "100%" },
});
