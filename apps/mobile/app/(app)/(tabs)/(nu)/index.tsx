import { Link, Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, View } from "react-native";
import { FilterHeaderButton } from "../../../../src/features/now/inbox/filter-button";
import { NowInboxScreen } from "../../../../src/features/now/inbox/now-inbox-screen";
import { useAnnounceRelease } from "../../../../src/features/settings/whats-new/use-announce-release";
import { useMessages } from "../../../../src/i18n";
import { useColors } from "../../../../src/ui/theme";

export default function Now() {
	const t = useMessages();
	const colors = useColors();
	// After an update, the new release opens over Nu once.
	useAnnounceRelease();
	return (
		<>
			<Stack.Screen
				options={{
					title: t.now.title,
					headerRight: () => (
						<View style={{ flexDirection: "row", gap: 18 }}>
							<FilterHeaderButton lane="now" />
							<Link href="/instellingen" asChild>
								<Pressable accessibilityLabel={t.nav.settings} hitSlop={10}>
									<SymbolView
										name="gearshape"
										size={22}
										tintColor={colors.accentText}
									/>
								</Pressable>
							</Link>
						</View>
					),
				}}
			/>
			<NowInboxScreen />
		</>
	);
}
