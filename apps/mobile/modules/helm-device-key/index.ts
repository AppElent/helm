import { requireOptionalNativeModule } from "expo";

type HelmDeviceKeyModule = {
	isSupported(): boolean;
	getOrCreatePublicKey(): Promise<string>;
	sign(message: string, reason: string): Promise<string>;
	deleteKey(): Promise<void>;
};

/**
 * The Secure Enclave key behind Face ID confirmations (ios/HelmDeviceKeyModule.swift).
 * Null in a build without the module, for example an old dev client.
 */
export const HelmDeviceKey =
	requireOptionalNativeModule<HelmDeviceKeyModule>("HelmDeviceKey");

/** `sign` rejects with this code when the user cancels Face ID. */
export const CANCELLED = "ERR_CANCELLED";
