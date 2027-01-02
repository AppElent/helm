import { useEffect, useId, useState } from "react";
import { Button, Modal, Panel } from "../../components/ui";
import { useHelmApi } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { useAnswerQueue } from "../answering/answer-queue";
import { SettingRow } from "./Settings";

type Action = "load" | "clear";

/**
 * Testdata (APP-2270, docs/standards/test-data.md): load and clear marked
 * test items. Shown only when `testData.availability` says this account is
 * on `TEST_DATA_EMAILS`; Convex checks it again on every load and clear.
 */
export function TestData() {
	const { messages } = useI18n();
	const copy = messages.testData;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const titleId = useId();
	const [available, setAvailable] = useState(false);
	const [confirming, setConfirming] = useState<Action | null>(null);
	const [busy, setBusy] = useState<Action | null>(null);
	const [error, setError] = useState(false);

	useEffect(() => api.watchTestData(setAvailable), [api]);

	if (!available) return null;

	const run = async (action: Action) => {
		setConfirming(null);
		setError(false);
		setBusy(action);
		try {
			if (action === "load") await api.loadTestData();
			else await api.clearTestData();
			queue.notify(action === "load" ? copy.loaded : copy.cleared);
		} catch {
			setError(true);
		} finally {
			setBusy(null);
		}
	};

	return (
		<Panel title={copy.title}>
			<p className="m-0 px-4 pt-3 text-[12.5px] leading-5 text-ink-3">
				{copy.description}
			</p>
			<SettingRow label={copy.load}>
				<Button
					size="sm"
					disabled={busy !== null}
					onClick={() => setConfirming("load")}
				>
					{busy === "load" ? copy.loading : copy.load}
				</Button>
			</SettingRow>
			<SettingRow label={copy.clear}>
				<Button
					size="sm"
					variant="danger"
					disabled={busy !== null}
					onClick={() => setConfirming("clear")}
				>
					{busy === "clear" ? copy.clearing : copy.clear}
				</Button>
			</SettingRow>
			{error ? (
				<p role="alert" className="m-0 px-4 pb-3 text-[12.5px] text-danger">
					{copy.failed}
				</p>
			) : null}
			<Modal
				open={confirming !== null}
				onClose={() => setConfirming(null)}
				labelledBy={titleId}
			>
				<h2 id={titleId} className="m-0 text-[17px] font-semibold">
					{confirming === "clear"
						? copy.clearConfirmTitle
						: copy.loadConfirmTitle}
				</h2>
				<p className="m-0 text-sm leading-6 text-ink-2">
					{confirming === "clear"
						? copy.clearConfirmBody
						: copy.loadConfirmBody}
				</p>
				<div className="flex gap-2">
					<Button
						variant={confirming === "clear" ? "danger" : "primary"}
						onClick={() => confirming && void run(confirming)}
					>
						{confirming === "clear" ? copy.clearConfirm : copy.loadConfirm}
					</Button>
					<Button variant="ghost" onClick={() => setConfirming(null)}>
						{copy.cancel}
					</Button>
				</div>
			</Modal>
		</Panel>
	);
}
