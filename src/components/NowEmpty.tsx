import { useMessages } from "../lib/i18n";

/** Empty Nu (state S1 in designs/helm_final.md). */
export function NowEmpty() {
	const { now } = useMessages();
	return (
		<section className="grid justify-items-center gap-2 rounded-[var(--radius-panel)] border border-line bg-surface px-6 py-12 text-center">
			<h2 className="m-0 text-[17px] font-semibold">{now.emptyTitle}</h2>
			<p className="m-0 max-w-sm text-sm leading-6 text-ink-2">
				{now.emptyBody}
			</p>
		</section>
	);
}
