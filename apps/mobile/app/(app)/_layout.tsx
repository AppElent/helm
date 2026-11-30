import { Stack } from "expo-router";
import type { ReactNode } from "react";
import { SAMPLE_DATA } from "../../src/data/data-mode";
import { helmDataSource } from "../../src/data/data-source";
import { HelmDataProvider } from "../../src/data/helm-data";
import { AnswerQueueProvider } from "../../src/features/answer/queue/answer-queue";
import { AccessGate } from "../../src/features/auth/access/access-gate";
import { useLiveActivity } from "../../src/features/devices/live-activity/use-live-activity";
import { useDeviceRegistration } from "../../src/features/devices/push/use-device-registration";
import { stackOptions } from "../../src/ui/stack-options";
import { useColors } from "../../src/ui/theme";

function Gate({ children }: { children: ReactNode }) {
	return SAMPLE_DATA ? children : <AccessGate>{children}</AccessGate>;
}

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
		<Gate>
			<HelmDataProvider source={helmDataSource}>
				<AnswerQueueProvider>
					<DeviceEffects />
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
					</Stack>
				</AnswerQueueProvider>
			</HelmDataProvider>
		</Gate>
	);
}
