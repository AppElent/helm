import * as Sentry from "@sentry/react";
import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
	const router = createTanStackRouter({
		routeTree,
		scrollRestoration: true,
		defaultPreload: "intent",
		defaultPreloadStaleTime: 0,
	});
	if (!router.isServer) {
		// The route id, never the URL: paths carry item ids.
		const trackScreen = () => {
			const { matches } = router.state;
			Sentry.setTag("screen", matches[matches.length - 1]?.routeId || "/");
		};
		router.subscribe("onResolved", trackScreen);
		trackScreen();
		// Sentry's Web Vitals observers call Array.at when processing interactions.
		if (typeof Array.prototype.at === "function") {
			Sentry.addIntegration(
				Sentry.tanstackRouterBrowserTracingIntegration(router),
			);
		}
	}
	return router;
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
}
