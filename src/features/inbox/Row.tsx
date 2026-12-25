import { fmt } from "@helm/core/i18n";
import { type InboxRow, oneTapOptions, type RowStack } from "@helm/core/inbox";
import {
	itemName,
	moreText,
	rowIssues,
	rowIssuesLabel,
} from "@helm/core/issue-refs";
import { promptPreview } from "@helm/core/model";
import { rowTitle, stackWaitText } from "@helm/core/phone-inbox";
import {
	type SetupProposal,
	setupChangesText,
	setupCounts,
} from "@helm/core/setup";
import { allOk } from "@helm/core/test-checks";
import {
	type Item,
	prHead,
	type TriageIssue,
	unsureText,
} from "@helm/core/view";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ExternalLink, Timer } from "lucide-react";
import { useId, useState } from "react";
import {
	AppDot,
	Button,
	buttonClass,
	Chip,
	cx,
	Icon,
	SECTION_ICONS,
	SectionTile,
} from "../../components/ui";
import { formatWait } from "../../lib/format";
import type { HelmSnapshot } from "../../lib/helm";
import { useI18n, useMessages } from "../../lib/i18n";
import { safeExternalUrl } from "../../lib/url";
import { durationText } from "../answered/behalf";
import { type Choice, useAnswerQueue } from "../answering/answer-queue";
import type { ListSource } from "./rows";

/**
 * One row of Nu or a section (designs/helm_final.md "Row anatomy"): the
 * section tile, the title, a meta line (issues · app · wait), and on the right
 * one tap with the recommendation or "Bekijk". The whole row opens the item;
 * the buttons sit above that link.
 */
const rowBase =
	"relative flex gap-3 border-b border-line px-4 py-3.5 sm:px-5 hover:bg-surface-2/60 has-[a[data-row-link]:focus-visible]:bg-surface-2";

export function Row({
	row,
	snapshot,
	from,
	now,
	selectedId,
}: {
	row: InboxRow;
	snapshot: HelmSnapshot;
	from: ListSource;
	now: number;
	selectedId?: string;
}) {
	return row.type === "item" ? (
		<ItemRow
			item={row.item}
			snapshot={snapshot}
			from={from}
			now={now}
			selected={selectedId === row.id}
		/>
	) : (
		<IssueRow issue={row.issue} now={now} />
	);
}

/**
 * The issues a row belongs to (APP-1993): the first key and "+3", in a chip
 * so they stand out from the rest of the meta line.
 */
export function IssueChip({
	issues,
	descriptionId,
}: {
	issues: { first: string; more: number };
	/** Lets the row link name the issues as its description. */
	descriptionId?: string;
}) {
	const { issueRefs } = useMessages();
	return (
		<span className="inline-flex max-w-full">
			<span id={descriptionId} className="sr-only">
				{rowIssuesLabel(issues, issueRefs)}
			</span>
			<Chip>
				<span
					aria-hidden="true"
					className="truncate font-mono text-[12px] text-ink"
				>
					{issues.first}
				</span>
				{issues.more > 0 ? (
					<span aria-hidden="true" className="tabular-nums">
						{moreText(issues.more, issueRefs)}
					</span>
				) : null}
			</Chip>
		</span>
	);
}

function Meta({
	issues,
	issuesId,
	app,
	createdAt,
	now,
	children,
}: {
	issues?: { first: string; more: number };
	issuesId?: string;
	app?: string;
	createdAt: number;
	now: number;
	children?: React.ReactNode;
}) {
	const { row } = useMessages();
	const wait = formatWait(createdAt, now, row);
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-3">
			{issues ? <IssueChip issues={issues} descriptionId={issuesId} /> : null}
			{app ? <AppDot app={app} /> : null}
			{issues || app ? <span aria-hidden="true">·</span> : null}
			<span
				className={cx(
					"tabular-nums",
					wait.overdue && "font-medium text-danger",
				)}
			>
				{wait.text}
			</span>
			{children}
		</div>
	);
}

/** A setup proposal's row (APP-1176): "instellen", its changes, "verouderd". */
function SetupMeta({ proposal }: { proposal: SetupProposal | undefined }) {
	const { messages, locale } = useI18n();
	if (!proposal) return null;
	return (
		<>
			<Chip>{messages.setup.kindChip}</Chip>
			<span>
				{setupChangesText(locale, messages, setupCounts(proposal.change).total)}
			</span>
			{proposal.state === "open" && proposal.stale ? (
				<Chip tone="danger">{messages.setup.staleChip}</Chip>
			) : null}
		</>
	);
}

