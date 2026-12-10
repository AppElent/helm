import { fmt, plural } from "@helm/core/i18n";
import type { Connection, ConnectionKind, McpAgent } from "@helm/core/view";
import { Link } from "@tanstack/react-router";
import { LoaderCircle, Webhook } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import {
	Button,
	buttonClass,
	Chip,
	CopyField,
	cx,
	Icon,
	Modal,
	Panel,
	Switch,
} from "../../components/ui";
import { formatDate, formatDateTime } from "../../lib/format";
import { type HelmSnapshot, useHelmApi } from "../../lib/helm";
import type { T3StartChange } from "../../lib/helm/api";
import { useI18n } from "../../lib/i18n";
import { useAnswerQueue } from "../answering/answer-queue";
import { ConnectionChooser } from "./ConnectionChooser";
import { mcpAddress } from "./mcp";

const KINDS: ConnectionKind[] = ["issues", "code", "errors", "callback"];

/** The Callbacks group's anchor: card state 7 links here (W10h). */
export const CALLBACKS_ANCHOR = "callbacks";
/** How long the Callbacks group stays outlined after that link. */
const HIGHLIGHT_MS = 2000;

/** The T3-start notices: a newer save drops the previous one. */
const T3_START_TOPIC = "t3Start";

/** "Webhook · OpenBot": the name the T3-start copy uses. */
function useConnectionName() {
	const { messages } = useI18n();
	return (connection: Pick<Connection, "provider" | "account">) =>
		`${messages.providers[connection.provider]} · ${connection.account}`;
}

/**
 * The "T3-start" switch (APP-1209, design 1A and 2A): turning one on moves
 * the mark in one step, with an undo toast; turning it off asks nothing.
 * The toast names, and undo restores, the callback the server says it
 * replaced in that save: other switches stay usable while one saves, so
 * the list rendered before the save can be out of date. The undo also names
 * the T3 start this save left, so the server ignores it once a newer choice
 * was made anywhere: another settings tab and back, or another device.
 */
function useT3Start() {
	const { messages } = useI18n();
	const copy = messages.prefs.connections.t3Start;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const nameOf = useConnectionName();
	const failed = () =>
		queue.notify(copy.failed, undefined, {
			body: copy.failedBody,
			tone: "danger",
			expires: true,
			topic: T3_START_TOPIC,
		});
	const save = async (connection: Connection, on: boolean) => {
		let replaced: T3StartChange["replaced"];
		try {
			({ replaced } = await api.setT3Start(connection.id, on));
		} catch {
			failed();
			return;
		}
		// Every saved change supersedes the previous T3-start notice, also one
		// that replaced nothing: its undo would override this newer choice. By
		// topic, so also one from before this tab was left and opened again.
		queue.dismissNotice(T3_START_TOPIC);
		if (!replaced) return;
		const { id } = replaced;
		const undo = {
			label: copy.undo,
			run: () =>
				void api.setT3Start(id, true, on ? connection.id : null).catch(failed),
		};
		queue.notify(
			on ? fmt(copy.moved, { name: nameOf(connection) }) : copy.off,
			undo,
			{
				body: on
					? fmt(copy.movedBody, { previous: nameOf(replaced) })
					: copy.offBody,
				expires: true,
				topic: T3_START_TOPIC,
			},
		);
	};
	return save;
}

/**
 * Verbindingen (W5): grouped by kind, never by brand. A revoked or failing
 * connection says so and offers to reconnect; agents over MCP are listed
 * with what they posted.
 */
