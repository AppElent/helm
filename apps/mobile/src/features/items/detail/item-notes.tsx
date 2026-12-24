import { serverErrorCode } from "@helm/core/errors";
import {
	type ComponentRef,
	type RefObject,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	AccessibilityInfo,
	Keyboard,
	type ScrollView,
	StyleSheet,
	View,
} from "react-native";
import { useHelmActions } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { SmallButton } from "../../../ui/small-button";

/** Room between the note's send row and the keyboard. */
const KEYBOARD_GAP = 16;

/**
 * Keeps the note field and its "Alleen notitie sturen" row above the iOS
 * keyboard while Eric types (APP-2162), so he can read back his note and send
 * it without closing the keyboard. The scroll view needs
 * `automaticallyAdjustKeyboardInsets` to scroll that far. Spread the returned
 * handlers on the note's TextInput and the ref on the View that holds the
 * field and the send row.
 */
export function useNoteAboveKeyboard(
	scroll: RefObject<ComponentRef<typeof ScrollView> | null>,
) {
	const block = useRef<ComponentRef<typeof View>>(null);
	const focused = useRef(false);
	const reveal = () => {
		if (!focused.current || !block.current) return;
		scroll.current?.scrollResponderScrollNativeHandleToKeyboard(
			block.current,
			KEYBOARD_GAP,
			true,
		);
	};
	useEffect(() => {
		// After the keyboard is up: the scroll view has its bottom inset by then.
		const shown = Keyboard.addListener("keyboardDidShow", reveal);
		return () => shown.remove();
	});
	return {
		block,
		input: {
			onFocus: () => {
				focused.current = true;
				if (Keyboard.isVisible()) reveal();
			},
			onBlur: () => {
				focused.current = false;
			},
			// A longer note grows the field: keep the send row in sight.
			onContentSizeChange: () => {
				if (Keyboard.isVisible()) reveal();
			},
		},
	};
}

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