export function ItemRow({
	item,
	snapshot,
	from,
	now,
	selected,
}: {
	item: Item;
	snapshot: HelmSnapshot;
	from: ListSource;
	now: number;
	selected: boolean;
}) {
	const { row, issueRefs, behalf } = useMessages();
	const queue = useAnswerQueue();
	const taps =
		item.checks && (selected || queue.roundDrafts.has(item.id))
			? null
			: oneTapOptions(item, snapshot.prStatus[item.id]);
	// A running default answer (N1): "auto 47 min" until Helm answers.
	const autoAt =
		item.defaultAnswer?.ruleId && item.defaultAnswer.at
			? item.defaultAnswer.at
			: undefined;
	const issues = rowIssues(item.refs);
	const issuesId = useId();
	// Prompts look alike by title: show the command or plan (APP-1838).
	const preview = promptPreview(item);
	const choose = (optionId: string, label: string) => {
		if (item.checks && queue.roundDrafts.has(item.id)) return;
		const choice: Choice = {
			kind: "item",
			checkResults: item.checks ? allOk(item.checks) : undefined,
			itemId: item.id,
			optionId,
			label,
			name: itemName(item, issueRefs),
			section: item.section,
			version: item.version,
			headSha: prHead(item),
		};
		queue.choose(choice);
	};
	return (
		<li className={cx(rowBase, selected && "bg-selected")}>
			<SectionTile
				icon={
					SECTION_ICONS[
						item.kind === "datamodel" ||
						item.kind === "setup" ||
						item.kind === "ruleReview" ||
						item.kind === "plan" ||
						item.kind === "permission"
							? item.kind
							: item.section
					]
				}
				accent={item.blocksWork}
			/>
			<div className="grid min-w-0 flex-1 gap-1">
				<Link
					to="/i/$itemId"
					params={{ itemId: item.id }}
					search={{ from }}
					data-row-link
					aria-current={selected ? "page" : undefined}
					aria-describedby={issues ? issuesId : undefined}
					className="text-[14.5px] leading-5 font-medium text-ink no-underline outline-none after:absolute after:inset-0"
				>
					{rowTitle(item.title, issues?.first ?? "")}
				</Link>
				{preview ? (
					<p
						className={cx(
							"m-0 truncate text-[13px] leading-5 text-ink-2",
							item.kind === "permission" && "font-mono text-[12.5px]",
						)}
					>
						{preview}
					</p>
				) : null}
				<Meta
					issues={issues}
					issuesId={issuesId}
					app={item.app}
					createdAt={item.createdAt}
					now={now}
				>
					<SetupMeta proposal={snapshot.setup[item.id]} />
					{autoAt && autoAt > now ? (
						<Chip>
							<Icon icon={Timer} size={12} />
							{fmt(behalf.auto, { time: durationText(autoAt - now, row) })}
						</Chip>
					) : null}
					{item.blocksWork ? <Chip tone="accent">{row.blocksWork}</Chip> : null}
					{item.estimateMinutes ? (
						<span>{fmt(row.minutes, { minutes: item.estimateMinutes })}</span>
					) : null}
				</Meta>
				{taps ? (
					<div className="relative z-10 flex flex-wrap justify-end gap-1.5 pt-1">
						{taps.secondary ? (
							<Button
								size="sm"
								variant="secondary"
								onClick={() =>
									taps.secondary &&
									choose(taps.secondary.id, taps.secondary.label)
								}
							>
								{taps.secondary.label}
							</Button>
						) : null}
						<Button
							size="sm"
							variant="primary"
							onClick={() => choose(taps.primary.id, taps.primary.label)}
						>
							{taps.primary.label}
						</Button>
					</div>
				) : null}
			</div>
			{taps ? null : (
				<div className="relative z-10 flex shrink-0 items-start gap-1.5 self-center">
					<Link
						to="/i/$itemId"
						params={{ itemId: item.id }}
						search={{ from }}
						tabIndex={-1}
						className={buttonClass("secondary", "sm")}
					>
						{row.view}
					</Link>
				</div>
			)}
		</li>
	);
}

