import { Stack } from "expo-router";
import { useMessages } from "../../../src/i18n";
import { useShakeToReportBlocker } from "../../../src/observability/shake-to-report";
import { stackOptions } from "../../../src/ui/stack-options";
import { useColors } from "../../../src/ui/theme";

/** A link straight to a connection (the W9i banner) keeps Instellingen underneath. */
export const unstable_settings = { initialRouteName: "index" };

export default function SettingsStack() {
	const t = useMessages();
	// Instellingen is a modal; the feedback form cannot present over it.
	useShakeToReportBlocker();
	return (
		<Stack screenOptions={stackOptions(useColors())}>
			<Stack.Screen name="index" options={{ title: t.settings.title }} />
			<Stack.Screen
				name="meldingen"
				options={{ title: t.notifications.title }}
			/>
			<Stack.Screen
				name="verbindingen/index"
				options={{ title: t.connections.title }}
			/>
			<Stack.Screen name="verbindingen/[connectionId]" />
			<Stack.Screen
				name="bron"
				options={{ headerShown: false, presentation: "modal" }}
			/>
			<Stack.Screen name="routes/index" options={{ title: t.routes.title }} />
			<Stack.Screen
				name="routes/[section]"
				options={{ title: t.routes.title, headerLargeTitle: false }}
			/>
			<Stack.Screen
				name="namens-jou/index"
				options={{ title: t.delegationMobile.title }}
			/>
			<Stack.Screen
				name="namens-jou/[id]"
				options={{ title: t.delegationMobile.title, headerLargeTitle: false }}
			/>
			<Stack.Screen
				name="namens-jou/regel"
				options={{
					presentation: "modal",
					headerLargeTitle: false,
					title: t.delegationMobile.newTitle,
				}}
			/>
			<Stack.Screen
				name="secties"
				options={{ title: t.sectionSettings.title }}
			/>
			<Stack.Screen
				name="account"
				options={{ title: t.settings.account.title }}
			/>
			<Stack.Screen name="privacy" options={{ title: t.privacy.title }} />
			<Stack.Screen
				name="wat-is-er-nieuw"
				options={{ title: t.whatsNew.title }}
			/>
		</Stack>
	);
}
