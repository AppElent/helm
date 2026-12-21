import { fmt, plural } from "@helm/core/i18n";
import {
	SETUP_COLLAPSED_ROWS,
	type SetupActionChip,
	type SetupMark,
	type SetupProposal,
	type SetupRow,
	setupActionLabel,
	setupCardState,
	setupCounts,
	setupGroupCount,
	setupRowSentence,
	setupRows,
} from "@helm/core/setup";
import { Link } from "@tanstack/react-router";
import {
	CircleCheck,
	type LucideIcon,
	Pencil,
	Plus,
	Power,
	TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { cx, Icon, SectionLabel } from "../../components/ui";
import { formatDate, formatTime } from "../../lib/format";
import { type Messages, useI18n } from "../../lib/i18n";

/**
 * A setup proposal's change (APP-1176, designs/item/setup-proposal_final.md
 * choice 1A): Verbindingen, then Routes, each row with a mark and a word,
 * and the same action chips as Routes (W6). Shown after the summary.
 */
export function SetupCard({ proposal }: { proposal: SetupProposal }) {
	const { messages, locale } = useI18n();
	const [expanded, setExpanded] = useState(false);
	const state = setupCardState(proposal);
	const rows = setupRows(proposal, messages, locale);
	const shown = expanded ? rows : rows.slice(0, SETUP_COLLAPSED_ROWS);
	const counts = setupCounts(proposal.change);
	const groups = [
		{
			key: "connections" as const,
			label: messages.setup.connections,
			count: setupGroupCount(messages, { added: counts.connectionsAdded }),
		},
		{
			key: "routes" as const,
			label: messages.setup.routes,
			count: setupGroupCount(messages, {
				added: counts.routesAdded,
				changed: counts.routesChanged,
				disabled: counts.routesDisabled,
			}),
		},
	];
	return (
		<div className="grid gap-3">
			{state === "stale" && proposal.stale ? (
				<StaleCallout proposal={proposal} />
			) : null}
			<section
				aria-label={plural(locale, counts.total, messages.setup.changes)}
				className={cx(
					"grid gap-4 rounded-[12px] border border-line-2 bg-surface px-4 py-3",
					(state === "stale" || state === "rejected") && "opacity-60",
				)}
			>
				{groups.map((group) => {
					const list = shown.filter((row) => row.group === group.key);
					if (list.length === 0) return null;
					return (
						<div key={group.key} className="grid gap-2">
							<SectionLabel aside={group.count}>{group.label}</SectionLabel>
							<ul className="m-0 grid list-none gap-2.5 p-0">
								{list.map((row) => (
									<Row key={row.key} row={row} messages={messages} />
								))}
							</ul>
						</div>
					);
				})}
				{rows.length > shown.length ? (
					<button
						type="button"
						onClick={() => setExpanded(true)}
						className="justify-self-start text-[13px] font-medium text-accent-text underline-offset-2 hover:underline"
					>
						{fmt(messages.setup.showAll, { n: rows.length })}
					</button>
				) : null}
			</section>
			{state === "applied" && proposal.applied ? (
				<Outcome
					tone="ok"
					title={messages.setup.appliedTitle}
					body={fmt(messages.setup.applied, {
						date: formatDate(proposal.applied.at, locale),
						time: formatTime(proposal.applied.at, locale),
						connections: plural(
							locale,
							proposal.applied.connections.length,
							messages.setup.appliedConnections,
						),
						routes: plural(
							locale,
							proposal.applied.routes.length,
							messages.setup.appliedRoutes,
						),
					})}
					links
				/>
			) : null}
		</div>
	);
}

const MARKS: Record<SetupMark, { icon: LucideIcon; tone: string }> = {
	added: {
		icon: Plus,
		tone: "bg-[color-mix(in_srgb,var(--ok)_14%,transparent)] text-ok",
	},
	changed: { icon: Pencil, tone: "bg-accent-soft text-accent-text" },
	disabled: { icon: Power, tone: "bg-surface-2 text-ink-2" },
};

function Row({ row, messages }: { row: SetupRow; messages: Messages }) {
	const mark = MARKS[row.mark];
	const word = messages.setup[row.mark];
	return (
		<li className="flex items-start gap-2.5">
			<span className="sr-only">{setupRowSentence(messages, row)}</span>
			<span
				aria-hidden="true"
				className={cx(
					"mt-px grid size-[22px] shrink-0 place-items-center rounded-[6px]",
					mark.tone,
				)}
			>
				<Icon icon={mark.icon} size={13} />
			</span>
			<div aria-hidden="true" className="grid min-w-0 flex-1 gap-1">
				<div className="flex flex-wrap items-center gap-1.5">
					<span className="text-[14px] font-semibold text-ink">{row.name}</span>
					<span
						className={cx(
							"rounded-md px-1.5 py-0.5 text-[11.5px] leading-4 font-medium",
							mark.tone,
						)}
					>
						{word}
					</span>
				</div>
				{row.group === "connections" ? (
					<>
						<code className="font-mono text-[12.5px] break-all text-ink-2">
							{row.url}
						</code>
						<span className="text-[12.5px] text-ink-3">
							{row.secretHint
								? fmt(messages.setup.secretKept, { last4: row.secretHint })
								: messages.setup.secretLater}
						</span>
					</>
				) : (
					<>
						<MatchLine row={row} messages={messages} />
						<RouteBody row={row} messages={messages} />
					</>
				)}
			</div>
		</li>
	);
}

/** Which items the route takes; a changed match is accented, with what it was. */
function MatchLine({
	row,
	messages,
}: {
	row: Extract<SetupRow, { group: "routes" }>;
	messages: Messages;
}) {
	return (
		<span className="text-[12.5px] text-ink-2">
			<span className={cx(row.matchWas && "font-semibold text-accent-text")}>
				{fmt(messages.setup.matchFor, { match: row.match })}
			</span>
			{row.matchWas ? (
				<span className="text-ink-3">
					{" · "}
					{fmt(messages.setup.was, { value: row.matchWas })}
				</span>
			) : null}
		</span>
	);
}

function RouteBody({
	row,
	messages,
}: {
	row: Extract<SetupRow, { group: "routes" }>;
	messages: Messages;
}) {
	return (
		<div className="flex flex-wrap items-start gap-x-4 gap-y-1">
			<div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
				{row.mark === "disabled" ? (
					<span className="text-[13px] text-ink-2">
						{fmt(messages.setup.noLongerSends, {
							connection: row.noLongerSends ?? "",
						})}
					</span>
				) : row.actions.length === 0 ? (
					<span className="text-[13px] text-ink-3">
						{messages.setup.noActions}
					</span>
				) : (
					row.actions.map((action) => (
						<ActionChip
							key={`${action.type}|${action.target}|${action.template}|${action.diff}`}
							action={action}
							messages={messages}
						/>
					))
				)}
			</div>
			{row.was ? (
				<span className="hidden max-w-[40%] text-[12.5px] text-ink-3 sm:block">
					{fmt(messages.setup.was, { value: row.was })}
				</span>
			) : null}
		</div>
	);
}

function ActionChip({
	action,
	messages,
}: {
	action: SetupActionChip;
	messages: Messages;
}) {
	return (
		<span
			className={cx(
				"inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] leading-4",
				action.diff === "kept" && "bg-surface-2 text-ink-2",
				action.diff === "added" &&
					"bg-[color-mix(in_srgb,var(--ok)_14%,transparent)] font-semibold text-ok",
				action.diff === "removed" &&
					"bg-[color-mix(in_srgb,var(--danger)_14%,transparent)] text-danger line-through",
			)}
		>
			{action.diff === "added" ? <Icon icon={Plus} size={12} /> : null}
			{setupActionLabel(messages, action)}
		</span>
	);
}

function StaleCallout({ proposal }: { proposal: SetupProposal }) {
	const { messages, locale } = useI18n();
	const stale = proposal.stale;
	if (!stale) return null;
	const m = messages.setup;
	const [title, body] =
		stale.reason === "routeChanged"
			? [
					m.staleRouteTitle,
					fmt(m.staleRoute, {
						route: stale.name,
						date: stale.at ? formatDate(stale.at, locale) : "",
						time: stale.at ? formatTime(stale.at, locale) : "",
					}),
				]
			: stale.reason === "connectionChanged"
				? [
						m.staleConnectionTitle,
						fmt(m.staleConnection, { connection: stale.name }),
					]
				: [m.staleNameTitle, fmt(m.staleName, { name: stale.name })];
	return (
		<div
			role="status"
			className="flex gap-2.5 rounded-[var(--radius-card)] border border-accent bg-accent-soft px-4 py-3 text-sm leading-6"
		>
			<Icon
				icon={TriangleAlert}
				size={17}
				className="mt-0.5 shrink-0 text-accent-text"
			/>
			<p className="m-0">
				<strong className="font-semibold">{title}</strong> {body}
			</p>
		</div>
	);
}

/** Toegepast (ok) or Afgewezen (neutral), in Beantwoord. */
export function Outcome({
	tone,
	title,
	body,
	links,
}: {
	tone: "ok" | "neutral";
	title: string;
	body: string;
	links?: boolean;
}) {
	const { messages } = useI18n();
	return (
		<div
			className={cx(
				"flex gap-2.5 rounded-[var(--radius-card)] border px-4 py-3 text-sm leading-6",
				tone === "ok"
					? "border-[color-mix(in_srgb,var(--ok)_35%,transparent)] bg-[color-mix(in_srgb,var(--ok)_9%,var(--surface))]"
					: "border-line bg-surface",
			)}
		>
			{tone === "ok" ? (
				<Icon
					icon={CircleCheck}
					size={17}
					className="mt-0.5 shrink-0 text-ok"
				/>
			) : null}
			<p className="m-0">
				<strong className="font-semibold">{title}</strong> {body}
				{links ? (
					<>
						{" "}
						<Link
							to="/instellingen"
							search={{ tab: "connections" }}
							className="text-accent-text"
						>
							{messages.setup.connections}
						</Link>
						{" · "}
						<Link
							to="/instellingen"
							search={{ tab: "routes" }}
							className="text-accent-text"
						>
							{messages.setup.routes}
						</Link>
					</>
				) : null}
			</p>
		</div>
	);
}
