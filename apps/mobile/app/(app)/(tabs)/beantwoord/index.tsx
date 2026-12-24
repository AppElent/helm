import { Stack, useLocalSearchParams } from "expo-router";
import { AnsweredScreen } from "../../../../src/features/answered/list/answered-screen";
import { useMessages } from "../../../../src/i18n";

export default function Answered() {
	const t = useMessages();
	const { section, filter } = useLocalSearchParams<{
		section?: string;
		filter?: string;
	}>();
	return (
		<>
			<Stack.Screen options={{ title: t.answered.title }} />
			<AnsweredScreen section={section} filter={filter} />
		</>
	);
}
