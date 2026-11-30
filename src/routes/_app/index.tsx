import { createFileRoute } from "@tanstack/react-router";
import { NowEmpty } from "../../components/NowEmpty";
import { useMessages } from "../../lib/i18n";

export const Route = createFileRoute("/_app/")({ component: NowPage });

/** Nu: every open item for the signed-in user. Items arrive with APP-1048/1049. */
function NowPage() {
	const { now } = useMessages();
	return (
		<>
			<h1 className="m-0 mb-6 text-[22px] font-semibold">{now.title}</h1>
			<NowEmpty />
		</>
	);
}
