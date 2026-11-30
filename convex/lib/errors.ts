import type { ServerErrorCode } from "@helm/core/errors";
import { ConvexError } from "convex/values";

/** A failure the user should see, keyed into the shared message catalog. */
export function appError(code: ServerErrorCode) {
	return new ConvexError({ code });
}
