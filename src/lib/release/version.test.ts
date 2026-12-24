import { describe, expect, it } from "vitest";
import { convexDeployment, versionResponse } from "./version";

describe("versionResponse", () => {
	it("answers GET /version with the build as JSON", async () => {
		const response = versionResponse(
			new Request("https://helm.appelent.nl/version"),
		);
		expect(response?.headers.get("content-type")).toContain("application/json");
		expect(response?.headers.get("cache-control")).toBe("no-store");
		const body = await response?.json();
		expect(body).toMatchObject({ app: "helm" });
		for (const key of ["version", "commit", "environment", "deployedAt"]) {
			expect(typeof body[key]).toBe("string");
		}
	});

	it("answers HEAD without a body", async () => {
		const response = versionResponse(
			new Request("https://helm.appelent.nl/version", { method: "HEAD" }),
		);
		expect(response?.status).toBe(200);
		expect(await response?.text()).toBe("");
	});

	it("leaves other paths and methods to the app", () => {
		expect(
			versionResponse(new Request("https://helm.appelent.nl/")),
		).toBeUndefined();
		expect(
			versionResponse(new Request("https://helm.appelent.nl/version/x")),
		).toBeUndefined();
		expect(
			versionResponse(
				new Request("https://helm.appelent.nl/version", { method: "POST" }),
			),
		).toBeUndefined();
	});
});

describe("convexDeployment", () => {
	it("names the deployment from its client URL", () => {
		expect(convexDeployment("https://patient-shrimp-973.convex.cloud")).toBe(
			"patient-shrimp-973",
		);
	});

	it("is null without a usable URL", () => {
		expect(convexDeployment(undefined)).toBeNull();
		expect(convexDeployment("not a url")).toBeNull();
	});
});
