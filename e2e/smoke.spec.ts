import { expect, type Page, test } from "@playwright/test";

/**
 * Smoke test of the web app on the demo data (designs/helm_final.md): Nu,
 * answering with undo, the recent sign-in before a merge, a moved head,
 * Triaged, Beantwoord, Instellingen and onboarding. Runs at 1280 and 390.
 */

test.use({ locale: "nl-NL" });

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;

async function openNav(page: Page) {
	if (isPhone(page)) await page.getByRole("button", { name: "Menu" }).click();
	return page.getByRole("navigation", { name: "Hoofdnavigatie" });
}

test("the demo opens an item without Array.prototype.at", async ({ page }) => {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.addInitScript(() => {
		Reflect.deleteProperty(Array.prototype, "at");
	});
	await page.goto("/");
	const title = "Gather naar de App Store";
	await page.getByRole("link", { name: title }).click();
	const heading = page.getByRole("heading", { level: 1, name: title });
	await expect(heading).toBeVisible();
	await page.reload();
	await expect(heading).toBeVisible();
	expect(errors).toEqual([]);
});

test("Decisions and Actions have separate queues and History", async ({
	page,
}) => {
	await page.goto("/");
	await expect(
		page.getByRole("heading", { level: 1, name: "Beslissen" }),
	).toBeVisible();
	await expect(page.getByText(/wachten op jou · oudste 10d/)).toBeVisible();
	await expect(
		page.getByRole("region", { name: "Langer dan een week" }),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: /4 merges in Gather/ }),
	).toBeVisible();
	// S5: the failed delivery of APP-343.
	await expect(
		page.getByRole("alert").filter({ hasText: "APP-343" }),
	).toBeVisible();

	const nav = await openNav(page);
	for (const name of [/Beslissen/, /Doen/, /Geschiedenis/])
		await expect(nav.getByRole("link", { name })).toBeVisible();
	await nav.getByRole("link", { name: /Doen/ }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: "Doen" }),
	).toBeVisible();
	await expect(
		page.getByText("Fairway web: inloggen met testaccount"),
	).toBeVisible();
	await expect(
		page.getByRole("link", { name: "Gather naar de App Store" }),
	).toHaveCount(0);
});

test("one tap answers, and undo within 5 seconds puts the item back", async ({
	page,
}) => {
	await page.goto("/sectie/actions");
	const row = page
		.getByRole("listitem")
		.filter({ hasText: "Fairway web: inloggen met testaccount" });
	await row.getByRole("button", { name: "Werkt" }).click();
	const toast = page.getByTestId("toast");
	await expect(toast).toContainText("Werkt · APP-505");
	await expect(row).toHaveCount(0);
	await toast.getByRole("button", { name: "Ongedaan maken" }).click();
	await expect(toast).toHaveCount(0);
	await expect(
		page
			.getByRole("listitem")
			.filter({ hasText: "Fairway web: inloggen met testaccount" }),
	).toBeVisible();
});

test("+ notitie keeps the item open, and the note goes with the answer", async ({
	page,
}) => {
	await page.goto("/sectie/actions");
	const row = page
		.getByRole("listitem")
		.filter({ hasText: "Fairway web: inloggen met testaccount" });
	await row.getByRole("button", { name: "Werkt" }).click();
	await page
		.getByTestId("toast")
		.getByRole("button", { name: "+ notitie" })
		.click();
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: "Fairway web: inloggen met testaccount",
		}),
	).toBeVisible();
	const note = page.locator("#item-note");
	await expect(note).toBeFocused();
	await note.fill("Inloggen werkt op Safari");
	// The paused answer would still commit later: no note on its own now.
	await expect(
		page.getByRole("button", { name: "Alleen notitie sturen" }),
	).toHaveCount(0);
	await page
		.getByTestId("toast")
		.getByRole("button", { name: "Versturen" })
		.click();
	await (await openNav(page))
		.getByRole("link", { name: "Geschiedenis" })
		.click();
	await page
		.getByRole("link", { name: "Fairway web: inloggen met testaccount" })
		.click();
	await expect(page.getByText("Inloggen werkt op Safari")).toBeVisible();
});

