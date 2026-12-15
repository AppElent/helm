import { chromium, type FullConfig } from "@playwright/test";

/**
 * One path per route the tests open. The dev server compiles a route on its
 * first visit, so a new route in a test belongs here too.
 */
const ROUTES = [
	"/",
	"/i/app-505",
	"/sectie/actions",
	"/sectie/triaged",
	"/beantwoord",
	"/instellingen?tab=connections",
];

/**
 * Opens every route once before the workers start (APP-1394). Without this,
 * the first tests wait together for a cold dev server to compile, and on a
 * busy machine that takes longer than the 5 s `expect` timeout. It checks
 * nothing about the pages: a broken page is for the tests to report.
 */
export default async function warmUp(config: FullConfig) {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage({
			baseURL: config.projects[0]?.use.baseURL,
		});
		for (const route of ROUTES) {
			await page.goto(route, { waitUntil: "networkidle", timeout: 60_000 });
		}
	} finally {
		await browser.close();
	}
}
