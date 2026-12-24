import type { SectionKey } from "@helm/core/view";
import {
	ArrowUpToLine,
	Check,
	CircleHelp,
	ClipboardList,
	Copy,
	FlaskConical,
	GitMerge,
	Inbox,
	ListChecks,
	type LucideIcon,
	MessageSquareText,
	PenTool,
	Signpost,
	SlidersHorizontal,
	SquareTerminal,
	Table,
	TriangleAlert,
	UserRoundCheck,
	Wrench,
} from "lucide-react";
import {
	type ButtonHTMLAttributes,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import { useMessages } from "../lib/i18n";

/** Helm's small set of shared controls (designs/helm_design_system.html). */

export function cx(...parts: (string | false | null | undefined)[]): string {
	return parts.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "ghost" | "accentOutline" | "danger";

const VARIANTS: Record<Variant, string> = {
	primary: "bg-accent text-on-accent hover:brightness-105 border-transparent",
	secondary: "bg-surface-2 text-ink border-line-2 hover:bg-surface-3",
	ghost:
		"bg-transparent text-ink-2 border-transparent hover:bg-surface-2 hover:text-ink",
	accentOutline:
		"bg-transparent text-accent-text border-accent hover:bg-accent-soft",
	danger: "bg-transparent text-danger border-line-2 hover:bg-surface-2",
};

export function buttonClass(
	variant: Variant = "secondary",
	size: "sm" | "md" = "md",
) {
	return cx(
		"inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border font-semibold whitespace-nowrap transition-[filter,background-color] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45",
		size === "sm" ? "min-h-8 px-2.5 text-[13px]" : "min-h-9 px-3.5 text-sm",
		VARIANTS[variant],
	);
}

export function Button({
	variant = "secondary",
	size = "md",
	className,
	...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
	variant?: Variant;
	size?: "sm" | "md";
}) {
	return (
		<button
			type="button"
			className={cx(buttonClass(variant, size), className)}
			{...props}
		/>
	);
}

type Tone = "neutral" | "accent" | "ok" | "danger";

const TONES: Record<Tone, string> = {
	neutral: "bg-surface-2 text-ink-2",
	accent: "bg-accent-soft text-accent-text",
	ok: "bg-[color-mix(in_srgb,var(--ok)_14%,transparent)] text-ok",
	danger: "bg-[color-mix(in_srgb,var(--danger)_14%,transparent)] text-danger",
};

export function Chip({
	tone = "neutral",
	className,
	children,
}: {
	tone?: Tone;
	className?: string;
	children: ReactNode;
}) {
	return (
		<span
			className={cx(
				"inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] leading-4 font-medium whitespace-nowrap",
				TONES[tone],
				className,
			)}
		>
			{children}
		</span>
	);
}

const APP_COLOURS: Record<string, string> = {
	Gather: "#3FB97A",
	Foundry: "#E9743A",
	"Arcade Club": "#9B87F5",
	Fairway: "#3FA9D6",
	"Developer Home": "#8A94A3",
};
const HASH_COLOURS = [
	"#3FB97A",
	"#E9743A",
	"#9B87F5",
	"#3FA9D6",
	"#D9599A",
	"#C9A227",
	"#4FB8B0",
	"#8A94A3",
];

/** App dot colours from the design; unknown apps get a stable hash colour. */
export function appColour(app: string): string {
	const known = APP_COLOURS[app];
	if (known) return known;
	let hash = 0;
	for (const char of app) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
	return HASH_COLOURS[hash % HASH_COLOURS.length] ?? "#8A94A3";
}

export function AppDot({ app }: { app: string }) {
	return (
		<span className="inline-flex min-w-0 items-center gap-1.5">
			<span
				aria-hidden="true"
				className="size-1.5 shrink-0 rounded-full"
				style={{ background: appColour(app) }}
			/>
			<span className="truncate">{app}</span>
		</span>
	);
}

export const SECTION_ICONS: Record<
	| SectionKey
	| "datamodel"
	| "setup"
	| "ruleReview"
	| "plan"
	| "permission"
	| "unsure",
	LucideIcon
> = {
	new: Inbox,
	triaged: ListChecks,
	design: PenTool,
	datamodel: Table,
	setup: SlidersHorizontal,
	ruleReview: UserRoundCheck,
	plan: ClipboardList,
	permission: SquareTerminal,
	merge: GitMerge,
	test: FlaskConical,
	release: ArrowUpToLine,
	hands: Wrench,
	choice: Signpost,
	feedback: MessageSquareText,
	unsure: CircleHelp,
};

export function Icon({
	icon: Glyph,
	size = 16,
	className,
}: {
	icon: LucideIcon;
	size?: number;
	className?: string;
}) {
	return (
		<Glyph
			size={size}
			strokeWidth={1.75}
			aria-hidden="true"
			className={className}
		/>
	);
}

/** The square section tile at the start of a row; amber when it blocks work. */
export function SectionTile({
	icon,
	accent = false,
}: {
	icon: LucideIcon;
	accent?: boolean;
}) {
	return (
		<span
			className={cx(
				"grid size-7 shrink-0 place-items-center rounded-lg",
				accent ? "bg-accent-soft text-accent-text" : "bg-surface-2 text-ink-2",
			)}
		>
			<Icon icon={icon} size={15} />
		</span>
	);
}

export function Switch({
	checked,
	onChange,
	label,
	disabled,
	pending = false,
}: {
	checked: boolean;
	onChange: (next: boolean) => void;
	label: string;
	disabled?: boolean;
	/**
	 * Saving: the thumb sits halfway and a tap does nothing. Assistive
	 * technology still reads the saved state, as busy and unavailable (a
	 * switch has no "mixed" state), and the switch keeps its focus.
	 */
	pending?: boolean;
}) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			aria-label={label}
			aria-busy={pending || undefined}
			aria-disabled={pending || undefined}
			disabled={disabled}
			onClick={() => {
				if (!pending) onChange(!checked);
			}}
			className={cx(
				"relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45",
				checked && !pending
					? "border-transparent bg-ok"
					: "border-line-2 bg-surface-3",
				pending && "cursor-default",
			)}
		>
			<span
				aria-hidden="true"
				className={cx(
					"size-[18px] rounded-full bg-white shadow transition-transform",
					pending
						? "translate-x-[10px]"
						: checked
							? "translate-x-[19px]"
							: "translate-x-[2px]",
				)}
			/>
		</button>
	);
}

