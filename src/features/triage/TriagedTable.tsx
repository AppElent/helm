import type { CatalogCache } from "@helm/core/catalog-cache";
import {
	applyFilters,
	facets,
	hasFilters,
	NO_FILTERS,
} from "@helm/core/filters";
import { fmt } from "@helm/core/i18n";
import { LIMITS } from "@helm/core/model";
import {
	type CatalogState,
	type PickerChoices,
	type PickerField,
	pulledChoices,
	type SourceCatalog,
	type SourceView,
	sectionHasSource,
	showsChoice,
	typeChoices,
} from "@helm/core/sources";
import {
	TRIAGE_PRIORITIES,
	TRIAGE_RISKS,
	TRIAGE_TYPES,
	type TriageField,
	type TriageIssue,
	type TriageRisk,
	unsureText,
} from "@helm/core/view";
import { ExternalLink } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
	Banner,
	Button,
	Chip,
	cx,
	Icon,
	RowSkeleton,
} from "../../components/ui";
import { useNow } from "../../lib/format";
import {
	type HelmSnapshot,
	useCatalogCache,
	useHelm,
	useHelmApi,
} from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { safeExternalUrl } from "../../lib/url";
import { useAnswerQueue } from "../answering/answer-queue";
import { FilterToolbar, NoMatches } from "../inbox/Filters";
import { rowFacts, useFilters, useQuery } from "../inbox/filter-store";
import { SectionNoSource, SourceFailureBanner } from "../sources/SourceNotices";

/**
 * Triaged and Nieuw (designs/helm_final.md "Triaged"): the issues as a table
 * whose fields write straight to the issue; a failed write puts the old value
 * back and says so. Triaged shows what the automatic triage did, with Twijfel
 * for where the agent is unsure; Nieuw holds what it could not place.
 */
