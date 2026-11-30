import { Stack, useLocalSearchParams } from "expo-router";
import { AnswerDetailScreen } from "../../../../src/features/answered/detail/answer-detail-screen";

export default function AnswerRoute() {
	const { id } = useLocalSearchParams<{ id: string }>();
	return (
		<>
			<Stack.Screen options={{ title: "", headerLargeTitle: false }} />
			<AnswerDetailScreen id={id} />
		</>
	);
}
