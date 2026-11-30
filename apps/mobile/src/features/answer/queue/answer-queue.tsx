import { fmt } from "@helm/core/i18n";
import { askedHeadSha, needsConfirmation } from "@helm/core/inbox";
import type { Item } from "@helm/core/items";
import * as Haptics from "expo-haptics";
import { useNetworkState } from "expo-network";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { Alert } from "react-native";
import { useHelmActions } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { confirmAnswer } from "../../devices/identity/device-identity";
import {
	isDue,
	type QueuedAnswer,
	queueAnswer,
	resume,
	withNote,
} from "./answer-queue-state";
import { AnswerToast } from "./answer-toast";

type AnswerQueue = {
	/** Starts the answering flow. Resolves false when Face ID was cancelled. */
	submit(item: Item, optionIndex: number, note?: string): Promise<boolean>;
	/** The queued answer for an item (its row dims), if any. */
	pendingFor(itemId: string): QueuedAnswer | undefined;
	/** A note draft kept after a failed send. */
	draftFor(itemId: string): string | undefined;
};

const Context = createContext<AnswerQueue | null>(null);

export function useAnswerQueue(): AnswerQueue {
	const value = useContext(Context);
	if (!value)
		throw new Error("useAnswerQueue must be used within AnswerQueueProvider");
	return value;
}

let sequence = 0;

/**
 * The answering flow (helm_final.md "Answering flow"): Face ID first for merge
 * and release, then a 5-second undo toast, then the write. Only the newest
 * toast shows; an earlier answer commits when a new one replaces it. Offline,
 * answers wait here until the phone is back online.
 */
export function AnswerQueueProvider({ children }: { children: ReactNode }) {
	const t = useMessages();
	const actions = useHelmActions();
	const network = useNetworkState();
	const online = network.isConnected !== false;
	const [queue, setQueue] = useState<QueuedAnswer[]>([]);
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const lastConfirmedAt = useRef<number | null>(null);
	const queueRef = useRef(queue);
	queueRef.current = queue;

	const update = useCallback(
		(key: string, patch: (entry: QueuedAnswer) => QueuedAnswer | null) =>
			setQueue((current) =>
				current.flatMap((entry) => {
					if (entry.key !== key) return [entry];
					const next = patch(entry);
					return next ? [next] : [];
				}),
			),
		[],
	);

	const send = useCallback(
		async (entry: QueuedAnswer) => {
			update(entry.key, (current) => ({ ...current, phase: "sending" }));
			try {
				await actions.answer(entry.input);
				update(entry.key, () => null);
				setDrafts(({ [entry.input.itemId]: _, ...rest }) => rest);
				void Haptics.notificationAsync(
					Haptics.NotificationFeedbackType.Success,
				);
			} catch {
				update(entry.key, (current) => ({ ...current, phase: "failed" }));
				if (entry.input.note) {
					setDrafts((current) => ({
						...current,
						[entry.input.itemId]: entry.input.note ?? "",
					}));
				}
			}
		},
		[actions, update],
	);

	// Commit what is due: once a second, and right away when back online.
	useEffect(() => {
		const tick = () => {
			const now = Date.now();
			for (const entry of queueRef.current) {
				if (isDue(entry, now, online)) void send(entry);
			}
		};
		tick();
		const timer = setInterval(tick, 250);
		return () => clearInterval(timer);
	}, [online, send]);

	const submit = useCallback(
		async (item: Item, optionIndex: number, note?: string) => {
			const option = item.options[optionIndex];
			if (!option) return false;
			let confirmation: QueuedAnswer["input"]["confirmation"];
			const now = Date.now();
			if (needsConfirmation(item.section, lastConfirmedAt.current, now)) {
				const result = await confirmAnswer(
					{
						itemId: item.id,
						choice: option.label,
						headSha: askedHeadSha(item),
					},
					fmt(t.answer.confirmReason, {
						option: option.label,
						id: item.displayId,
					}),
				).catch(() => ({ type: "unavailable" as const }));
				if (result.type === "cancelled") return false;
				if (result.type === "unavailable") {
					Alert.alert(t.answer.confirmUnavailable);
					return false;
				}
				confirmation = result.confirmation;
				lastConfirmedAt.current = Date.now();
			}
			sequence += 1;
			const entry = queueAnswer(
				item,
				optionIndex,
				note,
				Date.now(),
				`q${sequence}`,
				confirmation,
			);
			// Only the newest toast shows: an earlier answer in its window commits now.
			setQueue((current) => [
				...current
					.filter((queued) => queued.input.itemId !== item.id)
					.map((queued) =>
						queued.phase === "undo"
							? { ...queued, deadline: 0, paused: false }
							: queued,
					),
				entry,
			]);
			void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
			return true;
		},
		[t],
	);

	const current = queue.at(-1);

	const undo = useCallback(() => {
		if (current?.phase === "undo" || current?.phase === "failed")
			update(current.key, () => null);
	}, [current, update]);

	const retry = useCallback(() => {
		if (current?.phase === "failed") void send(current);
	}, [current, send]);

	const editNote = useCallback(() => {
		if (current?.phase !== "undo") return;
		const left = current.deadline - Date.now();
		update(current.key, (entry) => ({ ...entry, paused: true }));
		Alert.prompt(
			t.answer.noteTitle,
			undefined,
			[
				{
					text: t.answer.noteCancel,
					style: "cancel",
					onPress: () =>
						update(current.key, (entry) => resume(entry, Date.now(), left)),
				},
				{
					text: t.answer.noteSave,
					onPress: (value?: string) =>
						update(current.key, (entry) =>
							resume(withNote(entry, value ?? ""), Date.now(), left),
						),
				},
			],
			"plain-text",
			current.input.note ?? "",
		);
	}, [current, t, update]);

	const value = useMemo<AnswerQueue>(
		() => ({
			submit,
			pendingFor: (itemId) =>
				queue.find(
					(entry) => entry.input.itemId === itemId && entry.phase !== "failed",
				),
			draftFor: (itemId) => drafts[itemId],
		}),
		[submit, queue, drafts],
	);

	return (
		<Context.Provider value={value}>
			{children}
			{current ? (
				<AnswerToast
					entry={current}
					onUndo={undo}
					onRetry={retry}
					onNote={editNote}
				/>
			) : null}
		</Context.Provider>
	);
}
