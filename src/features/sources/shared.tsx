import { fmt } from "@helm/core/i18n";
import type { SourceCatalog, SourceError } from "@helm/core/sources";
import type { Provider } from "@helm/core/view";
import { ChevronRight } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { Icon } from "../../components/ui";
import { formatDateTime, formatTime } from "../../lib/format";
import { useHelmApi } from "../../lib/helm";
import type { Locale, Messages } from "../../lib/i18n";

/**
 * The workspace's teams, labels, states and people for one connection,
 * loaded once per page. `undefined` while loading or when the provider
 * does not answer; rule sentences then show "…" for names.
 */
export function useSourceCatalog(connectionId: string | undefined): {
	catalog: SourceCatalog | undefined;
	loading: boolean;
} {
	const api = useHelmApi();
	const [state, setState] = useState<{
		id?: string;
		catalog?: SourceCatalog;
		done: boolean;
	}>({ done: false });
	useEffect(() => {
		if (!connectionId) return;
		let live = true;
		api
			.sourceOptions(connectionId)
			.then((catalog) => {
				if (live) setState({ id: connectionId, catalog, done: true });
			})
			.catch(() => {
				if (live) setState({ id: connectionId, done: true });
			});
		return () => {
			live = false;
		};
	}, [api, connectionId]);
	const current = state.id === connectionId;
	return {
		catalog: current ? state.catalog : undefined,
		loading: !current || !state.done,
	};
}

/** A sync time: the clock today, else the date with it. */
export function syncTime(at: number, locale: Locale): string {
	const today = new Date().toDateString() === new Date(at).toDateString();
	return today ? formatTime(at, locale) : formatDateTime(at, locale);
}

/** A sync failure in plain words, starting with a capital: "Linear antwoordt niet". */
export function sourceErrorText(
	messages: Messages,
	error: SourceError,
	provider: string,
): string {
	return fmt(messages.sources.errors[error], { provider });
}

export function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

const PROVIDER_COLOURS: Partial<Record<Provider, string>> = {
	linear: "#5E6AD2",
	github: "#24292F",
	sentry: "#362D59",
};

/** The provider's square with its initial, as on W7's header. */
export function ProviderMark({
	provider,
	name,
}: {
	provider: Provider;
	name: string;
}) {
	return (
		<span
			aria-hidden="true"
			className="grid size-10 shrink-0 place-items-center rounded-[10px] text-[17px] font-semibold text-white"
			style={{ background: PROVIDER_COLOURS[provider] ?? "#8A94A3" }}
		>
			{name.charAt(0)}
		</span>
	);
}

/**
 * The page's own trail (web design "Nested pages carry their own trail"):
 * every step links except the last, the current page.
 */
export function Crumbs({
	label,
	steps,
}: {
	label: string;
	steps: { key: string; text: string; link?: ReactNode }[];
}) {
	return (
		<nav aria-label={label}>
			<ol className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0 text-[12.5px] text-ink-3">
				{steps.map((step, index) => (
					<Fragment key={step.key}>
						{index > 0 ? (
							<li aria-hidden="true" className="flex">
								<Icon icon={ChevronRight} size={12} />
							</li>
						) : null}
						<li className="min-w-0">
							{step.link ?? (
								<span aria-current="page" className="text-ink">
									{step.text}
								</span>
							)}
						</li>
					</Fragment>
				))}
			</ol>
		</nav>
	);
}

export const crumbLink = "text-ink-3 no-underline hover:text-ink";
