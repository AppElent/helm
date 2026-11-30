import { createFileRoute } from "@tanstack/react-router";
import { InboxList, isNewAccount } from "../../features/inbox/InboxList";
import { Onboarding } from "../../features/onboarding/Onboarding";
import { ListDetail } from "../../features/shell/ListDetail";
import { useHelm } from "../../lib/helm";

export const Route = createFileRoute("/_app/")({ component: NowPage });

/** Nu: everything waiting on the signed-in user, oldest first; onboarding until the first item. */
function NowPage() {
	const snapshot = useHelm();
	if (snapshot && isNewAccount(snapshot)) return <Onboarding />;
	return <ListDetail focus="list" list={<InboxList source="now" />} />;
}
