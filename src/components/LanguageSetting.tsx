import { SUPPORTED_LOCALES } from "@helm/core/i18n";
import { type Locale, useMessages } from "../lib/i18n";

/** Instellingen › Taal: one labelled option per language Helm has. */
export function LanguageSetting({
	value,
	onChange,
	saveFailed = false,
}: {
	value: Locale;
	onChange: (locale: Locale) => void;
	saveFailed?: boolean;
}) {
	const { settings, languages } = useMessages();
	return (
		<fieldset className="m-0 grid gap-2 border-0 p-0">
			<legend className="mb-1 text-[11px] font-semibold tracking-[0.07em] text-ink-3 uppercase">
				{settings.language.title}
			</legend>
			<div className="grid overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface">
				{SUPPORTED_LOCALES.map((locale) => (
					<label
						key={locale}
						className="flex min-h-11 cursor-pointer items-center justify-between gap-3 border-line px-4 text-sm not-last:border-b has-checked:bg-selected"
					>
						<span lang={locale}>{languages[locale]}</span>
						<input
							type="radio"
							name="language"
							value={locale}
							checked={value === locale}
							onChange={() => onChange(locale)}
							className="size-4 accent-[var(--accent)]"
						/>
					</label>
				))}
			</div>
			{saveFailed ? (
				<p role="alert" className="m-0 text-[12.5px] text-danger">
					{settings.language.saveFailed}
				</p>
			) : (
				<p className="m-0 text-[12.5px] text-ink-3">{settings.language.hint}</p>
			)}
		</fieldset>
	);
}