/** A labelled group of rows on a surface (settings, links). */
export function Panel({
	title,
	aside,
	children,
	className,
}: {
	title?: ReactNode;
	aside?: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<section
			className={cx(
				"overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface",
				className,
			)}
		>
			{title ? (
				<header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
					<h2 className="m-0 text-sm font-semibold">{title}</h2>
					{aside ? (
						<span className="text-[12.5px] text-ink-3">{aside}</span>
					) : null}
				</header>
			) : null}
			<div className="divide-y divide-line">{children}</div>
		</section>
	);
}

export function SectionLabel({
	children,
	aside,
	className,
}: {
	children: ReactNode;
	aside?: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cx(
				"flex items-center justify-between gap-2 text-[11px] font-semibold tracking-[0.07em] text-ink-3 uppercase",
				className,
			)}
		>
			<span>{children}</span>
			{aside !== undefined ? (
				<span className="tracking-normal">{aside}</span>
			) : null}
		</div>
	);
}

/** A warning or error banner (states S3, S5) with its actions. */
export function Banner({
	title,
	body,
	actions,
	tone = "danger",
}: {
	title: string;
	body?: string;
	actions?: ReactNode;
	tone?: "danger" | "accent";
}) {
	return (
		<div
			role="alert"
			className={cx(
				"grid gap-3 rounded-[var(--radius-card)] border px-4 py-3 text-sm leading-6",
				tone === "danger"
					? "border-[color-mix(in_srgb,var(--danger)_35%,transparent)] bg-[color-mix(in_srgb,var(--danger)_9%,var(--surface))]"
					: "border-accent bg-accent-soft",
			)}
		>
			<div className="flex gap-2.5">
				<Icon
					icon={TriangleAlert}
					size={17}
					className={cx(
						"mt-0.5 shrink-0",
						tone === "danger" ? "text-danger" : "text-accent-text",
					)}
				/>
				<p className="m-0">
					<strong className="font-semibold">{title}</strong>
					{body ? ` ${body}` : null}
				</p>
			</div>
			{actions ? (
				<div className="flex flex-wrap gap-2 pl-7">{actions}</div>
			) : null}
		</div>
	);
}

