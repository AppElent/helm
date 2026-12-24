import { expect, type Page, test } from "@playwright/test";

/**
 * The item's image viewer (APP-1836) in a real browser: a click opens it at
 * that image, ← and → step through the item's images and stop at the ends,
 * Esc closes it and focus returns to the clicked image, and an image that
 * fails offers the original. Screenshots go to e2e/screenshots/.
 */

test.use({ locale: "nl-NL" });

const SHOT = (label: string, fill: string, ink: string) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><rect width="1200" height="800" fill="${fill}"/><rect x="80" y="80" width="1040" height="120" rx="16" fill="${ink}" opacity=".12"/><rect x="80" y="240" width="1040" height="160" rx="16" fill="${ink}" opacity=".18"/><rect x="80" y="440" width="680" height="160" rx="16" fill="${ink}" opacity=".18"/><text x="600" y="720" font-family="system-ui" font-size="56" text-anchor="middle" fill="${ink}">${label}</text></svg>`;

const IMAGES: Record<string, string> = {
	"before-light.png": SHOT("Voor, licht", "#f6f5f2", "#1c1b19"),
	"after-light.png": SHOT("Na, licht", "#ffffff", "#2b59c3"),
	"after-dark.png": SHOT("Na, donker", "#16161a", "#9db4ff"),
};

async function serveImages(page: Page) {
	await page.route("https://example.com/helm/**", (route) => {
		const name = new URL(route.request().url()).pathname.split("/").pop();
		const svg = name ? IMAGES[name] : undefined;
		return svg
			? route.fulfill({ contentType: "image/svg+xml", body: svg })
			: route.fulfill({ status: 404, body: "" });
	});
}

const viewer = (page: Page) => page.locator("dialog[data-image-viewer]");
const shown = (page: Page) => viewer(page).locator("img").getAttribute("src");

test("steps through an item's screenshots with the keyboard", async ({
	page,
}, info) => {
	await serveImages(page);
	await page.goto("/i/merge-screens?seed=images&from=merge");
	const thumb = page.getByRole("button", { name: "Bekijk Na, licht" });
	await thumb.click();
	await expect(viewer(page)).toBeVisible();
	await expect(viewer(page)).toContainText("Afbeelding 2 van 4");
	expect(await shown(page)).toContain("after-light.png");
	await expect(page.getByRole("button", { name: "Sluiten" })).toBeFocused();
	await page.screenshot({
		path: `e2e/screenshots/${info.project.name}-image-viewer-open.png`,
	});

	await page.keyboard.press("ArrowRight");
	await expect(viewer(page)).toContainText("Afbeelding 3 van 4");
	await page.keyboard.press("ArrowLeft");
	await page.keyboard.press("ArrowLeft");
	await page.keyboard.press("ArrowLeft");
	await expect(viewer(page)).toContainText("Afbeelding 1 van 4");
	await expect(
		page.getByRole("button", { name: "Vorige afbeelding" }),
	).toBeDisabled();

	// The last image never loads: a fallback with the original.
	for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
	await expect(viewer(page)).toContainText("Afbeelding 4 van 4");
	await expect(viewer(page)).toContainText("Deze afbeelding laadt niet.");
	await page.screenshot({
		path: `e2e/screenshots/${info.project.name}-image-viewer-failed.png`,
	});

	await page.keyboard.press("Escape");
	await expect(viewer(page)).toBeHidden();
	await expect(thumb).toBeFocused();
	await expect(page).toHaveURL(/merge-screens/);
});

test("closes with the close button and with a click beside the image", async ({
	page,
}) => {
	await serveImages(page);
	await page.goto("/i/merge-screens?seed=images&from=merge");
	await page.getByRole("button", { name: "Bekijk Voor, licht" }).click();
	const previous = page.getByRole("button", { name: "Vorige afbeelding" });
	const next = page.getByRole("button", { name: "Volgende afbeelding" });
	await next.click();
	await expect(viewer(page)).toContainText("Afbeelding 2 van 4");
	// At an end the focused button turns off; focus stays in the viewer.
	await previous.focus();
	await page.keyboard.press("Enter");
	await expect(previous).toBeDisabled();
	await expect(next).toBeFocused();
	await page.getByRole("button", { name: "Sluiten" }).click();
	await expect(viewer(page)).toBeHidden();

	await page.getByRole("button", { name: "Bekijk Na, donker" }).click();
	await expect(viewer(page)).toBeVisible();
	await page.mouse.click(8, 400);
	await expect(viewer(page)).toBeHidden();
});
