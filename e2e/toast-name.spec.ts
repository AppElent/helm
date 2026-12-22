import { expect, test } from "@playwright/test";

/**
 * A long item name in the answer toast wraps onto a second line instead of
 * being cut off after a few words (APP-2014). An item without an issue is
 * named by its title, cut to 40 characters (`clipTitle`), so that is the
 * longest name the toast has to show whole.
 */

test.use({ locale: "nl-NL" });
test.skip(
	({ hasTouch }) => !hasTouch,
	"A phone check: the phone project runs it once",
);

test("the answer toast shows a 40-character name whole on a phone", async ({
	page,
}) => {
	await page.goto("/sectie/actions");
	await page
		.getByRole("listitem")
		.filter({ hasText: "Fairway web: inloggen met testaccount" })
		.getByRole("button", { name: "Werkt" })
		.click();
	const label = page.getByTestId("toast").getByText("Werkt · APP-505");
	await expect(label).toBeVisible();
	// No open demo item has such a long title; give the toast one in place.
	const fits = await label.evaluate((span) => {
		span.textContent = "Doen · Export naar CSV mist de datum in elke…";
		const lineHeight = Number.parseFloat(getComputedStyle(span).lineHeight);
		return {
			wide: span.scrollWidth <= span.clientWidth,
			tall: span.scrollHeight <= span.clientHeight,
			lines: Math.round(span.clientHeight / lineHeight),
		};
	});
	expect(fits).toEqual({ wide: true, tall: true, lines: 2 });
});
