import { serverErrorCode } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import {
	SOURCE_MAX_ISSUES,
	type SourceSection,
	type SourceTest,
	type SourceTestRow,
	unsureView,
} from "@helm/core/sources";
import {
	TRIAGE_TYPES,
	type TriagePriority,
	type TriageType,
	unsureText,
} from "@helm/core/view";
import { CircleHelp, RefreshCw, TriangleAlert } from "lucide-react";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { AppDot, Button, Chip, cx, Icon } from "../../components/ui";
import { formatTime } from "../../lib/format";
import { useHelmApi } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { useAnswerQueue } from "../answering/answer-queue";
import type { SourceForm } from "./form";
import { toSourceDraft } from "./form";

export type TestState =
	| { status: "idle" }
	| { status: "loading" }
	| { status: "done"; result: SourceTest; at: number }
	| { status: "failed"; reason: TestFailure };

type TestFailure = "unreachable" | "rateLimited" | "revoked" | "invalid";

/**
 * How a failed test reads: revoked, an invalid rule and Linear asking Helm
 * to wait (APP-2203) have their own box.
 */
export function testFailure(caught: unknown): TestFailure {
	const code = serverErrorCode(caught);
	if (code === "providerRevoked") return "revoked";
	if (code === "invalidInput") return "invalid";
	if (code === "providerRateLimited") return "rateLimited";
	return "unreachable";
}

const FAILURE_COPY = {
	unreachable: ["failedTitle", "failedBody"],
	rateLimited: ["rateLimitedTitle", "rateLimitedBody"],
	revoked: ["revokedTitle", "revokedBody"],
	invalid: ["invalidTitle", "invalidBody"],
} as const satisfies Record<TestFailure, readonly [string, string]>;

/**
 * Test (W8 right, W9a–d): runs the form as it is now against the provider
 * and stores nothing. It runs when an existing source opens and on "Test",
 * never on keystrokes.
 */
