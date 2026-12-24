import { errorMessage } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import type { ItemNote } from "@helm/core/view";
import { useState } from "react";
import { buttonClass, Chip, SectionLabel } from "../../components/ui";
import { formatDateTime } from "../../lib/format";
import { useHelmApi, useItemNotes } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";

/**
 * "Alleen notitie sturen" (APP-1833, designs/item/notes_final.md): sends the
 * note field's text without an answer. The item stays open. The parent owns
 * the draft and the sending state: it locks the answer buttons while the
 * note is on its way, and clears the field only if it still holds the sent
 * text. When sending fails, the text stays.
 */
export function SendNoteOnly({
	itemId,
	text,
	sending,
	onSendingChange,
	onSent,
}: {
	itemId: string;
	text: string;
	sending: boolean;
	onSendingChange: (sending: boolean) => void;
	onSent: (sentText: string) => void;
}) {
	const api = useHelmApi();
	const { messages } = useI18n();
	const t = messages.item.notes;
	const [status, setStatus] = useState<
		{ ok: true } | { ok: false; error: string } | null
	>(null);
	const send = async () => {
		const sent = text;
		onSendingChange(true);
		setStatus(null);
		try {
			await api.addNote({ itemId, text: sent });
			onSent(sent);
			setStatus({ ok: true });
		} catch (caught) {
			setStatus({ ok: false, error: errorMessage(messages, caught, t.failed) });
		} finally {
			onSendingChange(false);
		}
	};
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
			<button
				type="button"
				className={buttonClass("secondary", "sm")}
				disabled={sending || !text.trim()}
				onClick={() => void send()}
			>
				{sending ? t.sending : t.sendOnly}
			</button>
			<span className="text-[12.5px] text-ink-3">{t.sendOnlyHint}</span>
			<span
				role={status?.ok === false ? "alert" : "status"}
				className={
					status?.ok === false
						? "basis-full text-[13px] text-danger"
						: "sr-only"
				}
			>
				{status ? (status.ok ? t.sent : status.error) : ""}
			</span>
		</div>
	);
}

function NoteState({ note }: { note: ItemNote }) {
	const { messages } = useI18n();
	const t = messages.item.notes;
	if (note.ack) return <Chip tone="ok">{t.handled}</Chip>;
	if (note.fetchedAt) return <Chip>{t.read}</Chip>;
	return <Chip tone="accent">{t.waiting}</Chip>;
}

/**
 * The item's notes without an answer, oldest first, with what the agent did
 * with each: its history for notes. Hidden while there are none.
 */
export function NoteHistory({
	itemId,
	notes: given,
}: {
	itemId: string;
	/** The notes, when the caller already reads them. */
	notes?: ItemNote[];
}) {
	const read = useItemNotes(itemId);
	const notes = given ?? read;
	const { messages, locale } = useI18n();
	const t = messages.item.notes;
	if (!notes?.length) return null;
	return (
		<section className="grid gap-2" aria-label={t.title}>
			<SectionLabel>{t.title}</SectionLabel>
			<ol className="m-0 grid list-none gap-2 p-0">
				{notes.map((note) => (
					<li
						key={note.id}
						className="grid gap-1.5 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3"
					>
						<p className="m-0 text-sm leading-6 whitespace-pre-wrap text-ink">
							{note.text}
						</p>
						<div className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-3">
							<NoteState note={note} />
							<time dateTime={new Date(note.at).toISOString()}>
								{formatDateTime(note.at, locale)}
							</time>
						</div>
						{note.ack?.result ? (
							<p className="m-0 border-l-2 border-line-2 pl-3 text-[13px] leading-5 text-ink-2">
								{fmt(t.reply, { result: note.ack.result })}
							</p>
						) : null}
					</li>
				))}
			</ol>
		</section>
	);
}
