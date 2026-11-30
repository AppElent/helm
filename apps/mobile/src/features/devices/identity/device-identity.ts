import {
	type ConfirmationSubject,
	confirmationMessage,
} from "@helm/core/devices";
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
 * The recent confirmation (S7, F2): Face ID (or the passcode) unlocks the
 * Secure Enclave key, which signs exactly this answer. The server verifies
 * the signature against the registered public key, so a stolen session token
 * alone cannot merge or release.
 */
export async function confirmAnswer(
	subject: Omit<ConfirmationSubject, "installationId" | "signedAt">,
	reason: string,
	now: number = Date.now(),
): Promise<ConfirmResult> {
	if (!HelmDeviceKey?.isSupported()) return { type: "unavailable" };
	const id = await getInstallationId();
	const signedAt = now;
	const message = confirmationMessage({
		...subject,
		installationId: id,
		signedAt,
	});
	try {
		const signature = await HelmDeviceKey.sign(message, reason);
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
