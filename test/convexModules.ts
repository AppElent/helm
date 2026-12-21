/// <reference types="vite/client" />
// Every Convex function module, for `convexTest(schema, modules)`. Lives
// outside convex/ because `import.meta.glob` is Vite-only syntax and Convex
// bundles every file in that folder.
export const modules = import.meta.glob([
	"../convex/**/*.{ts,js}",
	"!../convex/**/*.test.ts",
	"!../convex/**/*.d.ts",
]);
