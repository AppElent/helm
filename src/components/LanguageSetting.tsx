import { SUPPORTED_LOCALES } from "@helm/core/i18n";
import { type Locale, useMessages } from "../lib/i18n";

export type LanguageChoice = Locale | "system";

/** Instellingen › Taal: Systeem, then one labelled option per language Helm has. */
export function LanguageSetting({
	value,
	onChange,
	saveFailed = false,
	disabled = false,
}: {
	value: LanguageChoice;
	onChange: (choice: LanguageChoice) => void;
	saveFailed?: boolean;
	/** While a choice is being saved. */
	disabled?: boolean;
}) {
	const { prefs, languages } = useMessages();
	const choices: LanguageChoice[] = ["system", ...SUPPORTED_LOCALES];
	return (
		<fieldset disabled={disabled} className="m-0 grid gap-2 border-0 p-0">
			<legend className="mb-1 text-[11px] font-semibold tracking-[0.07em] text-ink-3 uppercase">
				{prefs.language.title}
			</legend>
			<div className="grid overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface">
				{choices.map((choice) => (
					<label
						key={choice}
						className="flex min-h-11 cursor-pointer items-center justify-between gap-3 border-line px-4 text-sm not-last:border-b has-checked:bg-selected"
					>
						<span lang={choice === "system" ? undefined : choice}>
							{choice === "system" ? prefs.language.system : languages[choice]}
						</span>
						<input
							type="radio"
							name="language"
							value={choice}
							checked={value === choice}
							onChange={() => onChange(choice)}
							className="size-4 accent-[var(--accent)]"
						/>
					</label>
				))}
			</div>
			{saveFailed ? (
				<p role="alert" className="m-0 text-[12.5px] leading-5 text-danger">
					{prefs.language.saveFailed}
				</p>
			) : (
				<p className="m-0 text-[12.5px] leading-5 text-ink-3">
					{prefs.language.hint}
				</p>
			)}
		</fieldset>
	);
}
