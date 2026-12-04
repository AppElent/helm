import { Stack, useLocalSearchParams } from "expo-router";
import {
	isPickerField,
	pickerTitle,
} from "../../../../src/features/settings/sources/source-picker-options";
import { SourcePickerScreen } from "../../../../src/features/settings/sources/source-picker-screen";
import { useMessages } from "../../../../src/i18n";

export default function SourcePickerRoute() {
	const t = useMessages();
	const { field } = useLocalSearchParams<{ field: string }>();
	if (!isPickerField(field)) return null;
	return (
		<>
			<Stack.Screen options={{ title: pickerTitle(t, field) }} />
			<SourcePickerScreen field={field} />
		</>
	);
}
