import { isSectionKey } from "@helm/core/sections";
import { Redirect, Stack, useLocalSearchParams } from "expo-router";
import { FilterHeaderButton } from "../../../../src/features/now/inbox/filter-button";
import { SectionScreen } from "../../../../src/features/sections/section/section-screen";
import { useMessages } from "../../../../src/i18n";

export default function SectionRoute() {
	const t = useMessages();
	const { section } = useLocalSearchParams<{ section: string }>();
	if (!isSectionKey(section)) return <Redirect href="/secties" />;
	return (
		<>
			<Stack.Screen
				options={{
					title: t.sections[section],
					headerRight: () => <FilterHeaderButton list={section} />,
				}}
			/>
			<SectionScreen section={section} />
		</>
	);
}
