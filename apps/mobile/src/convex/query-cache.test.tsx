import { renderHook } from "@testing-library/react-native";
import type { FunctionReference } from "convex/server";
import { useOptionalQuery } from "./query-cache";

const mockResult: { value: unknown } = { value: undefined };
jest.mock("convex/react", () => ({
	useQuery: jest.fn(),
	useQueries: () => mockResult,
}));

const query =
	"connections:cleanupAgents" as unknown as FunctionReference<"query">;
const args = {};

describe("useOptionalQuery", () => {
	it("returns the result once it loads", async () => {
		mockResult.value = [{ clientId: "c", name: "T3" }];
		const { result } = await renderHook(() => useOptionalQuery(query, args));
		expect(result.current).toEqual([{ clientId: "c", name: "T3" }]);
	});

	it("returns undefined, not a throw, when the query fails", async () => {
		mockResult.value = new Error("Read too much data");
		const { result } = await renderHook(() => useOptionalQuery(query, args));
		expect(result.current).toBeUndefined();
	});
});
