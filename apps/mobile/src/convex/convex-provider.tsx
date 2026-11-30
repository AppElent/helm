import { useAuth } from "@clerk/expo";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import type { ReactNode } from "react";
import { requireConfig } from "../data/data-mode";

let client: ConvexReactClient | null = null;

/** Created on first render, so a sample-data build never needs a URL. */
function convex(): ConvexReactClient {
	client ??= new ConvexReactClient(requireConfig().convexUrl, {
		unsavedChangesWarning: false,
	});
	return client;
}

/** The same deployment and Clerk JWT template (`convex`) the web uses. */
export function ConvexProvider({ children }: { children: ReactNode }) {
	return (
		<ConvexProviderWithClerk client={convex()} useAuth={useAuth}>
			{children}
		</ConvexProviderWithClerk>
	);
}
