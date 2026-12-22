/**
 * The device contract between the iPhone app and Convex (`convex/devices.ts`,
 * `items.answer`).
 *
 * Confirmation (data model v2, "Security"): the app holds a P-256 key in the
 * Secure Enclave that only Face ID (or the device passcode) unlocks. The
 * phone registers itself with `devices.register` and, within five minutes of
 * a sign-in, stores the key with `devices.setDeviceKey` (as SPKI, see
 * `spkiFromX962`). Every merge or release answer then carries
 * `device: { installationId, signature, signedAt }`, a signature over
 * `deviceAnswerMessage(...)`. The server verifies it, and the five-minute
 * window runs from the newest signature it accepted (`devices.confirmedAt`);
 * outside it the server answers `recentSignInRequired` and the phone signs
 * again.
 */

/** A merge or release answer needs a confirmation younger than this. */
export const CONFIRMATION_WINDOW_MS = 5 * 60_000;

/** How far a signature's `signedAt` may be from the server clock. */
export const CONFIRMATION_MAX_SKEW_MS = 2 * 60_000;

export type ApnsEnvironment = "development" | "production";

/** Arguments of `devices.register` (upsert on owner + installationId). */
export type DeviceRegistration = {
	/** Stable per install (iOS identifierForVendor). */
	installationId: string;
	/** "Eric's iPhone"; shown in Instellingen › Toestellen. */
	name: string;
	platform: "ios";
	appVersion: string;
	apnsEnvironment: ApnsEnvironment;
	/** Expo push token (`ExponentPushToken[…]`) for regular notifications; null until allowed. */
	pushToken: string | null;
	/** ActivityKit push-to-start token (iOS 17.2+), so the server can start the Live Activity. */
	liveActivityStartToken: string | null;
	/**
	 * Secure Enclave public key: base64 of the X9.62 uncompressed point
	 * (65 bytes, 0x04 ‖ X ‖ Y). Null when the device has no biometrics.
	 */
	publicKey: string | null;
};

/** Arguments of `devices.setLiveActivityToken`: one running activity's update token. */
export type LiveActivityTokenUpdate = {
	installationId: string;
	activityId: string;
	/** Null when the activity ended on the phone. */
	pushToken: string | null;
};

/** A row of Instellingen › Toestellen. */
export type DeviceSummary = {
	installationId: string;
	name: string;
	lastSeenAt: number;
	current: boolean;
};

/** What a merge or release answer signs: the answer, the item as seen, and when. */
export type DeviceAnswer = {
	itemId: string;
	choiceIndex: number;
	/** The merge head the user saw; empty for release. */
	headSha?: string;
	/** The item's `updatedAt` the user saw: a reopen or edit voids the signature. */
	itemVersion: number;
	signedAt: number;
};

/** The exact text (UTF-8) the phone signs and `items.answer` verifies. */
export function deviceAnswerMessage(input: DeviceAnswer): string {
	return `helm-answer:v2:${input.itemId}:${input.choiceIndex}:${input.headSha ?? ""}:${input.itemVersion}:${input.signedAt}`;
}

/** DER SubjectPublicKeyInfo header of an uncompressed P-256 key (id-ecPublicKey, prime256v1). */
const P256_SPKI_PREFIX = Uint8Array.from([
	0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
	0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
]);

/**
 * The key format `devices.setDeviceKey` stores: iOS exports the Secure
 * Enclave key as the 65-byte X9.62 point (0x04 ‖ X ‖ Y); the server takes
 * the 91-byte SPKI that WebCrypto imports. Base64 in, base64 out.
 */
export function spkiFromX962(point: string): string {
	const raw = fromBase64(point);
	if (raw.length !== 65 || raw[0] !== 0x04)
		throw new Error("Not an uncompressed P-256 public key.");
	const spki = new Uint8Array(P256_SPKI_PREFIX.length + raw.length);
	spki.set(P256_SPKI_PREFIX);
	spki.set(raw, P256_SPKI_PREFIX.length);
	return toBase64(spki);
}

const BASE64 =
	"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

// Standard base64 by hand: core runs in Hermes, Convex and Node, which do not
// share one typed base64 API.
function fromBase64(value: string): Uint8Array {
	const clean = value.replace(/=+$/, "");
	if (/[^A-Za-z0-9+/]/.test(clean) || clean.length % 4 === 1)
		throw new Error("Not base64.");
	const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
	let bits = 0;
	let buffer = 0;
	let index = 0;
	for (const char of clean) {
		buffer = (buffer << 6) | BASE64.indexOf(char);
		bits += 6;
		if (bits >= 8) {
			bits -= 8;
			out[index++] = (buffer >> bits) & 0xff;
		}
	}
	return out;
}

function toBase64(bytes: Uint8Array): string {
	let out = "";
	for (let i = 0; i < bytes.length; i += 3) {
		const chunk =
			((bytes[i] ?? 0) << 16) |
			((bytes[i + 1] ?? 0) << 8) |
			(bytes[i + 2] ?? 0);
		const chars = Math.min(4, Math.ceil(((bytes.length - i) * 4) / 3));
		for (let c = 0; c < 4; c++)
			out += c < chars ? BASE64[(chunk >> (18 - 6 * c)) & 63] : "=";
	}
	return out;
}

/** Whether a confirmation recorded at `confirmedAt` still covers an answer at `now`. */
export function isConfirmationRecent(
	confirmedAt: number | null | undefined,
	now: number,
): boolean {
	return (
		confirmedAt != null &&
		now - confirmedAt >= 0 &&
		now - confirmedAt < CONFIRMATION_WINDOW_MS
	);
}

/**
 * Converts the DER ECDSA signature iOS produces (SecKeyCreateSignature,
 * `.ecdsaSignatureMessageX962SHA256`) to the 64-byte r ‖ s form WebCrypto
 * `verify` expects.
 */
export function derToRawSignature(der: Uint8Array): Uint8Array {
	const fail = () => {
		throw new Error("Not a DER ECDSA P-256 signature.");
	};
	let offset = 0;
	const byte = () => {
		if (offset >= der.length) fail();
		return der[offset++] as number;
	};
	if (byte() !== 0x30) fail();
	const total = byte();
	if (total & 0x80 || total !== der.length - 2) fail();
	const raw = new Uint8Array(64);
	for (const target of [0, 32]) {
		if (byte() !== 0x02) fail();
		const length = byte();
		if (length < 1 || length > 33 || offset + length > der.length) fail();
		let int = der.subarray(offset, offset + length);
		offset += length;
		while (int.length > 32 && int[0] === 0) int = int.subarray(1);
		if (int.length > 32) fail();
		raw.set(int, target + 32 - int.length);
	}
	if (offset !== der.length) fail();
	return raw;
}