export function IssueRow({ issue, now }: { issue: TriageIssue; now: number }) {
	const { row, triage } = useMessages();
	const queue = useAnswerQueue();
	const action = issue.waitsOnUser ? "goAhead" : "confirm";
	const label = issue.waitsOnUser ? row.goAhead : row.looksRight;
	const issuesId = useId();
	return (
		<li className={rowBase}>
			<SectionTile
				icon={SECTION_ICONS[issue.unsure ? "unsure" : issue.scope]}
			/>
			<div className="grid min-w-0 flex-1 gap-1">
				<a
					href={safeExternalUrl(issue.url)}
					target="_blank"
					rel="noreferrer"
					data-row-link={safeExternalUrl(issue.url) ? true : undefined}
					aria-describedby={issuesId}
					className="text-[14.5px] leading-5 font-medium text-ink no-underline outline-none after:absolute after:inset-0"
				>
					{issue.title}
				</a>
				<Meta
					issues={{ first: issue.externalId, more: 0 }}
					issuesId={issuesId}
					app={issue.app}
					createdAt={issue.createdAt}
					now={now}
				>
					{issue.unsure ? (
						<Chip tone="accent">{unsureText(triage.reasons, issue)}</Chip>
					) : null}
				</Meta>
				<p className="m-0 text-[13px] leading-5 text-ink-2">{issue.reason}</p>
			</div>
			<div className="relative z-10 flex shrink-0 items-start gap-1.5 self-center">
				<Link
					to="/sectie/$section"
					params={{ section: issue.scope }}
					className={cx(buttonClass("secondary", "sm"), "max-sm:hidden")}
				>
					{row.adjust}
				</Link>
				<Button
					size="sm"
					variant="primary"
					onClick={() =>
						queue.choose({
							kind: "issue",
							itemId: issue.id,
							action,
							label,
							name: issue.externalId,
							section: issue.scope,
						})
					}
				>
					{label}
				</Button>
			</div>
		</li>
	);
}

/** Two or more items of one section and app in a wait group, folded together. */
export function StackRow({
	stack,
	snapshot,
	from,
	now,
	selectedId,
}: {
	stack: RowStack;
	snapshot: HelmSnapshot;
	from: ListSource;
	now: number;
	selectedId?: string;
}) {
	const messages = useMessages();
	const { row } = messages;
	const [open, setOpen] = useState(() =>
		stack.rows.some((member) => member.id === selectedId),
	);
	const count = stack.rows.length;
	const title =
		stack.section === "merge"
			? fmt(row.stackTitleMerge, { count, app: stack.app })
			: fmt(row.stackTitle, {
					count,
					section: messages.sections[stack.section],
					app: stack.app,
				});
	const wait = stackWaitText(stack.wait, row);
	return (
		<li className="border-b border-line">
			<button
				type="button"
				aria-expanded={open}
				aria-label={`${title}. ${row.openStack}`}
				onClick={() => setOpen((value) => !value)}
				className="flex w-full gap-3 px-4 py-3.5 text-left hover:bg-surface-2/60 sm:px-5"
			>
				<span className="relative">
					<SectionTile
						icon={SECTION_ICONS[stack.section]}
						accent={stack.blocking > 0}
					/>
					<span
						aria-hidden="true"
						className="absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full bg-ink text-[10px] font-bold text-bg"
					>
						{count}
					</span>
				</span>
				<span className="grid min-w-0 flex-1 gap-1">
					<span className="text-[14.5px] leading-5 font-medium text-ink">
						{title}
					</span>
					<span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-3">
						<AppDot app={stack.app} />
						<span aria-hidden="true">·</span>
						<span>
							{stack.recommendedLabel
								? fmt(row.stackSummary, {
										label: stack.recommendedLabel,
										wait,
									})
								: fmt(row.stackSummaryNoAdvice, { wait })}
						</span>
						{stack.blocking ? (
							<Chip tone="accent">
								{fmt(row.stackBlocking, { count: stack.blocking })}
							</Chip>
						) : null}
					</span>
				</span>
				<Icon
					icon={ChevronDown}
					className={cx(
						"mt-1.5 shrink-0 text-ink-3 transition-transform",
						open && "rotate-180",
					)}
				/>
			</button>
			{open ? (
				<ul className="m-0 list-none border-t border-line bg-bg/40 p-0 pl-6">
					{stack.rows.map((member) => (
						<Row
							key={member.id}
							row={member}
							snapshot={snapshot}
							from={from}
							now={now}
							selectedId={selectedId}
						/>
					))}
				</ul>
			) : null}
		</li>
	);
}

/** A live issue that matches a section but has no question yet (link out only). */
export function UnaskedRow({ issue }: { issue: TriageIssue }) {
	return (
		<li className="border-b border-line">
			<a
				href={safeExternalUrl(issue.url)}
				target="_blank"
				rel="noreferrer"
				className="flex items-center gap-3 px-4 py-3 text-[13.5px] text-ink-2 no-underline hover:bg-surface-2/60 hover:text-ink sm:px-5"
			>
				<span className="font-mono text-[12px] text-ink-3">
					{issue.externalId}
				</span>
				<span className="min-w-0 flex-1 truncate">{issue.title}</span>
				<Icon icon={ExternalLink} size={14} className="shrink-0 text-ink-3" />
			</a>
		</li>
	);
}
