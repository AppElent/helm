import { type InboxLane, inboxLane } from "@helm/core/inbox";
import type { Item } from "@helm/core/items";
import { isInNow } from "@helm/core/phone-inbox";
import type { SectionKey } from "@helm/core/sections";

/** Nu on this phone: open items, minus hidden sections and rows set to Later. */
export function visibleInNow(
	items: Item[],
	hidden: readonly SectionKey[],
	later: ReadonlySet<string>,
	lane: InboxLane = "now",
): Item[] {
	return items.filter(
		(item) =>
			isInNow(item) &&
			inboxLane(item.section) === lane &&
			!hidden.includes(item.section) &&
			!later.has(item.id),
	);
}
