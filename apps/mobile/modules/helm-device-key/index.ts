import { requireOptionalNativeModule } from "expo";

type HelmDeviceKeyModule = {
	isSupported(): boolean;
	/** Base64 X9.62 uncompressed point (65 bytes). */
	getOrCreatePublicKey(): Promise<string>;
	/** `reuse`: sign without a prompt when this session already passed Face ID. */
	sign(message: string, reason: string, reuse: boolean): Promise<string>;
	/** The next `sign` asks for Face ID again. */
	forgetConfirmation(): void;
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
