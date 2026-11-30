import { SECTION_KEYS, type SectionKey } from "@helm/core/view";
import { createFileRoute } from "@tanstack/react-router";
import { Answered } from "../../features/answered/Answered";

type Search = { section?: SectionKey; failed?: boolean; a?: string };

export const Route = createFileRoute("/_app/beantwoord")({
	validateSearch: (search: Record<string, unknown>): Search => ({
		section: SECTION_KEYS.includes(search.section as SectionKey)
			? (search.section as SectionKey)
			: undefined,
		failed:
			search.failed === true || search.failed === "true" ? true : undefined,
		a: typeof search.a === "string" ? search.a : undefined,
	}),
	component: AnsweredPage,
});

/** Beantwoord: what you answered and what Helm did with it. */
function AnsweredPage() {
	const search = Route.useSearch();
	return <Answered {...search} />;
}
