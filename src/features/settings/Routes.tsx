import { fmt } from "@helm/core/i18n";
import {
	type Route,
	type RouteAction,
	type RouteActionType,
	SECTION_KEYS,
	type SectionKey,
} from "@helm/core/view";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { Button, Chip, cx, Icon, Panel } from "../../components/ui";
import { type HelmSnapshot, useHelmApi } from "../../lib/helm";
import { type Locale, type Messages, useI18n } from "../../lib/i18n";
import { useAnswerQueue } from "../answering/answer-queue";

const ROUTED = SECTION_KEYS.filter((key) => key !== "new" && key !== "triaged");
const ACTION_TYPES: RouteActionType[] = [
	"issue.comment",
	"issue.label",
	"issue.state",
	"issue.create",
	"error.status",
	"callback.notify",
];

export function actionLabel(
	action: Pick<RouteAction, "type" | "target">,
	messages: Messages,
) {
	return fmt(messages.routeActions[action.type], {
		target: action.target ?? "",
	});
}

/**
 * Routes (W6): per section, what Helm does with your answer. A section
 * without actions still works: the agent fetches the answer over MCP.
 */
export function RoutesTab({ snapshot }: { snapshot: HelmSnapshot }) {
	const { messages } = useI18n();
	const copy = messages.prefs.routes;
	const [open, setOpen] = useState<SectionKey | null>(null);
	return (
		<div className="grid gap-4">
			<Panel title={copy.title}>
				<div className="flex items-center gap-3 px-4 py-3">
					<div className="grid min-w-0 flex-1 gap-0.5">
						<span className="text-sm font-medium">{copy.newAndTriaged}</span>
						<span className="text-[12.5px] text-ink-3">
							{copy.fixedNewTriaged}
						</span>
					</div>
					<Chip>{copy.fixed}</Chip>
				</div>
				{ROUTED.map((section) => (
					<RouteRow
						key={section}
						section={section}
						route={snapshot.routes.find((r) => r.section === section)}
						open={open === section}
						onToggle={() =>
							setOpen((current) => (current === section ? null : section))
						}
					/>
				))}
			</Panel>
			<p className="m-0 text-[12.5px] leading-5 text-ink-3">
				<strong className="font-semibold text-ink-2">{copy.alwaysMcp}.</strong>{" "}
				{copy.footer}
			</p>
		</div>
	);
}

function RouteRow({
	section,
	route,
	open,
	onToggle,
}: {
	section: SectionKey;
	route: Route | undefined;
	open: boolean;
	onToggle: () => void;
}) {
	const { messages } = useI18n();
	const copy = messages.prefs.routes;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const actions = route?.actions ?? [];
	const summary =
		actions.length > 0
			? actions.map((action) => actionLabel(action, messages)).join(" · ")
			: copy.noActions;
	const panelId = `route-${section}`;

	const fail = () => queue.notify(messages.prefs.notifications.saveFailed);

	return (
		<div>
			<button
				type="button"
				aria-expanded={open}
				aria-controls={panelId}
				aria-label={fmt(copy.toggle, { section: messages.sections[section] })}
				onClick={onToggle}
				className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2"
			>
				<span className="grid min-w-0 flex-1 gap-0.5">
					<span className="text-sm font-medium text-ink">
						{messages.sections[section]}
					</span>
					<span className="truncate text-[12.5px] text-ink-3">{summary}</span>
				</span>
				<Icon
					icon={ChevronDown}
					className={cx(
						"shrink-0 text-ink-3 transition-transform",
						open && "rotate-180",
					)}
				/>
			</button>
			{open ? (
				<div
					id={panelId}
					className="grid gap-3 border-t border-line bg-bg/40 px-4 py-3"
				>
					{actions.length === 0 ? (
						<p className="m-0 text-[13px] text-ink-3">{copy.noActions}</p>
					) : (
						<ul className="m-0 grid list-none gap-2 p-0">
							{actions.map((action) => (
								<ActionRow key={action.id} section={section} action={action} />
							))}
						</ul>
					)}
					<div className="flex flex-wrap items-center gap-2">
						<select
							aria-label={copy.chooseAction}
							value=""
							onChange={(event) => {
								const type = event.target.value as RouteActionType;
								if (type) api.addRouteAction({ section, type }).catch(fail);
							}}
							className="min-h-8 rounded-[var(--radius-control)] border border-line bg-surface px-2 text-[13px] text-ink"
						>
							<option value="">{copy.addAction}</option>
							{ACTION_TYPES.map((type) => (
								<option key={type} value={type}>
									{actionLabel({ type, target: "…" }, messages)}
								</option>
							))}
						</select>
						<Button
							size="sm"
							onClick={() =>
								api
									.testRoute(section)
									.then((count) =>
										queue.notify(
											count > 0
												? fmt(copy.testSent, { count })
												: copy.testNothing,
										),
									)
									.catch(fail)
							}
						>
							{copy.test}
						</Button>
						{route ? (
							<span className="ml-auto text-[12.5px] text-ink-3">
								{fmt(copy.last7, {
									delivered: route.delivered7d,
									failed: route.failed7d,
								})}
							</span>
						) : null}
					</div>
				</div>
			) : null}
		</div>
	);
}

