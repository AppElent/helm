import { fmt } from "@helm/core/i18n";
import { X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { cx, Icon } from "../../components/ui";
import { useMessages } from "../../lib/i18n";

export type TokenOption = {
	value: string;
	text: string;
	/** A Linear label colour. */
	color?: string;
	/** Grey text after the name, such as "groep Type". */
	hint?: string;
};

/**
 * A multi-value field (W8 "Met label", "Status"): the chosen values as
 * tokens, then a search box whose menu lists the rest. Enter adds the
 * highlighted value, arrows move, Esc closes the menu.
 */
export function TokenInput({
	id,
	values,
	options,
	onChange,
	addLabel,
	emptyText,
	loading,
	bad = [],
	describedBy,
}: {
	id: string;
	values: string[];
	options: TokenOption[];
	onChange: (values: string[]) => void;
	/** The add box's text: "label", "status", "veld". */
	addLabel: string;
	/** Shown after the box while nothing is chosen ("geen eis"). */
	emptyText?: string;
	/** Text in the menu while the options load. */
	loading?: string;
	/** Values that no longer exist (W9e): their tokens turn danger. */
	bad?: string[];
	describedBy?: string;
}) {
	const copy = useMessages().sources.form;
	const listId = useId();
	const [query, setQuery] = useState("");
	const [open, setOpen] = useState(false);
	const [active, setActive] = useState(0);

	const byValue = useMemo(
		() => new Map(options.map((option) => [option.value, option])),
		[options],
	);
	const matches = options.filter(
		(option) =>
			!values.includes(option.value) &&
			`${option.text} ${option.hint ?? ""}`
				.toLowerCase()
				.includes(query.trim().toLowerCase()),
	);
	const current = Math.min(active, Math.max(matches.length - 1, 0));

	const add = (value: string) => {
		onChange([...values, value]);
		setQuery("");
		setActive(0);
	};

	return (
		<div className="flex min-w-0 flex-wrap items-center gap-1.5">
			{values.map((value) => {
				const option = byValue.get(value);
				const text = option?.text ?? value;
				const isBad = bad.includes(value);
				return (
					<span
						key={value}
						className={cx(
							"inline-flex h-6 max-w-full items-center gap-1.5 rounded-md border pr-0.5 pl-2 text-[12.5px] text-ink",
							isBad
								? "border-danger bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]"
								: "border-line bg-surface-2",
						)}
					>
						{option?.color ? (
							<span
								aria-hidden="true"
								className="size-2 shrink-0 rounded-full"
								style={{ background: option.color }}
							/>
						) : null}
						<span className="truncate">{text}</span>
						<button
							type="button"
							aria-label={fmt(copy.removeToken, { name: text })}
							onClick={() => onChange(values.filter((v) => v !== value))}
							className="grid size-5 place-items-center rounded text-ink-3 hover:bg-surface-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
						>
							<Icon icon={X} size={12} />
						</button>
					</span>
				);
			})}
			<div className="relative">
				<input
					id={id}
					type="text"
					role="combobox"
					autoComplete="off"
					aria-expanded={open}
					aria-controls={listId}
					aria-autocomplete="list"
					aria-describedby={describedBy}
					aria-invalid={bad.length > 0 || undefined}
					aria-activedescendant={
						open && matches[current]
							? `${listId}-${matches[current].value}`
							: undefined
					}
					value={query}
					placeholder={`+ ${addLabel}`}
					onFocus={() => setOpen(true)}
					onBlur={() => setOpen(false)}
					onChange={(event) => {
						setQuery(event.target.value);
						setActive(0);
						setOpen(true);
					}}
					onKeyDown={(event) => {
						if (event.key === "Escape") {
							if (open) {
								event.preventDefault();
								event.stopPropagation();
							}
							setOpen(false);
						} else if (event.key === "ArrowDown") {
							event.preventDefault();
							setOpen(true);
							setActive(Math.min(current + 1, matches.length - 1));
						} else if (event.key === "ArrowUp") {
							event.preventDefault();
							setActive(Math.max(current - 1, 0));
						} else if (event.key === "Enter") {
							event.preventDefault();
							const choice = matches[current];
							if (open && choice) add(choice.value);
							else setOpen(true);
						} else if (
							event.key === "Backspace" &&
							!query &&
							values.length > 0
						) {
							onChange(values.slice(0, -1));
						}
					}}
					className="h-6 w-[7.5rem] rounded-md border border-dashed border-line-2 bg-transparent px-2 text-[12.5px] text-ink placeholder:text-ink-3 focus:w-44 focus:border-solid focus:border-accent focus:outline-none"
				/>
				{open ? (
					<div
						id={listId}
						role="listbox"
						aria-label={addLabel}
						className="absolute top-7 left-0 z-20 grid max-h-64 w-64 overflow-y-auto rounded-[var(--radius-card)] border border-line bg-surface p-1 shadow-xl"
					>
						{matches.length === 0 ? (
							<p className="m-0 px-2.5 py-2 text-[13px] text-ink-3">
								{options.length === 0 && loading ? loading : copy.noMatches}
							</p>
						) : (
							matches.map((option, index) => (
								<div
									key={option.value}
									id={`${listId}-${option.value}`}
									role="option"
									tabIndex={-1}
									aria-selected={index === current}
									onMouseDown={(event) => event.preventDefault()}
									onMouseEnter={() => setActive(index)}
									onClick={() => add(option.value)}
									onKeyDown={() => undefined}
									className={cx(
										"flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2.5 text-[13px] text-ink",
										index === current && "bg-surface-2",
									)}
								>
									{option.color ? (
										<span
											aria-hidden="true"
											className="size-2 shrink-0 rounded-full"
											style={{ background: option.color }}
										/>
									) : null}
									<span className="truncate">{option.text}</span>
									{option.hint ? (
										<span className="ml-auto shrink-0 text-[12px] text-ink-3">
											{option.hint}
										</span>
									) : null}
								</div>
							))
						)}
					</div>
				) : null}
			</div>
			{values.length === 0 && emptyText ? (
				<span className="text-[12px] text-ink-3">{emptyText}</span>
			) : null}
		</div>
	);
}
