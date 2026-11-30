import { useSignIn } from "@clerk/expo";
import { useCallback, useState } from "react";
import type { Messages } from "../../../i18n";

type ErrorKey = keyof Messages["auth"]["errors"];

/**
 * Passwordless sign-in: email a code, then trade it for a session. Clerk
 * Core 3 calls resolve to `{ error }`; a verified code still needs
 * `finalize()` before `isSignedIn` flips and the gate moves on.
 */
export function useEmailCodeSignIn() {
	const { signIn } = useSignIn();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<ErrorKey | null>(null);

	const send = useCallback(
		async (email: string): Promise<boolean> => {
			setBusy(true);
			setError(null);
			await signIn.reset();
			const sent = await signIn.emailCode.sendCode({
				emailAddress: email.trim(),
			});
			setBusy(false);
			if (sent.error) {
				setError("failed");
				return false;
			}
			return true;
		},
		[signIn],
	);

	const verify = useCallback(
		async (code: string): Promise<boolean> => {
			setBusy(true);
			setError(null);
			const verified = await signIn.emailCode.verifyCode({ code });
			if (verified.error) {
				setError("invalidCode");
				setBusy(false);
				return false;
			}
			if (signIn.status !== "complete") {
				setError("failed");
				setBusy(false);
				return false;
			}
			const finalized = await signIn.finalize();
			if (finalized.error) {
				setError("failed");
				setBusy(false);
				return false;
			}
			return true;
		},
		[signIn],
	);

	const startOver = useCallback(async () => {
		setError(null);
		await signIn.reset();
	}, [signIn]);

	return { busy, error, setError, send, verify, startOver };
}
