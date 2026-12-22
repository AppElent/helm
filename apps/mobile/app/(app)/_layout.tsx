import { Stack } from "expo-router";
import { convexHelmData } from "../../src/data/convex-helm-data";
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

export default function AppLayout() {
	const colors = useColors();
	return (
		<AccessGate>
			<HelmDataProvider source={convexHelmData}>
				<AnswerQueueProvider>
					<DeviceEffects />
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
		</AccessGate>
	);
}
