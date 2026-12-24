import { msLeft } from "@helm/core/behalf";
import { fmt } from "@helm/core/i18n";
import type { DefaultAnswer, Item } from "@helm/core/view";
import { Link } from "@tanstack/react-router";
import { Timer } from "lucide-react";
import { useEffect, useState } from "react";
import { Icon } from "../../components/ui";
import { formatTime, useNow } from "../../lib/format";
import { useHelmApi } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { durationText } from "../answered/behalf";

/**
 * Default answers on an open item (designs/delegation/delegation_final.md
 * D1, D2): Helm's countdown to the recommendation, or why it will not.
 */

/**
 * The name of the rule that will answer, once the rules loaded: `undefined`
 * while there is no running default, or the rules are still loading.
 */
export function useDefaultRule(
	defaultAnswer: DefaultAnswer | undefined,
): string | undefined {
	const api = useHelmApi();
	const { messages } = useI18n();
	const ruleId = defaultAnswer?.at ? defaultAnswer.ruleId : undefined;
	const [name, setName] = useState<string | null>();
	useEffect(() => {
		setName(undefined);
		if (!ruleId) return;
		return api.watchDelegation((data) =>
			setName(data?.rules.find((rule) => rule._id === ruleId)?.name ?? null),
		);
	}, [api, ruleId]);
	if (!ruleId || name === undefined) return undefined;
	return name ?? messages.delegationWeb.ruleDeleted;
}

/** D1: "Helm kiest … om {time} als jij niet eerder antwoordt (over {left})." */
export function DefaultRunning({
	item,
	rule,
}: {
	item: Pick<Item, "options" | "recommended" | "defaultAnswer">;
	rule: string;
}) {
	const { messages, locale } = useI18n();
	const now = useNow(15_000);
	const at = item.defaultAnswer?.at;
	const answer = item.options.find((o) => o.id === item.recommended)?.label;
	if (!at || !answer) return null;
	return (
		<p
			role="note"
			className="m-0 flex gap-2.5 rounded-[var(--radius-card)] border border-line bg-surface-2 px-4 py-3 text-sm leading-6"
		>
			<Icon icon={Timer} size={17} className="mt-0.5 shrink-0 text-ink-2" />
			<span>
				{fmt(messages.behalf.defaultRunning, {
					answer,
					time: formatTime(at, locale),
					left: durationText(msLeft(at, now), messages.row),
					rule,
				})}
			</span>
		</p>
	);
}

/** D2: the poster asked for a default, but no rule of the user allows it. */
export function DefaultFootnote({ afterMinutes }: { afterMinutes: number }) {
	const { messages } = useI18n();
	return (
		<p className="m-0 text-[12.5px] leading-5 text-ink-3">
			{fmt(messages.behalf.defaultIgnored, {
				wait: durationText(afterMinutes * 60_000, messages.row),
			})}{" "}
			<Link
				to="/instellingen"
				search={{ tab: "delegation" }}
				className="font-medium text-accent-text no-underline hover:underline"
			>
				{messages.behalf.createRule}
			</Link>
		</p>
	);
}
