import { convexHelmData } from "./convex-helm-data";
import { SAMPLE_DATA } from "./data-mode";
import { createFakeHelmData, type FakeHelmData } from "./fake-helm-data";
import type { HelmData } from "./helm-data";

/** The sample-data store, or null when the app talks to Convex. */
export const sampleData: FakeHelmData | null = SAMPLE_DATA
	? createFakeHelmData()
	: null;

/** The one place that picks what sits behind `useHelmData()`. */
export const helmDataSource: HelmData = sampleData ?? convexHelmData;
