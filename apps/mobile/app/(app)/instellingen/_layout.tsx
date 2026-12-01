import { Stack } from "expo-router";
import { useMessages } from "../../../src/i18n";
import { stackOptions } from "../../../src/ui/stack-options";
import { useColors } from "../../../src/ui/theme";

export default function SettingsStack() {
	const t = useMessages();
	return (
		<Stack screenOptions={stackOptions(useColors())}>
			<Stack.Screen name="index" options={{ title: t.settings.title }} />
			<Stack.Screen
				name="meldingen"
				options={{ title: t.notifications.title }}
			/>
			<Stack.Screen
				name="verbindingen"
				options={{ title: t.connections.title }}
			/>
			<Stack.Screen name="routes/index" options={{ title: t.routes.title }} />
			<Stack.Screen
				name="routes/[section]"
				options={{ title: t.routes.title, headerLargeTitle: false }}
			/>
			<Stack.Screen
				name="secties"
				options={{ title: t.sectionSettings.title }}
			/>
			<Stack.Screen
				name="account"
				options={{ title: t.settings.account.title }}
			/>
		</Stack>
	);
}
