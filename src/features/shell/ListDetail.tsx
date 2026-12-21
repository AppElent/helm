import type { ReactNode } from "react";
import { cx } from "../../components/ui";
import { useMessages } from "../../lib/i18n";

/**
 * The work area (designs/helm_final.md "Layout"): from 1280 px the list
 * (492 px) and the open item side by side; narrower, one of them at a time.
 */
export function ListDetail({
	list,
	detail,
	focus,
}: {
	list: ReactNode;
	detail?: ReactNode;
	focus: "list" | "detail";
}) {
	return (
		<div className="xl:grid xl:h-svh xl:grid-cols-[492px_minmax(0,1fr)]">
			<div
				className={cx(
					"min-w-0 xl:overflow-y-auto xl:border-r xl:border-line",
					focus === "detail" && "hidden xl:block",
				)}
			>
				{list}
			</div>
			<div
				className={cx(
					"min-w-0 xl:overflow-y-auto",
					focus === "list" && "hidden xl:block",
				)}
			>
				{detail ?? <PickOne />}
			</div>
		</div>
	);
}

function PickOne() {
	const { item } = useMessages();
	return (
		<div className="grid h-full min-h-60 place-items-center px-8 text-center text-sm text-ink-3">
			<p className="m-0 grid gap-1">
				<span>{item.pickOne}</span>
				<span className="text-[12.5px]">{item.keyHints}</span>
			</p>
		</div>
	);
}
