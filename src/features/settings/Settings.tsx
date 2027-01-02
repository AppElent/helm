import { fmt } from "@helm/core/i18n";
import {
	type Settings as Prefs,
	SECTION_KEYS,
	type SectionKey,
} from "@helm/core/view";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import {
	type LanguageChoice,
	LanguageSetting,
} from "../../components/LanguageSetting";
import { Button, cx, Panel, RowSkeleton, Switch } from "../../components/ui";
import { formatDate, formatDateTime } from "../../lib/format";
import { type HelmSnapshot, useHelm, useHelmApi } from "../../lib/helm";
import { browserLocale, useI18n } from "../../lib/i18n";
import { followsSystemLocale, markSystemLocale } from "../../lib/i18n/system";
import { useSession } from "../../lib/session";
import { useAnswerQueue } from "../answering/answer-queue";
import { WhatsNewTab } from "../whats-new/WhatsNewTab";
import { AccountData } from "./AccountData";
import { ConnectionsTab } from "./Connections";
import { DelegationTab } from "./Delegation";
import { ReportProblem } from "./ReportProblem";
import { RoutesTab } from "./Routes";
import { TestData } from "./TestData";

export const SETTINGS_TABS = [
	"notifications",
	"connections",
	"routes",
	"delegation",
	"sections",
	"account",
	"whats-new",
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

/** Instellingen (designs/helm_final.md W4–W6): per account, on every device; "Wat is er nieuw" last (APP-1958). */
export function Settings({ tab }: { tab: SettingsTab }) {
	const { messages } = useI18n();
	const snapshot = useHelm();
	return (
		<div className="mx-auto grid max-w-[760px] gap-5 px-4 pt-6 pb-24 sm:px-6">
			<header className="grid gap-1">
				<h1 className="m-0 text-[22px] leading-7 font-semibold">
					{messages.settings.title}
				</h1>
				<p className="m-0 text-[13.5px] text-ink-2">
					{messages.prefs.subtitle}
				</p>
			</header>
			<nav
				aria-label={messages.settings.title}
				className="-mx-4 flex gap-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0"
			>
				{SETTINGS_TABS.map((key) => (
					<Link
						key={key}
						to="/instellingen"
						search={{ tab: key }}
						aria-current={tab === key ? "page" : undefined}
						className={cx(
							"-mb-px shrink-0 border-b-2 px-3 py-2.5 text-[13.5px] font-medium no-underline",
							tab === key
								? "border-accent text-ink"
								: "border-transparent text-ink-2 hover:text-ink",
						)}
					>
						{key === "delegation"
							? messages.delegationWeb.title
							: key === "whats-new"
								? messages.whatsNew.title
								: messages.prefs.tabs[key]}
					</Link>
				))}
			</nav>
			{tab === "whats-new" ? (
				// The feed is public: it does not wait for the account's data.
				<WhatsNewTab />
			) : !snapshot ? (
				<RowSkeleton label={messages.common.loading} />
			) : tab === "notifications" ? (
				<NotificationsTab snapshot={snapshot} />
			) : tab === "connections" ? (
				<ConnectionsTab snapshot={snapshot} />
			) : tab === "routes" ? (
				<RoutesTab snapshot={snapshot} />
			) : tab === "delegation" ? (
				<DelegationTab />
			) : tab === "sections" ? (
				<SectionsTab snapshot={snapshot} />
			) : (
				<AccountTab />
			)}
		</div>
	);
}

/** A settings row: label and hint on the left, a control on the right. */
export function SettingRow({
	label,
	hint,
	children,
}: {
	label: ReactNode;
	hint?: ReactNode;
	children?: ReactNode;
}) {
	return (
		<div className="flex min-h-12 items-center gap-3 px-4 py-2.5">
			<div className="grid min-w-0 flex-1 gap-0.5">
				<span className="text-sm text-ink">{label}</span>
				{hint ? (
					<span className="text-[12.5px] leading-5 text-ink-3">{hint}</span>
				) : null}
			</div>
			{children}
		</div>
	);
}

/**
 * Saves a setting with the switch moved at once; a failed save moves it
 * back and says so.
 */
function useSave() {
	const { messages } = useI18n();
	const queue = useAnswerQueue();
	const [optimistic, setOptimistic] = useState<Record<string, boolean>>({});
	const save = (key: string, value: boolean, run: () => Promise<void>) => {
		setOptimistic((all) => ({ ...all, [key]: value }));
		run()
			.catch(() => queue.notify(messages.prefs.notifications.saveFailed))
			.finally(() => setOptimistic(({ [key]: _done, ...rest }) => rest));
	};
	const value = (key: string, actual: boolean) => optimistic[key] ?? actual;
	return { save, value };
}

const NOTIFY_SECTIONS = SECTION_KEYS.filter(
	(key) => key !== "triaged" && key !== "new",
);

function NotificationsTab({ snapshot }: { snapshot: HelmSnapshot }) {
	const { messages, locale } = useI18n();
	const copy = messages.prefs.notifications;
	const api = useHelmApi();
	const { save, value } = useSave();
	const queue = useAnswerQueue();
	const { notifications, liveActivity, quietHours } = snapshot.settings;

	const row = (key: SectionKey | "unsure", label: string) => {
		const since = notifications[key];
		const on = value(key, since !== undefined);
		return (
			<SettingRow
				key={key}
				label={label}
				hint={
					on && since
						? fmt(copy.onSince, { date: formatDate(since, locale) })
						: undefined
				}
			>
				<Switch
					checked={on}
					label={label}
					onChange={(next) =>
						save(key, next, () => api.setNotification(key, next))
					}
				/>
			</SettingRow>
		);
	};

	const setQuiet = (patch: Partial<Prefs["quietHours"]>) =>
		api.setQuietHours({ ...quietHours, ...patch }).catch(() => {
			queue.notify(copy.saveFailed);
		});

	return (
		<div className="grid gap-5">
			<Panel title={copy.perSection} aside={copy.offByDefault}>
				{NOTIFY_SECTIONS.map((key) => row(key, messages.sections[key]))}
				{row("new", copy.newRow)}
				{row("unsure", copy.unsureRow)}
			</Panel>
			<Panel title={copy.liveActivity}>
				<SettingRow label={copy.liveActivityRow} hint={copy.liveActivityHint}>
					<Switch
						checked={value("live", liveActivity)}
						label={copy.liveActivityRow}
						onChange={(next) =>
							save("live", next, () => api.setLiveActivity(next))
						}
					/>
				</SettingRow>
			</Panel>
			<Panel title={copy.quietHours}>
				<SettingRow label={copy.quietRow} hint={copy.quietHint}>
					<Switch
						checked={value("quiet", quietHours.enabled)}
						label={copy.quietRow}
						onChange={(next) =>
							save("quiet", next, () => setQuiet({ enabled: next }))
						}
					/>
				</SettingRow>
				{quietHours.enabled ? (
					<div className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm text-ink-2">
						<label className="flex items-center gap-2">
							{copy.from}
							<input
								type="time"
								value={quietHours.from}
								onChange={(event) =>
									void setQuiet({ from: event.target.value })
								}
								className="min-h-9 rounded-[var(--radius-control)] border border-line bg-surface px-2 text-ink"
							/>
						</label>
						<label className="flex items-center gap-2">
							{copy.to}
							<input
								type="time"
								value={quietHours.to}
								onChange={(event) => void setQuiet({ to: event.target.value })}
								className="min-h-9 rounded-[var(--radius-control)] border border-line bg-surface px-2 text-ink"
							/>
						</label>
					</div>
				) : null}
			</Panel>
			<Panel title={copy.devices}>
				{snapshot.devices.length === 0 ? (
					<p className="m-0 px-4 py-3 text-sm text-ink-2">{copy.noDevices}</p>
				) : (
					snapshot.devices.map((device) => (
						<SettingRow
							key={device.id}
							label={device.name}
							hint={fmt(copy.lastSeen, {
								time: formatDateTime(device.lastSeenAt, locale),
							})}
						>
							<Button
								size="sm"
								variant="danger"
								onClick={() =>
									void api
										.removeDevice(device.id)
										.catch(() => queue.notify(copy.saveFailed))
								}
							>
								{copy.remove}
							</Button>
						</SettingRow>
					))
				)}
			</Panel>
		</div>
	);
}

function SectionsTab({ snapshot }: { snapshot: HelmSnapshot }) {
	const { messages } = useI18n();
	const api = useHelmApi();
	const { save, value } = useSave();
	const hidden = snapshot.settings.hiddenSections;
	return (
		<Panel title={messages.prefs.sections.title}>
			<p className="m-0 px-4 py-3 text-[12.5px] leading-5 text-ink-3">
				{messages.prefs.sections.hint}
			</p>
			{SECTION_KEYS.map((key) => {
				const shown = value(key, !hidden.includes(key));
				return (
					<SettingRow key={key} label={messages.sections[key]}>
						<Switch
							checked={shown}
							label={messages.sections[key]}
							onChange={(next) =>
								save(key, next, () => api.setSectionHidden(key, !next))
							}
						/>
					</SettingRow>
				);
			})}
		</Panel>
	);
}

function AccountTab() {
	const { messages, locale, setLocale } = useI18n();
	const session = useSession();
	const [system, setSystem] = useState(followsSystemLocale);
	const [saveFailed, setSaveFailed] = useState(false);
	// One save at a time: the choices are locked until it settles, so a
	// failed save can only ever put back the choice before it.
	const [saving, setSaving] = useState(false);
	const choose = (choice: LanguageChoice) => {
		if (saving) return;
		if (choice !== "system" && choice === locale && !system) return;
		setSaveFailed(false);
		const previous = { locale, system };
		const next = choice === "system" ? browserLocale() : choice;
		setLocale(next);
		if (choice === "system") markSystemLocale();
		setSystem(choice === "system");
		setSaving(true);
		// The profile carries the language to every device and to the agents,
		// also when it follows the system here.
		session
			.saveLocale(next)
			.catch(() => {
				// Only while this choice is still what the screen shows: after a
				// newer choice (also from a remounted tab) a late failure is stale.
				const stillShown =
					document.documentElement.lang === next &&
					followsSystemLocale() === (choice === "system");
				if (!stillShown) return;
				setLocale(previous.locale);
				if (previous.system) markSystemLocale();
				setSystem(previous.system);
				setSaveFailed(true);
			})
			.finally(() => setSaving(false));
	};
	return (
		<div className="grid gap-6">
			<LanguageSetting
				value={system ? "system" : locale}
				onChange={choose}
				saveFailed={saveFailed}
				disabled={saving}
			/>
			<Panel title={messages.settings.account.title}>
				{session.name ? (
					<SettingRow label={messages.prefs.account.name} hint={session.name} />
				) : null}
				<SettingRow
					label={messages.prefs.account.email}
					hint={
						session.email
							? fmt(messages.auth.signedInAs, { email: session.email })
							: undefined
					}
				>
					<Button size="sm" onClick={session.signOut}>
						{messages.auth.signOut}
					</Button>
				</SettingRow>
			</Panel>
			<AccountData />
			<TestData />
			<ReportProblem />
		</div>
	);
}