/** Copies a value and says so for two seconds. */
export function CopyButton({
	value,
	label,
	compact = false,
}: {
	value: string;
	label?: string;
	compact?: boolean;
}) {
	const { prefs } = useMessages();
	const [copied, setCopied] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	const copy = () => {
		void navigator.clipboard?.writeText(value).then(() => {
			setCopied(true);
			clearTimeout(timer.current);
			timer.current = setTimeout(() => setCopied(false), 2000);
		});
	};
	const text = copied ? prefs.copy.copied : (label ?? prefs.copy.copy);
	return (
		<Button
			size="sm"
			variant={compact ? "ghost" : "secondary"}
			onClick={copy}
			aria-label={compact ? text : undefined}
		>
			<Icon icon={copied ? Check : Copy} size={14} />
			{compact ? null : text}
		</Button>
	);
}

/** A mono value with a copy action: MCP address, a code step, a secret. */
export function CopyField({ value }: { value: string }) {
	return (
		<div className="flex min-w-0 items-center gap-2 rounded-[var(--radius-control)] border border-line bg-surface-2 py-1 pr-1 pl-3">
			<code className="min-w-0 flex-1 font-mono text-[13px] wrap-anywhere">
				{value}
			</code>
			<CopyButton value={value} compact />
		</div>
	);
}

/** Row-shaped loading placeholder (state S2). */
export function RowSkeleton({
	rows = 4,
	label,
}: {
	rows?: number;
	label: string;
}) {
	return (
		<div role="status" aria-busy="true" aria-label={label} className="grid">
			{Array.from({ length: rows }, (_, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
				<div key={i} className="flex gap-3 border-b border-line px-5 py-4">
					<span className="size-7 shrink-0 animate-pulse rounded-lg bg-surface-2" />
					<div className="grid flex-1 gap-2">
						<span className="h-3 w-3/5 animate-pulse rounded bg-surface-2" />
						<span className="h-3 w-4/5 animate-pulse rounded bg-surface-2" />
						<span className="h-2.5 w-2/5 animate-pulse rounded bg-surface-2" />
					</div>
				</div>
			))}
		</div>
	);
}

/** Card-shaped loading placeholder: a block of a detail page that loads on its own. */
export function CardSkeleton({
	lines = 2,
	label,
}: {
	lines?: number;
	label: string;
}) {
	return (
		<div
			role="status"
			aria-busy="true"
			aria-label={label}
			className="grid gap-2 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3"
		>
			<span className="h-3.5 w-2/5 animate-pulse rounded bg-surface-2" />
			{Array.from({ length: lines }, (_, i) => (
				<span
					// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
					key={i}
					className="h-3 w-4/5 animate-pulse rounded bg-surface-2"
				/>
			))}
		</div>
	);
}

/** A modal on the native dialog element: focus trap, Esc and backdrop. */
export function Modal({
	open,
	onClose,
	labelledBy,
	children,
	dismissable = true,
	side = false,
}: {
	open: boolean;
	onClose: () => void;
	labelledBy: string;
	children: ReactNode;
	dismissable?: boolean;
	side?: boolean;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const dialog = ref.current;
		if (!dialog) return;
		if (open && !dialog.open) dialog.showModal?.();
		if (!open && dialog.open) dialog.close();
	}, [open]);
	return (
		<dialog
			ref={ref}
			aria-labelledby={labelledBy}
			onCancel={(event) => {
				event.preventDefault();
				if (dismissable) onClose();
			}}
			onClick={(event) => {
				if (dismissable && event.target === ref.current) onClose();
			}}
			onKeyDown={() => undefined}
			className={cx(
				"border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/45",
				side
					? "m-0 ml-auto h-dvh max-h-dvh w-[min(460px,100vw)] max-w-full"
					: "m-auto w-[min(480px,calc(100vw-32px))] rounded-[var(--radius-panel)]",
			)}
		>
			{open ? <div className="grid gap-4 p-6">{children}</div> : null}
		</dialog>
	);
}
