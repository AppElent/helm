import { useLocalSearchParams } from "expo-router";
import { RuleDetailScreen } from "../../../../src/features/settings/delegation/rule-detail-screen";

export default function RuleDetailRoute() {
	const { id } = useLocalSearchParams<{ id: string }>();
	return <RuleDetailScreen id={id} />;
}
