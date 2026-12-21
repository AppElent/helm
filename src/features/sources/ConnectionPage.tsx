import { fmt } from "@helm/core/i18n";
import {
	ruleSentence,
	SOURCE_EXAMPLES,
	type SourceCatalog,
	type SourceView,
} from "@helm/core/sources";
import type { Connection, TwijfelReason } from "@helm/core/view";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	ChevronRight,
	CircleHelp,
	Filter,
	Pencil,
	Plus,
	TriangleAlert,
} from "lucide-react";
import { useId, useState } from "react";
import {
	Button,
	buttonClass,
	Chip,
	cx,
	Icon,
	Modal,
	Panel,
	RowSkeleton,
	SECTION_ICONS,
} from "../../components/ui";
import { type HelmSnapshot, useHelm, useHelmApi } from "../../lib/helm";
import { type Messages, useI18n } from "../../lib/i18n";
import { useAnswerQueue } from "../answering/answer-queue";
import {
	Crumbs,
	capitalize,
	crumbLink,
	ProviderMark,
	sourceErrorText,
	syncTime,
	useSourceCatalog,
} from "./shared";

const MISSING_REASON = {
	priority: "noPriority",
	project: "noProject",
	assignee: "unassigned",
	estimate: "noEstimate",
} as const satisfies Record<string, TwijfelReason>;

/**
 * An issues connection and its sources (W7; W7b with none yet): which
 * issues Helm pulls into Nieuw and Triaged, how the last fetch went, what
 * else the connection does, and removing it.
 */
export function ConnectionPage({ connectionId }: { connectionId: string }) {
	const snapshot = useHelm();
	const { messages } = useI18n();
	const connection = snapshot?.connections.find((c) => c.id === connectionId);
	const { catalog } = useSourceCatalog(connection ? connectionId : undefined);
	const provider = connection
		? messages.providers[connection.provider]
		: undefined;

	return (
		<div className="mx-auto grid max-w-[760px] gap-5 px-4 pt-6 pb-24 sm:px-6">
			<Crumbs
				label={messages.sources.trail}
				steps={[
					{
						key: "settings",
						text: messages.settings.title,
						link: (
							<Link to="/instellingen" className={crumbLink}>
								{messages.settings.title}
							</Link>
						),
					},
					{
						key: "connections",
						text: messages.sources.connection.breadcrumb,
						link: (
							<Link
								to="/instellingen"
								search={{ tab: "connections" }}
								className={crumbLink}
							>
								{messages.sources.connection.breadcrumb}
							</Link>
						),
					},
					...(provider ? [{ key: "provider", text: provider }] : []),
				]}
			/>
			{!snapshot ? (
				<RowSkeleton label={messages.common.loading} />
			) : !connection || !provider ? (
				<p className="m-0 rounded-[var(--radius-panel)] border border-line bg-surface px-6 py-10 text-center text-sm text-ink-2">
					{messages.sources.connection.notFound}
				</p>
			) : (
				<Loaded
					connection={connection}
					provider={provider}
					snapshot={snapshot}
					catalog={catalog}
				/>
			)}
		</div>
	);
}

