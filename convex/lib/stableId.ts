/**
 * Deterministic UUIDs (RFC 9562 UUID v4 layout derived from SHA-256): the
 * same name always gives the same id. A retried write sends the same id on
 * every attempt, so the provider can refuse the second copy (APP-1196).
 *
 * Linear's `CommentCreateInput.id` schema explicitly requires UUID v4 format,
 * so version nibble 4 and RFC 4122 variant bits are set on 122 bits of the
 * SHA-256 digest while keeping the id deterministic with no stored field.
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

/**
 * Deterministic UUID v4-formatted identifier for `name` in `namespace`
 * (first 16 bytes of SHA-256 with version 4 and RFC 4122/9562 variant bits).
 */
export async function stableUuidV4(
	name: string,
	namespace = HELM_NAMESPACE,
): Promise<string> {
	const ns = uuidBytes(namespace);
	const text = new TextEncoder().encode(name);
	const input = new Uint8Array(ns.length + text.length);
	input.set(ns);
	input.set(text, ns.length);
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
	const bytes = hash.slice(0, 16);
	bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
	bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
		"",
	);
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The id of the comment one delivery writes: derived from the delivery id
 * only, so every attempt of that delivery sends the same UUID v4 id.
 */
export function deliveryCommentId(deliveryId: string): Promise<string> {
	return stableUuidV4(`helm-delivery:${deliveryId}`);
}
