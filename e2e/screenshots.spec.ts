import { expect, test } from "@playwright/test";

/**
 * Review screenshots (`pnpm screenshots`): the main screens in light and
 * dark, Dutch and English, at desktop and phone width, into
 * e2e/screenshots/ (ignored by git).
 */
const SCREENS = [
	{ name: "decisions", path: "/" },
	{ name: "actions", path: "/sectie/actions" },
	{ name: "item-merge-head-moved", path: "/i/app-343?from=merge" },
	{ name: "item-by-hand", path: "/i/app-19?from=now" },
	{ name: "item-hands-values", path: "/i/hands-spotify?seed=hands&from=now" },
	{ name: "item-setup", path: "/i/setup-1?from=now" },
	{ name: "item-plan", path: "/i/prompt-2?seed=prompts&from=choice" },
	{ name: "item-code", path: "/i/choice-backfill?seed=code&from=choice" },
	{ name: "triaged", path: "/sectie/triaged" },
	{ name: "beantwoord", path: "/beantwoord?a=ans-343" },
	{ name: "verbindingen", path: "/instellingen?tab=connections" },
	{ name: "routes", path: "/instellingen?tab=routes" },
	{ name: "delegation", path: "/instellingen?tab=delegation" },
	{ name: "onboarding", path: "/?seed=empty" },
	{ name: "account", path: "/instellingen?tab=account" },
	{ name: "privacy", path: "/privacy" },
];

for (const lang of ["nl", "en"] as const) {
	for (const scheme of ["light", "dark"] as const) {
		test.describe(`${lang} ${scheme}`, () => {
			test.use({
				colorScheme: scheme,
				locale: lang === "nl" ? "nl-NL" : "en-GB",
			});
			for (const screen of SCREENS) {
				test(screen.name, async ({ page, context }, info) => {
					await context.addCookies([
						{ name: "lang", value: lang, url: "http://127.0.0.1:3048" },
					]);
					await page.goto(screen.path, { waitUntil: "networkidle" });
					await expect(
						page.getByRole("heading", { level: 1 }).first(),
					).toBeVisible();
					// Wait for the data, not the server-rendered placeholder.
					await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
					await page.screenshot({
						path: `e2e/screenshots/${info.project.name}-${screen.name}-${lang}-${scheme}.png`,
					});
				});
			}
		});
	}
}
