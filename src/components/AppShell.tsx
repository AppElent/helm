import { sectionsInGroup } from "@helm/core/inbox";
import { SECTION_GROUPS } from "@helm/core/view";
import { Link, useRouterState } from "@tanstack/react-router";
import { History, Inbox, Menu, Settings, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { rowsFor, sectionCounts } from "../features/inbox/rows";
import { useHelm } from "../lib/helm";
import { useMessages } from "../lib/i18n";
import { HelmMark } from "./HelmMark";
import { cx, Icon, SECTION_ICONS } from "./ui";

const navLink =
	"flex min-h-9 items-center gap-2.5 rounded-[var(--radius-control)] px-2.5 text-[13.5px] font-medium text-ink-2 no-underline hover:bg-surface-2 hover:text-ink";
const navLinkActive = "bg-selected text-ink";

/**
 * The signed-in frame (designs/helm_final.md "Information architecture"):
 * from 1024 px a sidebar with Nu, the sections in their groups (Beslissen ·
 * Doen · Bekijken), Beantwoord and Instellingen; below that a top bar whose
 * menu opens the same navigation.
 */
export function AppShell({ children }: { children: ReactNode }) {
	const { nav, app } = useMessages();
	const [menuOpen, setMenuOpen] = useState(false);
	const pathname = useRouterState({ select: (s) => s.location.pathname });

	// A navigation closes the menu.
	// biome-ignore lint/correctness/useExhaustiveDependencies: closes on path change
	useEffect(() => setMenuOpen(false), [pathname]);

	return (
		<div className="min-h-svh bg-bg text-ink lg:grid lg:grid-cols-[228px_minmax(0,1fr)]">
			<header className="sticky top-0 z-30 flex min-h-12 items-center gap-2 border-b border-line bg-bg-2 px-3 lg:hidden">
				<button
					type="button"
					aria-label={menuOpen ? nav.closeMenu : nav.menu}
					aria-expanded={menuOpen}
					aria-controls="helm-nav"
					onClick={() => setMenuOpen((open) => !open)}
					className="grid size-10 place-items-center rounded-[var(--radius-control)] text-ink-2 hover:bg-surface-2"
				>
					<Icon icon={menuOpen ? X : Menu} size={20} />
				</button>
				<Brand name={app.name} />
			</header>
			<nav
				id="helm-nav"
				aria-label={nav.primary}
				className={cx(
					"z-20 flex-col gap-0.5 overflow-y-auto border-line bg-bg-2 px-3 py-4",
					"lg:sticky lg:top-0 lg:flex lg:h-svh lg:border-r",
					menuOpen ? "fixed inset-x-0 top-12 bottom-0 flex border-t" : "hidden",
				)}
			>
				<div className="mb-4 hidden px-2.5 lg:block">
					<Brand name={app.name} />
				</div>
				<Navigation />
			</nav>
			<main className="min-w-0">{children}</main>
		</div>
	);
}

function Brand({ name }: { name: string }) {
	return (
		<span className="flex items-center gap-2 font-semibold text-ink">
			<span className="text-accent-text">
				<HelmMark />
			</span>
			{name}
		</span>
	);
}

function Count({ value, accent = false }: { value: number; accent?: boolean }) {
	if (!value) return null;
	return (
		<span
			className={cx(
				"ml-auto min-w-5 rounded-md px-1.5 text-center text-[11.5px] leading-5 font-semibold tabular-nums",
				accent ? "bg-accent text-on-accent" : "text-ink-3",
			)}
		>
			{value}
		</span>
	);
}

function Navigation() {
	const messages = useMessages();
	const snapshot = useHelm();
	const counts = snapshot ? sectionCounts(snapshot) : undefined;
	const hidden = snapshot?.settings.hiddenSections ?? [];
	const total = snapshot ? rowsFor(snapshot, "now").length : 0;
	return (
		<>
			<Link
				to="/"
				className={navLink}
				activeProps={{ className: navLinkActive }}
				activeOptions={{ exact: true }}
			>
				<Icon icon={Inbox} />
				{messages.nav.now}
				<Count value={total} accent />
			</Link>
			{SECTION_GROUPS.map((group) => {
				const keys = sectionsInGroup(group, hidden);
				if (keys.length === 0) return null;
				return (
					<div key={group} className="mt-4 grid gap-0.5">
						<span className="px-2.5 pb-1 text-[11px] font-semibold tracking-[0.07em] text-ink-3 uppercase">
							{messages.groups[group]}
						</span>
						{keys.map((key) => (
							<Link
								key={key}
								to="/sectie/$section"
								params={{ section: key }}
								className={navLink}
								activeProps={{ className: navLinkActive }}
							>
								<Icon icon={SECTION_ICONS[key]} />
								<span className="truncate">{messages.sections[key]}</span>
								<Count value={counts?.[key] ?? 0} />
							</Link>
						))}
					</div>
				);
			})}
			<div className="min-h-6 flex-1" />
			<Link
				to="/beantwoord"
				className={navLink}
				activeProps={{ className: navLinkActive }}
			>
				<Icon icon={History} />
				{messages.nav.answered}
			</Link>
			<Link
				to="/instellingen"
				className={navLink}
				activeProps={{ className: navLinkActive }}
			>
				<Icon icon={Settings} />
				{messages.nav.settings}
			</Link>
		</>
	);
}
