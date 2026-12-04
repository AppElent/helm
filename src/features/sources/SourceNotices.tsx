import { fmt } from "@helm/core/i18n";
import type { SourceSection } from "@helm/core/sources";
import { Link } from "@tanstack/react-router";
import { useState, useSyncExternalStore } from "react";
import {
	Banner,
	Button,
	buttonClass,
	Icon,
	SECTION_ICONS,
} from "../../components/ui";
import type { HelmSnapshot } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { ConnectionChooser } from "../settings/ConnectionChooser";
import { failingSource, hideKey } from "./form";
import { sourceErrorText } from "./shared";

/** Failures hidden with "Verberg", for this browser session only. */
let hidden: string[] = [];
const listeners = new Set<() => void>();
const hiddenStore = {
	subscribe(listener: () => void) {
		listeners.add(listener);
		return () => listeners.delete(listener);
	},
	get: () => hidden,
	hide(key: string) {
		hidden = [...hidden, key];
		for (const listener of listeners) listener();
	},
};

/**
 * W9i: a source's last fetch failed. The rows it already put in stay; this
 * banner says which source and why, at the top of Nu, Nieuw and Triaged.
 */
export function SourceFailureBanner({ snapshot }: { snapshot: HelmSnapshot }) {
	const { messages } = useI18n();
	const copy = messages.sources.banner;
	const hiddenKeys = useSyncExternalStore(
		hiddenStore.subscribe,
		hiddenStore.get,
		hiddenStore.get,
	);
	const source = failingSource(snapshot.sources, hiddenKeys);
	if (!source?.lastError) return null;
	const connection = snapshot.connections.find(
		(c) => c.id === source.connectionId,
	);
	const provider = messages.providers[connection?.provider ?? "linear"];
	return (
		<Banner
			title={copy.title}
			body={fmt(copy.body, {
				name: source.name,
				error: sourceErrorText(messages, source.lastError, provider),
			})}
			actions={
				<>
					<Link
						to="/instellingen/verbindingen/$connectionId/bronnen/$sourceId"
						params={{
							connectionId: source.connectionId,
							sourceId: source.id,
						}}
						className={buttonClass("secondary", "sm")}
					>
						{copy.view}
					</Link>
					<Button
						size="sm"
						variant="ghost"
						onClick={() => hiddenStore.hide(hideKey(source))}
					>
						{copy.hide}
					</Button>
				</>
			}
		/>
	);
}

/**
 * W9h: no enabled source fills this section. "Bron maken" opens the issues
 * connection; without one, "+ Verbinding" opens the connection chooser.
 */
export function SectionNoSource({
	section,
	snapshot,
}: {
	section: SourceSection;
	snapshot: HelmSnapshot;
}) {
	const { messages } = useI18n();
	const copy = messages.sources.sectionEmpty;
	const [choosing, setChoosing] = useState(false);
	const connection =
		snapshot.connections.find(
			(c) => c.kind === "issues" && c.provider === "linear",
		) ?? snapshot.connections.find((c) => c.kind === "issues");
	const provider = messages.providers[connection?.provider ?? "linear"];
	return (
		<section className="grid justify-items-center gap-1 rounded-[var(--radius-panel)] border border-line bg-surface px-6 py-10 text-center">
			<span className="mb-3 grid size-[52px] place-items-center rounded-[15px] bg-surface-2 text-accent-text">
				<Icon icon={SECTION_ICONS[section]} size={26} />
			</span>
			<h2 className="m-0 text-base font-semibold">
				{fmt(copy.title, { section: messages.sections[section] })}
			</h2>
			<p className="m-0 mb-4 max-w-[430px] text-[13px] leading-5 text-ink-2">
				{fmt(copy.body, { provider })}
			</p>
			{connection ? (
				<Link
					to="/instellingen/verbindingen/$connectionId"
					params={{ connectionId: connection.id }}
					className={buttonClass("primary", "md")}
				>
					{copy.create}
				</Link>
			) : (
				<>
					<Button variant="primary" onClick={() => setChoosing(true)}>
						{copy.connect}
					</Button>
					<ConnectionChooser
						open={choosing}
						onClose={() => setChoosing(false)}
						initialKind="issues"
					/>
				</>
			)}
		</section>
	);
}
