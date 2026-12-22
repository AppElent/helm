import {
	activeChips,
	activeFilterCount,
	chipLabel,
	type Facets,
	type InboxFilters,
	NO_FILTERS,
	removeChip,
	toggle,
} from "@helm/core/filters";
import { fmt, plural } from "@helm/core/i18n";
import { Check, ListFilter, Search, X } from "lucide-react";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { AppDot, Button, cx, Icon } from "../../components/ui";
import { useI18n } from "../../lib/i18n";

/**
 * The filter button, its popover and the active chips (APP-1943,
 * designs/filters/filters_final.md W1–W3). Changes apply at once.
 */

/**
 * Search, the Filter button with its panel, and the active chips: one list's
 * whole filter bar. `F` opens the panel through the button's id.
 */
export function FilterToolbar({
	filters,
	facets,
	query,
	shown,
	onFilters,
	onQuery,
}: {
	filters: InboxFilters;
	facets: Facets;
	query: string;
	/** How many rows the list shows now, for the panel's footer. */
	shown: number;
	onFilters: (filters: InboxFilters) => void;
	onQuery: (query: string) => void;
}) {
	const { messages } = useI18n();
	const [open, setOpen] = useState(false);
	const close = useCallback(() => setOpen(false), []);
	return (
		<>
			<div className="relative flex gap-2">
				<label htmlFor="inbox-search" className="sr-only">
					{messages.inboxFilters.search}
				</label>
				<div className="relative min-w-0 flex-1">
					<Icon
						icon={Search}
						size={15}
						className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3"
					/>
					<input
						id="inbox-search"
						type="search"
						value={query}
						onChange={(event) => onQuery(event.target.value)}
						placeholder={messages.inboxFilters.search}
						className="min-h-9 w-full rounded-[var(--radius-control)] border border-line bg-surface pr-3 pl-9 text-sm text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-accent"
					/>
				</div>
				<FilterButton
					filters={filters}
					open={open}
					onToggle={() => setOpen((on) => !on)}
				/>
				{open ? (
					<FilterPanel
						filters={filters}
						facets={facets}
						shown={shown}
						onChange={onFilters}
						onClose={close}
					/>
				) : null}
			</div>
			<ActiveFilterChips filters={filters} onChange={onFilters} />
		</>
	);
}

/** W3: the filters hide every row; the list keeps a way out. */
export function NoMatches({
	hidden,
	onClear,
}: {
	hidden: number;
	onClear: () => void;
}) {
	const { messages, locale } = useI18n();
	const f = messages.inboxFilters;
	return (
		<div className="grid justify-items-center gap-1.5 px-6 py-12 text-center">
			<span className="mb-1.5 grid size-11 place-items-center rounded-xl bg-surface-2 text-ink-3">
				<Icon icon={ListFilter} size={20} />
			</span>
			<h2 className="m-0 text-base font-semibold">{f.emptyTitle}</h2>
			<p className="m-0 max-w-80 text-sm text-ink-2">
				{plural(locale, hidden, f.emptyBody)}
			</p>
			<Button className="mt-2" onClick={onClear}>
				{f.clearFilters}
			</Button>
		</div>
	);
}

export function FilterButton({
	filters,
	open,
	onToggle,
}: {
	filters: InboxFilters;
	open: boolean;
	onToggle: () => void;
}) {
	const { messages } = useI18n();
	const count = activeFilterCount(filters);
	return (
		<button
			id="inbox-filter-button"
			type="button"
			aria-expanded={open}
			aria-haspopup="dialog"
			aria-controls="inbox-filter-panel"
			onClick={onToggle}
			className={cx(
				"inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border px-3 text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-accent",
				count > 0
					? "border-accent bg-accent-soft"
					: "border-line bg-surface hover:bg-surface-2",
			)}
		>
			<Icon icon={ListFilter} size={15} />
			{messages.inboxFilters.button}
			{count > 0 ? (
				<span className="rounded-[5px] bg-accent px-1.5 text-[11px] leading-[17px] text-on-accent tabular-nums">
					{count}
				</span>
			) : null}
		</button>
	);
}

