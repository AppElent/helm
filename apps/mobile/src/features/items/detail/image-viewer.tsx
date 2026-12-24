import { fmt } from "@helm/core/i18n";
import { type ImagePreview, stepImage } from "@helm/core/rich-text";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import {
	AccessibilityInfo,
	Image,
	Modal,
	type NativeScrollEvent,
	type NativeSyntheticEvent,
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { deviceOpeners } from "../../../ui/device-openers";
import { openLink } from "../../../ui/open-link";

const WHITE = "#ffffff";
const DIM = "rgba(255,255,255,0.7)";

/**
 * The item's images full screen (APP-1836): it opens at the tapped image,
 * a swipe moves to the previous or next one in the order `itemImages`
 * gives, and a pinch zooms the one on screen. The top bar closes the viewer
 * and opens the original; with more than one image it says where you are,
 * and the bottom bar has previous and next for VoiceOver. An image loads
 * the same way as inline, and one that fails shows "Open origineel".
 */
export function ImageViewer({
	images,
	index,
	onClose,
}: {
	images: readonly ImagePreview[];
	/** The image to open at, or null when the viewer is closed. */
	index: number | null;
	onClose: () => void;
}) {
	const open = index !== null && images.length > 0;
	// The item lost all its images while the viewer was open: close it for
	// good, so it does not come back by itself when images return.
	const emptied = index !== null && images.length === 0;
	useEffect(() => {
		if (emptied) onClose();
	}, [emptied, onClose]);
	return (
		<Modal
			visible={open}
			animationType="fade"
			presentationStyle="overFullScreen"
			transparent
			statusBarTranslucent
			onRequestClose={onClose}
		>
			{open ? <Viewer images={images} start={index} onClose={onClose} /> : null}
		</Modal>
	);
}

function Viewer({
	images,
	start,
	onClose,
}: {
	images: readonly ImagePreview[];
	start: number;
	onClose: () => void;
}) {
	const { messages: t } = useI18n();
	const { width, height } = useWindowDimensions();
	const insets = useSafeAreaInsets();
	const pager = useRef<ComponentRef<typeof ScrollView>>(null);
	const count = images.length;
	const [picked, setCurrent] = useState(() => stepImage(start, 0, count));
	const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
	// The item can lose images while the viewer is open; stay on the last one
	// left, so the viewer and its close button never disappear.
	const current = stepImage(picked, 0, count);
	const image = images[current] ?? images[0];

	// Open at the tapped image, and keep it in view when the phone turns or
	// the list of images changes.
	const shown = useRef(current);
	shown.current = current;
	useEffect(() => {
		const page = stepImage(shown.current, 0, count);
		pager.current?.scrollTo({ x: page * width, animated: false });
	}, [width, count]);

	// VoiceOver does not read live regions on iOS: say the new page out loud.
	const label = image?.alt || t.item.preview;
	const position = fmt(t.item.imagePosition, { index: current + 1, count });
	const announced = useRef(current);
	useEffect(() => {
		if (announced.current === current) return;
		announced.current = current;
		AccessibilityInfo.announceForAccessibility(`${label}, ${position}`);
	}, [current, label, position]);

	const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
		const page = Math.round(event.nativeEvent.contentOffset.x / width);
		setCurrent(stepImage(page, 0, count));
	};
	const go = (delta: number) => {
		const next = stepImage(current, delta, count);
		setCurrent(next);
		pager.current?.scrollTo({ x: next * width, animated: true });
	};

	if (!image) return null;
	return (
		<View style={styles.screen} accessibilityViewIsModal testID="image-viewer">
			<ScrollView
				ref={pager}
				horizontal
				pagingEnabled
				showsHorizontalScrollIndicator={false}
				contentOffset={{ x: current * width, y: 0 }}
				onMomentumScrollEnd={settle}
				testID="image-pager"
			>
				{images.map((page) => (
					<ScrollView
						key={page.url}
						style={{ width, height }}
						contentContainerStyle={styles.page}
						maximumZoomScale={4}
						minimumZoomScale={1}
						centerContent
						bouncesZoom
						showsHorizontalScrollIndicator={false}
						showsVerticalScrollIndicator={false}
					>
						{failed.has(page.url) ? (
							<View style={styles.failed}>
								<SymbolView
									name="photo.badge.exclamationmark"
									size={34}
									tintColor={WHITE}
								/>
								<AppText variant="body" style={styles.whiteText}>
									{t.item.imageFailed}
								</AppText>
								<Pressable
									accessibilityRole="link"
									onPress={() => openLink(page.url, deviceOpeners)}
									hitSlop={8}
								>
									<AppText variant="headline" style={styles.whiteText}>
										{t.item.openOriginal}
									</AppText>
								</Pressable>
							</View>
						) : (
							<Image
								source={{ uri: page.url }}
								accessible
								accessibilityRole="image"
								accessibilityLabel={page.alt || t.item.preview}
								resizeMode="contain"
								onError={() => setFailed((prev) => new Set(prev).add(page.url))}
								style={{ width, height }}
							/>
						)}
					</ScrollView>
				))}
			</ScrollView>

			<View
				style={[styles.bar, styles.top, { paddingTop: insets.top + 6 }]}
				pointerEvents="box-none"
			>
				<BarButton
					symbol="xmark"
					label={t.item.closeViewer}
					onPress={onClose}
				/>
				<View style={styles.title}>
					<AppText
						variant="headline"
						numberOfLines={1}
						style={styles.whiteText}
					>
						{label}
					</AppText>
					{count > 1 ? (
						<AppText
							variant="footnote"
							style={{ color: DIM }}
							accessibilityLiveRegion="polite"
						>
							{position}
						</AppText>
					) : null}
				</View>
				<BarButton
					symbol="safari"
					label={t.item.openOriginal}
					onPress={() => openLink(image.url, deviceOpeners)}
				/>
			</View>

			{count > 1 ? (
				<View
					style={[
						styles.bar,
						styles.bottom,
						{ paddingBottom: insets.bottom + 8 },
					]}
					pointerEvents="box-none"
				>
					<BarButton
						symbol="chevron.left"
						label={t.item.previousImage}
						onPress={() => go(-1)}
						disabled={current === 0}
					/>
					<BarButton
						symbol="chevron.right"
						label={t.item.nextImage}
						onPress={() => go(1)}
						disabled={current === count - 1}
					/>
				</View>
			) : null}
		</View>
	);
}

