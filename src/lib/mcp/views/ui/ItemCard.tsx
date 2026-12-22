import { rowIssuesText } from "@helm/core/issue-refs";
import { isPromptKind } from "@helm/core/model";
import { setupChangesText, setupGroupCount } from "@helm/core/setup";
import type { App } from "@modelcontextprotocol/ext-apps";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ItemCardResult, ViewItem, ViewSetup } from "../types";
import { type ViewText, viewText } from "./i18n";
import { Mark } from "./Mark";
import { callTool, openRef, openWeb, ToolCallError } from "./ViewRoot";

/** How long a pick waits for "Undo" before it is sent (approved choice 3). */
export const UNDO_SECONDS = 5;

type Phase =
	| { type: "idle" }
	| { type: "holding"; choiceIndex: number; left: number }
	| { type: "sending"; choiceIndex: number }
	| { type: "failed"; choiceIndex: number }
	| { type: "changed" };

function itemLink(result: ItemCardResult) {
	return `${result.helmUrl}/i/${encodeURIComponent(result.item.id)}`;
}

export function Eyebrow({
	text,
	item,
	now,
}: {
	text: ViewText;
	item: Pick<ViewItem, "section" | "waitingSince">;
	now: number;
}) {
	return (
		<div className="eyebrow-row">
			<span className="eyebrow">
				<Mark />
				{text.fmt(text.v.eyebrow, { section: text.m.sections[item.section] })}
			</span>
			<span className="chip">
				{text.fmt(text.v.waitChip, { age: text.wait(item.waitingSince, now) })}
			</span>
		</div>
	);
}

/** A setup item in brief: the full change and its approval are in Helm. */
function SetupBrief({ text, setup }: { text: ViewText; setup: ViewSetup }) {
	const { counts } = setup;
	return (
		<div className="why">
			{setup.summary && <p>{setup.summary}</p>}
			<p>
				<span className="label">
					{setupChangesText(text.locale, text.m, counts.total)}
				</span>
				{counts.connectionsAdded > 0 &&
					` · ${text.m.setup.connections}: ${setupGroupCount(text.m, { added: counts.connectionsAdded })}`}
				{counts.routesAdded + counts.routesChanged + counts.routesDisabled >
					0 &&
					` · ${text.m.setup.routes}: ${setupGroupCount(text.m, {
						added: counts.routesAdded,
						changed: counts.routesChanged,
						disabled: counts.routesDisabled,
					})}`}
				{setup.stale && ` · ${text.m.setup.staleChip}`}
			</p>
		</div>
	);
}

function appOnlyNotice(text: ViewText, item: ViewItem) {
	if (item.kind === "setup") return text.v.appOnly.setup;
	if (item.kind === "ruleReview") return text.v.appOnly.ruleReview;
	if (isPromptKind(item.kind)) return text.v.appOnly.prompt;
	return item.kind === "merge" || item.kind === "release"
		? text.v.appOnly.merge
		: text.v.appOnly.design;
}

