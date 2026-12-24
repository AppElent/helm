import { fmt } from "@helm/core/i18n";
import {
	DEFAULT_MAX_MINUTES,
	DEFAULT_MIN_MINUTES,
	LIMITS,
	SECTIONS,
	type Section,
	TIERS,
} from "@helm/core/model";
import { useBlocker } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useId, useState } from "react";
import { Button, Icon, Modal } from "../../components/ui";
import { useHelmApi } from "../../lib/helm";
import type { Delegation, Rule, RuleDraft } from "../../lib/helm/api";
import { useI18n } from "../../lib/i18n";
import { RuleStatsPanel } from "./RuleStats";
import { sensitiveSection, useRuleAction } from "./useRuleAction";

const input =
	"min-h-10 w-full min-w-0 rounded-[var(--radius-control)] border border-line bg-surface px-2 text-sm text-ink";
const hint = "m-0 text-[12.5px] leading-5 text-ink-3";
const pill =
	"inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] border border-line px-2.5 py-2 text-[13px] has-checked:border-accent has-checked:bg-accent-soft has-checked:text-accent-text has-focus-visible:outline-2 has-focus-visible:outline-accent";

function toggle<T>(values: T[], value: T) {
	return values.includes(value)
		? values.filter((entry) => entry !== value)
		: [...values, value];
}

/** No selection must never silently widen a rule to every app or asker. */
function Scope({
	label,
	all,
	choices,
	selected,
	change,
}: {
	label: string;
	all: string;
	choices: { id: string; name: string }[];
	selected?: string[];
	change: (ids?: string[]) => void;
}) {
	const options = new Map(choices.map((c) => [c.id, c.name]));
	for (const id of selected ?? []) if (!options.has(id)) options.set(id, id);
	return (
		<fieldset className="grid gap-2">
			<legend className="mb-1 font-medium">{label}</legend>
			<label className="flex items-center gap-2">
				<input
					type="checkbox"
					checked={!selected}
					disabled={!options.size}
					onChange={(event) => change(event.target.checked ? undefined : [])}
				/>
				{all}
			</label>
			{selected ? (
				<div className="flex flex-wrap gap-1.5">
					{[...options].map(([id, name]) => (
						<label key={id} className={pill}>
							<input
								type="checkbox"
								checked={selected.includes(id)}
								onChange={() => change(toggle(selected, id))}
							/>
							{name}
						</label>
					))}
				</div>
			) : null}
		</fieldset>
	);
}

function initial(rule?: Rule) {
	return {
		type: rule?.answerer.type ?? "agent",
		clientId: rule?.answerer.type === "agent" ? rule.answerer.clientId : "",
		wait: String(
			rule?.answerer.type === "default"
				? rule.answerer.afterMinutes
				: DEFAULT_MIN_MINUTES,
		),
		match: rule?.match ?? { sections: [], maxTier: "low" },
		allowHighMerge: rule?.allowHighMerge ?? false,
		name: rule?.name ?? "",
	};
}

