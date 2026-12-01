import { useLocalSearchParams } from "expo-router";
import { ItemDetailScreen } from "../../../src/features/items/detail/item-detail-screen";

export default function ItemRoute() {
	const { id } = useLocalSearchParams<{ id: string }>();
	return <ItemDetailScreen id={id} />;
}
