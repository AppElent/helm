import { Link, useRouterState } from "@tanstack/react-router";
import {
	History,
	Inbox,
	ListChecks,
	ListFilter,
	Menu,
	MessageSquareWarning,
	Settings,
	X,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { useReport } from "../features/feedback/ReportDialog";
import { useListView } from "../features/inbox/filter-store";
import type { ListSource } from "../features/inbox/rows";
import type { HelmSnapshot } from "../lib/helm";
import { useHelm } from "../lib/helm";
import { useMessages } from "../lib/i18n";
import { HelmMark } from "./HelmMark";
import { cx, Icon } from "./ui";

const navLink =
	"flex min-h-9 items-center gap-2.5 rounded-[var(--radius-control)] px-2.5 text-[13.5px] font-medium text-ink-2 no-underline hover:bg-surface-2 hover:text-ink";
const navLinkActive = "bg-selected text-ink";

/** The same inbox navigation in the desktop sidebar and mobile menu. */
export function AppShell({ children }: { children: ReactNode }) {
	const { nav, app } = useMessages();
	const [menuOpen, setMenuOpen] = useState(false);
	// Melden (APP-1834). Its dialog sits outside the navigation, which is
	// hidden on a phone once the menu closes; the menu closes only when the
	// form opens, so the form and its screenshot show the page itself.
	const report = useReport("menu", () => setMenuOpen(false));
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
				<Navigation onReport={report.start} />
			</nav>
			{report.dialog}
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

function Count({
	value,
	accent = false,
	filtered = false,
}: {
	value: number;
	accent?: boolean;
	/** The count follows the list's filters (APP-1943): a filter mark, no fill. */
	filtered?: boolean;
}) {
	const messages = useMessages();
	if (!value && !filtered) return null;
	return (
		<span
			className={cx(
				"ml-auto inline-flex min-w-5 items-center justify-center gap-0.5 rounded-md px-1.5 text-[11.5px] leading-5 font-semibold tabular-nums",
				accent && !filtered ? "bg-accent text-on-accent" : "text-ink-3",
			)}
		>
			{filtered ? (
				<>
					<Icon icon={ListFilter} size={11} />
					<span className="sr-only">{messages.inboxFilters.filtered}</span>
				</>
			) : null}
			{value}
		</span>
	);
}

/** A lane's count as its list shows it: filters and search applied. */
function useLaneCount(snapshot: HelmSnapshot | undefined, lane: ListSource) {
	const { rows, filtered } = useListView(snapshot, lane);
	return { value: rows.length, filtered };
}

function Navigation({ onReport }: { onReport: () => void }) {
	const messages = useMessages();
	const snapshot = useHelm();
	const actions = useLaneCount(snapshot ?? undefined, "actions");
	const total = useLaneCount(snapshot ?? undefined, "now");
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
				<Count value={total.value} filtered={total.filtered} accent />
			</Link>
			<Link
				to="/sectie/$section"
				params={{ section: "actions" }}
				className={navLink}
				activeProps={{ className: navLinkActive }}
			>
				<Icon icon={ListChecks} />
				{messages.nav.actions}
				<Count value={actions.value} filtered={actions.filtered} />
			</Link>
			<div className="min-h-6 flex-1" />
			<Link
				to="/beantwoord"
				className={navLink}
				activeProps={{ className: navLinkActive }}
			>
				<Icon icon={History} />
				{messages.nav.answered}
			</Link>
			<ReportEntry onReport={onReport} />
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

/** Melden (APP-1834): report a problem or an idea from every signed-in page. */
function ReportEntry({ onReport }: { onReport: () => void }) {
	const { feedback } = useMessages();
	return (
		<button
			type="button"
			onClick={onReport}
			className={cx(navLink, "w-full text-left")}
		>
			<Icon icon={MessageSquareWarning} />
			{feedback.entry}
		</button>
	);
}
