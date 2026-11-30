import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	CONFIRMATION_WINDOW_MS,
	confirmationMessage,
	derToRawSignature,
	isConfirmationRecent,
} from "./devices.ts";

const subject = {
	installationId: "inst-1",
	itemId: "item-1",
	choice: "Mergen",
	headSha: "9f3c2a1",
	signedAt: 1_780_000_000_000,
};

describe("confirmationMessage", () => {
	it("is a fixed, line-based layout", () => {
		expect(confirmationMessage(subject)).toBe(
			"helm-confirm/v1\ninst-1\nitem-1\nMergen\n9f3c2a1\n1780000000000",
		);
		expect(
			confirmationMessage({ ...subject, headSha: undefined }).split("\n")[4],
		).toBe("");
	});

	it("rejects a field that could smuggle another line", () => {
		expect(() =>
			confirmationMessage({ ...subject, choice: "Mergen\nitem-2" }),
		).toThrow();
	});
});

describe("isConfirmationRecent", () => {
	it("covers five minutes after the confirmation", () => {
		expect(isConfirmationRecent(1000, 1000 + CONFIRMATION_WINDOW_MS - 1)).toBe(
			true,
		);
		expect(isConfirmationRecent(1000, 1000 + CONFIRMATION_WINDOW_MS)).toBe(
			false,
		);
		expect(isConfirmationRecent(null, 1000)).toBe(false);
		expect(isConfirmationRecent(2000, 1000)).toBe(false);
	});
});

function toDer(raw: Uint8Array): Uint8Array {
	const int = (bytes: Uint8Array) => {
		let start = 0;
		while (start < bytes.length - 1 && bytes[start] === 0) start++;
		let body = bytes.subarray(start);
		if ((body[0] ?? 0) & 0x80) body = Uint8Array.of(0, ...body);
		return Uint8Array.of(0x02, body.length, ...body);
	};
	const r = int(raw.subarray(0, 32));
	const s = int(raw.subarray(32));
	return Uint8Array.of(0x30, r.length + s.length, ...r, ...s);
}

describe("derToRawSignature", () => {
	it("round-trips a real P-256 signature that WebCrypto verifies", async () => {
		const keys = await webcrypto.subtle.generateKey(
			{ name: "ECDSA", namedCurve: "P-256" },
			true,
			["sign", "verify"],
		);
		const message = new TextEncoder().encode(confirmationMessage(subject));
		const algorithm = { name: "ECDSA", hash: "SHA-256" };
		for (let run = 0; run < 20; run++) {
			const raw = new Uint8Array(
				await webcrypto.subtle.sign(algorithm, keys.privateKey, message),
			);
			const back = derToRawSignature(toDer(raw));
			expect(back).toEqual(raw);
			expect(
				await webcrypto.subtle.verify(algorithm, keys.publicKey, back, message),
			).toBe(true);
		}
	});

	it("rejects malformed input", () => {
		expect(() => derToRawSignature(Uint8Array.of(0x31, 0))).toThrow();
		expect(() =>
			derToRawSignature(Uint8Array.of(0x30, 4, 0x02, 1, 1, 0x02)),
		).toThrow();
		const tooLong = Uint8Array.of(
			0x30,
			38,
			0x02,
			34,
			1,
			...new Array(33).fill(1),
			0x02,
			0,
		);
		expect(() => derToRawSignature(tooLong)).toThrow();
	});
});
