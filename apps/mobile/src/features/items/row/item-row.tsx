import { fmt } from "@helm/core/i18n";
import { optionEnabled, rowAction, waitLabel } from "@helm/core/phone-inbox";
import type { Item } from "@helm/core/items";
import { showsEstimate } from "@helm/core/sections";
import * as Clipboard from "expo-clipboard";
import { Link, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import * as WebBrowser from "expo-web-browser";
import { useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import ReanimatedSwipeable, {
	type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { SectionTile } from "../../../ui/section-tile";
import { SmallButton } from "../../../ui/small-button";
import { useColors } from "../../../ui/theme";
import { useAnswerQueue } from "../../answer/queue/answer-queue";
import { setLater } from "./later-store";

/**
 * One item in Nu or a section (Row anatomy): tile, title, question, meta,
 * trailing action. Leading swipe reveals the recommendation without sending;
 * trailing swipe reveals Later and Open; long press lists every option.
 */
export function ItemRow({
	item,
	now,
	stacked = false,
}: {
	item: Item;
	now: number;
	stacked?: boolean;
}) {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();
	const queue = useAnswerQueue();
	const swipe = useRef<SwipeableMethods>(null);
	const pending = queue.pendingFor(item.id);
	const action = rowAction(item);
	const wait = waitLabel(item.createdAt, now);
	const issue = item.refs.find(
		(ref) => ref.kind === "issue" || ref.kind === "error",
	);
	const href = { pathname: "/item/[id]", params: { id: item.id } } as const;

	const answer = (index: number) => {
		swipe.current?.close();
		void queue.submit(item, index);
	};

	const leading =
		action.type === "oneTap"
			? () => (
					<View
						accessibilityElementsHidden
						style={[styles.swipeAction, { backgroundColor: colors.accent }]}
					>
						<Pressable
							accessibilityRole="button"
							onPress={() => answer(action.primary)}
							style={styles.swipeButton}
						>
							<AppText variant="headline" style={{ color: colors.onAccent }}>
								{item.options[action.primary]?.label}
							</AppText>
						</Pressable>
					</View>
				)
			: undefined;

	const trailing = () => (
		<View accessibilityElementsHidden style={styles.trailingActions}>
			<Pressable
				accessibilityRole="button"
				onPress={() => {
					swipe.current?.close();
					setLater(item.id);
				}}
				style={[styles.swipeButton, { backgroundColor: colors.text3 }]}
			>
				<AppText variant="headline" style={{ color: colors.bg }}>
					{t.inbox.later}
				</AppText>
			</Pressable>
			<Pressable
				accessibilityRole="button"
				onPress={() => {
					swipe.current?.close();
					router.push(href);
				}}
				style={[styles.swipeButton, { backgroundColor: colors.text2 }]}
			>
				<AppText variant="headline" style={{ color: colors.bg }}>
					{t.inbox.open}
				</AppText>
			</Pressable>
		</View>
	);

	return (
		<ReanimatedSwipeable
			ref={swipe}
			friction={1.6}
			leftThreshold={60}
			rightThreshold={60}
			overshootLeft={false}
			overshootRight={false}
			renderLeftActions={leading}
			renderRightActions={trailing}
		>
			<View
				style={[
					styles.row,
					stacked && styles.stacked,
					{ backgroundColor: colors.surface },
				]}
			>
				<Link href={href} asChild>
					<Link.Trigger>
						<Pressable
							style={StyleSheet.flatten([
								styles.press,
								pending && styles.dimmed,
							])}
						>
							<SectionTile section={item.section} accent={item.blocksWork} />
							<View style={styles.body}>
								<AppText variant="headline" numberOfLines={1}>
									{item.title}
								</AppText>
								{item.question || item.summary ? (
									<AppText variant="subheadline" tone="text2" numberOfLines={1}>
										{item.question ?? item.summary}
									</AppText>
								) : null}
								<View style={styles.meta}>
									{item.blocksWork ? (
										<Chip label={t.inbox.blocksWork} tone="accent" />
									) : null}
									{item.app ? (
										<View style={styles.app}>
											<View
												style={[styles.dot, { backgroundColor: colors.accent }]}
											/>
											<AppText
												variant="footnote"
												tone="text2"
												numberOfLines={1}
											>
												{item.app}
											</AppText>
										</View>
									) : null}
									<AppText variant="footnote" tone="text3" mono>
										{item.displayId}
									</AppText>
									<AppText
										variant="footnote"
										tone={wait.overdue ? "danger" : "text3"}
									>
										{fmt(
											wait.unit === "h" ? t.inbox.waitHours : t.inbox.waitDays,
											{ n: wait.value },
										)}
									</AppText>
									{item.estimateMinutes && showsEstimate(item.section) ? (
										<AppText variant="footnote" tone="text3">
											{fmt(t.inbox.estimate, { n: item.estimateMinutes })}
										</AppText>
									) : null}
								</View>
							</View>
							{action.type === "oneTap" ? null : (
								<SymbolView
									name="chevron.right"
									size={13}
									tintColor={colors.text3}
								/>
							)}
						</Pressable>
					</Link.Trigger>
					<Link.Menu>
						{item.options.map((option, index) => (
							<Link.MenuAction
								key={option.label}
								title={option.label}
								subtitle={option.consequence}
								icon={index === item.recommended ? "star" : undefined}
								disabled={Boolean(pending) || !optionEnabled(item, index)}
								onPress={() => answer(index)}
							/>
						))}
						{issue ? (
							<Link.MenuAction
								title={t.inbox.openIssue}
								icon="arrow.up.right.square"
								onPress={() => void WebBrowser.openBrowserAsync(issue.url)}
							/>
						) : null}
						<Link.MenuAction
							title={t.inbox.later}
							icon="clock"
							onPress={() => setLater(item.id)}
						/>
						<Link.MenuAction
							title={t.inbox.copyId}
							icon="doc.on.doc"
							onPress={() => void Clipboard.setStringAsync(item.displayId)}
						/>
					</Link.Menu>
				</Link>
				{action.type === "oneTap" ? (
					<View style={[styles.actions, pending && styles.dimmed]}>
						{action.secondary !== undefined ? (
							<SmallButton
								label={item.options[action.secondary]?.label ?? ""}
								disabled={Boolean(pending)}
								onPress={() => answer(action.secondary ?? 0)}
							/>
						) : null}
						<SmallButton
							filled
							label={item.options[action.primary]?.label ?? ""}
							busy={pending?.phase === "sending"}
							disabled={Boolean(pending)}
							onPress={() => answer(action.primary)}
						/>
					</View>
				) : null}
			</View>
		</ReanimatedSwipeable>
	);
}

const styles = StyleSheet.create({
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		paddingHorizontal: 16,
		paddingVertical: 12,
		borderRadius: 0,
	},
	stacked: { paddingLeft: 32 },
	dimmed: { opacity: 0.5 },
	press: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
	body: { flex: 1, gap: 2 },
	meta: {
		flexDirection: "row",
		alignItems: "center",
		flexWrap: "wrap",
		columnGap: 8,
		rowGap: 4,
		marginTop: 2,
	},
	app: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: 120 },
	dot: { width: 6, height: 6, borderRadius: 3 },
	actions: { flexDirection: "row", gap: 6 },
	swipeAction: { justifyContent: "center" },
	swipeButton: {
		flex: 1,
		minWidth: 88,
		alignItems: "center",
		justifyContent: "center",
		paddingHorizontal: 16,
	},
	trailingActions: { flexDirection: "row" },
});