export function TriagedTable({
	scope = "triaged",
}: {
	scope?: "new" | "triaged";
}) {
	const snapshot = useHelm();
	const { messages } = useI18n();
	const api = useHelmApi();
	const [segment, setSegment] = useState<"unsure" | "all">("unsure");
	const provider = snapshot?.issuesProvider
		? messages.providers[snapshot.issuesProvider]
		: messages.providers.linear;

	const now = useNow();
	const [filters, setFilters] = useFilters(scope);
	const [query, setQuery] = useQuery(scope);
	const triaged = useMemo(
		() => (snapshot?.issues ?? []).filter((i) => i.scope === scope),
		[snapshot?.issues, scope],
	);
	// The shared inbox filters (APP-1976): Twijfel and Alles count what the
	// filters and the search leave.
	const filtered = hasFilters(filters, query);
	const matching = applyFilters(triaged, issueFacts, filters, query, now);

	const unsure = matching.filter((i) => i.unsure);
	const segmented = scope === "triaged";
	const shown = segmented && segment === "unsure" ? unsure : matching;
	// Before the filters: how many rows the chosen segment holds.
	const pool = useMemo(
		() =>
			segmented && segment === "unsure"
				? triaged.filter((i) => i.unsure)
				: triaged,
		[triaged, segmented, segment],
	);
	const segmentTotal = pool.length;
	// The panel counts the chosen segment, like its footer.
	const options = useMemo(
		() => facets(pool.map(issueFacts), filters, query, now),
		[pool, filters, query, now],
	);
	const catalogs = useCatalogs(snapshot?.sources);
	const catalogFailed =
		snapshot !== undefined &&
		triaged.some(
			(issue) => catalogOf(issue, snapshot, catalogs.states) === "failed",
		);

	return (
		<div className="mx-auto grid max-w-[1100px] gap-4 px-4 pt-6 pb-24 sm:px-6">
			<header className="grid gap-1">
				<h1 className="m-0 text-[22px] leading-7 font-semibold">
					{messages.sections[scope]}
				</h1>
				<p className="m-0 text-[13.5px] leading-5 text-ink-2">
					{messages.sectionSubtitles[scope]}
				</p>
			</header>
			{!snapshot ? (
				<RowSkeleton label={messages.states.loading} />
			) : snapshot.issues === undefined ? (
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
			) : triaged.length === 0 && !sectionHasSource(snapshot.sources, scope) ? (
				<SectionNoSource section={scope} snapshot={snapshot} />
			) : (
				<>
					<SourceFailureBanner snapshot={snapshot} />
					{catalogFailed ? (
						<Banner
							title={fmt(messages.triage.choicesFailedTitle, { provider })}
							body={messages.triage.choicesFailedBody}
							actions={
								<Button size="sm" onClick={catalogs.retry}>
									{messages.common.retry}
								</Button>
							}
						/>
					) : null}
					{triaged.length > 0 ? (
						<div className="grid gap-3">
							<FilterToolbar
								filters={filters}
								facets={options}
								query={query}
								shown={shown.length}
								onFilters={setFilters}
								onQuery={setQuery}
							/>
						</div>
					) : null}
					{segmented ? (
						<fieldset className="m-0 inline-flex w-fit rounded-[var(--radius-control)] border border-line bg-surface-2 p-0.5">
							<legend className="sr-only">{messages.triage.filters}</legend>
							{(["unsure", "all"] as const).map((key) => (
								<label
									key={key}
									className={cx(
										"inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-[6px] px-3 text-[13px] font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
										segment === key
											? "bg-surface text-ink shadow-sm"
											: "text-ink-2",
									)}
								>
									<input
										type="radio"
										name="triage-segment"
										value={key}
										checked={segment === key}
										onChange={() => setSegment(key)}
										className="sr-only"
									/>
									{key === "unsure"
										? messages.triage.unsure
										: messages.triage.all}
									<span className="text-ink-3 tabular-nums">
										{key === "unsure" ? unsure.length : matching.length}
									</span>
								</label>
							))}
						</fieldset>
					) : null}
					{filtered && shown.length === 0 && segmentTotal > 0 ? (
						<NoMatches
							hidden={segmentTotal}
							onClear={() => {
								setQuery("");
								setFilters(NO_FILTERS);
							}}
						/>
					) : shown.length === 0 ? (
						<p className="m-0 rounded-[var(--radius-panel)] border border-line bg-surface px-6 py-10 text-center text-sm text-ink-2">
							{segmented && segment === "unsure"
								? messages.triage.emptyUnsure
								: messages.triage.empty}
						</p>
					) : (
						<div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface">
							<div
								aria-hidden="true"
								className={cx(
									GRID,
									"hidden border-b border-line px-4 py-2 text-[11px] font-semibold tracking-[0.07em] text-ink-3 uppercase md:grid",
								)}
							>
								<span>{messages.triage.columns.issue}</span>
								<span>{messages.triage.columns.unsure}</span>
								<span>{messages.triage.columns.app}</span>
								<span>{messages.triage.columns.priority}</span>
								<span>{messages.triage.columns.risk}</span>
								<span>{messages.triage.columns.type}</span>
								<span className="text-right">
									{messages.triage.columns.action}
								</span>
							</div>
							<ul className="m-0 list-none divide-y divide-line p-0">
								{shown.map((issue) => (
									<TriageRow
										key={issue.id}
										issue={issue}
										choices={rowChoices(issue, snapshot, catalogs.states)}
									/>
								))}
							</ul>
						</div>
					)}
				</>
			)}
		</div>
	);
}

/** What the filters read from an issue: the same as its row in Nu. */
const issueFacts = (issue: TriageIssue) =>
	rowFacts({ type: "issue", id: issue.id, issue });

const GRID =
	"md:grid-cols-[minmax(0,1fr)_118px_128px_104px_88px_118px_112px] md:items-center md:gap-3";

function appsFor(snapshot: HelmSnapshot): string[] {
	const apps = new Set<string>();
	for (const item of snapshot.allItems) if (item.app) apps.add(item.app);
	for (const issue of snapshot.issues ?? []) if (issue.app) apps.add(issue.app);
	return [...apps].sort();
}

/**
 * Each source connection's catalog: App, Soort and Risico offer what an edit
 * can put on the issue there (APP-1198, APP-1327). Read through the session's
 * catalog cache, so a remount or section switch reuses it within the TTL
 * (APP-1328). A connection missing from `states` is still loading; `retry`
 * loads the failed ones again.
 */
