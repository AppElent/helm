/**
 * Secrets at rest and signed webhooks. Runs in Convex actions only: secrets
 * and IVs need real randomness, which mutations (deterministic) do not have.
 *
 * Ciphertext format: `v<keyVersion>:<iv base64>:<ciphertext base64>`, AES-GCM
 * with the 32-byte key in `HELM_ENCRYPTION_KEY` (base64). The key version is
 * stored beside each cipher so a later rotation can read old rows.
 */
import { appError } from "./errors";

export const KEY_VERSION = 1;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function toBase64(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
	const binary = atob(text);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

async function encryptionKey(): Promise<CryptoKey> {
	const raw = process.env.HELM_ENCRYPTION_KEY;
	let bytes: Uint8Array<ArrayBuffer> | undefined;
	try {
		bytes = raw ? fromBase64(raw.trim()) : undefined;
	} catch {
		bytes = undefined;
	}
	if (bytes?.length !== 32) throw appError("encryptionUnavailable");
	return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
		"encrypt",
		"decrypt",
	]);
}

export async function encryptSecret(plain: string): Promise<string> {
	const key = await encryptionKey();
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const cipher = new Uint8Array(
		await crypto.subtle.encrypt(
			{ name: "AES-GCM", iv },
			key,
			encoder.encode(plain),
		),
	);
	return `v${KEY_VERSION}:${toBase64(iv)}:${toBase64(cipher)}`;
}

export async function decryptSecret(stored: string): Promise<string> {
	const [version, iv, cipher] = stored.split(":");
	if (version !== `v${KEY_VERSION}` || !iv || !cipher)
		throw new Error("Unknown cipher format");
	const key = await encryptionKey();
	const plain = await crypto.subtle.decrypt(
		{ name: "AES-GCM", iv: fromBase64(iv) },
		key,
		fromBase64(cipher),
	);
	return decoder.decode(plain);
}

/** A Standard Webhooks signing secret: `whsec_` + 32 random bytes. */
export function newSigningSecret(): string {
	return `whsec_${toBase64(crypto.getRandomValues(new Uint8Array(32)))}`;
}

/**
 * Standard Webhooks headers for one delivery (https://www.standardwebhooks.com):
 * `v1,` + base64 HMAC-SHA256 over `<id>.<timestamp>.<body>`, keyed with the
 * secret's bytes after `whsec_`.
 */
export async function standardWebhookHeaders(input: {
	secret: string;
	id: string;
	timestamp: number;
	body: string;
}): Promise<Record<string, string>> {
	const seconds = Math.floor(input.timestamp / 1000);
	const key = await crypto.subtle.importKey(
		"raw",
		fromBase64(input.secret.replace(/^whsec_/, "")),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const signature = new Uint8Array(
		await crypto.subtle.sign(
			"HMAC",
			key,
			encoder.encode(`${input.id}.${seconds}.${input.body}`),
		),
	);
	return {
		"webhook-id": input.id,
		"webhook-timestamp": String(seconds),
		"webhook-signature": `v1,${toBase64(signature)}`,
	};
}

/** Hex SHA-256 of a string. */
export async function sha256Hex(text: string): Promise<string> {
	const digest = new Uint8Array(
		await crypto.subtle.digest("SHA-256", encoder.encode(text)),
	);
	return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(
		"",
	);
}

/** JSON with sorted keys and no undefined values, for stable hashes. */
export function canonicalJson(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	if (value && typeof value === "object") {
		const entries = Object.entries(value)
			.filter(([, field]) => field !== undefined)
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
		return `{${entries
			.map(([key, field]) => `${JSON.stringify(key)}:${canonicalJson(field)}`)
			.join(",")}}`;
	}
	return JSON.stringify(value);
}

/**
 * Verifies an ECDSA P-256 / SHA-256 signature from the iPhone's Secure
 * Enclave key. iOS produces DER (`SecKeyCreateSignature`); Web Crypto wants
 * the raw 64-byte r||s, so DER is converted first. Raw is accepted as is.
 */
export async function verifyDeviceSignature(input: {
	publicKey: string;
	message: string;
	signature: string;
}): Promise<boolean> {
	try {
		const key = await crypto.subtle.importKey(
			"spki",
			fromBase64(input.publicKey),
			{ name: "ECDSA", namedCurve: "P-256" },
			false,
			["verify"],
		);
		const raw = derToRaw(fromBase64(input.signature));
		if (!raw) return false;
		return await crypto.subtle.verify(
			{ name: "ECDSA", hash: "SHA-256" },
			key,
			raw,
			encoder.encode(input.message),
		);
	} catch {
		return false;
	}
}

function derToRaw(
	sig: Uint8Array<ArrayBuffer>,
): Uint8Array<ArrayBuffer> | null {
	if (sig.length === 64) return sig;
	// SEQUENCE { INTEGER r, INTEGER s }
	if (sig[0] !== 0x30) return null;
	let offset = 2;
	if (sig[1] !== undefined && sig[1] & 0x80) offset = 2 + (sig[1] & 0x7f);
	const out = new Uint8Array(64);
	for (const half of [0, 1]) {
		if (sig[offset] !== 0x02) return null;
		const length = sig[offset + 1] ?? 0;
		let start = offset + 2;
		let size = length;
		while (size > 32 && sig[start] === 0) {
			start++;
			size--;
		}
		if (size > 32) return null;
		out.set(sig.subarray(start, start + size), half * 32 + (32 - size));
		offset = offset + 2 + length;
	}
	return out;
}

/** The message a device signs to answer a merge or release item. */
export function deviceAnswerMessage(input: {
	itemId: string;
	choiceIndex: number;
	headSha?: string;
	/** The item's `updatedAt` the user saw: a reopen or edit voids the signature. */
	itemVersion: number;
	signedAt: number;
}): string {
	return `helm-answer:v2:${input.itemId}:${input.choiceIndex}:${input.headSha ?? ""}:${input.itemVersion}:${input.signedAt}`;
}
