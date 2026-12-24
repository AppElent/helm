import { expect, type Page, test } from "@playwright/test";

/**
 * Stats per rule and the weekly suggestion (APP-1624) on the demo data
 * (`?seed=rules`): the Test connection answered a design item on the user's
 * behalf, the user reverses it, and the rule then reads "1 van 1
 * teruggedraaid". The fake keeps its state only within one page load, so the
 * test moves through the app without reloading.
 */

test.use({ locale: "nl-NL" });

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;

async function openSettingsTab(page: Page) {
	if (isPhone(page)) await page.getByRole("button", { name: "Menu" }).click();
	await page
		.getByRole("navigation", { name: "Hoofdnavigatie" })
		.getByRole("link", { name: /Instellingen/ })
		.click();
	await page.locator(`a[href="/instellingen?tab=delegation"]`).click();
}

test("a reversed answer counts against its rule", async ({ page }) => {
	await page.goto("/i/rule-design?seed=rules");
	await expect(page.getByText(/Test koos/)).toBeVisible();
	await page.getByRole("button", { name: "Terugdraaien" }).click();
	const dialog = page.getByRole("dialog");
	await dialog
		.getByRole("listitem")
		.filter({ hasText: "Zonder icoon" })
		.getByRole("button", { name: "Kies" })
		.click();
	await expect(page.getByText("Teruggedraaid · Zonder icoon")).toBeVisible();
	// The undo window passes; the reversal is sent.
	await expect(page.getByText("Teruggedraaid · Zonder icoon")).toBeHidden({
		timeout: 10_000,
	});

	await openSettingsTab(page);
	const row = page.getByRole("row", { name: /Ontwerp door Test/ });
	await expect(row).toContainText("1 beantwoord · 1 terug");
	await row.getByRole("button", { name: "Ontwerp door Test" }).click();
	const panel = page.getByRole("dialog");
	await expect(
		panel.getByText("1 beantwoord · 1 teruggedraaid in 4 weken"),
	).toBeVisible();
	await expect(panel.getByText("jij: Zonder icoon")).toBeVisible();
});

test("the weekly suggestion widens a rule", async ({ page }) => {
	await page.goto("/i/rr-hoe?seed=rules");
	await expect(
		page.getByRole("heading", { level: 1, name: "Weekvoorstel: HoE keuzes" }),
	).toBeVisible();
	const change = page.getByRole("region", { name: "Voorstel: verruimen" });
	await expect(change).toContainText("1 gewijzigd");
	await expect(change).toContainText("tot risico middel");
	await expect(change).toContainText("tot risico hoog");
	await page.getByRole("button", { name: /Verruim: tot risico hoog/ }).click();
	// The undo window passes; the decision is sent and the rule widens.
	const undo = page.getByRole("button", { name: "Ongedaan" });
	await expect(undo).toBeVisible();
	await expect(undo).toBeHidden({ timeout: 10_000 });
	await openSettingsTab(page);
	await expect(page.getByRole("row", { name: /HoE keuzes/ })).toContainText(
		/tot hoog/i,
	);
});

test("a stale suggestion keeps Houden and Uitzetten", async ({ page }) => {
	await page.goto("/i/rr-copy?seed=rules");
	await expect(page.getByText(/Je hebt de regel gewijzigd/)).toBeVisible();
	const answer = page.getByRole("region", { name: "Antwoord" });
	await expect(
		answer.getByRole("button", { name: /Verruim: tot risico middel/ }),
	).toBeDisabled();
	await answer.getByRole("button", { name: /Uitzetten/ }).click();
	const undo = page.getByRole("button", { name: "Ongedaan" });
	await expect(undo).toBeVisible();
	await expect(undo).toBeHidden({ timeout: 10_000 });
	await openSettingsTab(page);
	await expect(
		page.getByRole("row", { name: /Teksten na 2 uur/ }),
	).toContainText("Uit sinds");
});
