import { createFileRoute } from "@tanstack/react-router";
import { ConnectionPage } from "../../features/sources/ConnectionPage";

export const Route = createFileRoute(
	"/_app/instellingen_/verbindingen/$connectionId/",
)({
	component: ConnectionRoute,
});

/** An issues connection and its sources (W7, W7b). */
function ConnectionRoute() {
	const { connectionId } = Route.useParams();
	return <ConnectionPage connectionId={connectionId} />;
}
