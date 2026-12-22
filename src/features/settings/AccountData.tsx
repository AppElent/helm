import {
	accountExportFileName,
	collectAccountExport,
	deleteAllAccountData,
	PRIVACY_PATH,
} from "@helm/core/account";
import { serverErrorCode } from "@helm/core/errors";
import { useId, useState } from "react";
import { Button, Modal, Panel } from "../../components/ui";
import { useHelmApi } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { useSession } from "../../lib/session";
import { SettingRow } from "./Settings";

/** Saves the export as a JSON file through a temporary link. */
function download(content: unknown, fileName: string) {
	const blob = new Blob([JSON.stringify(content, null, 2)], {
		type: "application/json",
	});
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = fileName;
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Je gegevens (APP-1953): download everything Helm stores about you, delete
 * your Helm data, and the privacy policy. Deleting asks to confirm, then for
 * a sign-in in the last five minutes, and signs out once done.
 */
export function AccountData() {
	const { messages } = useI18n();
	const copy = messages.accountData;
	const api = useHelmApi();
	const session = useSession();
	const titleId = useId();
	const [busy, setBusy] = useState<"export" | "delete" | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [confirming, setConfirming] = useState(false);

	const exportData = async () => {
		setError(null);
		const expectedSubject = session.userId;
		if (!expectedSubject) {
			setError(copy.exportFailed);
			return;
		}
		setBusy("export");
		try {
			const file = await collectAccountExport((cursor) =>
				api.exportPage({ expectedSubject, cursor }),
			);
			download(file, accountExportFileName());
		} catch {
			setError(copy.exportFailed);
		} finally {
			setBusy(null);
		}
	};

	const deleteData = async () => {
		setConfirming(false);
		setError(null);
		const expectedSubject = session.userId;
		if (!expectedSubject) {
			setError(copy.deleteFailed);
			return;
		}
		if (!session.recentSignInAt() && !(await session.confirmIdentity())) return;
		// Once a batch has returned, rows are gone: a later failure says so.
		let deletedSome = false;
		const run = () =>
			deleteAllAccountData(
				async () => {
					const sessionToken = await session.sessionToken();
					if (!sessionToken) throw new Error("signed out");
					return await api.deleteData({ expectedSubject, sessionToken });
				},
				() => {
					deletedSome = true;
				},
			);
		setBusy("delete");
		try {
			try {
				await run();
			} catch (caught) {
				// The cached sign-in age can be stale, or the sign-in can expire
				// halfway: confirm once more and continue where it stopped.
				if (serverErrorCode(caught) !== "recentSignInRequired") throw caught;
				if (!(await session.confirmIdentity())) throw caught;
				await run();
			}
			session.signOut();
		} catch (caught) {
			const code = serverErrorCode(caught);
			const reason =
				code === "accountChanged"
					? messages.serverErrors.accountChanged
					: code === "recentSignInRequired"
						? copy.recentSignInNeeded
						: undefined;
			// What an earlier batch deleted stays said, whatever stopped it.
			setError(
				deletedSome
					? [copy.deletePartial, reason].filter(Boolean).join(" ")
					: (reason ?? copy.deleteFailed),
			);
		} finally {
			setBusy(null);
		}
	};

	return (
		<Panel title={copy.title}>
			<SettingRow label={copy.exportRow} hint={copy.exportHint}>
				<Button
					size="sm"
					disabled={busy !== null}
					onClick={() => void exportData()}
				>
					{busy === "export" ? copy.exporting : copy.exportRow}
				</Button>
			</SettingRow>
			<SettingRow label={copy.deleteRow} hint={copy.deleteHint}>
				<Button
					size="sm"
					variant="danger"
					disabled={busy !== null}
					onClick={() => setConfirming(true)}
				>
					{busy === "delete" ? copy.deleting : copy.deleteRow}
				</Button>
			</SettingRow>
			{error ? (
				<p role="alert" className="m-0 px-4 pb-3 text-[12.5px] text-danger">
					{error}
				</p>
			) : null}
			<a
				href={PRIVACY_PATH}
				className="flex min-h-12 items-center px-4 py-2.5 text-sm text-ink no-underline hover:bg-surface-2"
			>
				{messages.privacy.link}
			</a>
			<Modal
				open={confirming}
				onClose={() => setConfirming(false)}
				labelledBy={titleId}
			>
				<h2 id={titleId} className="m-0 text-[17px] font-semibold">
					{copy.confirmTitle}
				</h2>
				<p className="m-0 text-sm leading-6 text-ink-2">{copy.confirmBody}</p>
				<div className="flex gap-2">
					<Button variant="danger" onClick={() => void deleteData()}>
						{copy.confirm}
					</Button>
					<Button variant="ghost" onClick={() => setConfirming(false)}>
						{copy.cancel}
					</Button>
				</div>
			</Modal>
		</Panel>
	);
}
