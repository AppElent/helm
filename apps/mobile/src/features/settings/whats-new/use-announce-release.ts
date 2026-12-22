/**
 * Shows the release this phone runs once after an update (APP-1958).
 *
 * Mounted on Nu: it presents only while Nu is on screen, so it never covers
 * an item, an answer or Instellingen. It marks the release seen before
 * presenting, so a sheet swiped away does not come back. Offline, or a feed
 * without this version, shows nothing.
 */
import { releaseToAnnounce, seenReleaseKey } from "@helm/core/whats-new";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect } from "react";
import {
	loadWhatsNew,
	phoneReader,
	readSeen,
	writeSeen,
} from "./use-whats-new";

/** One look per launch, however often Nu comes back into focus. */
let checked = false;

/** Test seam. */
export function resetAnnounceForTests() {
	checked = false;
}

export function useAnnounceRelease() {
	const focused = useIsFocused();
	const router = useRouter();

	useEffect(() => {
		if (!focused || checked) return;
		let live = true;
		void loadWhatsNew().then((feed) => {
			if (!live || checked || !feed) return;
			checked = true;
			const release = releaseToAnnounce(feed, phoneReader(), readSeen());
			// Not shown at all is better than shown on every launch.
			if (!release || !writeSeen(seenReleaseKey(release))) return;
			router.push("/nieuw-in-helm");
		});
		return () => {
			live = false;
		};
	}, [focused, router]);
}
