import { expect, test } from "@playwright/test";

test.use({ locale: "nl-NL" });
for (const colorScheme of ["light", "dark"] as const) {
	test(`send a mixed test round in ${colorScheme}`, async ({ page }, info) => {
		await page.emulateMedia({ colorScheme });
		await page.goto("/i/app-505");
		const send = page.getByRole("button", { name: "Verstuur ronde" });
		await expect(send).toBeDisabled();
		await page.getByRole("button", { name: "Ok", exact: true }).first().click();
		await expect(send).toBeDisabled();
		await page
			.getByRole("button", { name: "Probleem", exact: true })
			.last()
			.click();
		const comment = page.getByPlaceholder("Opmerking (optioneel)").last();
		await comment.fill("a".repeat(4001));
		await expect(send).toBeDisabled();
		await page
			.getByPlaceholder("Opmerking (optioneel)")
			.last()
			.fill("Ik blijf ingelogd.");
		const path = `e2e/screenshots/checks-${info.project.name}-${colorScheme}`;
		await send.scrollIntoViewIfNeeded();
		await page.screenshot({ path: `${path}.png` });
		await send.click();
		await expect(page.getByTestId("toast")).toBeVisible();
		await expect(page.getByTestId("toast")).toBeHidden({ timeout: 10000 });
		if (info.project.name === "phone")
			await page.getByRole("button", { name: "Menu" }).click();
		await page.locator('a[href="/beantwoord"]').first().click();
		await page
			.getByText("Fairway web: inloggen met testaccount", { exact: true })
			.first()
			.click();
		await expect(page.getByText("Ik blijf ingelogd.")).toBeVisible();
		await page.screenshot({ path: `${path}-sent.png` });
	});
}
