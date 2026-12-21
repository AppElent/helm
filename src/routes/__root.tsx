import { FALLBACK_LOCALE } from "@helm/core/i18n";
import { createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { StatusScreen } from "../components/StatusScreen";
import { AuthProviders } from "../integrations/providers";
import { isE2E } from "../lib/env";
import {
	i18nConfig,
	type Locale,
	LocaleProvider,
	readClientLocale,
	useI18n,
	useMessages,
} from "../lib/i18n";
import { getSsrLocale } from "../lib/i18n/server";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{ name: "viewport", content: "width=device-width, initial-scale=1" },
			{ title: "Helm" },
		],
		links: [
			{ rel: "stylesheet", href: appCss },
			{ rel: "manifest", href: "/manifest.webmanifest" },
			// The .ico first as the fallback; browsers that read SVG favicons
			// pick the crisp one after it.
			{ rel: "icon", href: "/favicon.ico", sizes: "48x48" },
			{ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
			{ rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
		],
	}),
	// The first paint's language: the browser can read its own cookie, the
	// server resolves it from the request.
	loader: async () => {
		if (typeof document !== "undefined") return { locale: readClientLocale() };
		const { locale } = await getSsrLocale();
		return { locale: locale as Locale };
	},
	shellComponent: RootDocument,
	notFoundComponent: NotFound,
});

function NotFound() {
	const { common } = useMessages();
	return <StatusScreen title="404" body={common.error} />;
}

/**
 * The document in the first paint's language. When the loader failed there is
 * no loader data; Dutch then still renders the error. After the first paint
 * the provider owns the language, so `lang` and the text never disagree.
 */
function RootDocument({ children }: { children: ReactNode }) {
	const data = Route.useLoaderData() as { locale: Locale } | undefined;
	return (
		<LocaleProvider
			config={i18nConfig}
			initialLocale={data?.locale ?? FALLBACK_LOCALE}
		>
			<Html>{children}</Html>
		</LocaleProvider>
	);
}

function Html({ children }: { children: ReactNode }) {
	const { locale } = useI18n();
	return (
		<html lang={locale}>
			<head>
				<meta
					name="theme-color"
					media="(prefers-color-scheme: light)"
					content="#f5f6f8"
				/>
				<meta
					name="theme-color"
					media="(prefers-color-scheme: dark)"
					content="#0e1013"
				/>
				<HeadContent />
			</head>
			<body className="font-sans antialiased">
				{isE2E ? children : <AuthProviders>{children}</AuthProviders>}
				<Scripts />
			</body>
		</html>
	);
}
