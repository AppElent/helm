import { Link, Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable } from "react-native";
import { NowInboxScreen } from "../../../../src/features/now/inbox/now-inbox-screen";
import { useMessages } from "../../../../src/i18n";
import { useColors } from "../../../../src/ui/theme";

export default function Now() {
	const t = useMessages();
	const colors = useColors();
	return (
		<>
			<Stack.Screen
				options={{
					title: t.now.title,
					headerRight: () => (
						<Link href="/instellingen" asChild>
							<Pressable accessibilityLabel={t.nav.settings} hitSlop={10}>
								<SymbolView
									name="gearshape"
									size={22}
									tintColor={colors.accentText}
								/>
							</Pressable>
						</Link>
					),
				}}
			/>
			<NowInboxScreen />
		</>
	);
}
