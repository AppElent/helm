import {
	type AskCode,
	confirmIdentity,
	isRecentFactorAge,
	type VerifyingSession,
} from "./confirm-identity";

const NEEDS_CODE = {
	status: "needs_first_factor" as const,
	supportedFirstFactors: [
		{ strategy: "passkey" },
		{
			strategy: "email_code",
			emailAddressId: "idn_1",
			safeIdentifier: "e***@example.com",
		},
	],
};

function session(
	age: number,
	overrides: Partial<VerifyingSession> = {},
): VerifyingSession & { [K in keyof VerifyingSession]: jest.Mock } {
	return {
		reload: jest.fn(async () => ({ factorVerificationAge: [age, -1] })),
		startVerification: jest.fn(async () => NEEDS_CODE),
		prepareFirstFactorVerification: jest.fn(async () => NEEDS_CODE),
		attemptFirstFactorVerification: jest.fn(async () => ({
			status: "complete" as const,
		})),
		...overrides,
	} as never;
}

const wrongCode = Object.assign(new Error("incorrect"), {
	errors: [{ code: "form_code_incorrect" }],
});

describe("isRecentFactorAge", () => {
	it("counts under five minutes, never -1 or missing", () => {
		expect(isRecentFactorAge(0)).toBe(true);
		expect(isRecentFactorAge(4)).toBe(true);
		expect(isRecentFactorAge(5)).toBe(false);
		expect(isRecentFactorAge(-1)).toBe(false);
		expect(isRecentFactorAge(undefined)).toBe(false);
	});
});

describe("confirmIdentity", () => {
	it("passes a recent sign-in without asking", async () => {
		const clerk = session(2);
		const askCode = jest.fn();
		await expect(confirmIdentity(clerk, askCode)).resolves.toBe("confirmed");
		expect(askCode).not.toHaveBeenCalled();
		expect(clerk.startVerification).not.toHaveBeenCalled();
	});

	it("emails a code to an old sign-in and confirms with it", async () => {
		const clerk = session(600);
		const askCode: AskCode = jest.fn(async () => " 123456 ");
		await expect(confirmIdentity(clerk, askCode)).resolves.toBe("confirmed");
		expect(clerk.prepareFirstFactorVerification).toHaveBeenCalledWith({
			strategy: "email_code",
			emailAddressId: "idn_1",
		});
		expect(askCode).toHaveBeenCalledWith({
			email: "e***@example.com",
			wrong: false,
		});
		expect(clerk.attemptFirstFactorVerification).toHaveBeenCalledWith({
			strategy: "email_code",
			code: "123456",
		});
	});

	it("asks again after a wrong code", async () => {
		const clerk = session(600, {
			attemptFirstFactorVerification: jest
				.fn()
				.mockRejectedValueOnce(wrongCode)
				.mockResolvedValueOnce({ status: "complete" }),
		});
		const askCode = jest.fn(async () => "111111");
		await expect(confirmIdentity(clerk, askCode)).resolves.toBe("confirmed");
		expect(askCode).toHaveBeenLastCalledWith({
			email: "e***@example.com",
			wrong: true,
		});
	});

	it("stops after three wrong codes", async () => {
		const clerk = session(600, {
			attemptFirstFactorVerification: jest.fn().mockRejectedValue(wrongCode),
		});
		await expect(confirmIdentity(clerk, async () => "000000")).resolves.toBe(
			"unavailable",
		);
		expect(clerk.attemptFirstFactorVerification).toHaveBeenCalledTimes(3);
	});

	it("is cancelled when the prompt is dismissed", async () => {
		const clerk = session(600);
		await expect(confirmIdentity(clerk, async () => null)).resolves.toBe(
			"cancelled",
		);
		expect(clerk.attemptFirstFactorVerification).not.toHaveBeenCalled();
	});

	it("is unavailable without an email code factor", async () => {
		const clerk = session(600, {
			startVerification: jest.fn(async () => ({
				status: "needs_first_factor" as const,
				supportedFirstFactors: [{ strategy: "passkey" }],
			})),
		});
		await expect(confirmIdentity(clerk, jest.fn())).resolves.toBe(
			"unavailable",
		);
	});

	it("passes other Clerk failures on", async () => {
		const clerk = session(600, {
			prepareFirstFactorVerification: jest.fn(async () => {
				throw new Error("offline");
			}),
		});
		await expect(confirmIdentity(clerk, jest.fn())).rejects.toThrow("offline");
	});
});
