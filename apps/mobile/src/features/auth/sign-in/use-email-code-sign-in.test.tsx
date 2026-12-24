import { act, renderHook } from "@testing-library/react-native";
import { useEmailCodeSignIn } from "./use-email-code-sign-in";

const ok = { error: null };
const apiError = (code: string) => ({
	error: { code: "api_response_error", errors: [{ code }] },
});

const mockSignIn = {
	status: null as string | null,
	reset: jest.fn(() => Promise.resolve(ok)),
	emailCode: {
		sendCode: jest.fn(() =>
			Promise.resolve(apiError("form_identifier_not_found")),
		),
		verifyCode: jest.fn(() => Promise.resolve(ok)),
	},
	finalize: jest.fn(() => Promise.resolve(ok)),
};
const mockSignUp = {
	status: null as string | null,
	reset: jest.fn(() => Promise.resolve(ok)),
	password: jest.fn(() => Promise.resolve(ok)),
	verifications: {
		sendEmailCode: jest.fn(() => Promise.resolve(ok)),
		verifyEmailCode: jest.fn(() => {
			mockSignUp.status = "complete";
			return Promise.resolve(ok);
		}),
	},
	finalize: jest.fn(() => Promise.resolve(ok)),
};
jest.mock("@clerk/expo", () => ({
	useSignIn: () => ({ signIn: mockSignIn }),
	useSignUp: () => ({ signUp: mockSignUp }),
}));

const EMAIL = "new+clerk_test@example.com";

/** Renders the hook and walks it to the sign-up code step. */
async function atSignUpCode() {
	const view = await renderHook(() => useEmailCodeSignIn());
	await act(() => view.result.current.send(EMAIL));
	expect(view.result.current.step).toEqual({ kind: "newPassword" });
	await act(() => view.result.current.createAccount(EMAIL, "long-enough-1"));
	expect(view.result.current.step).toEqual({ kind: "signUpCode" });
	return view;
}

beforeEach(() => {
	jest.clearAllMocks();
	mockSignUp.status = null;
});

it("creates an account for an unknown email and signs it in", async () => {
	const { result } = await atSignUpCode();
	expect(mockSignUp.password).toHaveBeenCalledWith({
		emailAddress: EMAIL,
		password: "long-enough-1",
	});
	await act(() => result.current.verify("424242"));
	expect(mockSignUp.verifications.verifyEmailCode).toHaveBeenCalledWith({
		code: "424242",
	});
	expect(mockSignUp.finalize).toHaveBeenCalledTimes(1);
	expect(result.current.error).toBeNull();
});

it("starts one sign-up when the password is submitted twice at once", async () => {
	const { result } = await renderHook(() => useEmailCodeSignIn());
	await act(() => result.current.send(EMAIL));
	await act(async () => {
		const create = result.current.createAccount;
		await Promise.all([
			create(EMAIL, "long-enough-1"),
			create(EMAIL, "long-enough-1"),
		]);
	});
	expect(mockSignUp.password).toHaveBeenCalledTimes(1);
	expect(mockSignUp.verifications.sendEmailCode).toHaveBeenCalledTimes(1);
});

it("retries only the finalize once the code was accepted", async () => {
	const { result } = await atSignUpCode();
	mockSignUp.finalize.mockResolvedValueOnce(apiError("network_error") as never);
	await act(() => result.current.verify("424242"));
	expect(result.current.error).toBe("signUpFailed");
	await act(() => result.current.verify("424242"));
	expect(mockSignUp.verifications.verifyEmailCode).toHaveBeenCalledTimes(1);
	expect(mockSignUp.finalize).toHaveBeenCalledTimes(2);
	expect(result.current.error).toBeNull();
});

it("sends an account Clerk still holds open to the web", async () => {
	const { result } = await atSignUpCode();
	mockSignUp.verifications.verifyEmailCode.mockImplementationOnce(() => {
		mockSignUp.status = "missing_requirements";
		return Promise.resolve(ok);
	});
	await act(() => result.current.verify("424242"));
	expect(result.current.error).toBe("signUpIncomplete");
	expect(mockSignUp.finalize).not.toHaveBeenCalled();
});

it("blames the code only when Clerk says it is wrong", async () => {
	const { result } = await atSignUpCode();
	mockSignUp.verifications.verifyEmailCode.mockResolvedValueOnce(
		apiError("form_code_incorrect") as never,
	);
	await act(() => result.current.verify("111111"));
	expect(result.current.error).toBe("invalidCode");
	mockSignUp.verifications.verifyEmailCode.mockResolvedValueOnce({
		error: new Error("Network request failed"),
	} as never);
	await act(() => result.current.verify("424242"));
	expect(result.current.error).toBe("signUpFailed");
});

it("keeps a new attempt locked when an abandoned request settles", async () => {
	const { result } = await renderHook(() => useEmailCodeSignIn());
	await act(() => result.current.send(EMAIL));
	let settleFirst: (value: typeof ok) => void = () => {};
	mockSignUp.password.mockImplementationOnce(
		() => new Promise((resolve) => (settleFirst = resolve)),
	);
	let first: Promise<void> = Promise.resolve();
	act(() => {
		first = result.current.createAccount(EMAIL, "long-enough-1");
	});
	await act(() => result.current.startOver());
	await act(() => result.current.send(EMAIL));
	let settleSecond: (value: typeof ok) => void = () => {};
	mockSignUp.password.mockImplementationOnce(
		() => new Promise((resolve) => (settleSecond = resolve)),
	);
	let second: Promise<void> = Promise.resolve();
	act(() => {
		second = result.current.createAccount(EMAIL, "long-enough-2");
	});
	await act(async () => {
		settleFirst(ok);
		await first;
	});
	await act(() => result.current.createAccount(EMAIL, "long-enough-3"));
	expect(mockSignUp.password).toHaveBeenCalledTimes(2);
	await act(async () => {
		settleSecond(ok);
		await second;
	});
});