function useCatalogs(sources: SourceView[] | undefined): {
	states: Record<string, SourceCatalog | "failed">;
	retry: () => void;
} {
	const api = useHelmApi();
	const cache = useCatalogCache();
	const connections = [...new Set((sources ?? []).map((s) => s.connectionId))]
		.sort()
		.join(" ");
	const [states, setStates] = useState<
		Record<string, SourceCatalog | "failed">
	>(() => cachedCatalogs(cache, connections));
	const [attempt, setAttempt] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: retry loads again
	useEffect(() => {
		let live = true;
		for (const id of connections ? connections.split(" ") : [])
			cache
				.read(id, () => api.sourceOptions(id))
				.then((catalog) => {
					if (live)
						setStates((all) =>
							all[id] === catalog ? all : { ...all, [id]: catalog },
						);
				})
				.catch(() => {
					// Keep a catalog an earlier attempt loaded.
					if (live)
						setStates((all) =>
							all[id] && all[id] !== "failed"
								? all
								: { ...all, [id]: "failed" },
						);
				});
		return () => {
			live = false;
		};
	}, [api, cache, connections, attempt]);
	const retry = () => {
		setStates((all) =>
			Object.fromEntries(
				Object.entries(all).filter(([, state]) => state !== "failed"),
			),
		);
		setAttempt((n) => n + 1);
	};
	return { states, retry };
}

/** The catalogs the cache already holds, so a repeat visit starts filled. */
function cachedCatalogs(
	cache: CatalogCache<SourceCatalog>,
	connections: string,
): Record<string, SourceCatalog> {
	const states: Record<string, SourceCatalog> = {};
	for (const id of connections ? connections.split(" ") : []) {
		const catalog = cache.peek(id);
		if (catalog) states[id] = catalog;
	}
	return states;
}

/** The catalog state of a row's source; undefined for a row without one. */
function catalogOf(
	issue: TriageIssue,
	snapshot: HelmSnapshot,
	states: Record<string, SourceCatalog | "failed">,
): CatalogState | undefined {
	const source = snapshot.sources?.find((s) => s.id === issue.sourceId);
	return source ? (states[source.connectionId] ?? "loading") : undefined;
}

type RowChoices = Record<PickerField, PickerChoices>;

/**
 * A row's App, Soort and Risico choices from its source's connection. A
 * row without a source (the demo) offers the Apps Helm already shows and
 * Helm's own types and tiers.
 */
function rowChoices(
	issue: TriageIssue,
	snapshot: HelmSnapshot,
	states: Record<string, SourceCatalog | "failed">,
): RowChoices {
	const source = snapshot.sources?.find((s) => s.id === issue.sourceId);
	if (!source)
		return {
			app: { status: "ready", values: appsFor(snapshot), selected: issue.app },
			type: {
				status: "ready",
				values: typeChoices(TRIAGE_TYPES, issue.type),
				selected: issue.type,
			},
			risk: {
				status: "ready",
				values: [...TRIAGE_RISKS],
				selected: issue.risk,
			},
		};
	return pulledChoices(
		states[source.connectionId] ?? "loading",
		source.fields,
		issue.externalId,
		{ app: issue.app, type: issue.type, risk: issue.risk },
	);
}

/** How much of a field the row keeps: a sync and an edit cut App and Soort. */
const STORED_LIMIT: Record<TriageField, number> = {
	app: LIMITS.app,
	type: LIMITS.name,
	priority: Number.POSITIVE_INFINITY,
	risk: Number.POSITIVE_INFINITY,
};

/** A choice shown before the row carries it (APP-1327). */
type Override = {
	value: string;
	/** The row's value when the edit was made. */
	base?: string;
	/** The provider took the edit. */
	done: boolean;
	/** Which edit: a later one on the same field replaces it. */
	id: number;
};

