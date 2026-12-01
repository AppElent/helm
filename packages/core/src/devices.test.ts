import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	CONFIRMATION_WINDOW_MS,
	derToRawSignature,
	deviceAnswerMessage,
	isConfirmationRecent,
	spkiFromX962,
} from "./devices.ts";

const subject = {
	itemId: "item-1",
	choiceIndex: 0,
	headSha: "9f3c2a1",
	itemVersion: 1_779_999_000_000,
	signedAt: 1_780_000_000_000,
};

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

describe("deviceAnswerMessage", () => {
	it("is the layout items.answer verifies", () => {
		expect(deviceAnswerMessage(subject)).toBe(
			"helm-answer:v2:item-1:0:9f3c2a1:1779999000000:1780000000000",
		);
		expect(deviceAnswerMessage({ ...subject, headSha: undefined })).toBe(
			"helm-answer:v2:item-1:0::1779999000000:1780000000000",
		);
	});
});

describe("spkiFromX962", () => {
	it("turns the iOS key export into the 91-byte SPKI WebCrypto imports", async () => {
		const keys = await webcrypto.subtle.generateKey(
			{ name: "ECDSA", namedCurve: "P-256" },
			true,
			["sign", "verify"],
		);
		const point = new Uint8Array(
			await webcrypto.subtle.exportKey("raw", keys.publicKey),
		);
		const spki = Buffer.from(spkiFromX962(base64(point)), "base64");
		expect(spki.length).toBe(91);
		expect(spki).toEqual(
			Buffer.from(await webcrypto.subtle.exportKey("spki", keys.publicKey)),
		);
	});

	it("refuses anything but an uncompressed point", () => {
		expect(() => spkiFromX962(base64(new Uint8Array(65)))).toThrow();
		expect(() => spkiFromX962(base64(Uint8Array.of(4, 1, 2)))).toThrow();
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
		const message = new TextEncoder().encode(deviceAnswerMessage(subject));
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
