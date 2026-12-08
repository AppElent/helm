import { fmt } from "@helm/core/i18n";
import {
	appChoices,
	groupLabelNames,
	type SourceCatalog,
	type SourceView,
	sectionHasSource,
	typeChoices,
} from "@helm/core/sources";
import {
	TRIAGE_PRIORITIES,
	TRIAGE_RISKS,
	TRIAGE_TYPES,
	type TriageField,
	type TriageIssue,
	unsureText,
} from "@helm/core/view";
import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
	Banner,
	Button,
	Chip,
	cx,
	Icon,
	RowSkeleton,
} from "../../components/ui";
import { type HelmSnapshot, useHelm, useHelmApi } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { safeExternalUrl } from "../../lib/url";
import { useAnswerQueue } from "../answering/answer-queue";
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

	const triaged = (snapshot?.issues ?? []).filter((i) => i.scope === scope);
	const unsure = triaged.filter((i) => i.unsure);
	const segmented = scope === "triaged";
	const shown = segmented && segment === "unsure" ? unsure : triaged;
	const catalogs = useCatalogs(snapshot?.sources);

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
										{key === "unsure" ? unsure.length : triaged.length}
									</span>
								</label>
							))}
						</fieldset>
					) : null}
					{shown.length === 0 ? (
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
										choices={rowChoices(issue, snapshot, catalogs)}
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

const GRID =
	"md:grid-cols-[minmax(0,1fr)_118px_128px_104px_88px_118px_112px] md:items-center md:gap-3";

function appsFor(snapshot: HelmSnapshot): string[] {
	const apps = new Set<string>();
	for (const item of snapshot.allItems) if (item.app) apps.add(item.app);
	for (const issue of snapshot.issues ?? []) if (issue.app) apps.add(issue.app);
	return [...apps].sort();
}

/**
 * Each source connection's catalog, loaded once per connection: Soort and
 * App offer what an edit can put on the issue there (APP-1198). A
 * connection whose catalog has not come in, or failed, is left out.
 */
function useCatalogs(
	sources: SourceView[] | undefined,
): Record<string, SourceCatalog> {
	const api = useHelmApi();
	const [catalogs, setCatalogs] = useState<Record<string, SourceCatalog>>({});
	const connections = [...new Set((sources ?? []).map((s) => s.connectionId))]
		.sort()
		.join(" ");
	useEffect(() => {
		let live = true;
		for (const id of connections ? connections.split(" ") : [])
			api
				.sourceOptions(id)
				.then((catalog) => {
					if (live) setCatalogs((all) => ({ ...all, [id]: catalog }));
				})
				// Soort then offers Helm's types and App the row's value; the
				// edit still checks the name.
				.catch(() => {});
		return () => {
			live = false;
		};
	}, [api, connections]);
	return catalogs;
}

type RowChoices = {
	/** The labels in the row's Soort group, once loaded. */
	typeLabels?: string[];
	/** Where App can move the issue. */
	apps: string[];
};

/**
 * A row's Soort and App choices from its source's connection. A row
 * without a source (the demo) offers the Apps Helm already shows.
 */
function rowChoices(
	issue: TriageIssue,
	snapshot: HelmSnapshot,
	catalogs: Record<string, SourceCatalog>,
): RowChoices {
	const source = snapshot.sources?.find((s) => s.id === issue.sourceId);
	if (!source) return { apps: appsFor(snapshot) };
	const catalog = catalogs[source.connectionId];
	if (!catalog) return { apps: issue.app ? [issue.app] : [] };
	const group = source.fields?.type?.labelGroup;
	return {
		typeLabels: group ? groupLabelNames(catalog, group) : undefined,
		apps: appChoices(catalog, source.fields, issue.externalId, issue.app),
	};
}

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
		Partial<Record<TriageField, string>>
	>({});
	const appRef = useRef<HTMLSelectElement>(null);
	const typeRef = useRef<HTMLSelectElement>(null);
	const provider = messages.providers[issue.provider];
	const value = (field: TriageField) => overrides[field] ?? issue[field] ?? "";

	// The choice shows at once; a failure puts the row back as it was and
	// offers the same edit again.
	const edit = (field: TriageField, next: string) => {
		setOverrides((all) => ({ ...all, [field]: next }));
		api
			.editIssue({ issueId: issue.id, field, value: next })
			.catch(() => {
				queue.notify(
					fmt(triage.editFailed, { field: triage.fieldNames[field], provider }),
					{ label: messages.answering.retry, run: () => edit(field, next) },
				);
			})
			.finally(() => setOverrides(({ [field]: _done, ...rest }) => rest));
	};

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
					options={choices.apps.map((app) => [app, app])}
					empty={triage.chooseApp}
					disabled={issue.appLocked}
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
					options={TRIAGE_RISKS.map((r) => [r, triage.risks[r]])}
					warn={issue.unsure === "riskVsPriority"}
					disabled={issue.riskLocked}
				/>
				<FieldSelect
					ref={typeRef}
					label={`${triage.columns.type} ${issue.externalId}`}
					value={value("type")}
					onChange={(next) => edit("type", next)}
					options={typeChoices(
						TRIAGE_TYPES,
						issue.type,
						choices.typeLabels,
					).map((type) => [type, typeName(triage.types, type)])}
					empty={triage.chooseType}
					disabled={issue.typeLocked}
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
	ref?: React.Ref<HTMLSelectElement>;
}) {
	return (
		<select
			ref={ref}
			aria-label={label}
			value={value}
			disabled={disabled}
			onChange={(event) => onChange(event.target.value)}
			className={cx(
				"min-h-8 w-full min-w-0 rounded-[var(--radius-control)] border bg-surface px-2 text-[13px] text-ink",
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

/** Helm's own types in the reader's language; a label by its name. */
function typeName(
	types: Record<(typeof TRIAGE_TYPES)[number], string>,
	type: string,
): string {
	return (TRIAGE_TYPES as readonly string[]).includes(type)
		? types[type as (typeof TRIAGE_TYPES)[number]]
		: type;
}
