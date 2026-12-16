import { errorMessage, serverErrorCode } from "@helm/core/errors";
import { RECENT_SIGN_IN_KINDS, type Section } from "@helm/core/model";
import { useEffect, useId, useRef, useState } from "react";
import { Button, Modal } from "../../components/ui";
import { useI18n } from "../../lib/i18n";
import { useSession } from "../../lib/session";

export const sensitiveSection = (section: Section) =>
	RECENT_SIGN_IN_KINDS.some((kind) => kind === section);

type Operation = {
	run: (token?: string) => Promise<void>;
	confirmation?: string;
};

/** The server can require a newer token even if Clerk still reports a recent sign-in. */
export function useRuleAction() {
	const session = useSession();
	const { messages } = useI18n();
	const [busy, setBusy] = useState(false);
	const [verifying, setVerifying] = useState(false);
	const [error, setError] = useState<string>();
	const [confirm, setConfirm] = useState<Operation>();
	const title = useId();
	// Signing out or changing accounts unmounts this editor. Never submit the
	// previous account's draft when a pending Clerk request completes later.
	const active = useRef(false);
	useEffect(() => {
		active.current = true;
		return () => {
			active.current = false;
		};
	}, []);

	async function start(operation: Operation, verify = false) {
		if (busy) return;
		setError(undefined);
		if (operation.confirmation && !verify && !session.recentSignInAt()) {
			setConfirm(operation);
			return;
		}
		setBusy(true);
		setConfirm(undefined);
		try {
			if (verify) {
				// A native dialog in the top layer would block Clerk's sign-in modal.
				setVerifying(true);
				if (!(await session.confirmIdentity())) {
					setError(messages.answering.confirmFailed);
					return;
				}
			}
			setVerifying(false);
			const token = operation.confirmation
				? await session.sessionToken()
				: undefined;
			if (operation.confirmation && !token) {
				setError(messages.serverErrors.recentSignInRequired);
				return;
			}
			if (active.current) await operation.run(token);
		} catch (caught) {
			if (
				!verify &&
				operation.confirmation &&
				serverErrorCode(caught) === "recentSignInRequired"
			)
				setConfirm(operation);
			else setError(errorMessage(messages, caught, messages.common.error));
		} finally {
			setVerifying(false);
			setBusy(false);
		}
	}
	const dialog = (
		<Modal
			open={!!confirm}
			onClose={() => setConfirm(undefined)}
			labelledBy={title}
		>
			<h2 id={title} className="m-0 text-base font-semibold">
				{messages.answering.confirmTitle}
			</h2>
			<p className="m-0 text-sm text-ink-2">{confirm?.confirmation}</p>
			<div className="flex flex-wrap gap-2">
				<Button
					variant="primary"
					onClick={() => confirm && void start(confirm, true)}
				>
					{messages.answering.continue}
				</Button>
				<Button variant="ghost" onClick={() => setConfirm(undefined)}>
					{messages.answering.cancel}
				</Button>
			</div>
		</Modal>
	);
	return { start, busy, verifying, error, dialog };
}
