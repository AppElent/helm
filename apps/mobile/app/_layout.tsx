import { ClerkProvider } from "@clerk/expo";
import { tokenCache } from "@clerk/expo/token-cache";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ConvexProvider } from "../src/convex/convex-provider";
import { SAMPLE_DATA } from "../src/data/data-mode";
import { publishableKey } from "../src/features/auth/clerk-config";
import { i18nConfig, LocaleProvider } from "../src/i18n";

/** Sample-data mode (a dev build without backend config) skips Clerk and Convex. */
function Backend({ children }: { children: ReactNode }) {
	if (SAMPLE_DATA) return children;
	return (
		<ClerkProvider publishableKey={publishableKey()} tokenCache={tokenCache}>
			<ConvexProvider>{children}</ConvexProvider>
		</ClerkProvider>
	);
}

export default function RootLayout() {
	return (
		<GestureHandlerRootView style={{ flex: 1 }}>
			<SafeAreaProvider>
				<LocaleProvider config={i18nConfig}>
					<Backend>
						<StatusBar style="auto" />
						<Stack screenOptions={{ headerShown: false }} />
					</Backend>
				</LocaleProvider>
			</SafeAreaProvider>
		</GestureHandlerRootView>
	);
}
