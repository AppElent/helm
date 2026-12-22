import {
	applyFilters,
	facets,
	hasFilters,
	NO_FILTERS,
} from "@helm/core/filters";
import { fmt, plural } from "@helm/core/i18n";
import {
	buildNowGroups,
	type InboxRow,
	rowBlocksWork,
	rowCreatedAt,
	waitParts,
	waitTemplate,
} from "@helm/core/inbox";
import { sectionHasSource } from "@helm/core/sources";
import { displayId, type SectionKey } from "@helm/core/view";
import { Link } from "@tanstack/react-router";
import { ListFilter, Search } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import {
	Banner,
	Button,
	buttonClass,
	Icon,
	RowSkeleton,
	SectionLabel,
} from "../../components/ui";
import { formatTime, useNow } from "../../lib/format";
import { type HelmSnapshot, useHelm, useHelmApi } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { useAnswerQueue } from "../answering/answer-queue";
import { SectionNoSource, SourceFailureBanner } from "../sources/SourceNotices";
import { ActiveFilterChips, FilterButton, FilterPanel } from "./Filters";
import { rowFacts, useFilters } from "./filter-store";
import { Row, StackRow, UnaskedRow } from "./Row";
import { isInbox, type ListSource, rowsFor } from "./rows";

/**
 * Nu and the section lists (designs/helm_final.md "Nu", "Sections",
 * states S1–S5). Nu groups by wait and folds stacks; a section lists oldest
 * first, then the issues without a question and the earlier answers.
 */
export function InboxList({
	source,
	selectedId,
}: {
	source: ListSource;
	selectedId?: string;
}) {
	const snapshot = useHelm();
	const { messages } = useI18n();
	if (!snapshot) {
		return (
			<div>
				<ListHeader source={source} />
				<RowSkeleton label={messages.states.loading} />
			</div>
		);
	}
	return (
		<LoadedList source={source} snapshot={snapshot} selectedId={selectedId} />
	);
}

/** No items, answers or issues yet: onboarding instead of an empty Nu (O1). */
export function isNewAccount(snapshot: HelmSnapshot): boolean {
	return (
		snapshot.allItems.length === 0 &&
		snapshot.answers.length === 0 &&
		(snapshot.issues ?? []).length === 0
	);
}

function LoadedList({
	source,
	snapshot,
	selectedId,
}: {
	source: ListSource;
	snapshot: HelmSnapshot;
	selectedId?: string;
}) {
	const { messages } = useI18n();
	const queue = useAnswerQueue();
	const now = useNow();
	const [query, setQuery] = useState("");
	const [filters, setFilters] = useFilters(source);
	const [panelOpen, setPanelOpen] = useState(false);
	const closePanel = useCallback(() => setPanelOpen(false), []);

	const all = useMemo(
		() => rowsFor(snapshot, source).filter((row) => !queue.isBusy(row.id)),
		[snapshot, source, queue],
	);
	const rows = applyFilters(all, rowFacts, filters, query, now);
	const filtered = hasFilters(filters, query);
	const options = useMemo(
		() => facets(all.map(rowFacts), filters, query, now),
		[all, filters, query, now],
	);

	return (
		<div className="pb-24">
			<ListHeader
				source={source}
				rows={rows}
				total={filtered ? all.length : undefined}
				now={now}
			/>
			<div className="grid gap-3 px-4 pb-3 sm:px-5">
				<Banners source={source} snapshot={snapshot} />
				{all.length > 0 ? (
					<>
						<div className="relative flex gap-2">
							<label htmlFor="inbox-search" className="sr-only">
								{messages.inboxFilters.search}
							</label>
							<div className="relative min-w-0 flex-1">
								<Icon
									icon={Search}
									size={15}
									className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3"
								/>
								<input
									id="inbox-search"
									type="search"
									value={query}
									onChange={(event) => setQuery(event.target.value)}
									placeholder={messages.inboxFilters.search}
									className="min-h-9 w-full rounded-[var(--radius-control)] border border-line bg-surface pr-3 pl-9 text-sm text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-accent"
								/>
							</div>
							<FilterButton
								filters={filters}
								open={panelOpen}
								onToggle={() => setPanelOpen((open) => !open)}
							/>
							{panelOpen ? (
								<FilterPanel
									filters={filters}
									facets={options}
									shown={rows.length}
									onChange={setFilters}
									onClose={closePanel}
								/>
							) : null}
						</div>
						<ActiveFilterChips filters={filters} onChange={setFilters} />
					</>
				) : null}
			</div>
			{all.length === 0 ? (
				<EmptyList source={source} snapshot={snapshot} />
			) : rows.length === 0 && filtered ? (
				<NoMatches
					hidden={all.length}
					onClear={() => {
						setQuery("");
						setFilters(NO_FILTERS);
					}}
				/>
			) : isInbox(source) ? (
				buildNowGroups(rows, now).map((group) => (
					<section
						key={group.key}
						aria-label={messages.inbox.waitGroups[group.key]}
					>
						<SectionLabel
							aside={group.count}
							className="border-b border-line px-4 pt-4 pb-2 sm:px-5"
						>
							{messages.inbox.waitGroups[group.key]}
						</SectionLabel>
						<ul className="m-0 list-none p-0">
							{group.entries.map((entry) =>
								"type" in entry && entry.type === "stack" ? (
									<StackRow
										key={entry.id}
										stack={entry}
										snapshot={snapshot}
										from={source}
										now={now}
										selectedId={selectedId}
									/>
								) : (
									<Row
										key={entry.id}
										row={entry as InboxRow}
										snapshot={snapshot}
										from={source}
										now={now}
										selectedId={selectedId}
									/>
								),
							)}
						</ul>
					</section>
				))
			) : (
				<section aria-label={messages.section.waitingOnYou}>
					<SectionLabel
						aside={rows.length}
						className="border-b border-line px-4 pt-4 pb-2 sm:px-5"
					>
						{messages.section.waitingOnYou}
					</SectionLabel>
					<ul className="m-0 list-none p-0">
						{[...rows]
							.sort((a, b) => rowCreatedAt(a) - rowCreatedAt(b))
							.map((row) => (
								<Row
									key={row.id}
									row={row}
									snapshot={snapshot}
									from={source}
									now={now}
									selectedId={selectedId}
								/>
							))}
					</ul>
				</section>
			)}
			{!isInbox(source) ? (
				<SectionFooter section={source} snapshot={snapshot} />
			) : null}
		</div>
	);
}

