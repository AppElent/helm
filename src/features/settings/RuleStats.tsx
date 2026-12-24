import { fmt } from "@helm/core/i18n";
import { useEffect, useState } from "react";
import { Chip, cx, SectionLabel } from "../../components/ui";
import { formatDate } from "../../lib/format";
import { useHelmApi, useRuleStats } from "../../lib/helm";
import type { Rule, RuleRecentAnswer, RuleStats } from "../../lib/helm/api";
import { type Messages, useI18n } from "../../lib/i18n";

/** A count, with "+" when the server stopped counting (the 1000+ cap). */
export function count(messages: Messages, n: number, capped: boolean) {
	return capped ? fmt(messages.ruleStats.capped, { n }) : String(n);
}

export function thisWeek(stats: RuleStats) {
	return stats.weeks[stats.weeks.length - 1] ?? { answered: 0, reversed: 0 };
}

/**
 * "sinds 3 dec · 12 beantwoord · 1 terug", or the off line (W1, rule card).
 * Until the counts load it shows only the date.
 */
export function ruleStatsLine(
	rule: Rule,
	stats: RuleStats | null | undefined,
	messages: Messages,
	locale: Parameters<typeof formatDate>[1],
) {
	const date = formatDate(rule.disabledAt ?? rule.createdAt, locale);
	if (!stats) {
		const copy = messages.delegationWeb;
		return fmt(rule.disabledAt ? copy.offSince : copy.since, { date });
	}
	const values = {
		n: count(messages, stats.answered, stats.capped),
		r: count(messages, stats.reversed, Boolean(stats.reversedCapped)),
		date,
	};
	return fmt(
		rule.disabledAt
			? messages.ruleStats.offStats
			: messages.ruleStats.sinceStats,
		values,
	);
}

/** The rules table's line under a rule's name. */
export function RuleStatsLine({ rule }: { rule: Rule }) {
	const { messages, locale } = useI18n();
	return <>{ruleStatsLine(rule, useRuleStats(rule._id), messages, locale)}</>;
}

/** The rules table's "this week" cell. */
export function RuleWeekCell({ ruleId }: { ruleId: string }) {
	const { messages } = useI18n();
	const stats = useRuleStats(ruleId);
	if (!stats) return null;
	const week = thisWeek(stats);
	return (
		<>
			{fmt(messages.ruleStats.weekCell, {
				n: count(messages, week.answered, Boolean(week.partial)),
				r: week.reversed,
			})}
		</>
	);
}

/** V4 on web: three stats, four weeks of bars and the newest answers. */
export function RuleStatsPanel({ rule }: { rule: Rule }) {
	const { messages, locale } = useI18n();
	const copy = messages.ruleStats;
	const api = useHelmApi();
	const [answers, setAnswers] = useState<RuleRecentAnswer[] | null>();
	useEffect(() => api.watchRuleAnswers(rule._id, setAnswers), [api, rule._id]);
	const stats = useRuleStats(rule._id);
	if (stats === undefined) return null;
	if (stats === null)
		return (
			<p role="alert" className="m-0 text-sm text-danger">
				{messages.common.error}
			</p>
		);
	const week = thisWeek(stats);
	// Past the cap the answers are a floor: no share that looks exact.
	const pct =
		week.answered > 0 ? Math.round((week.reversed / week.answered) * 100) : 0;
	const share = week.partial ? "–" : `${pct} %`;
	const max = Math.max(1, ...stats.weeks.map((w) => w.answered));
	return (
		<section className="grid gap-4" aria-label={copy.lastWeeks}>
			<dl
				className="m-0 grid grid-cols-3 gap-2"
				aria-label={
					week.partial
						? fmt(copy.a11yStatsCapped, { n: week.answered, r: week.reversed })
						: fmt(copy.a11yStats, {
								n: week.answered,
								r: week.reversed,
								p: pct,
							})
				}
			>
				{[
					[
						copy.thisWeek,
						count(messages, week.answered, Boolean(week.partial)),
					],
					[copy.reversed, String(week.reversed)],
					[copy.reversedShare, share],
				].map(([label, value]) => (
					<div
						key={label}
						className="grid gap-0.5 rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2"
					>
						<dt className="text-xs text-ink-3">{label}</dt>
						<dd
							className={cx(
								"m-0 text-lg font-semibold tabular-nums",
								label === copy.reversed && week.reversed > 0 && "text-danger",
							)}
						>
							{value}
						</dd>
					</div>
				))}
			</dl>
			<div className="grid gap-2">
				<SectionLabel>{copy.lastWeeks}</SectionLabel>
				<ol className="m-0 grid h-20 list-none grid-cols-4 items-end gap-3 p-0">
					{stats.weeks.map((w) => (
						<li
							key={w.label}
							aria-label={fmt(copy.a11yWeek, {
								week: w.label.split("-W")[1] ?? w.label,
								n: w.answered,
								r: w.reversed,
							})}
							className="flex h-full flex-col justify-end"
						>
							<span
								className="flex flex-col justify-end overflow-hidden rounded-t-[4px] bg-surface-3"
								style={{ height: `${(w.answered / max) * 100}%` }}
							>
								<span
									className="bg-danger"
									style={{
										height: `${w.answered ? (w.reversed / w.answered) * 100 : 0}%`,
									}}
								/>
							</span>
						</li>
					))}
				</ol>
				<div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
					<span className="flex items-center gap-3">
						<span className="flex items-center gap-1.5">
							<span className="size-2.5 rounded-sm bg-surface-3" />
							{copy.legendAnswered}
						</span>
						<span className="flex items-center gap-1.5">
							<span className="size-2.5 rounded-sm bg-danger" />
							{copy.legendReversed}
						</span>
					</span>
					<span>
						{fmt(copy.totals, {
							n: count(messages, stats.answered, stats.capped),
							r: count(messages, stats.reversed, Boolean(stats.reversedCapped)),
						})}
					</span>
				</div>
			</div>
			<div className="grid gap-2">
				<SectionLabel>{copy.lastAnswers}</SectionLabel>
				{answers === undefined ? null : answers === null ? (
					<p role="alert" className="m-0 text-sm text-danger">
						{messages.common.error}
					</p>
				) : answers.length === 0 ? (
					<p className="m-0 text-sm text-ink-3">{copy.noAnswers}</p>
				) : (
					<ul className="m-0 grid list-none gap-2 p-0">
						{answers.map((a) => (
							<li
								key={a.id}
								className="grid gap-0.5 rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-[13px]"
							>
								<span className="font-medium text-ink">{a.title}</span>
								<span className="flex flex-wrap items-center gap-1.5 text-ink-2">
									<span className={cx(a.reversed && "text-ink-3 line-through")}>
										{a.choice}
									</span>
									{a.reversed ? (
										<>
											<Chip tone="danger">{copy.reversed}</Chip>
											<span>
												{a.replacement
													? fmt(copy.youChose, { answer: a.replacement })
													: copy.backInNow}
											</span>
										</>
									) : null}
									<span className="text-ink-3">
										· {formatDate(a.at, locale)}
									</span>
								</span>
							</li>
						))}
					</ul>
				)}
			</div>
		</section>
	);
}
