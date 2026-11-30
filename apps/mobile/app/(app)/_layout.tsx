import { Stack } from "expo-router";
import { AccessGate } from "../../src/features/auth/access/access-gate";
import { useMessages } from "../../src/i18n";
import { useColors } from "../../src/ui/theme";

export default function AppLayout() {
	const t = useMessages();
	const colors = useColors();
	return (
		<AccessGate>
			<Stack
				screenOptions={{
					headerLargeTitle: true,
					headerShadowVisible: false,
					headerLargeTitleShadowVisible: false,
					headerTintColor: colors.accentText,
					headerTitleStyle: { color: colors.text },
					headerLargeTitleStyle: { color: colors.text },
				}}
			>
				<Stack.Screen name="index" options={{ title: t.now.title }} />
				<Stack.Screen
					name="instellingen"
					options={{ title: t.settings.title, headerBackTitle: t.now.title }}
				/>
			</Stack>
		</AccessGate>
	);
}
