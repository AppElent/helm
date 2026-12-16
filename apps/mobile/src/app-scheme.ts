import { applicationId } from "expo-application";
import variants from "../variants.json";

// A Metro or OTA manifest can describe another variant. The native bundle ID
// identifies the app that must receive the callback and Live Activity tap.
export function schemeOf(bundleId: string | null): string {
	const variant = Object.values(variants).find(({ id }) => id === bundleId);
	if (!variant) throw new Error("Unrecognized Helm bundle ID");
	return variant.scheme;
}

export const APP_SCHEME = schemeOf(applicationId);