test("notes sent without an answer stay in the history once it is answered (APP-1833)", async ({
	page,
}) => {
	const title = "App Store Connect en Apple-sleutels klaarzetten";
	await page.goto("/i/app-19");
	await expect(
		page.getByRole("heading", { level: 1, name: title }),
	).toBeVisible();
	const asked = "Moet de sleutel bij het Admin- of het Developer-account?";
	await expect(
		page.getByRole("region", { name: "Notities" }).getByText(asked),
	).toBeVisible();
	await page.getByRole("button", { name: "Gedaan" }).first().click();
	await (await openNav(page))
		.getByRole("link", { name: "Geschiedenis" })
		.click();
	// The answer is sent once its undo window ends.
	const done = page.getByRole("link", { name: title });
	await expect(done).toBeVisible({ timeout: 10_000 });
	await done.click();
	const history = page.getByRole("region", { name: "Notities" });
	await expect(history.getByText(asked)).toBeVisible();
	await expect(
		history.getByText("Agent: Admin; staat nu bij stap 2 in de details."),
	).toBeVisible();
});

test("a merge asks for a recent sign-in, then sends after the undo window", async ({
	page,
}) => {
	await page.goto("/i/app-356?from=merge");
	await expect(
		page.getByRole("heading", { level: 1, name: "Groep verlaten" }),
	).toBeVisible();
	await page
		.getByRole("region", { name: "Antwoord" })
		.getByRole("button", { name: /^Mergen/ })
		.click();
	const confirm = page.getByRole("alertdialog", {
		name: "Bevestig dat jij het bent.",
	});
	await expect(confirm).toBeVisible();
	await confirm.getByRole("button", { name: "Doorgaan" }).click();
	await expect(page.getByTestId("toast")).toContainText("Mergen · APP-356");
	// Answering moves on to the next item in the list.
	await expect(page).not.toHaveURL(/app-356/);
	await expect(page.getByTestId("toast")).toHaveCount(0, { timeout: 8000 });

	// The fake data lives in the page, so move within the app instead of reloading.
	await (await openNav(page))
		.getByRole("link", { name: "Geschiedenis" })
		.click();
	await expect(
		page.getByRole("link", { name: "Groep verlaten" }),
	).toBeVisible();
});

test("a moved head switches merge off and says why", async ({ page }) => {
	await page.goto("/i/app-343?from=merge");
	await expect(
		page.getByText("De PR is veranderd na deze vraag"),
	).toBeVisible();
	const answer = page.getByRole("region", { name: "Antwoord" });
	await expect(answer.getByRole("button", { name: /^Mergen/ })).toBeDisabled();
	await expect(answer.getByRole("button", { name: /^Niet nu/ })).toBeEnabled();
});

test("Triaged shows only the unsure issues, and fields write straight back", async ({
	page,
}) => {
	await page.goto("/sectie/triaged");
	await expect(page.getByRole("radio", { name: /Twijfel 4/ })).toBeChecked();
	const priority = page.getByRole("combobox", { name: "Prio APP-832" });
	await priority.selectOption("urgent");
	await expect(priority).toHaveValue("urgent");
	await page
		.locator("label")
		.filter({ hasText: /^Alles/ })
		.click();
	await expect(page.getByRole("radio", { name: /Alles/ })).toBeChecked();
	await expect(
		page.getByRole("listitem").filter({ hasText: "APP-832" }),
	).toBeVisible();
});

test("Beantwoord shows what Helm did, and will not resend a merge for a moved head", async ({
	page,
}) => {
	await page.goto("/beantwoord");
	await page
		.getByRole("link", { name: "Agenda toont maaltijden en taken" })
		.click();
	await expect(page.getByText(/Wat Helm ermee deed/)).toBeVisible();
	await page.getByRole("button", { name: "Opnieuw versturen" }).click();
	await expect(page.getByTestId("toast")).toContainText(
		"De PR is veranderd na deze vraag",
	);
});

test("Instellingen switches the language for the whole app", async ({
	page,
}) => {
	await page.goto("/instellingen?tab=account");
	await page.getByRole("radio", { name: "English" }).check();
	await expect(
		page.getByRole("heading", { level: 1, name: "Settings" }),
	).toBeVisible();
	// System follows the browser, which reads Dutch here.
	await page.getByRole("radio", { name: "System" }).check();
	await expect(page.getByRole("radio", { name: "Systeem" })).toBeChecked();
	await expect(
		page.getByRole("heading", { level: 1, name: "Instellingen" }),
	).toBeVisible();
});

test("Verbindingen groups by kind and adds a webhook with a secret shown once", async ({
	page,
}) => {
	await page.goto("/instellingen?tab=connections");
	for (const kind of ["Issues", "Code", "Fouten", "Callbacks"]) {
		await expect(
			page.getByRole("heading", { level: 2, name: kind, exact: true }),
		).toBeVisible();
	}
	await page.getByRole("button", { name: "+ Verbinding" }).click();
	await page.getByRole("button", { name: /Callbacks/ }).click();
	await page.getByLabel("Naam van de ontvanger").fill("Mijn agent");
	await page.getByLabel("Webhook-adres").fill("https://example.com/hook");
	await page.getByRole("button", { name: "Toevoegen" }).click();
	await expect(page.getByText(/^whsec_/)).toBeVisible();
	await page.getByRole("button", { name: "Ik heb het bewaard" }).click();
	await expect(page.getByText("Mijn agent")).toBeVisible();
});

