import { createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { StatusScreen } from "../components/StatusScreen";
import { AuthProviders } from "../integrations/providers";
import {
	i18nConfig,
	type Locale,
	LocaleProvider,
	readClientLocale,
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
		links: [{ rel: "stylesheet", href: appCss }],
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

function RootDocument({ children }: { children: ReactNode }) {
	const { locale } = Route.useLoaderData();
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
				<LocaleProvider config={i18nConfig} initialLocale={locale}>
					<AuthProviders>{children}</AuthProviders>
				</LocaleProvider>
				<Scripts />
			</body>
		</html>
	);
}
