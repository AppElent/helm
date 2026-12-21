import { fmt } from "@helm/core/i18n";
import {
	type WhatsNewRelease,
	type WhatsNewScreenshot,
	whatsNewDate,
} from "@helm/core/whats-new";
import { type Locale, useI18n } from "../../lib/i18n";

/** "21 december 2026" / "21 December 2026". */
export function releaseDate(date: string, locale: Locale): string {
	return whatsNewDate(date).toLocaleDateString(
		locale === "nl" ? "nl-NL" : "en-GB",
		{ day: "numeric", month: "long", year: "numeric" },
	);
}

/** "Versie 1.1.0", or "Op het web" for a web-only release. */
export function useReleaseName() {
	const { messages } = useI18n();
	return (release: WhatsNewRelease) =>
		release.version
			? fmt(messages.whatsNew.version, { version: release.version })
			: messages.whatsNew.webRelease;
}

/** A release's updates, newest first, each under its date. */
export function ReleaseUpdates({ release }: { release: WhatsNewRelease }) {
	const { messages, locale } = useI18n();
	return (
		<div className="divide-y divide-line">
			{release.updates.map((update, i) => (
				<div
					// biome-ignore lint/suspicious/noArrayIndexKey: feed entries are positional and never reorder; text may repeat
					key={i}
					className="grid gap-3 px-4 py-3.5"
				>
					<h3 className="m-0 text-[12.5px] font-semibold text-ink-3">
						{releaseDate(update.date, locale)}
					</h3>
					{update.new.map((item, j) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: feed entries are positional and never reorder; text may repeat
						<div key={j} className="grid gap-1">
							<h4 className="m-0 text-sm font-semibold text-ink">
								{item.title[locale]}
							</h4>
							<p className="m-0 text-[13.5px] leading-5 text-ink-2">
								{item.body[locale]}
							</p>
							{item.screenshots.length > 0 ? (
								<div className="mt-2 flex items-start gap-2">
									{item.screenshots.map((shot) => (
										<Screenshot key={shot.url} shot={shot} locale={locale} />
									))}
								</div>
							) : null}
						</div>
					))}
					{update.fixed.length > 0 ? (
						<div className="grid gap-1">
							<h4 className="m-0 text-sm font-semibold text-ink">
								{messages.whatsNew.fixed}
							</h4>
							<ul className="m-0 grid list-disc gap-1 pl-5 text-[13.5px] leading-5 text-ink-2">
								{update.fixed.map((line, k) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: feed entries are positional and never reorder; text may repeat
									<li key={k}>{line[locale]}</li>
								))}
							</ul>
						</div>
					) : null}
				</div>
			))}
		</div>
	);
}

/** The feed's width and height reserve the space before the image loads. */
function Screenshot({
	shot,
	locale,
}: {
	shot: WhatsNewScreenshot;
	locale: Locale;
}) {
	return (
		<img
			src={shot.url}
			width={shot.width}
			height={shot.height}
			alt={shot.alt[locale]}
			loading="lazy"
			decoding="async"
			className="h-auto max-w-[240px] min-w-0 flex-1 rounded-[var(--radius-control)] border border-line bg-surface-2"
			style={{ aspectRatio: `${shot.width} / ${shot.height}` }}
		/>
	);
}
