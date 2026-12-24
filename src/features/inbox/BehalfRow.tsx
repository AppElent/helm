import { fmt } from "@helm/core/i18n";
import { Link } from "@tanstack/react-router";
import { UserRoundCheck } from "lucide-react";
import { buttonClass, Icon } from "../../components/ui";
import { formatTime } from "../../lib/format";
import type { HelmSnapshot } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { behalfAgent, behalfWhat, reversibleRows } from "../answered/behalf";

/**
 * N1 / W5 (designs/delegation/delegation_final.md): a quiet dashed row at
 * the top of Nu while an answer given on your behalf can still be reversed.
 * It never counts toward "{n} wachten op jou"; "Bekijk" opens the "Namens
 * jou" filter of Beantwoord.
 */
export function BehalfRow({
	snapshot,
	now,
}: {
	snapshot: HelmSnapshot;
	now: number;
}) {
	const { messages, locale } = useI18n();
	const rows = reversibleRows(snapshot.behalf, now);
	const [last] = rows;
	if (!last) return null;
	return (
		<section
			aria-label={messages.behalf.filter}
			className="flex items-center gap-3 rounded-[var(--radius-card)] border border-dashed border-line-2 bg-surface px-4 py-3"
		>
			<Icon icon={UserRoundCheck} size={18} className="shrink-0 text-ink-2" />
			<div className="grid min-w-0 flex-1 gap-0.5">
				<span className="text-[14px] leading-5 font-medium text-ink">
					{fmt(messages.behalf.row, { n: rows.length })}
				</span>
				<span className="truncate text-[12.5px] text-ink-3">
					{fmt(messages.behalf.last, {
						what: behalfWhat(last.item, messages),
						agent: behalfAgent(last.answer, messages),
						time: formatTime(last.answer.at, locale),
					})}
				</span>
			</div>
			<Link
				to="/beantwoord"
				search={{ behalf: true }}
				className={buttonClass("secondary", "sm")}
			>
				{messages.behalf.view}
			</Link>
		</section>
	);
}
