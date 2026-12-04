/**
 * Name-based UUIDs (version 5, RFC 9562): the same name always gives the
 * same id. A retried write sends the same id on every attempt, so the
 * provider can refuse the second copy (APP-1196).
 */

/** Helm's own namespace; changing it changes every derived id. */
const HELM_NAMESPACE = "4b0608a9-e734-40da-902a-ea8c62763e28";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuidBytes(uuid: string): Uint8Array {
	if (!UUID.test(uuid)) throw new Error(`Not a UUID: ${uuid}`);
	const hex = uuid.replaceAll("-", "");
	const bytes = new Uint8Array(16);
	for (let i = 0; i < 16; i++)
		bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	return bytes;
}

/** The version 5 UUID of `name` in `namespace` (SHA-1, as the RFC names it). */
export async function uuidV5(
	name: string,
	namespace = HELM_NAMESPACE,
): Promise<string> {
	const ns = uuidBytes(namespace);
	const text = new TextEncoder().encode(name);
	const input = new Uint8Array(ns.length + text.length);
	input.set(ns);
	input.set(text, ns.length);
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", input));
	const bytes = hash.slice(0, 16);
	bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
	bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
		"",
	);
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The id of the comment one delivery writes: derived from the delivery id
 * only, so every attempt of that delivery sends the same id.
 */
export function deliveryCommentId(deliveryId: string): Promise<string> {
	return uuidV5(`helm-delivery:${deliveryId}`);
}