export function ConnectionsTab({ snapshot }: { snapshot: HelmSnapshot }) {
	const { messages, locale } = useI18n();
	const copy = messages.prefs.connections;
	const [choosing, setChoosing] = useState(false);
	const [chooserKind, setChooserKind] = useState<ConnectionKind | undefined>();
	const [revoking, setRevoking] = useState<McpAgent | null>(null);
	const perItem = snapshot.items.filter((item) => item.hasCallback).length;
	const callbacks = snapshot.connections.filter((c) => c.kind === "callback");
	const hasT3Start = callbacks.some((c) => c.t3Start && c.status !== "revoked");
	const saveT3Start = useT3Start();
	const callbacksRef = useRef<HTMLDivElement>(null);
	const [highlight, setHighlight] = useState(false);

	// From card state 7 ("Koppel T3 bij Verbindingen"): scroll to Callbacks
	// and outline the group for 2 s (W10h).
	useEffect(() => {
		if (window.location.hash !== `#${CALLBACKS_ANCHOR}`) return;
		callbacksRef.current?.scrollIntoView({ block: "start" });
		setHighlight(true);
		const id = setTimeout(() => setHighlight(false), HIGHLIGHT_MS);
		return () => clearTimeout(id);
	}, []);

	return (
		<div className="grid gap-5">
			<div className="flex justify-end">
				<Button
					variant="primary"
					size="sm"
					onClick={() => {
						setChooserKind(undefined);
						setChoosing(true);
					}}
				>
					{copy.add}
				</Button>
			</div>
			{KINDS.map((kind) => {
				const list = snapshot.connections.filter((c) => c.kind === kind);
				const isCallbacks = kind === "callback";
				const panel = (
					<Panel
						key={kind}
						id={isCallbacks ? CALLBACKS_ANCHOR : undefined}
						title={copy.kinds[kind]}
						aside={copy.kindHints[kind]}
						className={cx(
							"transition-shadow",
							isCallbacks &&
								highlight &&
								"border-accent ring-4 ring-accent-soft",
						)}
					>
						{isCallbacks && list.length === 0 ? (
							<div className="flex flex-wrap items-center gap-3 px-4 py-3">
								<span className="grid size-7 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-2">
									<Icon icon={Webhook} size={15} />
								</span>
								<div className="grid min-w-0 flex-1 gap-0.5">
									<span className="text-sm text-ink">
										{copy.t3Start.emptyTitle}
									</span>
									<span className="text-[12.5px] text-ink-3">
										{copy.t3Start.emptyBody}
									</span>
								</div>
								<Button
									variant="primary"
									size="sm"
									onClick={() => {
										setChooserKind("callback");
										setChoosing(true);
									}}
								>
									{copy.t3Start.emptyAction}
								</Button>
							</div>
						) : list.length === 0 ? (
							<p className="m-0 px-4 py-3 text-sm text-ink-3">{copy.empty}</p>
						) : null}
						{list.map((connection) => (
							<ConnectionRow
								key={connection.id}
								connection={connection}
								onT3Start={isCallbacks ? saveT3Start : undefined}
							/>
						))}
						{isCallbacks && list.length > 0 && !hasT3Start ? (
							<p className="m-0 bg-surface-2 px-4 py-3 text-[12.5px] leading-5 text-ink-3">
								{copy.t3Start.none}
							</p>
						) : null}
						{kind === "callback" && perItem > 0 ? (
							<div className="grid gap-0.5 px-4 py-3">
								<span className="text-sm text-ink">{copy.perItemTitle}</span>
								<span className="text-[12.5px] text-ink-3">
									{plural(locale, perItem, copy.perItem)}
								</span>
							</div>
						) : null}
					</Panel>
				);
				return isCallbacks ? (
					<div key={kind} ref={callbacksRef} className="scroll-mt-4">
						{panel}
					</div>
				) : (
					panel
				);
			})}
			<Panel title={copy.agents} aside={copy.agentsHint}>
				{snapshot.agents.map((agent) => (
					<div
						key={agent.id}
						className="flex min-h-12 items-center gap-3 px-4 py-2.5"
					>
						<div className="grid min-w-0 flex-1 gap-0.5">
							<span className="text-sm text-ink">{agent.client}</span>
							<span className="text-[12.5px] text-ink-3">
								{plural(locale, agent.itemCount, copy.agentLine, {
									time: formatDateTime(agent.lastPostedAt, locale),
								})}
							</span>
						</div>
						<Button
							size="sm"
							variant="danger"
							onClick={() => setRevoking(agent)}
						>
							{copy.revoke}
						</Button>
					</div>
				))}
				<div className="grid gap-1.5 px-4 py-3">
					<span className="text-sm text-ink">{copy.connectAgent}</span>
					<span className="text-[12.5px] text-ink-3">{copy.mcpUrlLabel}</span>
					<CopyField value={mcpAddress()} />
				</div>
			</Panel>
			<ConnectionChooser
				open={choosing}
				initialKind={chooserKind}
				onClose={() => setChoosing(false)}
			/>
			<RevokeDialog agent={revoking} onClose={() => setRevoking(null)} />
		</div>
	);
}

