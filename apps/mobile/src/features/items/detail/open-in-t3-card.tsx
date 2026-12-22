import type { Item } from "@helm/core/items";
import {
	type T3Setup,
	t3ChoicePrompt,
	t3ChoiceThreadUrl,
	t3NewThreadUrl,
	t3Prompt,
} from "@helm/core/t3-link";
import * as Clipboard from "expo-clipboard";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import {
	AccessibilityInfo,
	Linking,
	Pressable,
	StyleSheet,
	View,
} from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { useColors } from "../../../ui/theme";

/**
 * "Samen afmaken in T3" (designs/item/open-in-t3_final.md): opens T3 Code with
 * a new thread and the standard prompt filled in. Nothing reaches an agent
 * until the user sends it. `factory` is the account's "Factory workflow"
 * setting (APP-1960). On an open choice it is "Bespreek in T3" (APP-1942): a
 * thread to talk the choice through, while the answer stays here.
 */
export function OpenInT3Card({
	item,
	factory,
}: {
	item: Item;
	factory: boolean;
}) {
	const { messages: t, locale } = useI18n();
	const copy = t.t3;
	const colors = useColors();
	const [copied, setCopied] = useState(false);
	const [error, setError] = useState<"failed" | "copyFailed">();
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);

	const link = t3LinkOf(item, { locale, factory });
	if (!link) return null;
	const title = link.choice ? copy.discussTitle : copy.title;

	const fail = (key: "failed" | "copyFailed") => {
		setError(key);
		// VoiceOver ignores `accessibilityLiveRegion` (Android only).
		AccessibilityInfo.announceForAccessibility(copy[key]);
	};

	const open = async () => {
		setError(undefined);
		// Rejects when no app on this phone handles the link.
		await Linking.openURL(link.url).catch(() => fail("failed"));
	};

	const copyPrompt = async () => {
		try {
			await Clipboard.setStringAsync(link.prompt);
		} catch {
			fail("copyFailed");
			return;
		}
		setError(undefined);
		setCopied(true);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setCopied(false), 2000);
	};

	return (
		<View
			role="group"
			aria-label={title}
			testID="open-in-t3"
			style={[
				styles.card,
				{ backgroundColor: colors.surface, borderColor: colors.line2 },
			]}
		>
			<View style={styles.header}>
				<View style={[styles.tile, { backgroundColor: colors.surface2 }]}>
					<SymbolView
						name="apple.terminal"
						size={16}
						weight="medium"
						tintColor={colors.text2}
					/>
				</View>
				<View style={styles.headerText}>
					<AppText variant="headline">{title}</AppText>
					<AppText variant="subheadline" tone="text2">
						{link.choice ? copy.discussBody : copy.body}
					</AppText>
				</View>
			</View>
			<View style={styles.row}>
				<View style={styles.grow}>
					<Pressable
						accessibilityRole="link"
						accessibilityLabel={copy.open}
						onPress={() => void open()}
						style={({ pressed }) => [
							styles.button,
							{
								borderColor: colors.line2,
								backgroundColor: colors.surface,
								opacity: pressed ? 0.7 : 1,
							},
						]}
					>
						<SymbolView
							name="arrow.up.right.square"
							size={15}
							tintColor={colors.text}
						/>
						<AppText
							variant="subheadline"
							numberOfLines={1}
							style={[styles.buttonLabel, { color: colors.text }]}
						>
							{copy.open}
						</AppText>
					</Pressable>
				</View>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={copied ? copy.copied : copy.copy}
					onPress={() => void copyPrompt()}
					style={[styles.iconButton, { borderColor: colors.line2 }]}
				>
					<SymbolView
						name={copied ? "checkmark" : "doc.on.doc"}
						size={16}
						tintColor={colors.text}
					/>
				</Pressable>
			</View>
			{error ? (
				<AppText variant="footnote" tone="danger">
					{copy[error]}
				</AppText>
			) : null}
		</View>
	);
}

/** The prompt and link for an open manual item or choice, else nothing. */
function t3LinkOf(
	item: Item,
	setup: T3Setup,
): { choice: boolean; prompt: string; url: string } | undefined {
	if (item.status !== "open") return undefined;
	if (item.kind === "hands") {
		return {
			choice: false,
			prompt: t3Prompt(item, setup),
			url: t3NewThreadUrl(item, setup),
		};
	}
	if (item.kind !== "choice") return undefined;
	return {
		choice: true,
		prompt: t3ChoicePrompt(item),
		url: t3ChoiceThreadUrl(item, setup),
	};
}

const styles = StyleSheet.create({
	card: {
		borderWidth: StyleSheet.hairlineWidth * 2,
		borderRadius: 14,
		padding: 14,
		gap: 12,
	},
	header: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
	tile: {
		width: 30,
		height: 30,
		borderRadius: 8,
		alignItems: "center",
		justifyContent: "center",
	},
	headerText: { flex: 1, gap: 2 },
	row: { flexDirection: "row", gap: 8, alignItems: "center" },
	grow: { flex: 1 },
	button: {
		minHeight: 44,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 6,
		paddingHorizontal: 14,
		borderRadius: 10,
		borderWidth: 1,
	},
	buttonLabel: { fontWeight: "600" },
	iconButton: {
		width: 44,
		height: 44,
		borderRadius: 10,
		borderWidth: 1,
		alignItems: "center",
		justifyContent: "center",
	},
});