test("a new account sees onboarding instead of an empty Nu", async ({
	page,
}) => {
	await page.goto("/?seed=empty");
	await expect(
		page.getByRole("heading", { level: 1, name: "Welkom bij Helm" }),
	).toBeVisible();
	await page.getByRole("button", { name: "Verbind" }).click();
	await page
		.getByRole("dialog")
		.getByRole("button", { name: "Verbind" })
		.first()
		.click();
	await expect(page.getByText(/Linear \(AppElent\) verbonden/)).toBeVisible();
});

test("the keyboard moves through Nu and opens an item", async ({ page }) => {
	test.skip(isPhone(page), "keyboard shortcuts are for desktop");
	await page.goto("/");
	await expect(
		page.getByRole("link", { name: "Gather naar de App Store" }),
	).toBeVisible();
	await page.keyboard.press("j");
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/\/i\/app-10/);
	await expect(
		page.getByRole("heading", { level: 1, name: "Gather naar de App Store" }),
	).toBeVisible();
	await page.keyboard.press("j");
	await expect(page).toHaveURL(/\/i\/app-14/);
	await page.keyboard.press("/");
	await expect(page.locator("#inbox-search")).toBeFocused();
});

test("a T3 thread ref links to the thread in T3 (APP-1087)", async ({
	page,
}) => {
	await page.goto("/i/app-505");
	const thread = page.locator('a[href^="t3-thread://"]');
	await expect(thread).toHaveAttribute("href", "t3-thread://v2/local/thread");
	await expect(thread).not.toHaveAttribute("target", /.*/);
	await expect(
		page.locator('a[href$="/issue/APP-505"]').last(),
	).toHaveAttribute("target", "_blank");
	await thread.scrollIntoViewIfNeeded();
	await page.screenshot({
		path: `e2e/screenshots/app-1087-${test.info().project.name}.png`,
	});
});

test("Samen afmaken in T3 links to a new thread with the prompt, on a manual item only (APP-1208)", async ({
	page,
	context,
}) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	await page.goto("/i/app-10");
	await expect(
		page.getByRole("heading", { level: 1, name: "Gather naar de App Store" }),
	).toBeVisible();
	await expect(page.getByTestId("open-in-t3")).toHaveCount(0);

	await page.goto("/i/app-19");
	const card = page.getByRole("group", { name: "Samen afmaken in T3" });
	await expect(card).toBeVisible();
	await card.scrollIntoViewIfNeeded();
	const shot = (name: string) =>
		page.screenshot({
			path: `e2e/screenshots/app-1208-${name}-${test.info().project.name}.png`,
		});
	await shot("light");
	const href = await card
		.getByRole("link", { name: /Open in T3/ })
		.getAttribute("href");
	expect(href).toMatch(/^t3code:\/\/new\?/);
	const link = new URL(href ?? "");
	expect(link.searchParams.get("repo")).toBe("AppElent/gather");
	const prompt = link.searchParams.get("prompt");
	expect(prompt).toContain("App Store Connect en Apple-sleutels klaarzetten");
	await card.getByRole("button", { name: "Kopieer prompt" }).click();
	await expect(card.getByRole("button", { name: "Gekopieerd" })).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
		prompt,
	);
	await page.emulateMedia({ colorScheme: "dark" });
	await card.scrollIntoViewIfNeeded();
	// The button's background fades to the dark colour.
	await page.evaluate(() =>
		Promise.all(document.getAnimations().map((a) => a.finished)),
	);
	await shot("dark");
});

test("Bespreek in T3 on a choice opens a thread about it and keeps the answers (APP-1942)", async ({
	page,
	context,
}) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	await page.goto("/i/app-219");
	const card = page.getByRole("group", { name: "Bespreek in T3" });
	await expect(card).toBeVisible();
	const answers = page.getByRole("region", { name: "Antwoord" });
	await expect(
		answers.getByRole("button", { name: /Vaste kolom/ }),
	).toBeVisible();
	await card.scrollIntoViewIfNeeded();
	await page.screenshot({
		path: `e2e/screenshots/app-1942-${test.info().project.name}.png`,
	});
	const href = await card
		.getByRole("link", { name: /Open in T3/ })
		.getAttribute("href");
	const prompt = new URL(href ?? "").searchParams.get("prompt");
	expect(prompt).toContain("1. Vaste kolom (recommended)");
	expect(prompt).toContain("Do not answer, resolve or change it");
	await card.getByRole("button", { name: "Kopieer prompt" }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
		prompt,
	);
});

