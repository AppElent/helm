import { useSignIn } from "@clerk/expo";
import { useCallback, useRef, useState } from "react";
import type { Messages } from "../../../i18n";
import { pickSecondFactor, type SecondFactor } from "./sign-in-input";

type ErrorKey = keyof Messages["auth"]["errors"];

/** What the screen asks for next. */
export type SignInStep =
	| { kind: "email" }
	| { kind: "code" }
	| { kind: "secondFactor"; strategy: SecondFactor };

/**
 * Passwordless sign-in: email a code, then trade it for a session. Clerk
 * Core 3 calls resolve to `{ error }`. An account with two-step verification
 * answers `needs_second_factor`; the app then asks for that code too. Only a
 * `complete` sign-in is finalized, and only for the attempt still on screen.
 */
export function useEmailCodeSignIn() {
	const { signIn } = useSignIn();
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
			setBusy(false);
			if (sent.error) {
				setError("failed");
				return;
			}
			setStep({ kind: "code" });
		},
		[signIn],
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
		[signIn, step, finish],
	);

	const startOver = useCallback(async () => {
		attempt.current += 1;
		setBusy(false);
		setError(null);
		setStep({ kind: "email" });
		await signIn.reset();
	}, [signIn]);

	return { busy, error, setError, step, send, verify, startOver };
}
