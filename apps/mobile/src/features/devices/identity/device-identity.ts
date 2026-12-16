import { type DeviceAnswer, deviceAnswerMessage } from "@helm/core/devices";
import type { SignedConfirmation } from "@helm/core/items";
import { getIosIdForVendorAsync } from "expo-application";
import { CANCELLED, HelmDeviceKey } from "../../../../modules/helm-device-key";

let installationId: Promise<string> | null = null;

/**
 * This install's id: identifierForVendor, stable until the last app of the
 * vendor is removed. It keys the `devices` row and every confirmation.
 */
export function getInstallationId(): Promise<string> {
	installationId ??= getIosIdForVendorAsync().then((id) => {
		if (!id) throw new Error("identifierForVendor is not available yet.");
		return id;
	});
	return installationId;
}

/** Base64 X9.62 public key of the device key, or null without the native module. */
export async function getDevicePublicKey(): Promise<string | null> {
	if (!HelmDeviceKey?.isSupported()) return null;
	return HelmDeviceKey.getOrCreatePublicKey();
}

export type ConfirmResult =
	| { type: "signed"; confirmation: SignedConfirmation }
	| { type: "cancelled" }
	| { type: "unavailable" };

/**
 * The recent confirmation (S7, F2): the Secure Enclave key signs exactly this
 * answer (`deviceAnswerMessage`), and the server verifies the signature
 * against the registered public key, so a stolen session token alone cannot
 * merge or release. Face ID (or the passcode) unlocks the key; with `reuse`,
 * while the server's window from the last accepted signature runs, the
 * earlier Face ID signs without a prompt.
 */
export async function confirmAnswer(
	answer: Omit<DeviceAnswer, "signedAt">,
	reason: string,
	reuse: boolean,
	now: number = Date.now(),
): Promise<ConfirmResult> {
	return signConfirmation(
		deviceAnswerMessage({ ...answer, signedAt: now }),
		now,
		reason,
		reuse,
	);
}

export async function signConfirmation(
	message: string,
	signedAt: number,
	reason: string,
	reuse = false,
): Promise<ConfirmResult> {
	if (!HelmDeviceKey?.isSupported()) return { type: "unavailable" };
	const id = await getInstallationId();
	try {
		const signature = await HelmDeviceKey.sign(message, reason, reuse);
		return {
			type: "signed",
			confirmation: { installationId: id, signedAt, signature },
		};
	} catch (error) {
		if ((error as { code?: string }).code === CANCELLED)
			return { type: "cancelled" };
		throw error;
	}
}

/** The next confirmation asks for Face ID again (the server refused the window). */
export function forgetConfirmation(): void {
	HelmDeviceKey?.forgetConfirmation();
}