function ActionRow({
	section,
	action,
}: {
	section: SectionKey;
	action: RouteAction;
}) {
	const { messages } = useI18n();
	const copy = messages.prefs.routes;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState<Record<Locale, string>>(
		action.template ?? { nl: "", en: "" },
	);
	const fail = () => queue.notify(messages.prefs.notifications.saveFailed);
	return (
		<li className="grid gap-2 rounded-[var(--radius-card)] border border-line bg-surface px-3 py-2.5">
			<div className="flex items-center gap-2">
				<span className="min-w-0 flex-1 text-[13.5px] font-medium">
					{actionLabel(action, messages)}
				</span>
				{action.type === "issue.comment" && !editing ? (
					<Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
						{copy.edit}
					</Button>
				) : null}
				<Button
					size="sm"
					variant="ghost"
					onClick={() =>
						api.removeRouteAction({ section, actionId: action.id }).catch(fail)
					}
				>
					{copy.remove}
				</Button>
			</div>
			{action.type === "callback.notify" ? (
				<span className="text-[12.5px] text-ink-3">{copy.callbackNote}</span>
			) : null}
			{action.type === "issue.comment" ? (
				editing ? (
					<form
						className="grid gap-2"
						onSubmit={(event) => {
							event.preventDefault();
							api
								.saveTemplate({ section, actionId: action.id, template: draft })
								.then(() => setEditing(false))
								.catch(fail);
						}}
					>
						{(["nl", "en"] as const).map((locale) => (
							<label
								key={locale}
								className="grid gap-1 text-[12.5px] font-medium text-ink-2"
							>
								{locale === "nl" ? copy.templateNl : copy.templateEn}
								<input
									value={draft[locale]}
									onChange={(event) =>
										setDraft((all) => ({
											...all,
											[locale]: event.target.value,
										}))
									}
									className="min-h-9 rounded-[var(--radius-control)] border border-line bg-surface px-2 font-mono text-[13px] text-ink"
								/>
							</label>
						))}
						<div className="flex gap-2">
							<Button size="sm" type="submit" variant="primary">
								{copy.save}
							</Button>
							<Button
								size="sm"
								variant="ghost"
								onClick={() => setEditing(false)}
							>
								{copy.cancel}
							</Button>
						</div>
					</form>
				) : action.template ? (
					<div className="grid gap-1 font-mono text-[12px] text-ink-2">
						<span>
							<span className="text-ink-3">NL </span>
							{action.template.nl}
						</span>
						<span>
							<span className="text-ink-3">EN </span>
							{action.template.en}
						</span>
					</div>
				) : null
			) : null}
		</li>
	);
}
