import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ command, mode }) => {
	// The e2e mode skips sign-in (src/lib/env.ts); it must never be built.
	if (command === "build" && mode === "e2e") {
		throw new Error("--mode e2e is for the Playwright dev server only.");
	}
	return {
		plugins: [
			cloudflare({ viteEnvironment: { name: "ssr" } }),
			tailwindcss(),
			tanstackStart(),
			viteReact(),
		],
	};
});
