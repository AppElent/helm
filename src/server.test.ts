import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	startFetch: vi.fn(),
	sentryFetch: vi.fn(),
}));

vi.mock("@tanstack/react-start/server-entry", () => ({
	default: { fetch: mocks.startFetch },
}));
vi.mock("@sentry/cloudflare", () => ({
	withSentry: () => ({ fetch: mocks.sentryFetch }),
}));

import server, { type Env, type ExecutionContext } from "./server";

beforeEach(() => {
	vi.clearAllMocks();
});

it("bypasses Sentry for a local SSR 500 with production bindings", async () => {
	const response = new Response("SSR failure", { status: 500 });
	mocks.startFetch.mockResolvedValue(response);
	const request = new Request("http://localhost:3000/");

	expect(await server.fetch(request, {} as Env, {} as ExecutionContext)).toBe(
		response,
	);
	expect(mocks.startFetch).toHaveBeenCalledWith(request);
	expect(mocks.sentryFetch).not.toHaveBeenCalled();
});

it("sends a deployed request through the Sentry wrapper", async () => {
	const response = new Response("ok");
	mocks.sentryFetch.mockResolvedValue(response);
	const request = new Request("https://helm.appelent.nl/");
	const env = {} as Env;
	const ctx = {} as ExecutionContext;

	expect(await server.fetch(request, env, ctx)).toBe(response);
	expect(mocks.sentryFetch).toHaveBeenCalledWith(request, env, ctx);
	expect(mocks.startFetch).not.toHaveBeenCalled();
});

it("answers /version before the app and Sentry", async () => {
	const request = new Request("https://helm.appelent.nl/version");

	const response = await server.fetch(
		request,
		{} as Env,
		{} as ExecutionContext,
	);
	expect(response.headers.get("content-type")).toContain("application/json");
	expect(await response.json()).toMatchObject({ app: "helm" });
	expect(mocks.startFetch).not.toHaveBeenCalled();
	expect(mocks.sentryFetch).not.toHaveBeenCalled();
});
