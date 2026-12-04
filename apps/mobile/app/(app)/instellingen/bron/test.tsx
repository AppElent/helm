import { Stack, useRouter } from "expo-router";
import { useMemo } from "react";
import { SourceTestScreen } from "../../../../src/features/settings/sources/source-test-screen";
import { useMessages } from "../../../../src/i18n";
import { HeaderButton } from "../../../../src/ui/header-button";

export default function SourceTestRoute() {
	const t = useMessages();
	const router = useRouter();
	const options = useMemo(
		() => ({
			headerRight: () => (
				<HeaderButton
					primary
					label={t.sourcesPhone.done}
					onPress={() => router.back()}
				/>
			),
		}),
		[t, router],
	);
	return (
		<>
			<Stack.Screen options={options} />
			<SourceTestScreen />
		</>
	);
}
