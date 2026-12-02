import { useState } from "react";
import { Panel } from "../../components/ui";
import { useI18n } from "../../lib/i18n";
import { openFeedbackForm } from "../../lib/observability/feedback";

/**
 * Report a problem (docs/standards/issue-reporting.md): opens Sentry's
 * feedback form; web has no shake, so this row is its only entry point.
 */
export function ReportProblem() {
	const { messages } = useI18n();
	const [unavailable, setUnavailable] = useState(false);
	const open = () => {
		setUnavailable(false);
		openFeedbackForm(messages.feedback).catch(() => setUnavailable(true));
	};
	return (
		<Panel>
			<button
				type="button"
				onClick={open}
				className="flex min-h-12 w-full items-center px-4 py-2.5 text-left text-sm text-ink hover:bg-surface-2"
			>
				{messages.feedback.report}
			</button>
			{unavailable ? (
				<p role="alert" className="m-0 px-4 pb-3 text-[12.5px] text-danger">
					{messages.feedback.unavailable}
				</p>
			) : null}
		</Panel>
	);
}
