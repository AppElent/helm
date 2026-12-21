import { resolveLocale, SUPPORTED_LOCALES } from "@helm/core/i18n";
import { refUrl, webUrl } from "@helm/core/ref-url";
import type { App, McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import { useEffect, useMemo, useState } from "react";
import type { ViewName, ViewResult } from "../types";
import { Connections } from "./Connections";
import { Inbox } from "./Inbox";
import { ItemCard } from "./ItemCard";
import { viewText } from "./i18n";

/** A refused or failed tool call; `code` is Helm's error code, when it gave one. */
export class ToolCallError extends Error {
	constructor(
		readonly tool: string,
		readonly code?: string,
	) {
		super(`${tool} failed${code ? ` (${code})` : ""}`);
	}
}

/** Calls a Helm tool through the host and returns its structured result. */
export async function callTool<Result>(
	app: App,
	name: string,
	args: Record<string, unknown>,
): Promise<Result> {
	const response = await app.callServerTool({ name, arguments: args });
	const content = response.structuredContent as
		| { error?: { code?: string } }
		| undefined;
	if (response.isError) throw new ToolCallError(name, content?.error?.code);
	return content as Result;
}

/** Opens a web link through the host; anything else is dropped. */
export function openWeb(app: App, url: string) {
	if (webUrl(url)) void app.openLink({ url });
}

/**
 * Opens a ref's link through the host: a web link, or a T3 thread link on a
 * T3 thread ref (APP-1087). A host that refuses the scheme leaves it closed.
 */
export function openRef(
	app: App,
	ref: { kind: string; provider: string; url?: string },
) {
	const url = refUrl(ref, ref.url);
	if (url) app.openLink({ url }).catch(() => {});
}

export function Skeleton() {
	return (
		<div className="card skeleton" aria-hidden="true">
			<span />
			<span />
		</div>
	);
}

export function ViewRoot({ view }: { view: ViewName }) {
	const [result, setResult] = useState<ViewResult | null>(null);
	const [failed, setFailed] = useState(false);
	const [context, setContext] = useState<McpUiHostContext | undefined>();
	const { app, error } = useApp({
		appInfo: { name: "Helm", version: "1.0.0" },
		capabilities: {},
		onAppCreated: (created) => {
			created.ontoolresult = (params) => {
				const content = params.structuredContent as ViewResult | undefined;
				if (params.isError || content?.view !== view) setFailed(true);
				else {
					setFailed(false);
					setResult(content);
				}
			};
			created.ontoolcancelled = () => setFailed(true);
			created.addEventListener("hostcontextchanged", (changed) =>
				setContext((previous) => ({
					...(previous ?? created.getHostContext()),
					...changed,
				})),
			);
		},
	});
	useHostStyles(app, app?.getHostContext());
	const hostContext = context ?? app?.getHostContext();
	// Before the result names the user's language, the host's decides.
	const locale =
		result?.locale ??
		resolveLocale(SUPPORTED_LOCALES, "en", undefined, hostContext?.locale);
	const text = useMemo(() => viewText(locale), [locale]);

	useEffect(() => {
		document.documentElement.lang = locale;
	}, [locale]);

	const fullscreen = hostContext?.displayMode === "fullscreen";
	if (error || failed)
		return (
			<main className="view">
				<p className="card muted" role="alert">
					{text.v.failed}
				</p>
			</main>
		);
	if (!app || !result)
		return (
			<main className="view" aria-busy="true">
				<p className="visually-hidden">{text.v.loading}</p>
				<Skeleton />
			</main>
		);
	return (
		<main className={fullscreen ? "view fullscreen" : "view"}>
			{result.view === "item" && (
				// A new item is a new card: no hold or note carries over.
				<ItemCard key={result.item.id} app={app} result={result} />
			)}
			{result.view === "inbox" && <Inbox app={app} result={result} />}
			{result.view === "connections" && (
				<Connections app={app} result={result} />
			)}
		</main>
	);
}
