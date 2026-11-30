import { LIMITS } from "@helm/core/model";
import { appError } from "./errors";

/** Hosts Helm never calls: loopback, private ranges, link-local, IP literals in brackets. */
const BLOCKED_HOSTS =
	/^(localhost|.*\.localhost|.*\.local|.*\.internal|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;

/**
 * A callback URL Helm will call: https, a public host, no credentials in
 * the URL. Anything else fails with `callbackInvalid`.
 */
export function callbackUrlOf(value: string): URL {
	let url: URL;
	try {
		url = new URL(value.trim());
	} catch {
		throw appError("callbackInvalid");
	}
	if (
		url.protocol !== "https:" ||
		value.length > LIMITS.url ||
		url.username ||
		url.password ||
		BLOCKED_HOSTS.test(url.hostname)
	)
		throw appError("callbackInvalid");
	return url;
}
