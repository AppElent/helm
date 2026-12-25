import { expect, type Page, test } from "@playwright/test";
import { demoState } from "../src/lib/helm/seed";

/**
 * A long inline identifier wraps instead of widening the page (APP-2002):
 * at phone width no item page scrolls sideways, and the existing-data block
 * stays on screen.
 */

test.use({ locale: "nl-NL", viewport: { width: 375, height: 812 } });
test.skip(
	({ hasTouch }) => !hasTouch,
	"A phone check: the phone project runs it once",
);

const WIDTH = 375;
const LONG = "by_group_and_pinned_and_deletedAt_and_updatedAt";

async function sidewaysOverflow(page: Page) {
	return page.evaluate(
		() =>
			document.documentElement.scrollWidth -
			document.documentElement.clientWidth,
	);
}

async function rightEdge(page: Page, text: string) {
	const box = await page
		.getByText(text, { exact: false })
		.first()
		.boundingBox();
	expect(box).not.toBeNull();
	return (box?.x ?? 0) + (box?.width ?? 0);
}

test("a data model item with a long index name fits a 375 px phone", async ({
	page,
}) => {
	await page.goto("/i/app-761");
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: "Notities: index op vastgezette notities",
		}),
	).toBeVisible();
	await expect(page.getByText(LONG)).toBeVisible();
	expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
	expect(await rightEdge(page, LONG)).toBeLessThanOrEqual(WIDTH);
	expect(await rightEdge(page, "Bestaande data")).toBeLessThanOrEqual(WIDTH);
});

test("a title that is one long identifier wraps inside the screen", async ({
	page,
}) => {
	await page.goto("/i/app-761");
	const heading = page.getByRole("heading", { level: 1 });
	await expect(heading).toBeVisible();
	// No demo item has such a title; give this one a long one in place.
	await heading.evaluate((h1, text) => {
		h1.textContent = `Index ${text}_and_createdAt_and_ownerId`;
	}, LONG);
	expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
	const box = await heading.boundingBox();
	expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(WIDTH);
});

test("no demo item page scrolls sideways at 375 px", async ({ page }) => {
	// Opens every demo item in one test: on a 2-core CI runner that takes
	// longer than the default 30 s (APP-2180).
	test.slow();
	for (const item of demoState(Date.now()).items) {
		await page.goto(`/i/${item.id}`);
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
		expect(await sidewaysOverflow(page), item.id).toBeLessThanOrEqual(0);
	}
});
