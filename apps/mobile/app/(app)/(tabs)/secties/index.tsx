import { Stack } from "expo-router";
import { FilterHeaderButton } from "../../../../src/features/now/inbox/filter-button";
import { NowInboxScreen } from "../../../../src/features/now/inbox/now-inbox-screen";
import { useMessages } from "../../../../src/i18n";

export default function Sections() {
	const t = useMessages();
	return (
		<>
			<Stack.Screen
				options={{
					title: t.tabs.sections,
					headerRight: () => <FilterHeaderButton list="actions" />,
				}}
			/>
			<NowInboxScreen lane="actions" />
		</>
	);
}