function Loaded({
	connection,
	provider,
	snapshot,
	catalog,
}: {
	connection: Connection;
	provider: string;
	snapshot: HelmSnapshot;
	catalog: SourceCatalog | undefined;
}) {
	const { messages, locale } = useI18n();
	const copy = messages.sources;
	const [removing, setRemoving] = useState(false);
	const broken = connection.status !== "active" || connection.lastSyncFailed;
	const routeCount = snapshot.routes.filter((route) =>
		route.actions.some(
			(action) =>
				action.type.startsWith("issue.") &&
				action.provider === connection.provider,
		),
	).length;
	const params = { connectionId: connection.id };

	return (
		<>
			<header className="flex items-start justify-between gap-4">
				<div className="flex min-w-0 items-center gap-3.5">
					<ProviderMark provider={connection.provider} name={provider} />
					<div className="grid min-w-0 gap-0.5">
						<h1 className="m-0 flex flex-wrap items-center gap-2.5 text-[22px] leading-7 font-semibold">
							{provider}
							<Chip tone={broken ? "danger" : "ok"}>
								{
									copy.connection.status[
										broken && connection.status === "active"
											? "error"
											: connection.status
									]
								}
							</Chip>
						</h1>
						<p className="m-0 text-[13px] text-ink-2">
							{connection.lastSyncAt
								? fmt(copy.connection.sub, {
										account: connection.account,
										time: syncTime(connection.lastSyncAt, locale),
									})
								: fmt(copy.connection.subNever, {
										account: connection.account,
									})}
						</p>
					</div>
				</div>
				<Link
					to="/instellingen/verbindingen/$connectionId/bronnen/nieuw"
					params={params}
					aria-label={copy.addRow}
					className={buttonClass("primary", "md")}
				>
					<Icon icon={Plus} size={15} />
					<span className="hidden lg:inline">{copy.source}</span>
				</Link>
			</header>

			<Panel title={copy.title} aside={copy.groupNote}>
				{connection.sources.length === 0 ? (
					<NoSource connectionId={connection.id} />
				) : (
					<>
						{connection.sources.map((source) => (
							<SourceRow
								key={source.id}
								source={source}
								catalog={catalog}
								provider={provider}
							/>
						))}
						<Link
							to="/instellingen/verbindingen/$connectionId/bronnen/nieuw"
							params={params}
							className="flex items-center gap-3 px-4 py-3 text-[13.5px] text-ink-2 no-underline hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
						>
							<span className="grid size-[30px] shrink-0 place-items-center rounded-lg border border-dashed border-line-2 text-ink-3">
								<Icon icon={Plus} size={15} />
							</span>
							<span>
								{copy.addRow}{" "}
								<span className="text-ink-3">· {copy.addRowHint}</span>
							</span>
						</Link>
					</>
				)}
			</Panel>
			{connection.sources.length === 0 ? (
				<p className="-mt-2 m-0 text-[12.5px] leading-5 text-ink-3">
					{copy.empty.footnote}
				</p>
			) : null}

			<Panel title={copy.connection.alsoTitle}>
				<AlsoRow text={copy.connection.alsoAnswers} />
				<AlsoRow
					text={fmt(copy.connection.alsoRoutes, { n: routeCount })}
					quiet
				/>
			</Panel>

			<div className="flex flex-wrap items-center justify-between gap-3 text-[12.5px] leading-5 text-ink-3">
				<span className="min-w-0 flex-1">
					{fmt(copy.connection.footer, { provider })}
				</span>
				<Button
					size="sm"
					variant="ghost"
					className="text-danger hover:text-danger"
					onClick={() => setRemoving(true)}
				>
					{copy.connection.remove}
				</Button>
			</div>
			<RemoveConnectionDialog
				open={removing}
				onClose={() => setRemoving(false)}
				connection={connection}
				provider={provider}
			/>
		</>
	);
}

function AlsoRow({ text, quiet = false }: { text: string; quiet?: boolean }) {
	const { messages } = useI18n();
	const [title, ...rest] = text.split(" · ");
	return (
		<Link
			to="/instellingen"
			search={{ tab: "routes" }}
			className="flex min-h-11 items-center gap-3 px-4 py-2.5 text-[13.5px] text-ink no-underline hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
		>
			<span className="min-w-0 flex-1">
				{title}
				{rest.length ? (
					<span className="text-[12.5px] text-ink-3">
						{" "}
						· {rest.join(" · ")}
					</span>
				) : null}
			</span>
			{quiet ? null : (
				<span className="text-[12.5px] text-ink-3">
					{messages.prefs.tabs.routes}
				</span>
			)}
			<Icon icon={ChevronRight} size={16} className="text-ink-3" />
		</Link>
	);
}

/** The Twijfel line of a Triaged source: "Twijfel: label twijfel, geen prioriteit". */
function unsureLine(
	source: SourceView,
	catalog: SourceCatalog | undefined,
	messages: Messages,
): string | undefined {
	if (source.section !== "triaged" || !source.unsure) return undefined;
	const reasons = messages.triage.reasons;
	const parts = [
		...(source.unsure.labels ?? []).map((id) =>
			fmt(reasons.label, {
				name:
					catalog?.labels.find((l) => l.id === id)?.name ??
					messages.sources.rule.unknown,
			}),
		),
		...(source.unsure.missing ?? []).map(
			(field) => reasons[MISSING_REASON[field]],
		),
	];
	return parts.length
		? fmt(messages.sources.unsureLine, { reasons: parts.join(", ") })
		: undefined;
}

