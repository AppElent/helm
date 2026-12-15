import { Stack } from "expo-router";
import { NowInboxScreen } from "../../../../src/features/now/inbox/now-inbox-screen";
import { useMessages } from "../../../../src/i18n";

export default function Sections() {
	const t = useMessages();
	return (
		<>
			<Stack.Screen options={{ title: t.tabs.sections }} />
			<NowInboxScreen lane="actions" />
		</>
	);
}
