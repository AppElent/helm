import { useLocalSearchParams } from "expo-router";
import {
	type PreviewRef,
	RefPreviewScreen,
} from "../../src/features/items/detail/ref-preview-screen";

/** The link preview sheet (APP-1944), opened from an item's Links. */
export default function PreviewRoute() {
	const params = useLocalSearchParams<PreviewRef>();
	return <RefPreviewScreen preview={params} />;
}
