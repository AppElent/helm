import { fmt } from "@helm/core/i18n";
import type { Answer } from "@helm/core/view";
import { UserRoundCheck } from "lucide-react";
import { Chip, Icon, SectionLabel } from "../../components/ui";
import { formatDateTime } from "../../lib/format";
import { useI18n } from "../../lib/i18n";

export function DelegateMark() {
	const { messages } = useI18n();
	return (
		<Chip tone="accent">
			<Icon icon={UserRoundCheck} size={13} />
			{messages.delegationWeb.mark}
		</Chip>
	);
}

export function DelegateAnswer({ answer }: { answer: Answer }) {
	const { messages, locale } = useI18n();
	const copy = messages.delegationWeb;
	if (!answer.delegate) return null;
	return (
		<section className="grid gap-2 [overflow-wrap:anywhere]">
			<SectionLabel>{copy.title}</SectionLabel>
			<div className="grid gap-1 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3">
				<strong className="text-[15px] font-semibold">
					{fmt(copy.chosen, {
						agent: answer.delegate.name,
						answer: answer.choice,
					})}
				</strong>
				<span className="text-[12.5px] text-ink-3">
					{formatDateTime(answer.at, locale)} ·{" "}
					{answer.rule
						? fmt(copy.ruleName, { name: answer.rule.name })
						: copy.ruleDeleted}
					{answer.headSha ? (
						<>
							{" · "}
							<code>{answer.headSha}</code>
						</>
					) : null}
				</span>
				{answer.note ? (
					<p className="m-0 text-sm leading-6 whitespace-pre-wrap text-ink-2">
						{fmt(copy.reason, { reason: answer.note })}
					</p>
				) : null}
			</div>
		</section>
	);
}
