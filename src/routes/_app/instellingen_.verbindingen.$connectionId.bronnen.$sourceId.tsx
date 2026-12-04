import { createFileRoute } from "@tanstack/react-router";
import { SourceFormPage } from "../../features/sources/SourceFormPage";

export const Route = createFileRoute(
	"/_app/instellingen_/verbindingen/$connectionId/bronnen/$sourceId",
)({
	component: EditSourceRoute,
});

/** One source: its rule, Twijfel and row fields, with Test (W8). */
function EditSourceRoute() {
	const { connectionId, sourceId } = Route.useParams();
	return (
		<SourceFormPage
			key={sourceId}
			connectionId={connectionId}
			sourceId={sourceId}
		/>
	);
}
