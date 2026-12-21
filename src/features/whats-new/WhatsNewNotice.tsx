import {
	releaseToAnnounce,
	seenReleaseKey,
	type WhatsNewRelease,
} from "@helm/core/whats-new";
import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button, buttonClass, Modal } from "../../components/ui";
import { useI18n } from "../../lib/i18n";
import { ReleaseUpdates, useReleaseName } from "./ReleaseView";
import { loadWhatsNew, readSeen, WEB_READER, writeSeen } from "./use-whats-new";

/**
 * The release the web runs, shown once after it changes (APP-1958). Marked
 * seen as it opens, so a reload does not bring it back. Offline, or with
 * storage blocked, it shows nothing; nothing waits for it.
 */
export function WhatsNewNotice() {
	const { messages } = useI18n();
	const name = useReleaseName();
	const [release, setRelease] = useState<WhatsNewRelease | null>(null);
	const onTab = useRouterState({
		select: (state) =>
			state.location.pathname === "/instellingen" &&
			(state.location.search as { tab?: string }).tab === "whats-new",
	});

	useEffect(() => {
		if (onTab) return;
		let live = true;
		void loadWhatsNew().then((feed) => {
			if (!live || !feed) return;
			const next = releaseToAnnounce(feed, WEB_READER, readSeen());
			// Not shown at all is better than shown on every load.
			if (next && writeSeen(seenReleaseKey(next))) setRelease(next);
		});
		return () => {
			live = false;
		};
	}, [onTab]);

	const close = () => setRelease(null);
	return (
		<Modal open={release !== null} onClose={close} labelledBy="whats-new-title">
			{release ? (
				<>
					<header className="grid gap-1">
						<p className="m-0 text-[12.5px] font-semibold text-ink-3">
							{name(release)}
						</p>
						<h2 id="whats-new-title" className="m-0 text-lg font-semibold">
							{messages.whatsNew.noticeTitle}
						</h2>
					</header>
					<div className="-mx-6 max-h-[60dvh] overflow-y-auto border-y border-line">
						<ReleaseUpdates release={release} />
					</div>
					<div className="flex flex-wrap justify-end gap-2">
						<Link
							to="/instellingen"
							search={{ tab: "whats-new" }}
							onClick={close}
							className={buttonClass("ghost")}
						>
							{messages.whatsNew.allReleases}
						</Link>
						<Button variant="primary" onClick={close} autoFocus>
							{messages.whatsNew.gotIt}
						</Button>
					</div>
				</>
			) : null}
		</Modal>
	);
}
