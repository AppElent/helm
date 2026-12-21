import { Stack } from "expo-router";
import { stackOptions } from "../../../../src/ui/stack-options";
import { useColors } from "../../../../src/ui/theme";

export default function AnsweredStack() {
	return <Stack screenOptions={stackOptions(useColors())} />;
}
