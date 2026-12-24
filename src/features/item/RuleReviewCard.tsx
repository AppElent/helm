import { fmt } from "@helm/core/i18n";
import { TIERS } from "@helm/core/model";
import {
	describeChange,
	type ReviewCopy,
	type RuleReviewView,
	reviewChangeRow,
	reviewReason,
} from "@helm/core/rule-review";
import { Link } from "@tanstack/react-router";
import { CircleCheck, Plus } from "lucide-react";
import { Banner, Chip, cx, Icon, SectionLabel } from "../../components/ui";
import { formatDate, formatTime } from "../../lib/format";
import { type Messages, useI18n } from "../../lib/i18n";

export function reviewCopy(messages: Messages): ReviewCopy {
	return {
		...messages.ruleReview,
		sections: messages.sections,
		tiers: Object.fromEntries(
			TIERS.map((t) => [t, messages.triage.risks[t].toLowerCase()]),
		) as ReviewCopy["tiers"],
	};
}

/**
 * The weekly suggestion (APP-1624, delegation_final.md K1–K4): three stats,
 * the change in the setup card's style with its reason, the stale callout,
 * and after a decision what happened, with a link to the rule.
 */
export function RuleReviewCard({ review }: { review: RuleReviewView }) {
	const { messages, locale } = useI18n();
	const m = messages.ruleReview;
	const copy = reviewCopy(messages);
	const { stats, proposal } = review;
	const share =
		stats.answered > 0
			? Math.round((stats.reversed / stats.answered) * 100)
			: 0;
	const row = reviewChangeRow(review, copy);
	const open = review.state === "open";
	const stale = open && review.stale && review.rule !== null;
	const gone = (open || review.state === "obsolete") && review.rule === null;
	const title =
		proposal.op === "widen"
			? m.widen
			: proposal.op === "narrow"
				? m.narrow
				: m.disableTitle;
	return (
		<div className="grid gap-3">
			<ul className="m-0 flex list-none flex-wrap gap-2 p-0 text-[13px]">
				<li>
					<Chip>{fmt(m.answered, { n: stats.answered })}</Chip>
				</li>
				<li>
					<Chip tone={stats.reversed > 0 ? "danger" : "neutral"}>
						{fmt(m.reversed, { n: stats.reversed })}
					</Chip>
				</li>
				<li>
					<Chip>
						{proposal.op === "widen"
							? fmt(m.quietWeeks, { n: stats.quietWeeks })
							: fmt(m.reversedShare, { p: share })}
					</Chip>
				</li>
			</ul>
			{stale ? (
				<Banner
					tone="accent"
					title={m.staleChip}
					body={fmt(m.stale, {
						when: review.ruleUpdatedAt
							? `${formatDate(review.ruleUpdatedAt, locale)} ${formatTime(review.ruleUpdatedAt, locale)}`
							: "",
					})}
				/>
			) : null}
			{gone ? <Banner tone="accent" title={m.ruleGone} /> : null}
			<section
				aria-label={title}
				className={cx(
					"grid gap-3 rounded-[12px] border border-line-2 bg-surface px-4 py-3",
					(stale || gone) && "opacity-60",
				)}
			>
				<SectionLabel aside={row ? m.changed : undefined}>{title}</SectionLabel>
				{row ? (
					<dl className="m-0 grid gap-1 text-sm">
						<dt className="text-xs text-ink-3">{row.field}</dt>
						<dd className="m-0 flex flex-wrap items-center gap-2">
							<span className="text-ink-3 line-through">{row.was}</span>
							<span className="flex items-center gap-1 font-semibold text-ink">
								<Icon icon={Plus} size={14} className="text-ok" />
								{row.becomes}
							</span>
						</dd>
					</dl>
				) : null}
				<p className="m-0 text-[13px] leading-5 text-ink-2">
					{reviewReason(review, copy)}
				</p>
			</section>
			<RuleReviewOutcome review={review} copy={copy} />
			<p className="m-0 text-[12.5px] leading-5 text-ink-3">{m.footer}</p>
		</div>
	);
}

function RuleReviewOutcome({
	review,
	copy,
}: {
	review: RuleReviewView;
	copy: ReviewCopy;
}) {
	const { messages, locale } = useI18n();
	const m = messages.ruleReview;
	if (review.state === "open" || review.state === "obsolete") return null;
	const at = {
		date: formatDate(review.updatedAt, locale),
		time: formatTime(review.updatedAt, locale),
	};
	const { proposal } = review;
	const text =
		review.state === "applied" && proposal.op !== "disable"
			? fmt(proposal.op === "widen" ? m.applied : m.appliedNarrow, {
					...at,
					change: describeChange(review.before, proposal.match, copy),
				})
			: review.state === "kept"
				? fmt(m.kept, at)
				: fmt(m.disabled, at);
	const ok = review.state === "applied";
	return (
		<div
			role="status"
			className={cx(
				"flex gap-2.5 rounded-[var(--radius-card)] border px-4 py-3 text-sm leading-6",
				ok
					? "border-[color-mix(in_srgb,var(--ok)_35%,transparent)] bg-[color-mix(in_srgb,var(--ok)_9%,var(--surface))]"
					: "border-line bg-surface",
			)}
		>
			{ok ? (
				<Icon
					icon={CircleCheck}
					size={17}
					className="mt-0.5 shrink-0 text-ok"
				/>
			) : null}
			<p className="m-0">
				{text}{" "}
				{review.rule ? (
					<Link
						to="/instellingen"
						search={{ tab: "delegation" }}
						className="text-accent-text"
					>
						{m.viewRule}
					</Link>
				) : null}
			</p>
		</div>
	);
}
