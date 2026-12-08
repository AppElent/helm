import type { ReactNode } from "react";
import { Button, CopyField } from "../../components/ui";
import { useI18n } from "../../lib/i18n";

/**
 * The "Webhook toegevoegd" step (W5b): a new callback's signing secret,
 * shown once. Used after adding a webhook in Verbindingen and after an
 * approved setup proposal (APP-1176), one per new callback.
 */
export function WebhookSecret({
	titleId,
	secret,
	context,
	onSaved,
}: {
	titleId: string;
	secret: string;
	/** Above the title: such as "1 van 2 · T3 factory · t3.example.com". */
	context?: ReactNode;
	/** Forget the secret here; only its last four stay. */
	onSaved: () => void;
}) {
	const { messages } = useI18n();
	const copy = messages.prefs.connections.webhook;
	return (
		<>
			<div className="grid gap-1">
				{context ? (
					<p className="m-0 text-[12.5px] text-ink-3">{context}</p>
				) : null}
				<h2 id={titleId} className="m-0 text-[17px] font-semibold">
					{copy.title}
				</h2>
				<p className="m-0 text-sm leading-6 text-ink-2">{copy.body}</p>
			</div>
			<div className="grid gap-1.5">
				<span className="text-[12.5px] font-medium text-ink-2">
					{copy.label}
				</span>
				<CopyField value={secret} />
				<span className="text-[12.5px] text-ink-3">{copy.lost}</span>
			</div>
			<div>
				<Button variant="primary" onClick={onSaved}>
					{copy.saved}
				</Button>
			</div>
		</>
	);
}
