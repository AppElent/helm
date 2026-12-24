import { expect, type Page, test } from "@playwright/test";

/**
 * Melden (APP-1834): reachable from the navigation on every signed-in page,
 * it asks Probleem or Verbetering first. The e2e build never reports to
 * Sentry, so the choice ends in the localized fallback.
 */

test.use({ locale: "nl-NL" });

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;

async function openMelden(page: Page) {
	if (isPhone(page)) await page.getByRole("button", { name: "Menu" }).click();
	await page
		.getByRole("navigation", { name: "Hoofdnavigatie" })
		.getByRole("button", { name: "Melden" })
		.click();
	return page.getByRole("dialog", { name: "Wat wil je melden?" });
}

for (const path of ["/", "/i/app-343?from=merge", "/instellingen"]) {
	test(`Melden asks the kind on ${path}`, async ({ page }, info) => {
		await page.goto(path, { waitUntil: "networkidle" });
		const dialog = await openMelden(page);
		await expect(
			dialog.getByRole("button", { name: /^Probleem/ }),
		).toBeVisible();
		await expect(
			dialog.getByRole("button", { name: /^Verbetering/ }),
		).toBeVisible();
		const name =
			path === "/" ? "inbox" : path.startsWith("/i/") ? "item" : "settings";
		await page.screenshot({
			path: `e2e/screenshots/${info.project.name}-melden-${name}.png`,
		});
		await page.emulateMedia({ colorScheme: "dark" });
		// Colors ease over 150 ms; shoot once they settle.
		await page.waitForTimeout(500);
		await page.screenshot({
			path: `e2e/screenshots/${info.project.name}-melden-${name}-dark.png`,
		});
		await page.emulateMedia({ colorScheme: "light" });

		await dialog.getByRole("button", { name: /^Verbetering/ }).click();
		await expect(dialog.getByRole("alert")).toHaveText(
			"Melden kan hier niet. Probeer het later opnieuw.",
		);
		await dialog.getByRole("button", { name: "Annuleren" }).click();
		await expect(dialog).toBeHidden();
	});
}

test("the Settings row still asks the kind", async ({ page }) => {
	await page.goto("/instellingen?tab=account", { waitUntil: "networkidle" });
	await page.getByRole("button", { name: "Probleem of idee melden" }).click();
	await expect(
		page.getByRole("dialog", { name: "Wat wil je melden?" }),
	).toBeVisible();
});