export function TestPanel({
	connectionId,
	form,
	provider,
	runOnOpen,
}: {
	connectionId: string;
	form: SourceForm;
	provider: string;
	runOnOpen: boolean;
}) {
	const { messages, locale } = useI18n();
	const copy = messages.sources.test;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const [state, setState] = useState<TestState>({ status: "idle" });
	const [tested, setTested] = useState<SourceSection>(form.section);
	const formRef = useRef(form);
	formRef.current = form;
	const run = useRef(0);

	const test = useCallback(async () => {
		const id = ++run.current;
		const { section, filter, unsure, fields } = toSourceDraft(formRef.current);
		setTested(section);
		setState({ status: "loading" });
		try {
			const result = await api.testSource({
				connectionId,
				section,
				filter,
				unsure,
				fields,
			});
			if (id === run.current)
				setState({ status: "done", result, at: Date.now() });
		} catch (caught) {
			if (id === run.current)
				setState({ status: "failed", reason: testFailure(caught) });
		}
	}, [api, connectionId]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: once, on open
	useEffect(() => {
		if (runOnOpen) void test();
	}, []);

	const reconnect = async () => {
		try {
			await api.reconnect(connectionId);
			queue.notify(fmt(messages.prefs.connections.reconnected, { provider }));
			void test();
		} catch {
			queue.notify(messages.common.error);
		}
	};

	const loading = state.status === "loading";
	const broad =
		state.status === "done" && state.result.total > SOURCE_MAX_ISSUES;
	const sectionName = messages.sections[tested];

	let header: { title: string; sub?: string };
	if (state.status === "loading")
		header = { title: copy.loading, sub: fmt(copy.asking, { provider }) };
	else if (state.status === "done") {
		const { total, unsure } = state.result;
		const time = formatTime(state.at, locale);
		header = {
			title:
				total === 0
					? copy.none
					: broad
						? fmt(copy.capped, { n: total })
						: total === 1
							? copy.matchOne
							: fmt(copy.match, { n: total }),
			sub:
				tested === "triaged" && total > 0
					? fmt(copy.testedAt, { time, k: unsure })
					: fmt(copy.testedAtPlain, { time }),
		};
	} else header = { title: copy.title };

	return (
		<section aria-label={copy.title} className="grid content-start gap-3">
			{broad && state.status === "done" ? (
				<Callout tone="accent">
					<b className="font-semibold">
						{fmt(copy.broadTitle, { n: state.result.total })}
					</b>{" "}
					{copy.broadBody}
				</Callout>
			) : null}
			{state.status === "failed" ? (
				<Callout tone="danger">
					<b className="font-semibold">
						{fmt(copy[FAILURE_COPY[state.reason][0]], { provider })}
					</b>{" "}
					{copy[FAILURE_COPY[state.reason][1]]}
					{state.reason === "invalid" ? null : (
						<div className="mt-2">
							{state.reason === "revoked" ? (
								<Button
									size="sm"
									variant="primary"
									onClick={() => void reconnect()}
								>
									{copy.reconnect}
								</Button>
							) : (
								<Button size="sm" onClick={() => void test()}>
									{copy.retry}
								</Button>
							)}
						</div>
					)}
				</Callout>
			) : null}
			<div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface">
				<div
					className="flex items-center justify-between gap-3 border-b border-line px-3.5 py-3"
					aria-live="polite"
				>
					<div className="grid min-w-0">
						<b className="text-[13.5px] font-semibold">{header.title}</b>
						{header.sub ? (
							<small className="text-[12px] text-ink-3">{header.sub}</small>
						) : null}
					</div>
					<Button size="sm" disabled={loading} onClick={() => void test()}>
						<Icon icon={RefreshCw} size={13} />
						{state.status === "idle" ? copy.run : copy.again}
					</Button>
				</div>
				{state.status === "loading" ? (
					<TestSkeleton label={copy.loading} />
				) : state.status === "done" ? (
					state.result.total === 0 ? (
						<p className="m-0 px-3.5 py-4 text-[13px] leading-5 text-ink-2">
							{copy.noneBody}
						</p>
					) : (
						<>
							<ul className="m-0 list-none divide-y divide-line p-0">
								{unsureFirst(state.result.rows).map((row) => (
									<TestRow key={row.key} row={row} />
								))}
							</ul>
							<MoreLine result={state.result} />
						</>
					)
				) : state.status === "idle" ? (
					<p className="m-0 px-3.5 py-4 text-[13px] leading-5 text-ink-2">
						{fmt(copy.idle, { provider })}
					</p>
				) : null}
			</div>
			<p className="m-0 px-1 text-[12px] leading-5 text-ink-3">
				{fmt(copy.under, { section: sectionName })}
			</p>
		</section>
	);
}

/** The top five, unsure first (they are the ones that reach Nu). */
export function unsureFirst(rows: SourceTestRow[]): SourceTestRow[] {
	return rows
		.map((row, index) => ({ row, index }))
		.sort(
			(a, b) =>
				Number(Boolean(unsureView(b.row.uncertainty))) -
					Number(Boolean(unsureView(a.row.uncertainty))) || a.index - b.index,
		)
		.slice(0, 5)
		.map(({ row }) => row);
}

function MoreLine({ result }: { result: SourceTest }) {
	const copy = useI18n().messages.sources.test;
	const shown = Math.min(result.rows.length, 5);
	const more = Math.min(result.total, SOURCE_MAX_ISSUES) - shown;
	if (more <= 0) return null;
	return (
		<p className="m-0 border-t border-line px-3.5 py-2.5 text-[12px] text-ink-3">
			{fmt(copy.more, { n: more })}
		</p>
	);
}

function Callout({
	tone,
	children,
}: {
	tone: "accent" | "danger";
	children: ReactNode;
}) {
	return (
		<div
			role={tone === "danger" ? "alert" : "status"}
			className={cx(
				"grid grid-cols-[auto_minmax(0,1fr)] gap-2.5 rounded-[var(--radius-card)] px-3.5 py-3 text-[13px] leading-5",
				tone === "danger"
					? "bg-[color-mix(in_srgb,var(--danger)_12%,var(--surface))]"
					: "bg-accent-soft",
			)}
		>
			<Icon
				icon={TriangleAlert}
				size={16}
				className={cx(
					"mt-0.5",
					tone === "danger" ? "text-danger" : "text-accent-text",
				)}
			/>
			<div>{children}</div>
		</div>
	);
}

function TestSkeleton({ label }: { label: string }) {
	return (
		<div role="status" aria-busy="true" aria-label={label} className="grid">
			{[85, 70, 78].map((width) => (
				<div
					key={width}
					className="grid grid-cols-[70px_minmax(0,1fr)] gap-2.5 border-b border-line px-3.5 py-2.5 last:border-b-0"
				>
					<span className="h-3 w-14 animate-pulse rounded bg-surface-2" />
					<span className="grid gap-2">
						<span
							className="h-3 animate-pulse rounded bg-surface-2"
							style={{ width: `${width}%` }}
						/>
						<span className="h-2 w-2/5 animate-pulse rounded bg-surface-2" />
					</span>
				</div>
			))}
		</div>
	);
}

const PRIORITY_BARS: Record<TriagePriority, number> = {
	low: 1,
	medium: 2,
	high: 3,
	urgent: 3,
};

/** Priority as three bars, like Linear's, then its word. */
export function PriorityBars({ priority }: { priority: TriagePriority }) {
	const on = PRIORITY_BARS[priority];
	return (
		<span
			aria-hidden="true"
			className="inline-flex h-2.5 items-end gap-[1.5px]"
		>
			{[4, 7, 10].map((height, index) => (
				<i
					key={height}
					className={cx(
						"w-[3px] rounded-[1px]",
						priority === "urgent" ? "bg-danger" : "bg-ink-3",
						index >= on && "opacity-30",
					)}
					style={{ height }}
				/>
			))}
		</span>
	);
}

/** One issue as Triaged would show it: unsure reason, priority, App, state, Soort. */
function TestRow({ row }: { row: SourceTestRow }) {
	const { triage } = useI18n().messages;
	const unsure = unsureView(row.uncertainty);
	const type =
		row.type && (TRIAGE_TYPES as readonly string[]).includes(row.type)
			? triage.types[row.type as TriageType]
			: row.type;
	return (
		<li className="grid grid-cols-[70px_minmax(0,1fr)] gap-x-2.5 gap-y-1 px-3.5 py-2.5 text-[13px]">
			<span className="pt-px font-mono text-[12px] text-ink-3">{row.key}</span>
			<span className="truncate font-semibold">{row.title}</span>
			<span className="col-start-2 flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-3">
				{unsure ? (
					<Chip tone="accent">
						<Icon icon={CircleHelp} size={11} />
						{unsureText(triage.reasons, unsure)}
					</Chip>
				) : null}
				{row.priority ? (
					<span className="inline-flex items-center gap-1">
						<PriorityBars priority={row.priority} />
						{triage.priorities[row.priority]}
					</span>
				) : null}
				{row.app ? <AppDot app={row.app} /> : null}
				{row.state ? <span>· {row.state}</span> : null}
				{type ? <span>· {type}</span> : null}
			</span>
		</li>
	);
}
