import { fmt } from "@helm/core/i18n";
import {
	type InlineSpan,
	parseRichBlocks,
	type RichBlock,
	stepParts,
} from "@helm/core/rich-text";
import * as Clipboard from "expo-clipboard";
import * as WebBrowser from "expo-web-browser";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { SmallButton } from "../../../ui/small-button";
import { radius, useColors } from "../../../ui/theme";

/**
 * A hands item's details as rows, in the order written (APP-1941): each step
 * reads as one sentence with its values in place, and a value tapped is
 * copied. A long value, or a fenced block, gets a copy row where it is named.
 * Other lines ("Klaar als: …") stay too; images show in the preview gallery.
 */
export function HandsSteps({ details }: { details: string }) {
	const { messages: t } = useI18n();
	const [copied, setCopied] = useState<string | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	const copy = async (key: string, value: string) => {
		await Clipboard.setStringAsync(value);
		setCopied(key);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setCopied(null), 2000);
	};

	const rows: ReactNode[] = [];
	parseRichBlocks(details).forEach((block, b) => {
		if (block.type === "steps") {
			block.items.forEach((text, s) => {
				const key = `${b}:${s}`;
				rows.push(
					<GroupedRow
						key={key}
						title={
							<Step
								number={(block.start ?? 1) + s}
								text={text}
								id={key}
								copied={copied}
								onCopy={copy}
							/>
						}
					/>,
				);
			});
		} else if (block.type !== "image") {
			rows.push(
				<GroupedRow
					// biome-ignore lint/suspicious/noArrayIndexKey: blocks of one static text
					key={b}
					title={
						<Other block={block} id={`${b}`} copied={copied} onCopy={copy} />
					}
				/>,
			);
		}
	});
	if (rows.length === 0) return null;
	return <GroupedSection header={t.item.steps}>{rows}</GroupedSection>;
}

type CopyProps = {
	id: string;
	copied: string | null;
	onCopy: (key: string, value: string) => Promise<void>;
};

function Step({
	number,
	text,
	id,
	copied,
	onCopy,
}: CopyProps & { number: number; text: string }) {
	return (
		<View style={styles.parts}>
			{stepParts(text).map((part, p) => {
				const key = `${id}:${p}`;
				const lead = p === 0 ? `${number}. ` : "";
				if (part.type === "copy") {
					return (
						<View key={key} style={styles.parts}>
							{lead ? <AppText>{lead.trim()}</AppText> : null}
							<CopyBlock
								value={part.text}
								copied={copied === key}
								onCopy={() => void onCopy(key, part.text)}
							/>
						</View>
					);
				}
				return (
					<Sentence
						key={key}
						lead={lead}
						spans={part.spans}
						id={key}
						copied={copied}
						onCopy={onCopy}
					/>
				);
			})}
		</View>
	);
}

/** Text with its values as chips: a tap, or a VoiceOver action, copies one. */
function Sentence({
	lead,
	spans,
	id,
	copied,
	onCopy,
}: CopyProps & { lead: string; spans: InlineSpan[] }) {
	const { messages: t } = useI18n();
	const colors = useColors();
	const values = spans.flatMap((span, i) =>
		span.type === "code" ? [{ key: `${id}:${i}`, value: span.text }] : [],
	);
	return (
		<AppText
			accessibilityActions={values.map(({ key, value }) => ({
				name: key,
				label: fmt(t.item.copyValue, { value }),
			}))}
			onAccessibilityAction={(event) => {
				const hit = values.find(
					({ key }) => key === event.nativeEvent.actionName,
				);
				if (hit) void onCopy(hit.key, hit.value);
			}}
		>
			{lead}
			{spans.map((span, i) => {
				const key = `${id}:${i}`;
				if (span.type === "code") {
					return (
						<AppText
							key={key}
							mono
							tone="accentText"
							suppressHighlighting={false}
							onPress={() => void onCopy(key, span.text)}
							style={{ backgroundColor: colors.surface2 }}
						>
							{copied === key ? `${span.text} ✓` : span.text}
						</AppText>
					);
				}
				if (span.type === "bold") {
					return (
						<AppText key={key} style={styles.bold}>
							{span.text}
						</AppText>
					);
				}
				if (span.type === "link") {
					return (
						<AppText
							key={key}
							tone="accentText"
							style={styles.link}
							onPress={() => void WebBrowser.openBrowserAsync(span.url)}
						>
							{span.label}
						</AppText>
					);
				}
				return span.text;
			})}
		</AppText>
	);
}

/** A non-step block of a hands item: a fenced value to copy, or plain text. */
function Other({
	block,
	id,
	copied,
	onCopy,
}: CopyProps & { block: Exclude<RichBlock, { type: "steps" | "image" }> }) {
	if (block.type === "code") {
		return (
			<CopyBlock
				value={block.text}
				copied={copied === id}
				onCopy={() => void onCopy(id, block.text)}
			/>
		);
	}
	const lines = block.type === "bullets" ? block.items : [block.text];
	return (
		<View style={styles.parts}>
			{lines.map((line, l) => (
				<Sentence
					// biome-ignore lint/suspicious/noArrayIndexKey: lines of one static block
					key={l}
					lead={block.type === "bullets" ? "• " : ""}
					spans={stepParts(line).flatMap((part) =>
						part.type === "line"
							? part.spans
							: [{ type: "code", text: part.text }],
					)}
					id={`${id}:${l}`}
					copied={copied}
					onCopy={onCopy}
				/>
			))}
		</View>
	);
}

/** A long or multi-line value, full width, with its own Copy button. */
function CopyBlock({
	value,
	copied,
	onCopy,
}: {
	value: string;
	copied: boolean;
	onCopy: () => void;
}) {
	const { messages: t } = useI18n();
	const colors = useColors();
	return (
		<View
			testID="copy-block"
			style={[
				styles.block,
				{ backgroundColor: colors.surface2, borderColor: colors.line },
			]}
		>
			<ScrollView horizontal style={styles.flex}>
				<AppText variant="footnote" mono selectable>
					{value}
				</AppText>
			</ScrollView>
			<SmallButton
				label={copied ? t.item.copied : t.item.copy}
				onPress={onCopy}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	parts: { gap: 8 },
	bold: { fontWeight: "600" },
	link: { textDecorationLine: "underline" },
	flex: { flex: 1 },
	block: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		borderRadius: radius.card,
		borderWidth: StyleSheet.hairlineWidth,
		paddingLeft: 12,
		paddingRight: 6,
		paddingVertical: 6,
	},
});
