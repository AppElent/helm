import { Stack } from "expo-router";
import { PrivacyScreen } from "../src/features/privacy/privacy-screen";
import { useMessages } from "../src/i18n";
import { stackOptions } from "../src/ui/stack-options";
import { useColors } from "../src/ui/theme";

/** Signed out, from sign-in: outside `(app)`, so no sign-in is needed. */
export default function PublicPrivacyRoute() {
	const t = useMessages();
	const colors = useColors();
	return (
		<>
			<Stack.Screen
				options={{
					...stackOptions(colors),
					headerShown: true,
					headerLargeTitle: false,
					title: t.privacy.title,
				}}
			/>
			<PrivacyScreen />
		</>
	);
}
