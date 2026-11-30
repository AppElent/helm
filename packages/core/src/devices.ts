/**
 * The device contract between the iPhone app and the backend (APP-1048):
 * what a phone registers in `devices`, and how a Face ID confirmation is
 * signed so the server can verify it.
 *
 * Confirmation (data model v2, "Security"): the app holds a P-256 key in the
 * Secure Enclave that only Face ID (or the device passcode) unlocks. After a
 * full sign-in it registers the public key. A merge or release answer then
 * carries a signature over `confirmationMessage(...)`; the server verifies it
 * with the registered key (WebCrypto ECDSA P-256 SHA-256, after
 * `derToRawSignature`), checks `signedAt` is within
 * `CONFIRMATION_MAX_SKEW_MS`, and records the confirmation, which counts as a
 * recent sign-in for `CONFIRMATION_WINDOW_MS`.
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
	/** APNs device token (hex) for regular notifications; null until allowed. */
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

export type ConfirmationSubject = {
	installationId: string;
	itemId: string;
	choice: string;
	/** The merge head the user saw; empty for release. */
	headSha?: string;
	signedAt: number;
};

/**
 * The exact bytes the phone signs, UTF-8. Line-based so no field can smuggle
 * another: newlines in any value are rejected.
 */
export function confirmationMessage(subject: ConfirmationSubject): string {
	const fields = [
		subject.installationId,
		subject.itemId,
		subject.choice,
		subject.headSha ?? "",
		String(subject.signedAt),
	];
	for (const field of fields) {
		if (/[\r\n]/.test(field)) {
			throw new Error("Confirmation fields cannot contain line breaks.");
		}
	}
	return ["helm-confirm/v1", ...fields].join("\n");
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
