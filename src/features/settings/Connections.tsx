import { errorMessage } from "@helm/core/errors";
import { fmt, plural } from "@helm/core/i18n";
import type { Connection, ConnectionKind, McpAgent } from "@helm/core/view";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import {
	Button,
	buttonClass,
	Chip,
	CopyField,
	cx,
	Modal,
	Panel,
	Switch,
} from "../../components/ui";
import { formatDate, formatDateTime } from "../../lib/format";
import { type HelmSnapshot, useHelmApi } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { useAnswerQueue } from "../answering/answer-queue";
import { ConnectionChooser } from "./ConnectionChooser";
import { mcpAddress } from "./mcp";

const KINDS: ConnectionKind[] = ["issues", "code", "errors", "callback"];

/**
 * Verbindingen (W5): grouped by kind, never by brand. A revoked or failing
 * connection says so and offers to reconnect; agents over MCP are listed
 * with what they posted.
 */
export function ConnectionsTab({ snapshot }: { snapshot: HelmSnapshot }) {
	const { messages, locale } = useI18n();
	const copy = messages.prefs.connections;
	const [choosing, setChoosing] = useState(false);
	const [revoking, setRevoking] = useState<McpAgent | null>(null);
	const perItem = snapshot.items.filter((item) => item.hasCallback).length;

	return (
		<div className="grid gap-5">
			<div className="flex justify-end">
				<Button variant="primary" size="sm" onClick={() => setChoosing(true)}>
					{copy.add}
				</Button>
			</div>
			{KINDS.map((kind) => {
				const list = snapshot.connections.filter((c) => c.kind === kind);
				return (
					<Panel
						key={kind}
						title={copy.kinds[kind]}
						aside={copy.kindHints[kind]}
					>
						{list.length === 0 && !(kind === "callback" && perItem > 0) ? (
							<p className="m-0 px-4 py-3 text-sm text-ink-3">{copy.empty}</p>
						) : null}
						{list.map((connection) => (
							<ConnectionRow key={connection.id} connection={connection} />
						))}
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
			<T3Panel on={snapshot.settings.t3Factory} />
			<ConnectionChooser open={choosing} onClose={() => setChoosing(false)} />
			<RevokeDialog agent={revoking} onClose={() => setRevoking(null)} />
		</div>
	);
}

/**
 * "Open in T3" (APP-1960): off, its prompt names no runbook, secret store or
 * repository; on, it adds the factory's. While a save runs the switch is
 * pending and ignores taps, so two saves never overlap; a failed save says so.
 */
function T3Panel({ on }: { on: boolean }) {
	const { messages } = useI18n();
	const copy = messages.prefs.connections;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const [saving, setSaving] = useState(false);
	const toggle = (next: boolean) => {
		if (saving) return;
		setSaving(true);
		api
			.setT3Factory(next)
			.catch(() => queue.notify(messages.prefs.notifications.saveFailed))
			.finally(() => setSaving(false));
	};
	return (
		<Panel title={copy.t3}>
			<div className="flex min-h-12 items-center gap-3 px-4 py-2.5">
				<div className="grid min-w-0 flex-1 gap-0.5">
					<span className="text-sm text-ink">{copy.t3FactoryRow}</span>
					<span className="text-[12.5px] leading-5 text-ink-3">
						{copy.t3FactoryHint}
					</span>
				</div>
				<Switch
					checked={on}
					pending={saving}
					label={copy.t3FactoryRow}
					onChange={toggle}
				/>
			</div>
		</Panel>
	);
}

function ConnectionRow({ connection }: { connection: Connection }) {
	const { messages, locale } = useI18n();
	const copy = messages.prefs.connections;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const [busy, setBusy] = useState(false);
	const provider = messages.providers[connection.provider];
	const broken = connection.status !== "active" || connection.lastSyncFailed;

	const lines: string[] = [];
	if (connection.viaSharedGrant) lines.push(copy.viaGrant);
	if (connection.scopeCount)
		lines.push(plural(locale, connection.scopeCount, copy.scopeCount));
	if (connection.kind === "code") lines.push(copy.codeLine);
	if (connection.revokedAt)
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

	return (
		<div className="grid gap-2 px-4 py-3">
			<div className="flex items-center gap-3">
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
					</span>
					{lines.length > 0 ? (
						<span className="text-[12.5px] leading-5 text-ink-3">
							{lines.join(" · ")}
						</span>
					) : null}
				</div>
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
			) : connection.cleanup?.length ? (
				<CleanupSwitches connection={connection} />
			) : null}
		</div>
	);
}

/**
 * "Mag opruimen" under an active callback (APP-2173,
 * designs/connections/cleanup_final.md): one switch per connected agent.
 * While a save runs that switch is pending and ignores taps; a failed save
 * leaves it as it was and says so.
 */
function CleanupSwitches({ connection }: { connection: Connection }) {
	const { messages } = useI18n();
	const copy = messages.prefs.connections;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
	const toggle = (clientId: string, on: boolean) => {
		if (saving.has(clientId)) return;
		setSaving((current) => new Set(current).add(clientId));
		api
			.setCleanupAgent({ connectionId: connection.id, clientId, on })
			.catch((caught: unknown) =>
				queue.notify(
					errorMessage(
						messages,
						caught,
						messages.prefs.notifications.saveFailed,
					),
				),
			)
			.finally(() =>
				setSaving((current) => {
					const next = new Set(current);
					next.delete(clientId);
					return next;
				}),
			);
	};
	return (
		<div className="grid gap-1 border-t border-dashed border-line-2 pt-2">
			<span className="text-[12px] font-semibold text-ink-2">
				{copy.cleanupTitle}
			</span>
			{connection.cleanup?.map((agent) => (
				<div
					key={agent.clientId}
					className="flex min-h-8 items-center justify-between gap-3"
				>
					{/* Wraps, never truncates: two agents of one name differ only in their client id. */}
					<span className="min-w-0 text-[13.5px] text-ink [overflow-wrap:anywhere]">
						{agent.label}
					</span>
					<Switch
						checked={agent.on}
						pending={saving.has(agent.clientId)}
						label={fmt(copy.cleanupLabel, {
							agent: agent.label,
							callback: connection.account,
						})}
						onChange={(on) => toggle(agent.clientId, on)}
					/>
				</div>
			))}
			<p className="m-0 text-[12.5px] leading-5 text-ink-3">
				{copy.cleanupHint}
			</p>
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
