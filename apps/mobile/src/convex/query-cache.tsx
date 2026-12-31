import { useQueries } from "convex/react";
import {
	type FunctionReference,
	type FunctionReturnType,
	getFunctionName,
	makeFunctionReference,
} from "convex/server";
import { useMemo } from "react";

/**
 * The phone's query hooks (docs/standards/convex-query-caching.md). Plain
 * Convex subscriptions for now; a last-known cache slots in here when Nu has
 * data to keep (APP-1050).
 */
export { useQuery } from "convex/react";

/**
 * An extra a screen can do without: `undefined` while it loads and when it
 * fails, where `useQuery` throws, so a failing extra never takes the screen
 * down. Pass stable `args` (a constant or memoized object).
 */
export function useOptionalQuery<Query extends FunctionReference<"query">>(
	query: Query,
	args: Query["_args"],
): FunctionReturnType<Query> | undefined {
	// Generated API proxies return a fresh reference on every render.
	const name = getFunctionName(query);
	const request = useMemo(
		() => ({ value: { query: makeFunctionReference<"query">(name), args } }),
		[name, args],
	);
	const { value } = useQueries(request);
	return value instanceof Error ? undefined : value;
}