export function ActiveFilterChips({
	filters,
	onChange,
}: {
	filters: InboxFilters;
	onChange: (filters: InboxFilters) => void;
}) {
	const { messages } = useI18n();
	const chips = activeChips(filters);
	if (chips.length === 0) return null;
	return (
		<ul className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0">
			{chips.map((chip) => {
				const label = chipLabel(chip, messages);
				return (
					<li key={`${chip.group}:${chip.value}`}>
						<span className="inline-flex h-7 items-center gap-1 rounded-lg border border-accent bg-accent-soft py-0 pr-0.5 pl-2.5 text-[12.5px] font-semibold text-ink">
							{label}
							<button
								type="button"
								aria-label={fmt(messages.inboxFilters.remove, { name: label })}
								onClick={() => onChange(removeChip(filters, chip))}
								className="grid size-6 place-items-center rounded-md text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
							>
								<Icon icon={X} size={13} />
							</button>
						</span>
					</li>
				);
			})}
			<li>
				<button
					type="button"
					onClick={() => onChange(NO_FILTERS)}
					className="min-h-7 rounded-md px-1.5 text-[12.5px] font-semibold text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-accent"
				>
					{messages.inboxFilters.clearAll}
				</button>
			</li>
		</ul>
	);
}

export function FilterPanel({
	filters,
	facets,
	shown,
	onChange,
	onClose,
}: {
	filters: InboxFilters;
	facets: Facets;
	shown: number;
	onChange: (filters: InboxFilters) => void;
	onClose: () => void;
}) {
	const { messages, locale } = useI18n();
	const f = messages.inboxFilters;
	const ref = useRef<HTMLDivElement>(null);
	const titleId = useId();

	useEffect(() => {
		ref.current?.querySelector<HTMLElement>("input, button")?.focus();
		const close = () => {
			onClose();
			document.getElementById("inbox-filter-button")?.focus();
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				close();
			}
		};
		const onPointer = (event: PointerEvent) => {
			const target = event.target as Node;
			if (
				ref.current?.contains(target) ||
				document.getElementById("inbox-filter-button")?.contains(target)
			)
				return;
			onClose();
		};
		// Tabbing out of the panel closes it, like a click outside.
		const onFocus = (event: FocusEvent) => {
			const target = event.target as Node;
			if (
				ref.current?.contains(target) ||
				document.getElementById("inbox-filter-button")?.contains(target)
			)
				return;
			onClose();
		};
		document.addEventListener("keydown", onKey, true);
		document.addEventListener("pointerdown", onPointer);
		document.addEventListener("focusin", onFocus);
		return () => {
			document.removeEventListener("keydown", onKey, true);
			document.removeEventListener("pointerdown", onPointer);
			document.removeEventListener("focusin", onFocus);
		};
	}, [onClose]);

	return (
		<div
			ref={ref}
			id="inbox-filter-panel"
			role="dialog"
			aria-labelledby={titleId}
			data-shortcuts-off
			className="absolute top-full right-0 z-30 mt-2 max-h-[min(70vh,560px)] w-[min(360px,calc(100vw-32px))] overflow-y-auto rounded-xl border border-line-2 bg-surface text-sm text-ink shadow-2xl"
		>
			<div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
				<h2 id={titleId} className="m-0 text-sm font-semibold">
					{f.title}
				</h2>
				{activeFilterCount(filters) > 0 ? (
					<button
						type="button"
						onClick={() => onChange(NO_FILTERS)}
						className="rounded px-1 text-[12.5px] font-semibold text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-accent"
					>
						{f.clearAll}
					</button>
				) : null}
			</div>
			{facets.sections.length > 1 || filters.sections.length > 0 ? (
				<Group label={f.groups.sections}>
					{facets.sections.map(({ value, count }) => (
						<CheckRow
							key={value}
							label={messages.sections[value]}
							count={count}
							checked={filters.sections.includes(value)}
							onChange={() =>
								onChange({
									...filters,
									sections: toggle(filters.sections, value),
								})
							}
						/>
					))}
				</Group>
			) : null}
			{facets.splits.blocking ? (
				<Group label={f.groups.blocking}>
					<Segmented
						label={f.groups.blocking}
						value={filters.blocking}
						options={[
							{
								value: "yes",
								label: f.blocking.yes,
								count: facets.blocking.yes,
							},
							{ value: "no", label: f.blocking.no, count: facets.blocking.no },
						]}
						onChange={(blocking) => onChange({ ...filters, blocking })}
					/>
				</Group>
			) : null}
			{facets.splits.time ? (
				<Group label={f.groups.time} hint={f.timeHint}>
					<Segmented
						label={f.groups.time}
						value={filters.time}
						options={[
							{ value: "quick", label: f.time.quick, count: facets.time.quick },
							{ value: "long", label: f.time.long, count: facets.time.long },
						]}
						onChange={(time) => onChange({ ...filters, time })}
					/>
				</Group>
			) : null}
			<Group label={f.groups.age}>
				<Segmented
					label={f.groups.age}
					value={filters.age}
					options={[
						{ value: "day", label: f.age.day, count: facets.age.day },
						{ value: "week", label: f.age.week, count: facets.age.week },
					]}
					onChange={(age) => onChange({ ...filters, age })}
				/>
			</Group>
			{facets.sources.length > 0 ? (
				<Group label={f.groups.sources}>
					{facets.sources.map(({ value, count }) => (
						<CheckRow
							key={value}
							label={value}
							count={count}
							checked={filters.sources.includes(value)}
							onChange={() =>
								onChange({
									...filters,
									sources: toggle(filters.sources, value),
								})
							}
						/>
					))}
				</Group>
			) : null}
			{facets.apps.length > 0 ? (
				<Group label={f.groups.apps}>
					{facets.apps.map(({ value, count }) => (
						<CheckRow
							key={value}
							label={<AppDot app={value} />}
							count={count}
							checked={filters.apps.includes(value)}
							onChange={() =>
								onChange({ ...filters, apps: toggle(filters.apps, value) })
							}
						/>
					))}
				</Group>
			) : null}
			<div className="flex items-center justify-between border-t border-line bg-surface-2 px-3.5 py-2.5 text-[12.5px] text-ink-2">
				<span aria-live="polite">{plural(locale, shown, f.results)}</span>
				<span>{f.closeHint}</span>
			</div>
		</div>
	);
}

