// @vitest-environment node
import { expect, it, vi } from "vitest";
import { fakeBackend, modern, options, rpc } from "../../../test/mcp";
import { handleHelmMcpRequest } from "./handler";

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("@sentry/cloudflare", () => sentry);
vi.mock("./server", () => ({
	createHelmMcpServer: async () => {
		throw new Error("server construction failed");
	},
}));

it("answers a JSON-RPC error, not an HTTP 500, when the server cannot be built (APP-2159)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	for (const request of [rpc("tools/list"), modern("tools/list")]) {
		const response = await handleHelmMcpRequest(
			request,
			options(fakeBackend()),
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			jsonrpc: "2.0",
			id: 1,
			error: { code: -32603, message: "Helm is unavailable right now." },
		});
	}
	expect(sentry.captureException).toHaveBeenCalledTimes(2);
	expect(sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
		tags: { mcp_step: "request" },
	});
});
