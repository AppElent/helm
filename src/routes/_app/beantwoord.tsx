import { SECTION_KEYS, type SectionKey } from "@helm/core/view";
import { createFileRoute } from "@tanstack/react-router";
import { Answered } from "../../features/answered/Answered";

type Search = {
	section?: SectionKey;
	failed?: boolean;
	/** "Namens jou": only answers given on your behalf (APP-1623). */
	behalf?: boolean;
	a?: string;
};

export const Route = createFileRoute("/_app/beantwoord")({
	validateSearch: (search: Record<string, unknown>): Search => ({
		section: SECTION_KEYS.includes(search.section as SectionKey)
			? (search.section as SectionKey)
			: undefined,
		failed:
			search.failed === true || search.failed === "true" ? true : undefined,
		behalf:
			search.behalf === true || search.behalf === "true" ? true : undefined,
		a: typeof search.a === "string" ? search.a : undefined,
	}),
	component: AnsweredPage,
});

/** Beantwoord: what you answered and what Helm did with it. */
function AnsweredPage() {
	const search = Route.useSearch();
	return <Answered {...search} />;
}
