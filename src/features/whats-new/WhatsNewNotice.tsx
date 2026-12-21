import {
	releaseToAnnounce,
	seenReleaseKey,
	type WhatsNewRelease,
} from "@helm/core/whats-new";
import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { buttonClass, Modal } from "../../components/ui";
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
	const gotIt = useRef<HTMLButtonElement>(null);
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

	// After showModal (the dialog's own effect runs first): start on "Begrepen",
	// not on the scrolling text.
	useEffect(() => {
		if (release) gotIt.current?.focus();
	}, [release]);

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
					{/* Focusable, so a keyboard can scroll long notes in every browser. */}
					<section
						// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard
						tabIndex={0}
						aria-labelledby="whats-new-title"
						className="-mx-6 max-h-[60dvh] overflow-y-auto border-y border-line focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
					>
						<ReleaseUpdates release={release} />
					</section>
					<div className="flex flex-wrap justify-end gap-2">
						<Link
							to="/instellingen"
							search={{ tab: "whats-new" }}
							onClick={close}
							className={buttonClass("ghost")}
						>
							{messages.whatsNew.allReleases}
						</Link>
						<button
							ref={gotIt}
							type="button"
							className={buttonClass("primary")}
							onClick={close}
						>
							{messages.whatsNew.gotIt}
						</button>
					</div>
				</>
			) : null}
		</Modal>
	);
}
