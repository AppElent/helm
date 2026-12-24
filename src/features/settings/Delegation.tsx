import { fmt } from "@helm/core/i18n";
import { Plus, Timer, UserRoundCheck } from "lucide-react";
import { useEffect, useState } from "react";
import {
	Button,
	Chip,
	cx,
	Icon,
	RowSkeleton,
	Switch,
} from "../../components/ui";
import { useHelmApi } from "../../lib/helm";
import type { Delegation, Rule } from "../../lib/helm/api";
import { useI18n } from "../../lib/i18n";
import { RuleEditor } from "./RuleEditor";
import { count, ruleStatsLine, thisWeek } from "./RuleStats";
import { sensitiveSection, useRuleAction } from "./useRuleAction";

export function DelegationTab() {
	const { messages, locale } = useI18n();
	const copy = messages.delegationWeb;
	const api = useHelmApi();
	const [data, setData] = useState<Delegation | null>();
	const [edit, setEdit] = useState<{ rule?: Rule; options: Delegation }>();
	const [pending, setPending] = useState<string>();
	const action = useRuleAction();
	useEffect(() => api.watchDelegation(setData), [api]);
	if (data === undefined)
		return <RowSkeleton label={messages.common.loading} />;
	const empty = data?.rules.length === 0;
	return (
		<div className="grid min-w-0 gap-4">
			<div className="flex items-center justify-between gap-3">
				<div className="grid gap-1">
					<h2 className="m-0 text-base font-semibold">{copy.title}</h2>
					{!empty ? (
						<p className="m-0 text-sm text-ink-2">{copy.intro}</p>
					) : null}
				</div>
				{data && !empty ? (
					<Button
						disabled={action.busy}
						variant="primary"
						aria-label={copy.newTitle}
						onClick={() => setEdit({ options: data })}
					>
						<Icon icon={Plus} />
						<span className="hidden lg:inline">{copy.rule}</span>
					</Button>
				) : null}
			</div>
			{data === null ? (
				<p role="alert">{messages.common.error}</p>
			) : empty ? (
				<div className="grid justify-items-center gap-3 rounded-[var(--radius-panel)] border border-line bg-surface px-6 py-10 text-center">
					<Icon icon={UserRoundCheck} size={28} className="text-accent-text" />
					<strong>{copy.emptyTitle}</strong>
					<p className="m-0 max-w-sm text-sm leading-6 text-ink-2">
						{copy.emptyBody}
					</p>
					<Button variant="primary" onClick={() => setEdit({ options: data })}>
						{copy.emptyAction}
					</Button>
				</div>
			) : (
				<>
					<div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface">
						<table
							aria-label={copy.title}
							className="w-full table-fixed text-left text-sm [overflow-wrap:anywhere]"
						>
							<thead className="bg-surface-2 text-xs text-ink-2">
								<tr>
									<th className="px-3 py-2">{copy.rule}</th>
									<th className="hidden px-2 sm:table-cell">
										{copy.whoColumn}
									</th>
									<th className="hidden w-2/5 px-2 sm:table-cell">
										{copy.items}
									</th>
									<th className="hidden w-24 px-2 md:table-cell">
										{messages.ruleStats.weekColumn}
									</th>
									<th className="w-16 text-center">{copy.on}</th>
								</tr>
							</thead>
							<tbody>
								{data.rules.map((rule) => {
									const { answerer, match } = rule;
									const who = (
										<span className="flex items-center gap-1.5">
											<Icon
												icon={
													answerer.type === "agent" ? UserRoundCheck : Timer
												}
												className="shrink-0 text-accent-text"
											/>
											{answerer.type === "agent" ? (
												<span>
													{answerer.name}
													<small className="block text-ink-3">
														{answerer.clientId}
													</small>
												</span>
											) : (
												fmt(copy.waitLabel, { n: answerer.afterMinutes })
											)}
										</span>
									);
									const scope = (
										<span className="flex flex-wrap gap-1">
											{match.sections.map((section) => (
												<Chip key={section}>{messages.sections[section]}</Chip>
											))}
											<Chip>
												{match.maxTier === "low"
													? copy.lowOnly
													: fmt(copy.upToTier, {
															tier: messages.triage.risks[match.maxTier],
														})}
											</Chip>
											{match.apps?.map((app) => (
												<Chip key={app} className="whitespace-normal">
													{app}
												</Chip>
											))}
										</span>
									);
									return (
										<tr
											key={rule._id}
											className={cx(
												"relative border-t border-line hover:bg-surface-2",
												!rule.enabled && "text-ink-3",
											)}
										>
											<td className="px-3 py-3">
												<button
													type="button"
													disabled={action.busy}
													onClick={() => setEdit({ rule, options: data })}
													className="text-left font-semibold after:absolute after:inset-0"
												>
													{rule.name}
												</button>
												<small className="block text-ink-3">
													{ruleStatsLine(rule, messages, locale)}
												</small>
												<span className="mt-2 grid gap-2 sm:hidden">
													{who}
													{scope}
												</span>
											</td>
											<td className="hidden px-2 sm:table-cell">{who}</td>
											<td className="hidden px-2 sm:table-cell">{scope}</td>
											<td className="hidden px-2 tabular-nums md:table-cell">
												{fmt(messages.ruleStats.weekCell, {
													n: count(
														messages,
														thisWeek(rule.stats).answered,
														rule.stats.capped,
													),
													r: thisWeek(rule.stats).reversed,
												})}
											</td>
											<td className="relative text-center">
												<Switch
													checked={rule.enabled}
													label={rule.name}
													pending={action.busy && pending === rule._id}
													disabled={action.busy && pending !== rule._id}
													onChange={(enabled) => {
														setPending(rule._id);
														void action.start({
															run: (token) =>
																api.setRuleEnabled(rule, enabled, token),
															confirmation:
																enabled &&
																(rule.allowHighMerge ||
																	match.sections.some(sensitiveSection))
																	? fmt(copy.confirmEnable, { name: rule.name })
																	: undefined,
														});
													}}
												/>
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
					<p className="m-0 text-[12.5px] leading-5 text-ink-3">
						{copy.agentsFoot} {copy.lockFootWeb}
					</p>
				</>
			)}
			{action.error ? (
				<p role="alert" className="m-0 text-sm text-danger">
					{action.error}
				</p>
			) : null}
			{action.dialog}
			{edit ? (
				<RuleEditor {...edit} onClose={() => setEdit(undefined)} />
			) : null}
		</div>
	);
}
