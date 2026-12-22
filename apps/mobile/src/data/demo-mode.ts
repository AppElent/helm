import { FAKE_SCENARIOS, type FakeScenario } from "./fake-fixtures";

/**
 * The scenario a dev build shows instead of the signed-in Convex data
 * (APP-1897), for simulator screenshots without an account on the backend:
 * `EXPO_PUBLIC_HELM_DEMO=prompts`, as the web's `?seed=prompts` e2e build.
 * Release and preview builds (`__DEV__` false) ignore it; an unknown name
 * is ignored too.
 */
export function demoScenario(
	dev: boolean,
	value: string | undefined,
): FakeScenario | undefined {
	if (!dev || !value) return undefined;
	return FAKE_SCENARIOS.find((scenario) => scenario === value);
}

// Static dot access: Metro inlines EXPO_PUBLIC_* at build time.
export const DEMO_SCENARIO = demoScenario(
	typeof __DEV__ !== "undefined" && __DEV__,
	process.env.EXPO_PUBLIC_HELM_DEMO,
);