function ConnectionRow({
	connection,
	onT3Start,
}: {
	connection: Connection;
	/** Callbacks only: the "T3-start" switch's save (APP-1209). */
	onT3Start?: (connection: Connection, on: boolean) => Promise<void>;
}) {
	const { messages, locale } = useI18n();
	const copy = messages.prefs.connections;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const nameOf = useConnectionName();
	const [busy, setBusy] = useState(false);
	const [savingT3, setSavingT3] = useState(false);
	const provider = messages.providers[connection.provider];
	const broken = connection.status !== "active" || connection.lastSyncFailed;
	const revoked = connection.status === "revoked";
	const t3Start = onT3Start !== undefined && !!connection.t3Start && !revoked;
	const t3Line = onT3Start
		? revoked && connection.revokedAt
			? {
					text: fmt(
						connection.t3Start ? copy.t3Start.wasRevoked : copy.t3Start.revoked,
						{ date: formatDate(connection.revokedAt, locale) },
					),
					tone: connection.t3Start ? "text-danger" : "text-ink-3",
				}
			: t3Start
				? { text: copy.t3Start.line, tone: "text-accent-text" }
				: null
		: null;

	const lines: string[] = [];
	if (connection.viaSharedGrant) lines.push(copy.viaGrant);
	if (connection.scopeCount)
		lines.push(plural(locale, connection.scopeCount, copy.scopeCount));
	if (connection.kind === "code") lines.push(copy.codeLine);
	if (connection.revokedAt && !onT3Start)
		lines.push(
			fmt(copy.revokedOn, { date: formatDate(connection.revokedAt, locale) }),
		);
	else if (connection.lastSyncFailed) lines.push(copy.syncFailed);
	else if (connection.lastSyncAt)
		lines.push(
			fmt(copy.updated, {
				time: formatDateTime(connection.lastSyncAt, locale),
			}),
		);
	if (connection.secretLast4)
		lines.push(fmt(copy.signedSecret, { last4: connection.secretLast4 }));
	if (connection.lastDeliveryAt)
		lines.push(
			fmt(copy.lastDelivery, {
				time: formatDateTime(connection.lastDeliveryAt, locale),
			}),
		);

	const reconnect = async () => {
		setBusy(true);
		try {
			await api.reconnect(connection.id);
			queue.notify(fmt(copy.reconnected, { provider }));
		} catch {
			queue.notify(messages.common.error);
		} finally {
			setBusy(false);
		}
	};

	const toggleT3 = async (on: boolean) => {
		if (!onT3Start) return;
		setSavingT3(true);
		try {
			await onT3Start(connection, on);
		} finally {
			setSavingT3(false);
		}
	};

	return (
		<div className="grid gap-2 px-4 py-3">
			<div className="flex items-center gap-3 max-sm:flex-wrap">
				<div className="grid min-w-0 flex-1 gap-0.5">
					<span className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
						{provider}
						<span className="font-normal text-ink-3">{connection.account}</span>
						<Chip tone={broken ? "danger" : "ok"}>
							{broken
								? copy.status.error
								: connection.kind === "callback"
									? copy.status.callback
									: copy.status.active}
						</Chip>
						{t3Start ? <Chip tone="accent">{copy.t3Start.label}</Chip> : null}
					</span>
					{t3Line ? (
						<span className={cx("text-[12.5px] leading-5", t3Line.tone)}>
							{t3Line.text}
						</span>
					) : null}
					{lines.length > 0 ? (
						<span className="text-[12.5px] leading-5 text-ink-3">
							{lines.join(" · ")}
						</span>
					) : null}
				</div>
				{onT3Start ? (
					<div
						className={cx(
							"flex shrink-0 items-center gap-2 text-[12.5px] text-ink-2",
							"max-sm:w-full max-sm:justify-between max-sm:border-t max-sm:border-dashed max-sm:border-line max-sm:pt-2",
							revoked && "text-ink-3 [&_button:disabled]:opacity-40",
						)}
					>
						<span className="flex items-center gap-1.5">
							{savingT3 ? (
								<Icon icon={LoaderCircle} size={14} className="animate-spin" />
							) : null}
							{copy.t3Start.label}
						</span>
						<Switch
							checked={t3Start}
							disabled={revoked}
							pending={savingT3}
							label={fmt(copy.t3Start.a11yLabel, { name: nameOf(connection) })}
							onChange={(on) => void toggleT3(on)}
						/>
					</div>
				) : null}
				{broken ? (
					<Button
						size="sm"
						variant="primary"
						disabled={busy}
						onClick={() => void reconnect()}
					>
						{copy.reconnect}
					</Button>
				) : null}
			</div>
			{connection.kind === "issues" ? (
				<div className="flex flex-wrap items-start gap-x-3 gap-y-2">
					<ul className="m-0 grid min-w-0 flex-1 list-none gap-1 p-0 text-[12.5px] text-ink-2">
						{connection.sources.length === 0 ? (
							<li className="text-ink-3">{copy.noSource}</li>
						) : (
							connection.sources.map((source) => (
								<li
									key={source.id}
									className={cx(
										"truncate",
										source.lastError
											? "text-danger"
											: !source.enabled && "text-ink-3",
									)}
								>
									{fmt(copy.fetches, {
										section: messages.sections[source.section],
										filter: source.name,
									})}
								</li>
							))
						)}
					</ul>
					<div className="flex gap-2">
						<Link
							to="/instellingen/verbindingen/$connectionId/bronnen/nieuw"
							params={{ connectionId: connection.id }}
							className={buttonClass("ghost", "sm")}
						>
							{copy.addSource}
						</Link>
						<Link
							to="/instellingen/verbindingen/$connectionId"
							params={{ connectionId: connection.id }}
							className={buttonClass("secondary", "sm")}
						>
							{copy.manage}
						</Link>
					</div>
				</div>
			) : connection.kind === "errors" ? (
				<p className="m-0 text-[12.5px] text-ink-3">{copy.noSource}</p>
			) : null}
		</div>
	);
}

function RevokeDialog({
	agent,
	onClose,
}: {
	agent: McpAgent | null;
	onClose: () => void;
}) {
	const { messages } = useI18n();
	const copy = messages.prefs.connections;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const titleId = useId();
	return (
		<Modal open={agent !== null} onClose={onClose} labelledBy={titleId}>
			{agent ? (
				<>
					<h2 id={titleId} className="m-0 text-[17px] font-semibold">
						{fmt(copy.revokeTitle, { client: agent.client })}
					</h2>
					<p className="m-0 text-sm leading-6 text-ink-2">
						{fmt(copy.revokeBody, { client: agent.client })}
					</p>
					<div className="flex gap-2">
						<Button
							variant="primary"
							onClick={() => {
								api
									.revokeAgent(agent.id)
									.catch(() => queue.notify(messages.common.error));
								onClose();
							}}
						>
							{copy.revoke}
						</Button>
						<Button variant="ghost" onClick={onClose}>
							{messages.answering.cancel}
						</Button>
					</div>
				</>
			) : null}
		</Modal>
	);
}
