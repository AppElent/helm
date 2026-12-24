import { Panel } from "../../components/ui";
import { useI18n } from "../../lib/i18n";
import { useReport } from "../feedback/ReportDialog";

/**
 * Report a problem or idea (docs/standards/issue-reporting.md): the Settings
 * row next to Melden in the navigation (APP-1834). Both ask Probleem or
 * Verbetering first, then open Sentry's feedback form.
 */
export function ReportProblem() {
	const { messages } = useI18n();
	const report = useReport("settings");
	return (
		<Panel>
			<button
				type="button"
				onClick={report.start}
				className="flex min-h-12 w-full items-center px-4 py-2.5 text-left text-sm text-ink hover:bg-surface-2"
			>
				{messages.feedback.row}
			</button>
			{report.dialog}
		</Panel>
	);
}
