import type { Connection } from "@helm/core/connections";
import {
	failingSource as firstFailing,
	type SourceError,
	type SourceView,
} from "@helm/core/sources";
import { providerName } from "../../../data/convex-mapping";

export { failingSourceKey } from "@helm/core/sources";

export type FailingSource = {
	source: SourceView;
	error: SourceError;
	/** The connection's provider name as the data layer gives it ("Linear"). */
	provider: string;
};

/**
 * The first enabled source whose last pull failed (W9i), with its
 * connection's provider; null when every source is fine or hidden.
 */
export function failingSource(
	sources: readonly SourceView[] | undefined,
	connections: readonly Connection[] | undefined,
	hidden: ReadonlySet<string>,
): FailingSource | null {
	const source = firstFailing(sources, hidden);
	if (!source?.lastError) return null;
	const provider =
		connections?.find((connection) => connection.id === source.connectionId)
			?.provider ?? providerName("linear");
	return { source, error: source.lastError, provider };
}
