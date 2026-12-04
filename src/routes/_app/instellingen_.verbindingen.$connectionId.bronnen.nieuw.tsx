import { SOURCE_EXAMPLES, type SourceExample } from "@helm/core/sources";
import { createFileRoute } from "@tanstack/react-router";
import { SourceFormPage } from "../../features/sources/SourceFormPage";

export const Route = createFileRoute(
	"/_app/instellingen_/verbindingen/$connectionId/bronnen/nieuw",
)({
	validateSearch: (
		search: Record<string, unknown>,
	): { example?: SourceExample["key"] } =>
		SOURCE_EXAMPLES.some((e) => e.key === search.example)
			? { example: search.example as SourceExample["key"] }
			: {},
	component: NewSourceRoute,
});

/** A new source, empty or from an example (W7b → W8). */
function NewSourceRoute() {
	const { connectionId } = Route.useParams();
	const { example } = Route.useSearch();
	return (
		<SourceFormPage
			key={example ?? "blank"}
			connectionId={connectionId}
			example={example}
		/>
	);
}
