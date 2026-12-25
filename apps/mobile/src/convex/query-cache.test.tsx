import { renderHook } from "@testing-library/react-native";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { anyApi } from "convex/server";
import type { ReactNode } from "react";
import { useOptionalQuery } from "./query-cache";

const args = {};

async function renderOptional(value: unknown) {
	const subscribe = jest.fn(() => () => {});
	const client = {
		watchQuery: () => ({
			onUpdate: subscribe,
			localQueryResult: () => {
				if (value instanceof Error) throw value;
				return value;
			},
		}),
	} as unknown as ConvexReactClient;
	const wrapper = ({ children }: { children: ReactNode }) => (
		<ConvexProvider client={client}>{children}</ConvexProvider>
	);
	const hook = await renderHook(
		() => useOptionalQuery(anyApi.connections.cleanupAgents, args),
		{ wrapper },
	);
	return { ...hook, subscribe };
}

describe("useOptionalQuery", () => {
	it("keeps one subscription when the API proxy returns fresh references", async () => {
		const agents = [{ clientId: "c", name: "T3" }];
		const { result, rerender, subscribe } = await renderOptional(agents);
		await rerender(undefined);
		expect(result.current).toEqual(agents);
		expect(subscribe).toHaveBeenCalledTimes(1);
	});

	it("returns undefined when the query fails", async () => {
		const { result } = await renderOptional(new Error("Read too much data"));
		expect(result.current).toBeUndefined();
	});
});
