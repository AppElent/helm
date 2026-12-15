import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflows = new URL("../.github/workflows/", import.meta.url);
const ci = readFileSync(new URL("ci.yml", workflows), "utf8");
const deploy = readFileSync(new URL("deploy.yml", workflows), "utf8");

describe("CI workflow", () => {
	it("runs main checks only through Deploy before staging", () => {
		expect(ci).not.toMatch(/^ {2}push:/m);
		expect(ci).toMatch(/^ {2}workflow_call:/m);
		expect(deploy).toContain("  push:\n    branches: [main]");
		expect(deploy).toContain("  checks:\n    uses: ./.github/workflows/ci.yml");
		expect(deploy).toContain("  staging:\n    needs: checks");
	});

	it("cancels superseded checks per pull request", () => {
		expect(ci).toMatch(/^ {2}pull_request:/m);
		expect(ci).toContain(
			`group: ci-\${{ github.ref }}\n  cancel-in-progress: true`,
		);
	});
});
