import { Link } from "@tanstack/react-router";
import { Inbox, Settings } from "lucide-react";
import type { ReactNode } from "react";
import { useMessages } from "../lib/i18n";
import { HelmMark } from "./HelmMark";

const navLink =
	"flex min-h-9 items-center gap-2 rounded-[var(--radius-control)] px-3 text-[13.5px] font-medium text-ink-2 no-underline hover:bg-surface-2 hover:text-ink";
const navLinkActive = "bg-selected text-ink";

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
					<Inbox size={16} strokeWidth={1.75} aria-hidden="true" />
					{nav.now}
				</Link>
				<div className="flex-1" />
				<Link
					to="/instellingen"
					className={navLink}
					activeProps={{ className: navLinkActive }}
				>
					<Settings size={16} strokeWidth={1.75} aria-hidden="true" />
					{nav.settings}
				</Link>
			</nav>
			<main className="mx-auto w-full max-w-3xl px-4 py-6 lg:px-8 lg:py-8">
				{children}
			</main>
		</div>
	);
}
