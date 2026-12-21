import { useLocalSearchParams } from "expo-router";
import { RuleFormScreen } from "../../../../src/features/settings/delegation/rule-form-screen";

export default function RuleFormRoute() {
	const { id } = useLocalSearchParams<{ id?: string }>();
	return <RuleFormScreen key={id} id={id} />;
}
