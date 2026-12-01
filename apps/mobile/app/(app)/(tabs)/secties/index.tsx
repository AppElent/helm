import { Stack } from "expo-router";
import { SectionsScreen } from "../../../../src/features/sections/list/sections-screen";
import { useMessages } from "../../../../src/i18n";

export default function Sections() {
	const t = useMessages();
	return (
		<>
			<Stack.Screen options={{ title: t.tabs.sections }} />
			<SectionsScreen />
		</>
	);
}
