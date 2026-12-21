import { HStack, Image, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
	activityBackgroundTint,
	font,
	foregroundStyle,
	lineLimit,
	padding,
	widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import {
	LIVE_ACTIVITY_NAME,
	type LiveActivityProps,
} from "@helm/core/live-activity";
import { createLiveActivity, type LiveActivityEnvironment } from "expo-widgets";

/**
 * The Live Activity (P7, P8): view-only, no answer buttons. Lock screen shows
 * the count, the oldest item and its wait; the Dynamic Island the count and
 * the oldest age. Every tap opens the oldest item.
 *
 * Runs in the widget runtime: no imports or module values inside, so the
 * colours are literals of the Helm tokens and all text arrives in props.
 */
const HelmInboxActivity = (
	props: LiveActivityProps,
	environment: LiveActivityEnvironment,
) => {
	"widget";
	const dark = environment.colorScheme === "dark";
	const accent = environment.isLuminanceReduced
		? "#FFFFFF"
		: dark
			? "#F5B851"
			: "#9A5800";
	const text = dark ? "#ECEEF1" : "#14171C";
	const text2 = dark ? "#A3ACB8" : "#57606C";
	const mark = "steeringwheel";

	return {
		banner: (
			<VStack
				alignment="leading"
				spacing={6}
				modifiers={[
					padding({ all: 14 }),
					activityBackgroundTint(dark ? "#171A1F" : "#FFFFFF"),
					widgetURL(props.url),
				]}
			>
				<HStack spacing={6}>
					<Image systemName={mark} color={accent} size={14} />
					<Text
						modifiers={[
							font({ weight: "semibold", size: 13 }),
							foregroundStyle(text),
						]}
					>
						{props.appName}
					</Text>
					<Spacer />
					<Text
						modifiers={[
							font({ weight: "semibold", size: 13 }),
							foregroundStyle(text),
						]}
					>
						{props.waiting}
					</Text>
				</HStack>
				<Text
					modifiers={[
						font({ weight: "semibold", size: 17 }),
						foregroundStyle(text),
						lineLimit(1),
					]}
				>
					{props.oldestTitle}
				</Text>
				<HStack spacing={4}>
					<Text modifiers={[font({ size: 13 }), foregroundStyle(text2)]}>
						{props.oldestLine}
					</Text>
					<Text
						modifiers={[
							font({ weight: "semibold", size: 13 }),
							foregroundStyle(accent),
						]}
					>
						{props.oldestAge}
					</Text>
				</HStack>
				<HStack spacing={12}>
					{props.sections.map((section) => (
						<HStack key={section.symbol} spacing={3}>
							<Image
								systemName={section.symbol as never}
								color={text2}
								size={12}
							/>
							<Text modifiers={[font({ size: 12 }), foregroundStyle(text2)]}>
								{String(section.count)}
							</Text>
						</HStack>
					))}
					{props.more ? (
						<Text modifiers={[font({ size: 12 }), foregroundStyle(text2)]}>
							{props.more}
						</Text>
					) : null}
				</HStack>
			</VStack>
		),
		// One widgetURL per presentation: leading carries the compact one.
		compactLeading: (
			<HStack spacing={4} modifiers={[widgetURL(props.url)]}>
				<Image systemName={mark} color={accent} size={14} />
				<Text modifiers={[font({ weight: "semibold", size: 14 })]}>
					{String(props.count)}
				</Text>
			</HStack>
		),
		compactTrailing: (
			<Text
				modifiers={[
					font({ weight: "semibold", size: 14 }),
					foregroundStyle(accent),
				]}
			>
				{props.oldestAge}
			</Text>
		),
		minimal: (
			<HStack spacing={2} modifiers={[widgetURL(props.url)]}>
				<Image systemName={mark} color={accent} size={12} />
				<Text modifiers={[font({ weight: "bold", size: 12 })]}>
					{String(props.count)}
				</Text>
			</HStack>
		),
		expandedLeading: (
			<VStack
				alignment="leading"
				spacing={2}
				modifiers={[padding({ leading: 8, top: 6 })]}
			>
				<Text modifiers={[font({ weight: "semibold", size: 15 })]}>
					{props.waitingOnYou}
				</Text>
			</VStack>
		),
		expandedTrailing: (
			<Text
				modifiers={[
					font({ weight: "semibold", size: 15 }),
					foregroundStyle(accent),
					padding({ trailing: 8, top: 6 }),
				]}
			>
				{props.oldestLabel}
			</Text>
		),
		expandedBottom: (
			<VStack
				alignment="leading"
				spacing={6}
				modifiers={[
					padding({ horizontal: 8, bottom: 8 }),
					widgetURL(props.url),
				]}
			>
				<Text
					modifiers={[font({ weight: "semibold", size: 16 }), lineLimit(1)]}
				>
					{props.oldestTitle}
				</Text>
				<Text
					modifiers={[
						font({ size: 13 }),
						foregroundStyle("#A3ACB8"),
						lineLimit(1),
					]}
				>
					{props.expandedLine}
				</Text>
				<HStack>
					<Spacer />
					<Text
						modifiers={[
							font({ weight: "semibold", size: 14 }),
							foregroundStyle(accent),
						]}
					>
						{props.openLabel}
					</Text>
				</HStack>
			</VStack>
		),
	};
};

export const helmInboxActivity = createLiveActivity<LiveActivityProps>(
	LIVE_ACTIVITY_NAME,
	HelmInboxActivity,
);