function ListHeader({
	source,
	rows,
	total,
	now,
}: {
	source: ListSource;
	rows?: InboxRow[];
	/** Set while filters are on: the count before filtering. */
	total?: number;
	now?: number;
}) {
	const { messages, locale } = useI18n();
	let subtitle: string | undefined;
	if (!isInbox(source)) {
		subtitle = messages.sectionSubtitles[source];
	} else if (total !== undefined && rows && rows.length === 0) {
		subtitle = [
			fmt(messages.inboxFilters.of, { shown: 0, total }),
			messages.inboxFilters.filtered,
		].join(" · ");
	} else if (rows && rows.length > 0 && now !== undefined) {
		const oldest = Math.min(...rows.map(rowCreatedAt));
		const { value, unit } = waitParts(oldest, now);
		const blocking = rows.filter(rowBlocksWork).length;
		subtitle = [
			total !== undefined
				? fmt(messages.inboxFilters.of, { shown: rows.length, total })
				: plural(locale, rows.length, messages.inbox.waiting),
			fmt(messages.inbox.oldest, {
				age: fmt(waitTemplate(unit, messages.row), { value }),
			}),
			blocking ? plural(locale, blocking, messages.inbox.blocking) : undefined,
			total !== undefined ? messages.inboxFilters.filtered : undefined,
		]
			.filter(Boolean)
			.join(" · ");
	}
	return (
		<header className="grid gap-1 px-4 pt-6 pb-4 sm:px-5">
			<h1 className="m-0 text-[22px] leading-7 font-semibold">
				{source === "now"
					? messages.inbox.title
					: source === "actions"
						? messages.nav.actions
						: messages.sections[source]}
			</h1>
			{subtitle ? (
				<p className="m-0 text-[13.5px] leading-5 text-ink-2">{subtitle}</p>
			) : null}
		</header>
	);
}

/** S3 (the issue provider is down) and S5 (an answer did not arrive). */
function Banners({
	source,
	snapshot,
}: {
	source: ListSource;
	snapshot: HelmSnapshot;
}) {
	const { messages } = useI18n();
	const api = useHelmApi();
	const issueList =
		source === "now" || source === "new" || source === "triaged";
	const provider = snapshot.issuesProvider
		? messages.providers[snapshot.issuesProvider]
		: messages.providers.linear;
	const failed =
		source === "now"
			? snapshot.answers.filter(
					(answer) =>
						!snapshot.dismissedFailures.includes(answer.id) &&
						answer.deliveries.some((d) => d.state === "failed"),
				)
			: [];
	return (
		<>
			{issueList && snapshot.issues === undefined ? (
				<Banner
					title={fmt(messages.states.providerDownTitle, { provider })}
					body={messages.states.providerDownBody}
					actions={
						<Button
							size="sm"
							onClick={() => void api.retryIssues().catch(() => undefined)}
						>
							{messages.common.retry}
						</Button>
					}
				/>
			) : issueList ? (
				<SourceFailureBanner snapshot={snapshot} />
			) : null}
			{failed.map((answer) => {
				const delivery = answer.deliveries.find((d) => d.state === "failed");
				return (
					<Banner
						key={answer.id}
						title={fmt(messages.states.failedDeliveryTitle, {
							id: displayId({ id: answer.itemId, refs: answer.item.refs }),
						})}
						body={fmt(messages.states.failedDeliveryBody, {
							error: delivery?.lastError ?? "",
						}).trim()}
						actions={
							<>
								<Link
									to="/beantwoord"
									search={{ a: answer.id }}
									className={buttonClass("secondary", "sm")}
								>
									{messages.states.viewItem}
								</Link>
								<Button
									size="sm"
									variant="ghost"
									onClick={() =>
										void api.dismissFailure(answer.id).catch(() => undefined)
									}
								>
									{messages.states.hide}
								</Button>
							</>
						}
					/>
				);
			})}
		</>
	);
}

