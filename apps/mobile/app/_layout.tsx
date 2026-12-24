// First: Sentry initializes before anything else runs or renders.
import "../src/observability/sentry";

import { ClerkProvider, useAuth } from "@clerk/expo";
import { tokenCache } from "@clerk/expo/token-cache";
import * as Sentry from "@sentry/react-native";
import { Stack, usePathname, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { type ReactNode, useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ConvexProvider } from "../src/convex/convex-provider";
import { publishableKey } from "../src/features/auth/clerk-config";
import { UpdatePrompt } from "../src/features/updates/update-prompt";
import { i18nConfig, LocaleProvider, useI18n } from "../src/i18n";
import {
	configureFeedbackLanguage,
	setFeedbackScreen,
} from "../src/observability/sentry";

/** Reports carry the opaque Clerk user id only, cleared on sign-out. */
function SentryUser() {
	const { userId } = useAuth();
	useEffect(() => {
		Sentry.setUser(userId ? { id: userId } : null);
	}, [userId]);
	return null;
}

/** The feedback form follows the app's language. */
function FeedbackLanguage() {
	const { locale } = useI18n();
	useEffect(() => configureFeedbackLanguage(locale), [locale]);
	return null;
}

/** A shake reports the screen on show (APP-1834). */
function FeedbackScreen() {
	const segments = useSegments();
	const pathname = usePathname();
	useEffect(() => setFeedbackScreen(segments, pathname), [segments, pathname]);
	return null;
}

function Backend({ children }: { children: ReactNode }) {
	return (
		<ClerkProvider publishableKey={publishableKey()} tokenCache={tokenCache}>
			<SentryUser />
			<ConvexProvider>{children}</ConvexProvider>
		</ClerkProvider>
	);
}

function RootLayout() {
	return (
		<GestureHandlerRootView style={{ flex: 1 }}>
			<SafeAreaProvider>
				<LocaleProvider config={i18nConfig}>
					<FeedbackLanguage />
					<FeedbackScreen />
					<UpdatePrompt />
					<Backend>
						<StatusBar style="auto" />
						<Stack screenOptions={{ headerShown: false }} />
					</Backend>
				</LocaleProvider>
			</SafeAreaProvider>
		</GestureHandlerRootView>
	);
}

export default Sentry.wrap(RootLayout);
