import type { ReactNode } from "react";
import { HelmMark } from "./HelmMark";

/** A full-page message: loading, connecting, no access, not found. */
export function StatusScreen({
	title,
	body,
	action,
	busy = false,
}: {
	title: string;
	body?: string;
	action?: ReactNode;
	busy?: boolean;
}) {
	return (
		<main
			className="grid min-h-svh place-items-center bg-bg px-4 text-ink"
			aria-busy={busy || undefined}
		>
			<div className="grid max-w-sm justify-items-center gap-3 text-center">
				<span className="text-accent-text">
					<HelmMark size={32} />
				</span>
				<h1 className="m-0 text-[17px] font-semibold">{title}</h1>
				{body ? (
					<p className="m-0 text-sm leading-6 text-ink-2">{body}</p>
				) : null}
				{action}
			</div>
		</main>
	);
}

export function PrimaryButton({
	children,
	onClick,
	disabled,
}: {
	children: ReactNode;
	onClick: () => void;
	disabled?: boolean;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			className="inline-flex disabled:opacity-60 min-h-10 items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 text-sm font-semibold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
		>
			{children}
		</button>
	);
}