function BarButton({
	symbol,
	label,
	onPress,
	disabled = false,
}: {
	symbol: SymbolViewProps["name"];
	label: string;
	onPress: () => void;
	disabled?: boolean;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityState={{ disabled }}
			disabled={disabled}
			onPress={onPress}
			hitSlop={6}
			style={({ pressed }) => [
				styles.barButton,
				{ opacity: disabled ? 0.3 : pressed ? 0.6 : 1 },
			]}
		>
			<SymbolView name={symbol} size={18} tintColor={WHITE} />
		</Pressable>
	);
}

const styles = StyleSheet.create({
	screen: { flex: 1, backgroundColor: "#000000" },
	page: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
	failed: { alignItems: "center", gap: 12, paddingHorizontal: 32 },
	whiteText: { color: WHITE, textAlign: "center" },
	bar: {
		position: "absolute",
		left: 0,
		right: 0,
		flexDirection: "row",
		alignItems: "center",
		paddingHorizontal: 12,
		gap: 8,
	},
	top: { top: 0, backgroundColor: "rgba(0,0,0,0.45)", paddingBottom: 8 },
	bottom: { bottom: 0, justifyContent: "space-between", paddingTop: 8 },
	title: { flex: 1, alignItems: "center" },
	barButton: {
		width: 44,
		height: 44,
		borderRadius: 22,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: "rgba(0,0,0,0.45)",
	},
});
