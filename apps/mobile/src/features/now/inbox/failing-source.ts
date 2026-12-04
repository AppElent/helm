import type { Connection } from "@helm/core/connections";
import type { SourceError, SourceView } from "@helm/core/sources";

export type FailingSource = {
	source: SourceView;
	error: SourceError;
	provider: string;
};

/**
 * The first enabled source whose last pull failed (W9i), with its
 * connection's provider name; null when every source is fine or dismissed.
 */
export function failingSource(
	sources: readonly SourceView[] | undefined,
	connections: readonly Connection[] | undefined,
	dismissed: ReadonlySet<string>,
): FailingSource | null {
	for (const source of sources ?? []) {
		if (!source.enabled || !source.lastError) continue;
		if (dismissed.has(`${source.id}:${source.lastError}`)) continue;
		const provider =
			connections?.find((connection) => connection.id === source.connectionId)
				?.provider ?? "";
		return { source, error: source.lastError, provider };
	}
	return null;
}

/** The key "Verberg" stores: a new kind of failure shows the banner again. */
export function failingSourceKey(failing: FailingSource): string {
	return `${failing.source.id}:${failing.error}`;
}
