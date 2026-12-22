import {
	listedReleases,
	runningRelease,
	WHATS_NEW_PAGE,
	type WhatsNewFeed,
} from "@helm/core/whats-new";
import { ExternalLink } from "lucide-react";
import { Icon, Panel } from "../../components/ui";
import { useI18n } from "../../lib/i18n";
import { ReleaseUpdates, useReleaseName } from "./ReleaseView";
import { useWhatsNew, WEB_READER } from "./use-whats-new";

/** Instellingen → Wat is er nieuw: Helm's releases from appelent.nl (APP-1958). */
export function WhatsNewTab() {
	const { messages, locale } = useI18n();
	const state = useWhatsNew();
	if (state.status === "loading")
		return (
			<p className="m-0 text-[13.5px] text-ink-3" aria-busy="true">
				{messages.whatsNew.loading}
			</p>
		);
	if (state.status === "failed")
		return (
			<div className="grid gap-3">
				<p className="m-0 text-[13.5px] text-ink-2">
					{messages.whatsNew.unavailable}
				</p>
				<PageLink href={WHATS_NEW_PAGE[locale]} />
			</div>
		);
	return <Releases feed={state.feed} />;
}

function Releases({ feed }: { feed: WhatsNewFeed }) {
	const { messages, locale } = useI18n();
	const name = useReleaseName();
	const running = runningRelease(feed, WEB_READER);
	const releases = listedReleases(feed, WEB_READER);
	return (
		<div className="grid gap-5">
			{releases.length === 0 ? (
				<p className="m-0 text-[13.5px] text-ink-3">
					{messages.whatsNew.empty}
				</p>
			) : null}
			{releases.map((release) => (
				<Panel
					key={release.id}
					title={name(release)}
					aside={release === running ? messages.whatsNew.currentWeb : undefined}
				>
					<ReleaseUpdates release={release} />
				</Panel>
			))}
			<PageLink href={feed.page[locale]} />
		</div>
	);
}

function PageLink({ href }: { href: string }) {
	const { messages } = useI18n();
	return (
		<a
			href={href}
			target="_blank"
			rel="noreferrer"
			className="inline-flex items-center gap-1.5 justify-self-start text-[13.5px] font-medium text-accent-text"
		>
			{messages.whatsNew.everything}
			<Icon icon={ExternalLink} size={14} />
		</a>
	);
}
