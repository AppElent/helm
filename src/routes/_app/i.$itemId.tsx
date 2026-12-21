import { inboxLane } from "@helm/core/inbox";
import { createFileRoute } from "@tanstack/react-router";
import { InboxList } from "../../features/inbox/InboxList";
import { isListSource, type ListSource } from "../../features/inbox/rows";
import { ItemDetail } from "../../features/item/ItemDetail";
import { ListDetail } from "../../features/shell/ListDetail";
import { useHelm } from "../../lib/helm";

export const Route = createFileRoute("/_app/i/$itemId")({
	validateSearch: (search: Record<string, unknown>): { from?: ListSource } =>
		isListSource(search.from) ? { from: search.from } : {},
	component: ItemPage,
});

/** One item, next to the list it was opened from (Nu unless `from` says otherwise). */
function ItemPage() {
	const { itemId } = Route.useParams();
	const { from = "now" } = Route.useSearch();
	const item = useHelm()?.allItems.find((i) => i.id === itemId);
	// One collection for the list, the breadcrumb and Back: a section that is
	// not this item's own falls back to its own section.
	const source: ListSource =
		!item || from === item.section ? from : inboxLane(item.section);
	return (
		<ListDetail
			focus="detail"
			list={<InboxList source={source} selectedId={itemId} />}
			detail={<ItemDetail itemId={itemId} from={source} />}
		/>
	);
}
