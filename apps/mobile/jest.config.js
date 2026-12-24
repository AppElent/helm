/**
 * Jest with jest-expo and React Native Testing Library, for component tests
 * (`*.test.tsx`). Plain logic tests (`*.test.ts`) stay in the root Vitest
 * `mobile` project.
 *
 * Under pnpm, packages live at `node_modules/.pnpm/<name>@<v>/node_modules/<name>`,
 * so the usual `node_modules/(?!expo|…)` allow-list stops at `.pnpm`. Matching
 * the package name anywhere in the path keeps the Flow-typed Expo and React
 * Native packages transformable.
 */
const mustTransform = [
	"@expo",
	"@react-native",
	"@react-navigation",
	"@sentry",
	"@testing-library",
	"expo",
	"expo-.*",
	"jest-expo",
	"react-native",
	"react-native-.*",
].join("|");

const preset = require("jest-expo/jest-preset");

module.exports = {
	preset: "jest-expo",
	// The preset leaves `.mjs` untransformed; Metro bundles it (ota-label.mjs).
	transform: {
		...preset.transform,
		"\\.mjs$": preset.transform["\\.[jt]sx?$"],
	},
	// Agents run suites in parallel worktrees; uncapped, Jest exhausts memory.
	...(process.env.CI ? {} : { maxWorkers: "25%" }),
	setupFiles: ["<rootDir>/jest.setup.ts"],
	// A file's first test pays for transforming and loading its whole screen.
	// The item detail screen alone takes over 5 s cold on a CI runner, which
	// failed the Deploy run for #127 on a test that does nothing slow.
	testTimeout: 15_000,
	testMatch: ["<rootDir>/src/**/*.test.tsx"],
	transformIgnorePatterns: [
		`node_modules[\\\\/](?!([^\\\\/]+[\\\\/])*(${mustTransform})[\\\\/])`,
	],
};
