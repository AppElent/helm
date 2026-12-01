import { requireConfig } from "../../data/data-mode";

/** Read lazily: a missing key fails where the app first needs Clerk. */
export function publishableKey(): string {
	return requireConfig().clerkKey;
}
