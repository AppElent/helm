import viteReact from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";
import { helmMcpViews } from "./src/lib/mcp/views/vitePlugin.ts";

const exclude = [...configDefaults.exclude, "**/.claude/**"];

// One project per runtime: the web suite needs a DOM, Convex functions run in
// the edge runtime through `convex-test`, and shared or mobile logic is plain
// TypeScript in Node.
export default defineConfig({
	test: {
		maxWorkers: process.env.CI ? undefined : "25%",
		projects: [
			{
				plugins: [viteReact(), helmMcpViews()],
				test: {
					name: "web",
					environment: "jsdom",
					setupFiles: ["./vitest.setup.ts"],
					include: ["src/**/*.test.{ts,tsx}"],
					exclude,
				},
			},
			{
				test: {
					name: "convex",
					environment: "edge-runtime",
					include: ["convex/**/*.test.ts"],
					exclude,
					server: { deps: { inline: ["convex-test"] } },
				},
			},
			{
				test: {
					name: "core",
					environment: "node",
					include: [
						"packages/core/src/**/*.test.ts",
						"scripts/**/*.test.ts",
						"plugins/*.test.ts",
					],
					exclude,
				},
			},
			{
				test: {
					name: "mobile",
					environment: "node",
					include: [
						"apps/mobile/src/**/*.test.ts",
						"apps/mobile/scripts/**/*.test.mjs",
					],
					exclude,
				},
			},
		],
	},
});
