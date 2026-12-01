import { fmt } from "@helm/core/i18n";
import type { ConnectionKind, Provider } from "@helm/core/view";
import { ChevronRight } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button, CopyField, Icon, Modal } from "../../components/ui";
import { useHelmApi } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { useAnswerQueue } from "../answering/answer-queue";

const KINDS: ConnectionKind[] = ["issues", "code", "errors", "callback"];
const PROVIDERS: Record<Exclude<ConnectionKind, "callback">, Provider[]> = {
	issues: ["linear", "github"],
	code: ["github"],
	errors: ["sentry"],
};

type Step =
	| { name: "kind" }
	| { name: "provider"; kind: ConnectionKind }
	| { name: "secret"; secret: string };

/**
 * "+ Verbinding" (W5b, W5c): choose a kind, then the service. OAuth services
 * sign in and come back; a webhook shows its signing secret once.
 */
export function ConnectionChooser({
	open,
	onClose,
	initialKind,
}: {
	open: boolean;
	onClose: () => void;
	initialKind?: ConnectionKind;
}) {
	const { messages } = useI18n();
	const copy = messages.prefs.connections;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const titleId = useId();
	const start = (): Step =>
		initialKind ? { name: "provider", kind: initialKind } : { name: "kind" };
	const [step, setStep] = useState<Step>(start);
	const [busy, setBusy] = useState(false);
	const [name, setName] = useState("");
	const [url, setUrl] = useState("");

	// biome-ignore lint/correctness/useExhaustiveDependencies: reset on open
	useEffect(() => {
		if (open) {
			setStep(start());
			setName("");
			setUrl("");
		}
	}, [open]);

	const connect = async (kind: ConnectionKind, provider: Provider) => {
		setBusy(true);
		try {
			await api.connect({ kind, provider });
			queue.notify(
				fmt(copy.connected, { provider: messages.providers[provider] }),
			);
			onClose();
		} catch {
			queue.notify(messages.common.error);
		} finally {
			setBusy(false);
		}
	};

	const addWebhook = async () => {
		setBusy(true);
		try {
			const { secret } = await api.addWebhook({ name, url });
			setStep({ name: "secret", secret });
		} catch {
			queue.notify(messages.common.error);
		} finally {
			setBusy(false);
		}
	};

	return (
		<Modal
			open={open}
			onClose={onClose}
			labelledBy={titleId}
			dismissable={step.name !== "secret"}
		>
			{step.name === "kind" ? (
				<>
					<div className="grid gap-1">
						<h2 id={titleId} className="m-0 text-[17px] font-semibold">
							{copy.chooser.title}
						</h2>
						<p className="m-0 text-sm leading-6 text-ink-2">
							{copy.chooser.body}
						</p>
					</div>
					<ul className="m-0 grid list-none gap-2 p-0">
						{KINDS.map((kind) => (
							<li key={kind}>
								<button
									type="button"
									onClick={() => setStep({ name: "provider", kind })}
									className="flex w-full items-center gap-3 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3 text-left hover:bg-surface-2"
								>
									<span className="grid flex-1 gap-0.5">
										<span className="text-sm font-semibold">
											{copy.kinds[kind]}
										</span>
										<span className="text-[13px] text-ink-2">
											{copy.chooser.purposes[kind]}
										</span>
									</span>
									<Icon icon={ChevronRight} className="text-ink-3" />
								</button>
							</li>
						))}
					</ul>
					<p className="m-0 text-[12.5px] text-ink-3">{copy.chooser.later}</p>
					<div>
						<Button variant="ghost" onClick={onClose}>
							{copy.chooser.close}
						</Button>
					</div>
				</>
			) : step.name === "provider" ? (
				<>
					<div className="grid gap-1">
						<h2 id={titleId} className="m-0 text-[17px] font-semibold">
							{copy.kinds[step.kind]} · {copy.chooser.providerTitle}
						</h2>
						<p className="m-0 text-sm leading-6 text-ink-2">
							{copy.chooser.purposes[step.kind]}
						</p>
					</div>
					{step.kind === "callback" ? (
						<form
							className="grid gap-3"
							onSubmit={(event) => {
								event.preventDefault();
								void addWebhook();
							}}
						>
							<label className="grid gap-1 text-[13px] font-medium text-ink-2">
								{copy.chooser.webhookName}
								<input
									required
									value={name}
									onChange={(event) => setName(event.target.value)}
									className="min-h-9 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-sm text-ink"
								/>
							</label>
							<label className="grid gap-1 text-[13px] font-medium text-ink-2">
								{copy.chooser.webhookUrl}
								<input
									required
									type="url"
									inputMode="url"
									placeholder="https://"
									value={url}
									onChange={(event) => setUrl(event.target.value)}
									className="min-h-9 rounded-[var(--radius-control)] border border-line bg-surface px-3 font-mono text-sm text-ink"
								/>
							</label>
							<div className="flex gap-2">
								<Button type="submit" variant="primary" disabled={busy}>
									{copy.chooser.create}
								</Button>
								<BackButton
									initial={Boolean(initialKind)}
									onBack={() => setStep({ name: "kind" })}
									onClose={onClose}
								/>
							</div>
						</form>
					) : (
						<>
							<ul className="m-0 grid list-none gap-2 p-0">
								{PROVIDERS[step.kind].map((provider) => (
									<li
										key={provider}
										className="flex items-center gap-3 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3"
									>
										<span className="grid flex-1 gap-0.5">
											<span className="text-sm font-semibold">
												{messages.providers[provider]}
											</span>
											<span className="text-[12.5px] text-ink-3">
												{fmt(copy.chooser.oauthNote, {
													provider: messages.providers[provider],
												})}
											</span>
										</span>
										<Button
											size="sm"
											variant="primary"
											disabled={busy}
											onClick={() => void connect(step.kind, provider)}
										>
											{messages.prefs.onboarding.connect}
										</Button>
									</li>
								))}
							</ul>
							<div>
								<BackButton
									initial={Boolean(initialKind)}
									onBack={() => setStep({ name: "kind" })}
									onClose={onClose}
								/>
							</div>
						</>
					)}
				</>
			) : (
				<>
					<div className="grid gap-1">
						<h2 id={titleId} className="m-0 text-[17px] font-semibold">
							{copy.webhook.title}
						</h2>
						<p className="m-0 text-sm leading-6 text-ink-2">
							{copy.webhook.body}
						</p>
					</div>
					<div className="grid gap-1.5">
						<span className="text-[12.5px] font-medium text-ink-2">
							{copy.webhook.label}
						</span>
						<CopyField value={step.secret} />
						<span className="text-[12.5px] text-ink-3">
							{copy.webhook.lost}
						</span>
					</div>
					<div>
						<Button
							variant="primary"
							onClick={() => {
								// Forget the secret before closing; only its last four stay.
								setStep(start());
								onClose();
							}}
						>
							{copy.webhook.saved}
						</Button>
					</div>
				</>
			)}
		</Modal>
	);
}

function BackButton({
	initial,
	onBack,
	onClose,
}: {
	initial: boolean;
	onBack: () => void;
	onClose: () => void;
}) {
	const { messages } = useI18n();
	const copy = messages.prefs.connections.chooser;
	return (
		<Button variant="ghost" onClick={initial ? onClose : onBack}>
			{initial ? copy.close : copy.back}
		</Button>
	);
}
