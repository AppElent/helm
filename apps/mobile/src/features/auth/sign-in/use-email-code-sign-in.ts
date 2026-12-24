import { useSignIn, useSignUp } from "@clerk/expo";
import { useCallback, useRef, useState } from "react";
import type { Messages } from "../../../i18n";
import {
	isUnknownAccount,
	pickSecondFactor,
	type SecondFactor,
	signUpErrorKey,
} from "./sign-in-input";

type ErrorKey = keyof Messages["auth"]["errors"];

/** What the screen asks for next. */
export type SignInStep =
	| { kind: "email" }
	| { kind: "code" }
	| { kind: "secondFactor"; strategy: SecondFactor }
	| { kind: "newPassword" }
	| { kind: "signUpCode" };

/**
 * Passwordless sign-in: email a code, then trade it for a session. Clerk
 * Core 3 calls resolve to `{ error }`. An account with two-step verification
 * answers `needs_second_factor`; the app then asks for that code too. Only a
 * `complete` sign-in is finalized, and only for the attempt still on screen.
 *
 * An email without an AppElent account becomes a sign-up (APP-2172): the
 * shared Clerk instance requires a password for new accounts, so the app asks
 * for one, then for the code Clerk mails to verify the address.
 */
export function useEmailCodeSignIn() {
	const { signIn } = useSignIn();
	const { signUp } = useSignUp();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<ErrorKey | null>(null);
	const [step, setStep] = useState<SignInStep>({ kind: "email" });
	// Bumped by startOver, so a verification still in flight cannot finish
	// the attempt the reader already abandoned.
	const attempt = useRef(0);

	const send = useCallback(
		async (email: string) => {
			setBusy(true);
			setError(null);
			await signIn.reset();
			const sent = await signIn.emailCode.sendCode({
				emailAddress: email.trim(),
			});
			if (sent.error && isUnknownAccount(sent.error)) {
				await signUp.reset();
				setBusy(false);
				setStep({ kind: "newPassword" });
				return;
			}
			setBusy(false);
			if (sent.error) {
				setError("failed");
				return;
			}
			setStep({ kind: "code" });
		},
		[signIn, signUp],
	);

	const createAccount = useCallback(
		async (email: string, password: string) => {
			const current = attempt.current;
			setBusy(true);
			setError(null);
			const created = await signUp.password({
				emailAddress: email.trim(),
				password,
			});
			if (current !== attempt.current) return;
			if (created.error) {
				setBusy(false);
				setError(signUpErrorKey(created.error));
				return;
			}
			const sent = await signUp.verifications.sendEmailCode();
			if (current !== attempt.current) return;
			setBusy(false);
			if (sent.error) {
				setError("signUpFailed");
				return;
			}
			setStep({ kind: "signUpCode" });
		},
		[signUp],
	);

	const finishSignUp = useCallback(
		async (current: number) => {
			if (signUp.status !== "complete") {
				setError("signUpFailed");
				return;
			}
			const finalized = await signUp.finalize();
			if (finalized.error && current === attempt.current) {
				setError("signUpFailed");
			}
		},
		[signUp],
	);

	const finish = useCallback(
		async (current: number) => {
			if (signIn.status === "needs_second_factor") {
				const strategy = pickSecondFactor(signIn.supportedSecondFactors ?? []);
				if (!strategy) {
					setError("secondFactorUnsupported");
					return;
				}
				const sent =
					strategy === "phone_code"
						? await signIn.mfa.sendPhoneCode()
						: strategy === "email_code"
							? await signIn.mfa.sendEmailCode()
							: { error: null };
				if (current !== attempt.current) return;
				if (sent.error) {
					setError("failed");
					return;
				}
				setStep({ kind: "secondFactor", strategy });
				return;
			}
			if (signIn.status !== "complete") {
				setError("failed");
				return;
			}
			const finalized = await signIn.finalize();
			if (finalized.error && current === attempt.current) setError("failed");
		},
		[signIn],
	);

	const verify = useCallback(
		async (code: string) => {
			const current = attempt.current;
			setBusy(true);
			setError(null);
			if (step.kind === "signUpCode") {
				const verified = await signUp.verifications.verifyEmailCode({ code });
				if (current !== attempt.current) return;
				if (verified.error) setError("invalidCode");
				else await finishSignUp(current);
				if (current === attempt.current) setBusy(false);
				return;
			}
			const verified =
				step.kind === "secondFactor"
					? step.strategy === "totp"
						? await signIn.mfa.verifyTOTP({ code })
						: step.strategy === "phone_code"
							? await signIn.mfa.verifyPhoneCode({ code })
							: await signIn.mfa.verifyEmailCode({ code })
					: await signIn.emailCode.verifyCode({ code });
			if (current !== attempt.current) return;
			if (verified.error) {
				setError("invalidCode");
			} else {
				await finish(current);
			}
			if (current === attempt.current) setBusy(false);
		},
		[signIn, signUp, step, finish, finishSignUp],
	);

	const startOver = useCallback(async () => {
		attempt.current += 1;
		setBusy(false);
		setError(null);
		setStep({ kind: "email" });
		await signIn.reset();
		await signUp.reset();
	}, [signIn, signUp]);

	return {
		busy,
		error,
		setError,
		step,
		send,
		createAccount,
		verify,
		startOver,
	};
}