function TriageRow({
	issue,
	choices,
}: {
	issue: TriageIssue;
	choices: RowChoices;
}) {
	const { messages } = useI18n();
	const { triage } = messages;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const [overrides, setOverrides] = useState<
		Partial<Record<TriageField, Override>>
	>({});
	const edits = useRef(0);
	const appRef = useRef<HTMLSelectElement>(null);
	const typeRef = useRef<HTMLSelectElement>(null);
	const provider = messages.providers[issue.provider];
	const value = (field: TriageField) =>
		overrides[field]?.value ??
		(field === "priority" ? issue.priority : choices[field].selected) ??
		"";

	// The choice shows until the row carries it, so the old value never
	// flashes back between the provider taking the edit and the
	// subscription showing it. Once the provider took it, any other value
	// the row gets wins (a later sync, or the provider's own name).
	// biome-ignore lint/correctness/useExhaustiveDependencies: also when an edit is taken
	useEffect(() => {
		setOverrides((all) => {
			let next = all;
			for (const field of Object.keys(all) as TriageField[]) {
				const shown = all[field];
				const stored = issue[field];
				if (
					shown &&
					(showsChoice(stored, shown.value, STORED_LIMIT[field]) ||
						(shown.done && stored !== shown.base))
				) {
					const { [field]: _shown, ...rest } = next;
					next = rest;
				}
			}
			return next;
		});
	}, [issue, overrides]);

	// A failure puts the row back as it was and offers the same edit again.
	const edit = (field: TriageField, next: string) => {
		const id = ++edits.current;
		const mine = (all: Partial<Record<TriageField, Override>>) =>
			all[field]?.id === id;
		setOverrides((all) => ({
			...all,
			[field]: { value: next, base: issue[field], done: false, id },
		}));
		api.editIssue({ issueId: issue.id, field, value: next }).then(
			() =>
				setOverrides((all) => {
					const shown = all[field];
					return shown && mine(all)
						? { ...all, [field]: { ...shown, done: true } }
						: all;
				}),
			() => {
				setOverrides((all) => {
					if (!mine(all)) return all;
					const { [field]: _failed, ...rest } = all;
					return rest;
				});
				queue.notify(
					fmt(triage.editFailed, { field: triage.fieldNames[field], provider }),
					{ label: messages.answering.retry, run: () => edit(field, next) },
				);
			},
		);
	};
	const waiting = (picker: PickerChoices) =>
		picker.status === "loading"
			? triage.choicesLoading
			: picker.status === "unavailable"
				? triage.choicesUnavailable
				: undefined;
	// Without choices the picker still names the row's value.
	const values = (picker: PickerChoices) =>
		picker.status === "ready"
			? picker.values
			: picker.selected
				? [picker.selected]
				: [];

	const action = (() => {
		if (issue.unsure === "noApp" && !value("app") && !issue.appLocked) {
			return { label: triage.chooseApp, run: () => appRef.current?.focus() };
		}
		if (issue.unsure === "noType" && !value("type") && !issue.typeLocked) {
			return { label: triage.chooseType, run: () => typeRef.current?.focus() };
		}
		const goAhead = issue.waitsOnUser;
		return {
			label: goAhead ? triage.goAhead : triage.looksRight,
			run: () =>
				queue.choose({
					kind: "issue",
					itemId: issue.id,
					action: goAhead ? "goAhead" : "confirm",
					label: goAhead ? triage.goAhead : triage.looksRight,
					displayId: issue.externalId,
					section: "triaged",
				}),
		};
	})();

	if (queue.isBusy(issue.id)) return null;

	return (
		<li className={cx("grid gap-3 px-4 py-3", GRID)}>
			<div className="grid min-w-0 gap-0.5">
				<a
					href={safeExternalUrl(issue.url)}
					target="_blank"
					rel="noreferrer"
					className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium text-ink no-underline hover:underline"
				>
					<span className="truncate">{issue.title}</span>
					<Icon icon={ExternalLink} size={13} className="shrink-0 text-ink-3" />
					<span className="sr-only">{triage.openIssue}</span>
				</a>
				<span className="text-[12.5px] text-ink-3">
					<span className="font-mono text-[12px]">{issue.externalId}</span> ·{" "}
					{issue.reason}
				</span>
			</div>
			<div className="grid grid-cols-2 items-center gap-2 md:contents">
				<span className="col-span-2 md:col-span-1">
					{issue.unsure ? (
						<Chip tone="accent">{unsureText(triage.reasons, issue)}</Chip>
					) : null}
				</span>
				<FieldSelect
					ref={appRef}
					label={`${triage.columns.app} ${issue.externalId}`}
					value={value("app")}
					onChange={(next) => edit("app", next)}
					options={values(choices.app).map((app) => [app, app])}
					empty={triage.chooseApp}
					disabled={issue.appLocked}
					waiting={waiting(choices.app)}
				/>
				<FieldSelect
					label={`${triage.columns.priority} ${issue.externalId}`}
					value={value("priority")}
					onChange={(next) => edit("priority", next)}
					options={TRIAGE_PRIORITIES.map((p) => [p, triage.priorities[p]])}
					warn={issue.unsure === "riskVsPriority"}
				/>
				<FieldSelect
					label={`${triage.columns.risk} ${issue.externalId}`}
					value={value("risk")}
					onChange={(next) => edit("risk", next)}
					options={values(choices.risk).map((r) => [
						r,
						triage.risks[r as TriageRisk] ?? r,
					])}
					warn={issue.unsure === "riskVsPriority"}
					disabled={issue.riskLocked}
					waiting={waiting(choices.risk)}
				/>
				<FieldSelect
					ref={typeRef}
					label={`${triage.columns.type} ${issue.externalId}`}
					value={value("type")}
					onChange={(next) => edit("type", next)}
					options={values(choices.type).map((type) => [
						type,
						typeName(triage.types, type),
					])}
					empty={triage.chooseType}
					disabled={issue.typeLocked}
					waiting={waiting(choices.type)}
				/>
				<div className="col-span-2 flex justify-end md:col-span-1">
					<Button
						size="sm"
						variant={issue.unsure ? "primary" : "secondary"}
						onClick={action.run}
					>
						{action.label}
					</Button>
				</div>
			</div>
		</li>
	);
}

