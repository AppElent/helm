import { useLocalSearchParams } from "expo-router";
import { ReverseSheetScreen } from "../../../src/features/behalf/answer/reverse-sheet-screen";

/** The reverse sheet (APP-1623), opened from an answer on the user's behalf. */
export default function ReverseRoute() {
	const { id, itemId } = useLocalSearchParams<{
		id: string;
		itemId?: string;
	}>();
	return <ReverseSheetScreen answerId={id} itemId={itemId} />;
}
