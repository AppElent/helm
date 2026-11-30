import { requireConfig } from "../../data/data-mode";

/** Read lazily, so a sample-data build can start without Clerk. */
export function publishableKey(): string {
	return requireConfig().clerkKey;
}