function FieldSelect({
	label,
	value,
	onChange,
	options,
	empty,
	warn = false,
	disabled = false,
	waiting,
	ref,
}: {
	label: string;
	value: string;
	onChange: (value: string) => void;
	options: [string, string][];
	empty?: string;
	warn?: boolean;
	/** Read-only: the source reads this field from something Helm cannot move. */
	disabled?: boolean;
	/**
	 * Why there are no choices yet ("Laden…", "Niet beschikbaar"): the
	 * picker shows the row's value, or this, and cannot be changed.
	 */
	waiting?: string;
	ref?: React.Ref<HTMLSelectElement>;
}) {
	if (waiting)
		return (
			<select
				ref={ref}
				aria-label={`${label}: ${waiting}`}
				title={waiting}
				value={value}
				disabled
				className={cx(SELECT, "cursor-not-allowed border-line text-ink-3")}
			>
				<option value={value}>
					{value
						? (options.find(([key]) => key === value)?.[1] ?? value)
						: waiting}
				</option>
			</select>
		);
	return (
		<select
			ref={ref}
			aria-label={label}
			value={value}
			disabled={disabled}
			onChange={(event) => onChange(event.target.value)}
			className={cx(
				SELECT,
				warn ? "border-accent" : "border-line",
				!value && "text-ink-3",
				disabled && "cursor-not-allowed bg-transparent text-ink-2",
			)}
		>
			{!value ? <option value="">{empty ?? "—"}</option> : null}
			{options.map(([key, text]) => (
				<option key={key} value={key}>
					{text}
				</option>
			))}
		</select>
	);
}

const SELECT =
	"min-h-8 w-full min-w-0 rounded-[var(--radius-control)] border bg-surface px-2 text-[13px] text-ink";

/** Helm's own types in the reader's language; a label by its name. */
function typeName(
	types: Record<(typeof TRIAGE_TYPES)[number], string>,
	type: string,
): string {
	return (TRIAGE_TYPES as readonly string[]).includes(type)
		? types[type as (typeof TRIAGE_TYPES)[number]]
		: type;
}
