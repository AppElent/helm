import { Stack } from "expo-router";
import { stackOptions } from "../../../../src/ui/stack-options";
import { useColors } from "../../../../src/ui/theme";

export default function NowStack() {
	return <Stack screenOptions={stackOptions(useColors())} />;
}