function Group({
	label,
	hint,
	children,
}: {
	label: string;
	hint?: string;
	children: ReactNode;
}) {
	return (
		<fieldset className="m-0 grid gap-1 border-0 border-b border-line px-3.5 pt-2.5 pb-2 last:border-b-0">
			<legend className="float-left mb-1 w-full p-0 text-[11px] font-semibold tracking-[.06em] text-ink-3 uppercase">
				{label}
			</legend>
			{children}
			{hint ? <p className="m-0 text-[11.5px] text-ink-3">{hint}</p> : null}
		</fieldset>
	);
}

function CheckRow({
	label,
	count,
	checked,
	onChange,
}: {
	label: ReactNode;
	count: number;
	checked: boolean;
	onChange: () => void;
}) {
	return (
		<label
			className={cx(
				"grid min-h-8 cursor-pointer grid-cols-[18px_1fr_auto] items-center gap-2",
				count === 0 && !checked ? "text-ink-3" : "text-ink",
			)}
		>
			<input
				type="checkbox"
				checked={checked}
				onChange={onChange}
				className="peer sr-only"
			/>
			<span
				aria-hidden
				className={cx(
					"grid size-4 place-items-center rounded border-[1.5px] peer-focus-visible:outline-2 peer-focus-visible:outline-accent",
					checked ? "border-accent bg-accent text-on-accent" : "border-line-2",
				)}
			>
				{checked ? <Icon icon={Check} size={11} /> : null}
			</span>
			<span className="min-w-0 truncate">{label}</span>
			<span className="text-xs text-ink-3 tabular-nums">{count}</span>
		</label>
	);
}

function Segmented<V extends string>({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: V | undefined;
	options: { value: V; label: string; count: number }[];
	onChange: (value: V | undefined) => void;
}) {
	const { messages } = useI18n();
	const name = useId();
	const all = [
		{ value: undefined, label: messages.inboxFilters.any, count: undefined },
		...options,
	];
	return (
		<div
			role="radiogroup"
			aria-label={label}
			className="grid auto-cols-fr grid-flow-col gap-0.5 rounded-lg bg-surface-2 p-0.5"
		>
			{all.map((option) => {
				const on = option.value === value;
				return (
					<label
						key={option.value ?? "any"}
						className={cx(
							"cursor-pointer rounded-md px-1 py-1.5 text-center text-[12.5px] font-semibold whitespace-nowrap has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
							on ? "bg-surface text-ink shadow-sm" : "text-ink-2",
						)}
					>
						<input
							type="radio"
							name={name}
							checked={on}
							onChange={() => onChange(option.value)}
							className="sr-only"
						/>
						{option.label}
						{option.count !== undefined ? (
							<small className="ml-1 font-medium text-ink-3 tabular-nums">
								{option.count}
							</small>
						) : null}
					</label>
				);
			})}
		</div>
	);
}