export function ItemCard({
	app,
	result: initial,
	back,
}: {
	app: App;
	result: ItemCardResult;
	/** Shown when the card was opened from the inbox view. */
	back?: { label: string; onBack: () => void };
}) {
	const [result, setResult] = useState(initial);
	const [phase, setPhase] = useState<Phase>({ type: "idle" });
	const [note, setNote] = useState("");
	/** This card sent the answer it shows (vs. answered elsewhere). */
	const [sentHere, setSentHere] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const text = viewText(result.locale);
	const { item, answer } = result;
	const { v } = text;

	useEffect(() => setResult(initial), [initial]);
	useEffect(() => () => clearTimeout(timer.current), []);

	const refresh = useCallback(async () => {
		try {
			const fresh = await callTool<ItemCardResult>(app, "show_item", {
				itemId: item.id,
			});
			setResult(fresh);
			return fresh;
		} catch {
			// The card keeps what it showed; the notice says what happened.
			return undefined;
		}
	}, [app, item.id]);

	/** Best effort: the answer is already in Helm when the host refuses this. */
	const tellModel = useCallback(
		(after: ItemCardResult, choiceIndex: number, comment?: string) => {
			const choice = after.answer?.choice ?? item.options[choiceIndex]?.label;
			app
				.updateModelContext({
					content: [
						{
							type: "text",
							text: text.fmt(comment ? v.modelContextNote : v.modelContext, {
								user: after.userName ?? v.you,
								// For the model, not the user: an id it can look up.
								id: item.issues?.first ?? item.id,
								choice: choice ?? "",
								note: comment ?? "",
							}),
						},
					],
				})
				.catch(() => {});
		},
		[app, item, text, v],
	);

	const send = useCallback(
		async (choiceIndex: number) => {
			setPhase({ type: "sending", choiceIndex });
			const comment = note.trim() || undefined;
			try {
				const after = await callTool<ItemCardResult>(app, "answer_item", {
					itemId: item.id,
					choiceIndex,
					itemVersion: item.updatedAt,
					...(comment ? { comment } : {}),
				});
				setResult(after);
				setSentHere(true);
				setPhase({ type: "idle" });
				tellModel(after, choiceIndex, comment);
			} catch (error) {
				const code = error instanceof ToolCallError ? error.code : undefined;
				if (code === "itemChanged") {
					setPhase({ type: "changed" });
					await refresh();
				} else if (code === "itemClosed" || code === "openInHelm") {
					setPhase({ type: "idle" });
					const fresh = await refresh();
					// A retry after a lost response finds its own answer stored:
					// it is this card's answer, and the model has not heard of it.
					if (
						fresh?.answer?.via === "view" &&
						fresh.answer.choiceIndex === choiceIndex &&
						(fresh.answer.comment ?? undefined) === comment
					) {
						setSentHere(true);
						tellModel(fresh, choiceIndex, comment);
					}
				} else setPhase({ type: "failed", choiceIndex });
			}
		},
		[app, item, note, refresh, tellModel],
	);

	const tick = useCallback(
		(choiceIndex: number, left: number) => {
			if (left <= 0) {
				void send(choiceIndex);
				return;
			}
			setPhase({ type: "holding", choiceIndex, left });
			timer.current = setTimeout(() => tick(choiceIndex, left - 1), 1000);
		},
		[send],
	);

	const answerable =
		result.canWrite && !item.appOnly && item.status === "open" && !answer;
	const busy = phase.type === "holding" || phase.type === "sending";

	const pick = (choiceIndex: number) => {
		if (!answerable || busy) return;
		tick(choiceIndex, UNDO_SECONDS);
	};
	const undo = () => {
		clearTimeout(timer.current);
		setPhase({ type: "idle" });
	};

	const openInHelm = (
		<button
			type="button"
			className={
				item.appOnly && item.status === "open" ? "primary wide" : "link-button"
			}
			onClick={() => openWeb(app, itemLink(result))}
		>
			{v.openInHelm}
		</button>
	);

	return (
		<article className="card" aria-busy={phase.type === "sending" || undefined}>
			{back && (
				<button type="button" className="back" onClick={back.onBack}>
					{back.label}
				</button>
			)}
			<Eyebrow text={text} item={item} now={result.now} />
			<h2>{item.title}</h2>
			<div className="chips">
				{item.app && <span className="chip">{item.app}</span>}
				{answer?.delegate && <span className="chip accent">{v.behalf}</span>}
				{item.issues && (
					<span className="chip mono">
						{rowIssuesText(item.issues, text.m.issueRefs)}
					</span>
				)}
				{item.blocksWork && <span className="chip warn">{v.blocksWork}</span>}
			</div>
			{item.question && <p className="question">{item.question}</p>}
			{result.setup && <SetupBrief text={text} setup={result.setup} />}
			{item.why && (
				<p className="why">
					<span className="label">{text.m.item.whyYou}</span> {item.why}
				</p>
			)}

			<Status
				text={text}
				result={result}
				phase={phase}
				sentHere={sentHere}
				onUndo={undo}
				onRetry={(choiceIndex) => void send(choiceIndex)}
			/>

			{answerable && phase.type !== "holding" && phase.type !== "sending" && (
				<label className="note">
					<span className="visually-hidden">{text.m.item.noteLabel}</span>
					<textarea
						rows={2}
						maxLength={4000}
						placeholder={text.m.item.notePlaceholder}
						value={note}
						onChange={(event) => setNote(event.target.value)}
					/>
				</label>
			)}

			<ol className={item.appOnly || !answerable ? "options quiet" : "options"}>
				{item.options.map((option, index) => {
					const chosen =
						answer?.choiceIndex === index ||
						("choiceIndex" in phase && phase.choiceIndex === index);
					return (
						<li
							key={option.label}
							className="option"
							data-chosen={chosen || undefined}
						>
							<div className="option-body">
								<span className="option-label">
									{option.label}
									{index === item.recommended && (
										<span className="chip accent">
											{text.m.item.recommended}
										</span>
									)}
								</span>
								{option.consequence && (
									<span className="muted small">{option.consequence}</span>
								)}
							</div>
							{answerable && (
								<button
									type="button"
									className="pick"
									aria-disabled={busy || undefined}
									aria-label={`${v.pick}: ${option.label}`}
									onClick={() => pick(index)}
								>
									{v.pick}
								</button>
							)}
						</li>
					);
				})}
			</ol>

			{item.appOnly && item.status === "open" && (
				<p className="notice dashed">{appOnlyNotice(text, item)}</p>
			)}
			{!result.canWrite &&
				!item.appOnly &&
				item.status === "open" &&
				!answer && <p className="notice dashed">{v.readOnly}</p>}

			{item.links.length + item.refs.filter((r) => r.url).length > 0 && (
				<div className="chips links">
					{item.refs.flatMap((ref) =>
						ref.url
							? [
									<button
										key={`${ref.kind}-${ref.externalId}`}
										type="button"
										className="chip link"
										onClick={() => openRef(app, ref)}
									>
										{ref.kind} · {ref.externalId}
									</button>,
								]
							: [],
					)}
					{item.links.map((link) => (
						<button
							key={link.url}
							type="button"
							className="chip link"
							onClick={() => openWeb(app, link.url)}
						>
							{link.label}
						</button>
					))}
				</div>
			)}

			<footer className="card-footer">
				<span className="muted small">
					{item.agent ? text.fmt(v.postedBy, { agent: item.agent }) : ""}
				</span>
				{openInHelm}
			</footer>
		</article>
	);
}

