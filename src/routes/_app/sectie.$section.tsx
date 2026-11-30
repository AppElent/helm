import { createFileRoute, notFound } from "@tanstack/react-router";
import { InboxList } from "../../features/inbox/InboxList";
import { isListSource } from "../../features/inbox/rows";
import { ListDetail } from "../../features/shell/ListDetail";
import { TriagedTable } from "../../features/triage/TriagedTable";

export const Route = createFileRoute("/_app/sectie/$section")({
	params: {
		parse: ({ section }) => {
			if (!isListSource(section) || section === "now") throw notFound();
			return { section };
		},
		stringify: ({ section }) => ({ section }),
	},
	component: SectionPage,
});

/** One section; Nieuw and Triaged are tables of issue fields. */
function SectionPage() {
	const { section } = Route.useParams();
	if (section === "triaged" || section === "new")
		return <TriagedTable key={section} scope={section} />;
	return <ListDetail focus="list" list={<InboxList source={section} />} />;
}