test("T opens T3 from the keyboard (APP-1208)", async ({ page }) => {
	test.skip(isPhone(page), "keyboard shortcuts are for desktop");
	await page.goto("/i/app-19");
	const link = page.getByRole("link", { name: /Open in T3/ });
	await expect(link).toBeVisible();
	// The browser has no T3 here: note the click and keep the page.
	await link.evaluate((a) =>
		a.addEventListener("click", (event) => {
			event.preventDefault();
			a.setAttribute("data-clicked", "");
		}),
	);
	await page.keyboard.press("t");
	await expect(link).toHaveAttribute("data-clicked", "");
});

test("approving a setup proposal applies it and shows the new secret once (APP-1176)", async ({
	page,
}, info) => {
	await page.goto("/i/setup-1?from=now");
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: "Helm instellen voor de T3-fabriek",
		}),
	).toBeVisible();
	await page
		.getByRole("region", { name: "Antwoord" })
		.getByRole("button", { name: /^Goedkeuren/ })
		.click();
	await expect(page.getByTestId("toast")).toBeVisible();
	// After the undo window Helm applies it and shows the secret once.
	await expect(page.getByText(/^whsec_/)).toBeVisible({ timeout: 10_000 });
	await page.screenshot({
		path: `e2e/screenshots/${info.project.name}-setup-secret.png`,
	});
	await page.getByRole("button", { name: "Ik heb het bewaard" }).click();
	await expect(page.getByText(/^whsec_/)).toHaveCount(0);

	await (await openNav(page))
		.getByRole("link", { name: "Instellingen" })
		.click();
	await page.getByRole("link", { name: "Verbindingen", exact: true }).click();
	await expect(page.getByText("T3 factory")).toBeVisible();
	await page.screenshot({
		path: `e2e/screenshots/${info.project.name}-setup-applied-connections.png`,
		fullPage: true,
	});
});

test("Delegation keeps the selected agent and lets the owner disable the rule", async ({
	page,
}) => {
	await page.goto("/instellingen?tab=delegation");
	await page.getByRole("button", { name: "Regel maken" }).click();
	const panel = page.getByRole("dialog");
	await panel.getByRole("combobox", { name: "Agent" }).selectOption("ag-hoe");
	await panel.getByRole("checkbox", { name: "Feedback" }).check();
	await panel.getByRole("textbox", { name: "Naam" }).fill("Feedback voor Helm");
	await panel.getByRole("button", { name: "Bewaar" }).click();
	const enabled = page.getByRole("switch", { name: "Feedback voor Helm" });
	await expect(enabled).toBeChecked();
	await enabled.click();
	await expect(enabled).not.toBeChecked();
	await page.getByRole("button", { name: /Feedback voor Helm/ }).click();
	await expect(panel.getByRole("combobox", { name: "Agent" })).toHaveValue(
		"ag-hoe",
	);
});

test("Claude Code prompts: rows tell them apart, the terminal and Helm answers show (APP-1838)", async ({
	page,
}) => {
	await page.goto("/sectie/choice?seed=prompts");
	await expect(page.getByText(/^pnpm exec vitest run/)).toBeVisible();
	await expect(page.getByText("Inboxrijen voor prompts")).toBeVisible();

	await page.goto("/i/prompt-3?seed=prompts");
	await expect(
		page
			.getByRole("status")
			.filter({ hasText: "Al beantwoord in de terminal" }),
	).toBeVisible();
	await expect(page.getByRole("button", { name: /Sta toe/ })).toHaveCount(0);

	await page.goto("/i/prompt-2?seed=prompts");
	await page.getByRole("textbox").fill("Ga je gang.");
	await page.getByRole("button", { name: /Akkoord/ }).click();
	// After the 5 s undo, the plan shows its approval, matched on choiceIndex.
	await page.waitForTimeout(6_000);
	await page.goBack();
	await expect(page.getByText(/op .* om .*, in Helm\./)).toBeVisible();
});

test("an item's position counts the filtered list (APP-1943)", async ({
	page,
}) => {
	test.skip(isPhone(page), "the side-by-side list is for desktop");
	await page.goto("/");
	await page.locator("#inbox-filter-button").click();
	await page
		.getByRole("radiogroup", { name: "Blokkeert werk" })
		.getByText(/^Ja/)
		.click();
	await page.keyboard.press("Escape");
	const rows = page.locator("[data-row-link]");
	const count = await rows.count();
	await rows.first().click();
	// Counted over the filtered list, not every item in Beslissen.
	await expect(page.getByText(`1 van ${count}`, { exact: true })).toBeVisible();
});
