import { Stack } from "expo-router";
import type { ReactNode } from "react";
import { convexHelmData } from "../../src/data/convex-helm-data";
import { DEMO_SCENARIO } from "../../src/data/demo-mode";
import { createFakeHelmData } from "../../src/data/fake-helm-data";
import { HelmDataProvider } from "../../src/data/helm-data";
import { AnswerQueueProvider } from "../../src/features/answer/queue/answer-queue";
import { AccessGate } from "../../src/features/auth/access/access-gate";
import { useLiveActivity } from "../../src/features/devices/live-activity/use-live-activity";
import { useDeviceRegistration } from "../../src/features/devices/push/use-device-registration";
import { SetupSecretSheet } from "../../src/features/items/detail/setup-secret-sheet";
import { stackOptions } from "../../src/ui/stack-options";
import { useColors } from "../../src/ui/theme";

/** Device registration and the Live Activity run once the data is available. */
function DeviceEffects() {
	useDeviceRegistration();
	useLiveActivity();
	return null;
}

/** A cold start into `item/[id]` (Live Activity, notification) keeps the tabs underneath. */
export const unstable_settings = { initialRouteName: "(tabs)" };

/**
 * Dev builds with `EXPO_PUBLIC_HELM_DEMO` show the typed fake without signing
 * in, and register no device (APP-1897). Every other build is gated.
 */
const demo = DEMO_SCENARIO ? createFakeHelmData(DEMO_SCENARIO) : undefined;

function Gate({ children }: { children: ReactNode }) {
	return demo ? children : <AccessGate>{children}</AccessGate>;
}

export default function AppLayout() {
	const colors = useColors();
	return (
		<Gate>
			<HelmDataProvider source={demo ?? convexHelmData}>
				<AnswerQueueProvider>
					{demo ? null : <DeviceEffects />}
					<SetupSecretSheet />
					<Stack screenOptions={stackOptions(colors)}>
						<Stack.Screen name="(tabs)" options={{ headerShown: false }} />
						<Stack.Screen
							name="item/[id]"
							options={{
								headerLargeTitle: false,
								title: "",
								headerBackButtonDisplayMode: "minimal",
							}}
						/>
						<Stack.Screen
							name="voorbeeld"
							options={{
								presentation: "formSheet",
								headerShown: false,
								sheetAllowedDetents: [0.6, 1],
								sheetGrabberVisible: true,
								contentStyle: { backgroundColor: colors.bg },
							}}
						/>
						<Stack.Screen
							name="terugdraaien/[id]"
							options={{
								presentation: "formSheet",
								headerShown: false,
								sheetAllowedDetents: [0.75, 1],
								sheetGrabberVisible: true,
								contentStyle: { backgroundColor: colors.bg },
							}}
						/>
						<Stack.Screen
							name="instellingen"
							options={{ headerShown: false, presentation: "modal" }}
						/>
						<Stack.Screen
							name="nieuw-in-helm"
							options={{ presentation: "modal", headerLargeTitle: false }}
						/>
					</Stack>
				</AnswerQueueProvider>
			</HelmDataProvider>
		</Gate>
	);
}
