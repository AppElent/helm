import { fmt } from "@helm/core/i18n";
import { Link } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { HelmMark } from "../../components/HelmMark";
import {
	Button,
	buttonClass,
	CopyField,
	cx,
	Icon,
	Modal,
} from "../../components/ui";
import { useHelm } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { ConnectionChooser } from "../settings/ConnectionChooser";
import { mcpAddress } from "../settings/mcp";

/**
 * Onboarding O1 (designs/helm_final.md "Onboarding"): three steps on an
 * empty Nu, until the first item arrives. Each step shows done once it is.
 */
export function Onboarding() {
	const snapshot = useHelm();
	const { messages } = useI18n();
	const copy = messages.prefs.onboarding;
	const [choosing, setChoosing] = useState(false);
	const [how, setHow] = useState(false);
	const [skippedRoutes, setSkippedRoutes] = useState(false);
	const howTitle = useId();

	const issues = snapshot?.connections.find((c) => c.kind === "issues");
	const agents = (snapshot?.agents.length ?? 0) > 0;
	const routes = (snapshot?.routes ?? []).some((r) => r.actions.length > 0);

	return (
		<div className="mx-auto grid max-w-[640px] gap-6 px-4 pt-10 pb-24 sm:px-6">
			<header className="grid justify-items-start gap-3">
				<span className="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent-text">
					<HelmMark size={24} />
				</span>
				<h1 className="m-0 text-[24px] leading-8 font-semibold">
					{copy.title}
				</h1>
				<p className="m-0 text-[15px] leading-6 text-ink-2">{copy.intro}</p>
			</header>
			<ol className="m-0 grid list-none gap-3 p-0">
				<Step
					n={1}
					done={Boolean(issues)}
					title={copy.step1Title}
					body={
						issues
							? fmt(copy.step1Done, {
									provider: messages.providers[issues.provider],
									account: issues.account,
								})
							: copy.step1Body
					}
					action={
						issues ? null : (
							<Button
								variant="primary"
								size="sm"
								onClick={() => setChoosing(true)}
							>
								{copy.connect}
							</Button>
						)
					}
				/>
				<Step
					n={2}
					done={agents}
					title={copy.step2Title}
					body={copy.step2Body}
					action={
						<Button size="sm" onClick={() => setHow(true)}>
							{copy.how}
						</Button>
					}
				/>
				<Step
					n={3}
					done={routes}
					title={copy.step3Title}
					body={copy.step3Body}
					muted={skippedRoutes}
					action={
						routes ? null : (
							<span className="flex gap-1.5">
								<Link
									to="/instellingen"
									search={{ tab: "routes" }}
									className={buttonClass("secondary", "sm")}
								>
									{messages.prefs.tabs.routes}
								</Link>
								{skippedRoutes ? null : (
									<Button
										size="sm"
										variant="ghost"
										onClick={() => setSkippedRoutes(true)}
									>
										{copy.later}
									</Button>
								)}
							</span>
						)
					}
				/>
			</ol>
			<p className="m-0 text-[13px] leading-5 text-ink-3">{copy.footer}</p>
			<ConnectionChooser
				open={choosing}
				onClose={() => setChoosing(false)}
				initialKind="issues"
			/>
			<Modal open={how} onClose={() => setHow(false)} labelledBy={howTitle}>
				<h2 id={howTitle} className="m-0 text-[17px] font-semibold">
					{copy.howTitle}
				</h2>
				<p className="m-0 text-sm leading-6 text-ink-2">{copy.howBody}</p>
				<div className="grid gap-1.5">
					<span className="text-[12.5px] font-medium text-ink-2">
						{messages.prefs.connections.mcpUrlLabel}
					</span>
					<CopyField value={mcpAddress()} />
				</div>
				<div>
					<Button variant="primary" onClick={() => setHow(false)}>
						{copy.gotIt}
					</Button>
				</div>
			</Modal>
		</div>
	);
}

function Step({
	n,
	done,
	title,
	body,
	action,
	muted = false,
}: {
	n: number;
	done: boolean;
	title: string;
	body: string;
	action: ReactNode;
	muted?: boolean;
}) {
	const { messages } = useI18n();
	return (
		<li
			className={cx(
				"flex flex-wrap items-start gap-4 rounded-[var(--radius-panel)] border border-line bg-surface px-4 py-4 sm:flex-nowrap",
				muted && "opacity-70",
			)}
		>
			<span
				className={cx(
					"grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-semibold",
					done ? "bg-ok text-white" : "bg-surface-2 text-ink-2",
				)}
			>
				{done ? <Icon icon={Check} size={15} /> : n}
				{done ? (
					<span className="sr-only">{messages.prefs.onboarding.done}</span>
				) : null}
			</span>
			<span className="grid min-w-0 flex-1 basis-60 gap-1">
				<span className="text-[15px] font-semibold">{title}</span>
				<span className="text-[13.5px] leading-5 text-ink-2">{body}</span>
			</span>
			{action ? <span className="shrink-0">{action}</span> : null}
		</li>
	);
}