function SourceRow({
	source,
	catalog,
	provider,
}: {
	source: SourceView;
	catalog: SourceCatalog | undefined;
	provider: string;
}) {
	const { messages, locale } = useI18n();
	const copy = messages.sources;
	const failed = Boolean(source.lastError);
	const unsure = unsureLine(source, catalog, messages);
	const count = source.lastCount ?? source.openCount;

	return (
		<div className="grid grid-cols-[30px_minmax(0,1fr)_auto] items-start gap-3 px-4 py-3.5">
			<span
				className={cx(
					"grid size-[30px] place-items-center rounded-lg",
					failed
						? "bg-[color-mix(in_srgb,var(--danger)_14%,transparent)] text-danger"
						: "bg-surface-2 text-ink-2",
				)}
			>
				<Icon
					icon={failed ? TriangleAlert : SECTION_ICONS[source.section]}
					size={15}
				/>
			</span>
			<div className="grid min-w-0 gap-1">
				<span className="flex min-w-0 flex-wrap items-center gap-2">
					<span
						className={cx(
							"min-w-0 truncate text-sm font-semibold",
							source.enabled ? "text-ink" : "text-ink-2",
						)}
					>
						{source.name}
					</span>
					<Chip>
						<Icon icon={SECTION_ICONS[source.section]} size={12} />
						{messages.sections[source.section]}
					</Chip>
					{source.enabled ? null : <Chip>{copy.off}</Chip>}
				</span>
				<span className="text-[12.5px] leading-5 text-ink-2">
					{ruleSentence(source.filter, catalog, copy.rule)}
					{unsure ? (
						<>
							<br />
							{unsure}
						</>
					) : null}
				</span>
				<span className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
					{failed && source.lastError ? (
						<>
							<Chip tone="danger">
								{fmt(copy.syncFailedAt, {
									time: source.lastSyncAt
										? syncTime(source.lastSyncAt, locale)
										: "",
								}).trim()}
							</Chip>
							<span className="text-ink-2">
								{capitalize(
									sourceErrorText(messages, source.lastError, provider),
								)}
								. {fmt(copy.keptRows, { n: source.openCount })}
							</span>
						</>
					) : (
						<>
							<Chip tone={source.section === "new" ? "ok" : "neutral"}>
								{fmt(copy.issuesCount, { n: count })}
							</Chip>
							{source.lastUnsureCount ? (
								<Chip tone="accent">
									<Icon icon={CircleHelp} size={12} />
									{fmt(copy.unsureCount, { n: source.lastUnsureCount })}
								</Chip>
							) : null}
							{source.lastSyncAt ? (
								<span>
									{fmt(copy.fetchedAt, {
										time: syncTime(source.lastSyncAt, locale),
									})}
								</span>
							) : null}
						</>
					)}
				</span>
			</div>
			<Link
				to="/instellingen/verbindingen/$connectionId/bronnen/$sourceId"
				params={{ connectionId: source.connectionId, sourceId: source.id }}
				aria-label={`${copy.edit} ${source.name}`}
				className={buttonClass(failed ? "primary" : "secondary", "sm")}
			>
				<Icon icon={Pencil} size={14} className="lg:hidden" />
				<span className="hidden lg:inline">{copy.edit}</span>
			</Link>
		</div>
	);
}

/** W7b: no source yet; three examples prefill the form, or start empty. */
function NoSource({ connectionId }: { connectionId: string }) {
	const { messages } = useI18n();
	const copy = messages.sources;
	return (
		<div className="grid justify-items-center gap-1 px-5 pt-7 pb-6 text-center">
			<span className="mb-3 grid size-[52px] place-items-center rounded-[15px] bg-surface-2 text-accent-text">
				<Icon icon={Filter} size={26} />
			</span>
			<h3 className="m-0 text-base font-semibold">{copy.empty.title}</h3>
			<p className="m-0 mb-4 max-w-[430px] text-[13px] leading-5 text-ink-2">
				{copy.empty.body}
			</p>
			<div className="flex flex-wrap justify-center gap-2 text-left">
				{SOURCE_EXAMPLES.map((example) => (
					<Link
						key={example.key}
						to="/instellingen/verbindingen/$connectionId/bronnen/nieuw"
						params={{ connectionId }}
						search={{ example: example.key }}
						className="grid min-w-[150px] max-w-[220px] gap-px rounded-[10px] border border-line-2 bg-surface px-3 py-2 text-[12.5px] no-underline hover:border-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
					>
						<b className="text-[13px] font-semibold text-ink">
							{copy.examples[example.key].name}
						</b>
						<small className="text-[11.5px] text-ink-3">
							{messages.sections[example.section]} ·{" "}
							{copy.examples[example.key].body}
						</small>
					</Link>
				))}
			</div>
			<Link
				to="/instellingen/verbindingen/$connectionId/bronnen/nieuw"
				params={{ connectionId }}
				className={cx(buttonClass("secondary", "md"), "mt-3.5")}
			>
				<Icon icon={Plus} size={14} />
				{copy.empty.blank}
			</Link>
		</div>
	);
}

function RemoveConnectionDialog({
	open,
	onClose,
	connection,
	provider,
}: {
	open: boolean;
	onClose: () => void;
	connection: Connection;
	provider: string;
}) {
	const { messages } = useI18n();
	const copy = messages.sources.connection;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const navigate = useNavigate();
	const titleId = useId();
	const [busy, setBusy] = useState(false);
	const remove = async () => {
		setBusy(true);
		try {
			await api.removeConnection(connection.id);
			onClose();
			void navigate({ to: "/instellingen", search: { tab: "connections" } });
		} catch {
			queue.notify(messages.common.error);
		} finally {
			setBusy(false);
		}
	};
	return (
		<Modal open={open} onClose={onClose} labelledBy={titleId}>
			<h2 id={titleId} className="m-0 text-[17px] font-semibold">
				{fmt(copy.removeTitle, { provider })}
			</h2>
			<p className="m-0 text-sm leading-6 text-ink-2">
				{fmt(copy.removeBody, { provider })}
			</p>
			<div className="flex flex-wrap justify-end gap-2">
				<Button onClick={onClose}>{messages.sources.remove.cancel}</Button>
				<Button variant="danger" disabled={busy} onClick={() => void remove()}>
					{copy.remove}
				</Button>
			</div>
		</Modal>
	);
}