export function RuleEditor({
	rule,
	options,
	onClose,
}: {
	rule?: Rule;
	options: Delegation;
	onClose: () => void;
}) {
	const { messages } = useI18n();
	const copy = messages.delegationWeb;
	const api = useHelmApi();
	const title = useId();
	const confirmTitle = useId();
	const [draft, setDraft] = useState(() => initial(rule));
	const [prompt, setPrompt] = useState<"delete" | "discard">();
	const action = useRuleAction();
	const dirty = JSON.stringify(draft) !== JSON.stringify(initial(rule));
	const blocker = useBlocker({
		shouldBlockFn: () => dirty || action.busy,
		enableBeforeUnload: () => dirty || action.busy,
		withResolver: true,
	});
	const close = () => (dirty ? setPrompt("discard") : onClose());
	const { match, type, clientId, allowHighMerge, name, wait } = draft;
	const isAgent = type === "agent";
	const agent = options.agents.find((entry) => entry.clientId === clientId);
	const minutes = Number(wait);
	const validWait =
		/^\d+$/.test(wait) &&
		minutes >= DEFAULT_MIN_MINUTES &&
		minutes <= DEFAULT_MAX_MINUTES;
	const valid =
		!!name.trim() &&
		!!match.sections.length &&
		match.apps?.length !== 0 &&
		match.askers?.length !== 0 &&
		(isAgent ? !!agent : validWait);
	const sections = SECTIONS.filter((s) => isAgent || !sensitiveSection(s));
	function patch(change: Partial<typeof draft>) {
		setDraft((current) => ({ ...current, ...change }));
	}
	function patchMatch(change: Partial<Rule["match"]>) {
		patch({ match: { ...match, ...change } });
	}
	function changeSections(sections: Section[]) {
		patch({
			match: { ...match, sections },
			allowHighMerge: allowHighMerge && sections.includes("merge"),
		});
	}
	function save() {
		if (!dirty || !valid || action.busy) return;
		const args: RuleDraft = {
			...(rule ? { id: rule._id, updatedAt: rule.updatedAt } : {}),
			name: name.trim(),
			match,
			allowHighMerge,
			answerer:
				isAgent && agent
					? { type: "agent", clientId: agent.clientId, name: agent.name }
					: { type: "default", afterMinutes: minutes },
		};
		const sensitive = match.sections.filter(sensitiveSection);
		void action.start({
			run: async (token) => {
				await api.saveRule(args, token);
				onClose();
			},
			confirmation: sensitive.length
				? fmt(copy.confirm, {
						sections: sensitive.map((s) => messages.sections[s]).join(", "),
					})
				: undefined,
		});
	}
	const deleting = prompt === "delete" && rule;
	const keep = () => {
		setPrompt(undefined);
		blocker.reset?.();
	};
	return (
		<>
			<Modal
				side
				open={!action.verifying}
				onClose={close}
				labelledBy={title}
				dismissable={!action.busy}
			>
				<div className="flex items-center justify-between gap-3">
					<h2 id={title} className="m-0 text-lg font-semibold">
						{rule ? copy.edit : copy.newTitle}
					</h2>
					<Button
						variant="ghost"
						aria-label={messages.answering.cancel}
						disabled={action.busy}
						onClick={close}
					>
						<Icon icon={X} />
					</Button>
				</div>
				{rule ? <RuleStatsPanel rule={rule} /> : null}
				<form
					onSubmit={(event) => {
						event.preventDefault();
						save();
					}}
					className="grid min-w-0 gap-4 text-sm [overflow-wrap:anywhere]"
				>
					<fieldset
						className="grid min-w-0 gap-5 disabled:opacity-70"
						disabled={action.busy}
					>
						<fieldset className="grid gap-2">
							<legend className="mb-2 font-medium">{copy.who}</legend>
							<div className="flex flex-wrap gap-1.5">
								{(["agent", "default"] as const).map((value) => (
									<label key={value} className={pill}>
										<input
											type="radio"
											name="answerer"
											checked={type === value}
											onChange={() => {
												if (value === "default")
													changeSections(
														match.sections.filter((s) => !sensitiveSection(s)),
													);
												patch({ type: value });
											}}
										/>
										{value === "agent" ? copy.anAgent : copy.defaults}
									</label>
								))}
							</div>
							{isAgent ? (
								<>
									<select
										className={input}
										aria-label={copy.agent}
										value={clientId}
										onChange={(event) =>
											patch({ clientId: event.target.value })
										}
									>
										<option value="">{copy.chooseAgent}</option>
										{options.agents.map((entry) => (
											<option key={entry.clientId} value={entry.clientId}>
												{entry.name} · {entry.clientId}
											</option>
										))}
									</select>
									<p className={hint}>
										{options.agents.length ? copy.agentFoot : copy.noAgents}
										{agent ? (
											<code className="block [overflow-wrap:anywhere]">
												{agent.clientId}
											</code>
										) : null}
									</p>
								</>
							) : (
								<>
									<label className="grid gap-1">
										{copy.wait}
										<input
											className={input}
											inputMode="numeric"
											value={wait}
											aria-invalid={!validWait}
											onChange={(event) => patch({ wait: event.target.value })}
										/>
									</label>
								</>
							)}
						</fieldset>
						<fieldset>
							<legend className="mb-2 font-medium">{copy.sections}</legend>
							<div className="flex flex-wrap gap-1.5">
								{sections.map((section) => (
									<label className={pill} key={section}>
										<input
											type="checkbox"
											checked={match.sections.includes(section)}
											onChange={() =>
												changeSections(toggle(match.sections, section))
											}
										/>
										{messages.sections[section]}
									</label>
								))}
							</div>
						</fieldset>
						<fieldset className="grid gap-1">
							<legend className="mb-2 font-medium">{copy.tier}</legend>
							<div className="flex flex-wrap gap-1.5">
								{TIERS.map((tier) => (
									<label key={tier} className={pill}>
										<input
											type="radio"
											name="tier"
											checked={match.maxTier === tier}
											onChange={() =>
												patch({
													match: { ...match, maxTier: tier },
													allowHighMerge: tier === "high" && allowHighMerge,
												})
											}
										/>
										{messages.triage.risks[tier]}
									</label>
								))}
							</div>
							<p className={hint}>{copy.noTier}</p>
						</fieldset>
						<Scope
							label={copy.apps}
							all={copy.all}
							choices={options.apps.map((app) => ({ id: app, name: app }))}
							selected={match.apps}
							change={(apps) => patchMatch({ apps })}
						/>
						<Scope
							label={copy.askers}
							all={copy.anyAgent}
							choices={options.agents.map((entry) => ({
								id: entry.clientId,
								name: `${entry.name} · ${entry.clientId}`,
							}))}
							selected={match.askers}
							change={(askers) => patchMatch({ askers })}
						/>
						{isAgent && match.sections.includes("merge") ? (
							<div>
								<label className="flex items-center gap-2">
									<input
										type="checkbox"
										checked={allowHighMerge}
										disabled={match.maxTier !== "high"}
										onChange={(event) =>
											patch({ allowHighMerge: event.target.checked })
										}
									/>
									{copy.highMerge}
								</label>
								{match.maxTier !== "high" ? (
									<p className={hint}>{messages.delegationMobile.highHint}</p>
								) : null}
							</div>
						) : null}
						<label className="grid gap-1 font-medium">
							{copy.name}
							<input
								className={input}
								maxLength={LIMITS.name}
								value={name}
								onChange={(event) => patch({ name: event.target.value })}
							/>
						</label>
						{match.sections.some(sensitiveSection) ? (
							<p className={hint}>{copy.lockFootWeb}</p>
						) : null}
					</fieldset>
					<div className="sticky bottom-0 grid gap-2 border-t border-line bg-surface py-3">
						{action.error ? (
							<p role="alert" className="m-0 text-sm text-danger">
								{action.error}
							</p>
						) : null}
						<div className="flex flex-wrap gap-2">
							<Button
								type="submit"
								variant="primary"
								disabled={!dirty || !valid || action.busy}
							>
								{action.busy ? copy.savePending : copy.save}
							</Button>
							<Button variant="ghost" onClick={close} disabled={action.busy}>
								{messages.answering.cancel}
							</Button>
						</div>
					</div>
				</form>
				{rule ? (
					<div className="grid justify-items-start gap-2">
						<Button
							variant="danger"
							disabled={action.busy}
							onClick={() => setPrompt("delete")}
						>
							{copy.delete}
						</Button>
						<p className={hint}>{copy.deleteFoot}</p>
					</div>
				) : null}
			</Modal>
			{action.dialog}
			<Modal
				labelledBy={confirmTitle}
				open={!!prompt || blocker.status === "blocked"}
				onClose={keep}
			>
				<h2 id={confirmTitle} className="m-0 text-base font-semibold">
					{deleting
						? fmt(copy.deleteTitle, { name: deleting.name })
						: copy.discardTitle}
				</h2>
				{deleting ? (
					<p className="m-0 text-sm text-ink-2">{copy.deleteFoot}</p>
				) : null}
				<div className="flex flex-wrap gap-2">
					<Button variant="ghost" onClick={keep}>
						{messages.answering.cancel}
					</Button>
					<Button
						variant="danger"
						disabled={action.busy}
						onClick={() => {
							if (deleting) {
								setPrompt(undefined);
								void action.start({
									run: async () => {
										await api.removeRule(deleting);
										onClose();
									},
								});
							} else if (blocker.status === "blocked") blocker.proceed();
							else onClose();
						}}
					>
						{deleting ? copy.delete : copy.discard}
					</Button>
				</div>
			</Modal>
		</>
	);
}
