import { LIMITS } from "@helm/core/model";
import type { Infer } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { encryptSecret, KEY_VERSION } from "./crypto";
import { appError } from "./errors";
import type { storedCallbackValidator } from "./validators";

/**
 * Hosts Helm never calls: loopback, private, link-local, carrier-grade NAT
 * and benchmark ranges, IP literals in brackets, and the wildcard DNS
 * services that map a name onto any address. The URL parser has already
 * turned decimal and hex IPv4 forms into dotted ones. A name that resolves
 * to a private address is not caught here; Convex's egress is public.
 */
const BLOCKED_HOSTS =
	/^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.home\.arpa|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|198\.1[89]\.|0\.|\[)|(^|\.)(nip\.io|sslip\.io|xip\.io|localtest\.me|lvh\.me)$/i;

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
		// "nip.io." is "nip.io": the DNS root dot must not slip past.
		BLOCKED_HOSTS.test(url.hostname.replace(/\.+$/, ""))
	)
		throw appError("callbackInvalid");
	return url;
}

/**
 * An item's own callback as stored: an https URL, encrypted with its host
 * kept for display, or one of the user's callback connections (checked when
 * the item is inserted). Exactly one of the two.
 */
export async function storedCallbackOf(callback: {
	url?: string;
	connectionId?: Id<"connections">;
}): Promise<Infer<typeof storedCallbackValidator>> {
	const { url, connectionId } = callback;
	if ((url === undefined) === (connectionId === undefined))
		throw appError("callbackInvalid");
	if (url === undefined) return { connectionId };
	const parsed = callbackUrlOf(url);
	return {
		urlCipher: await encryptSecret(parsed.href),
		keyVersion: KEY_VERSION,
		host: parsed.host,
	};
}
