import { ClerkProvider } from "@clerk/expo";
import { tokenCache } from "@clerk/expo/token-cache";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ConvexProvider } from "../src/convex/convex-provider";
import { publishableKey } from "../src/features/auth/clerk-config";
import { i18nConfig, LocaleProvider } from "../src/i18n";

export default function RootLayout() {
	return (
		<SafeAreaProvider>
			<LocaleProvider config={i18nConfig}>
				<ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
					<ConvexProvider>
						<StatusBar style="auto" />
						<Stack screenOptions={{ headerShown: false }} />
					</ConvexProvider>
				</ClerkProvider>
			</LocaleProvider>
		</SafeAreaProvider>
	);
}