/** S1: nothing waits. Display the update time for each inbox. */
function EmptyList({
	source,
	snapshot,
}: {
	source: ListSource;
	snapshot: HelmSnapshot;
}) {
	const { messages, locale } = useI18n();
	if (
		(source === "new" || source === "triaged") &&
		!sectionHasSource(snapshot.sources, source)
	) {
		return (
			<div className="px-4 sm:px-5">
				<SectionNoSource section={source} snapshot={snapshot} />
			</div>
		);
	}
	if (!isInbox(source)) {
		return (
			<p className="m-0 px-5 py-10 text-center text-sm text-ink-2">
				{fmt(messages.section.empty, { section: messages.sections[source] })}
			</p>
		);
	}
	return (
		<section className="mx-4 grid justify-items-center gap-2 rounded-[var(--radius-panel)] border border-line bg-surface px-6 py-12 text-center sm:mx-5">
			<h2 className="m-0 text-[17px] font-semibold">
				{source === "actions"
					? messages.inbox.noActions
					: messages.inbox.emptyTitle}
			</h2>
			<p className="m-0 text-sm leading-6 text-ink-2">
				{fmt(messages.inbox.emptyBody, {
					time: formatTime(Date.now(), locale),
				})}
			</p>
			<Link to="/beantwoord" className={buttonClass("secondary", "sm")}>
				{messages.nav.answered}
			</Link>
		</section>
	);
}

/** "Ook in {provider}, nog zonder vraag" and the link to earlier answers. */
function SectionFooter({
	section,
	snapshot,
}: {
	section: SectionKey;
	snapshot: HelmSnapshot;
}) {
	const { messages, locale } = useI18n();
	const unasked = snapshot.unasked.filter((issue) => issue.section === section);
	const answered = snapshot.answers.filter(
		(a) => a.item.section === section,
	).length;
	const provider = snapshot.issuesProvider
		? messages.providers[snapshot.issuesProvider]
		: undefined;
	return (
		<>
			{unasked.length > 0 && provider ? (
				<section aria-label={fmt(messages.section.alsoIn, { provider })}>
					<SectionLabel
						aside={unasked.length}
						className="border-b border-line px-4 pt-6 pb-2 sm:px-5"
					>
						{fmt(messages.section.alsoIn, { provider })}
					</SectionLabel>
					<ul className="m-0 list-none p-0">
						{unasked.map((issue) => (
							<UnaskedRow key={issue.id} issue={issue} />
						))}
					</ul>
				</section>
			) : null}
			{answered > 0 ? (
				<div className="px-4 pt-5 sm:px-5">
					<Link
						to="/beantwoord"
						search={{ section }}
						className="text-[13.5px] font-medium text-accent-text no-underline hover:underline"
					>
						{plural(locale, answered, messages.section.earlierAnswered)} →
					</Link>
				</div>
			) : null}
		</>
	);
}

/** W3: the filters hide every row; the list keeps a way out. */
function NoMatches({
	hidden,
	onClear,
}: {
	hidden: number;
	onClear: () => void;
}) {
	const { messages, locale } = useI18n();
	const f = messages.inboxFilters;
	return (
		<div className="grid justify-items-center gap-1.5 px-6 py-12 text-center">
			<span className="mb-1.5 grid size-11 place-items-center rounded-xl bg-surface-2 text-ink-3">
				<Icon icon={ListFilter} size={20} />
			</span>
			<h2 className="m-0 text-base font-semibold">{f.emptyTitle}</h2>
			<p className="m-0 max-w-80 text-sm text-ink-2">
				{plural(locale, hidden, f.emptyBody)}
			</p>
			<Button className="mt-2" onClick={onClear}>
				{f.clearFilters}
			</Button>
		</div>
	);
}