function Status({
	text,
	result,
	phase,
	sentHere,
	onUndo,
	onRetry,
}: {
	text: ViewText;
	result: ItemCardResult;
	phase: Phase;
	sentHere: boolean;
	onUndo: () => void;
	onRetry: (choiceIndex: number) => void;
}) {
	const { v } = text;
	const { item, answer } = result;
	if (phase.type === "holding" || phase.type === "sending") {
		const label = item.options[phase.choiceIndex]?.label;
		const left = phase.type === "holding" ? phase.left : 0;
		return (
			<div className="status holding" role="status">
				<span
					className="ring"
					style={{ "--left": left / UNDO_SECONDS } as React.CSSProperties}
					aria-hidden="true"
				>
					{left || ""}
				</span>
				<span className="status-body">
					<strong>{label}</strong>
					<span className="muted small">
						{phase.type === "sending"
							? v.sending
							: text.fmt(v.undoWindow, { seconds: left })}
					</span>
				</span>
				<button
					type="button"
					aria-disabled={phase.type === "sending" || undefined}
					onClick={() => phase.type === "holding" && onUndo()}
				>
					{text.m.answering.undo}
				</button>
			</div>
		);
	}
	if (phase.type === "failed")
		return (
			<div className="status danger" role="alert">
				<span className="status-body">
					<strong>{v.notSentTitle}</strong> {v.notSentBody}
				</span>
				<button type="button" onClick={() => onRetry(phase.choiceIndex)}>
					{text.m.answering.retry}
				</button>
			</div>
		);
	if (answer?.delegate)
		return (
			<div className="status" role="status">
				<div className="status-body">
					<strong>
						{text.fmt(v.delegateChoice, {
							agent: answer.delegate.name,
							choice: answer.choice,
						})}
					</strong>
					<span className="muted small">
						{text.time(answer.at)} ·{" "}
						{answer.rule?.name
							? text.fmt(v.delegateRule, { rule: answer.rule.name })
							: v.ruleDeleted}
					</span>
					{answer.comment && (
						<span>
							{text.fmt(v.delegateReason, { reason: answer.comment })}
						</span>
					)}
				</div>
			</div>
		);
	if (answer && sentHere) {
		const actions = answer.actions.map((action) => v.actions[action]);
		return (
			<div className="status done" role="status">
				<span className="status-body">
					<span>
						<strong>{answer.choice}</strong> · {text.time(answer.at)}
					</span>
					<span className="muted small">
						{actions.length
							? text.fmt(v.sent, { actions: actions.join(", ") })
							: v.sentNoRoute}
					</span>
				</span>
			</div>
		);
	}
	if (answer)
		return (
			<p className="status" role="status">
				{text.fmt(v.answeredElsewhere, {
					time: text.time(answer.at),
					choice: answer.choice,
				})}
			</p>
		);
	if (item.status !== "open")
		return (
			<p className="status" role="status">
				{item.status === "withdrawn" || item.outcome === "withdrawn"
					? v.withdrawn
					: v.closed}
			</p>
		);
	if (phase.type === "changed")
		return (
			<p className="status" role="status">
				{v.changed}
			</p>
		);
	return null;
}
