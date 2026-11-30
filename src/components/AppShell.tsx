import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useMessages } from "../lib/i18n";
import { HelmMark } from "./HelmMark";

const navLink =
	"flex min-h-9 items-center gap-2 rounded-[var(--radius-control)] px-3 text-[13.5px] font-medium text-ink-2 no-underline hover:bg-surface-2 hover:text-ink";
const navLinkActive = "bg-selected text-ink";

function InboxIcon() {
	return (
		<svg
			width="16"
			height="16"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.75}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<path d="M22 12h-6l-2 3h-4l-2-3H2" />
			<path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
		</svg>
	);
}

function SettingsIcon() {
	return (
		<svg
			width="16"
			height="16"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.75}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
			<circle cx="12" cy="12" r="3" />
		</svg>
	);
}

/**
 * The signed-in frame (designs/helm_final.md, "Information architecture"): a
 * sidebar with Nu on top and Instellingen at the bottom from 1024 px, a top
 * bar below that. Sections and Beantwoord join the sidebar with APP-1049.
 */
export function AppShell({ children }: { children: ReactNode }) {
	const { nav, app } = useMessages();
	return (
		<div className="min-h-svh bg-bg text-ink lg:grid lg:grid-cols-[228px_1fr]">
			<nav
				aria-label={nav.primary}
				className="flex items-center gap-1 border-b border-line bg-bg-2 px-3 py-2 lg:sticky lg:top-0 lg:h-svh lg:flex-col lg:items-stretch lg:border-r lg:border-b-0 lg:px-3 lg:py-4"
			>
				<div className="mr-2 flex items-center gap-2 px-2 font-semibold text-ink lg:mr-0 lg:mb-4">
					<span className="text-accent-text">
						<HelmMark />
					</span>
					<span>{app.name}</span>
				</div>
				<Link
					to="/"
					className={navLink}
					activeProps={{ className: navLinkActive }}
					activeOptions={{ exact: true }}
				>
					<InboxIcon />
					{nav.now}
				</Link>
				<div className="flex-1" />
				<Link
					to="/instellingen"
					className={navLink}
					activeProps={{ className: navLinkActive }}
				>
					<SettingsIcon />
					{nav.settings}
				</Link>
			</nav>
			<main className="mx-auto w-full max-w-3xl px-4 py-6 lg:px-8 lg:py-8">
				{children}
			</main>
		</div>
	);
}
