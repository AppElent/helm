import { defineConfig } from "@playwright/test";

/**
 * The web smoke test (`pnpm test:e2e`): the app in `--mode e2e`, which runs
 * on a stub session and the in-memory demo data, so it needs no Clerk,
 * Convex or env files. Desktop and phone widths, light and dark.
 */
const PORT = 3048;

export default defineConfig({
	testDir: "e2e",
	globalSetup: "./e2e/warm-up.ts",
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? "github" : "list",
	use: {
		baseURL: `http://127.0.0.1:${PORT}`,
		trace: "retain-on-failure",
	},
	projects: [
		{ name: "desktop", use: { viewport: { width: 1280, height: 860 } } },
		{
			name: "phone",
			use: { viewport: { width: 390, height: 844 }, hasTouch: true },
		},
	],
	webServer: {
		command: `pnpm exec vite dev --mode e2e --host 127.0.0.1 --port ${PORT} --strictPort`,
		url: `http://127.0.0.1:${PORT}`,
		reuseExistingServer: !process.env.CI,
		timeout: 120_000,
	},
});
