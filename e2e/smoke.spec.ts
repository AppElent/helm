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

test("Samen afmaken in T3 prepares a thread on a manual item only (APP-1099)", async ({
	page,
	context,
}) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	await page.goto("/i/app-10");
	await expect(
		page.getByRole("heading", { level: 1, name: "Gather naar de App Store" }),
	).toBeVisible();
	await expect(page.getByTestId("prepare-in-t3")).toHaveCount(0);

	await page.goto("/i/app-19");
	const card = page.getByRole("group", { name: "Samen afmaken in T3" });
	await expect(card).toBeVisible();
	await card.scrollIntoViewIfNeeded();
	const shot = (name: string) =>
		page.screenshot({
			path: `e2e/screenshots/app-1099-${name}-${test.info().project.name}.png`,
		});
	await shot("idle");
	await card.getByRole("button", { name: /Voorbereiden in T3/ }).click();
	await expect(
		card.getByRole("button", { name: "Voorbereiden…" }),
	).toBeDisabled();
	await shot("preparing");
	const ready = page.getByRole("group", { name: "Thread klaar" });
	await expect(ready).toBeVisible({ timeout: 10_000 });
	await expect(ready.getByText("klaar", { exact: true })).toBeVisible();
	await shot("ready");
	await ready.getByRole("button", { name: "Kopieer prompt" }).click();
	await expect(ready.getByRole("button", { name: "Gekopieerd" })).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
		"Help Eric met APP-19",
	);
	// The thread also shows in Links, as a T3 link.
	await expect(
		page.locator('a[href="t3-thread://v2/local/thr-app-19"]'),
	).toHaveCount(1);
	await page.emulateMedia({ colorScheme: "dark" });
	await ready.scrollIntoViewIfNeeded();
	await shot("ready-dark");
	// Tinted until first opened in this browser (APP-1210).
	const threadLink = page.locator('a[href="t3-thread://v2/local/thr-app-19"]');
	await expect(threadLink).toHaveAttribute("data-unopened", "");
	await threadLink.scrollIntoViewIfNeeded();
	await page.screenshot({
		path: `e2e/screenshots/app-1210-links-tinted-dark-${test.info().project.name}.png`,
	});
	await page.emulateMedia({ colorScheme: "light" });
	await page.screenshot({
		path: `e2e/screenshots/app-1210-links-tinted-light-${test.info().project.name}.png`,
	});
	// The browser has no T3 here: keep the page, let the app see the click.
	await threadLink.evaluate((link) =>
		link.addEventListener("click", (event) => event.preventDefault()),
	);
	await threadLink.click();
	await expect(threadLink).not.toHaveAttribute("data-unopened");
	await page.screenshot({
		path: `e2e/screenshots/app-1210-links-opened-light-${test.info().project.name}.png`,
	});
	expect(
		await page.evaluate(() => localStorage.getItem("helm.openedThreads")),
	).toBe('["thr-app-19"]');
});

test("Samen afmaken in T3 without a T3 connection links to Verbindingen (APP-1099)", async ({
	page,
}) => {
	await page.goto("/i/app-19?t3=none");
	const card = page.getByRole("group", { name: "Samen afmaken in T3" });
	await expect(card.getByText("Nog geen T3-verbinding.")).toBeVisible();
	await expect(card.getByRole("button")).toHaveCount(0);
	await card.scrollIntoViewIfNeeded();
	await page.screenshot({
		path: `e2e/screenshots/app-1099-none-${test.info().project.name}.png`,
	});
	await card.getByRole("link", { name: "Koppel T3 bij Verbindingen" }).click();
	await expect(page).toHaveURL(/instellingen/);
});

test("the T3-start switch in Verbindingen takes the card past state 7 (APP-1209)", async ({
	page,
}) => {
	const shot = (name: string) =>
		page.screenshot({
			path: `e2e/screenshots/app-1209-${name}-${test.info().project.name}.png`,
		});
	await page.goto("/i/app-19?t3=none");
	const card = page.getByRole("group", { name: "Samen afmaken in T3" });
	await expect(card.getByText("Nog geen T3-verbinding.")).toBeVisible();
	await card.getByRole("link", { name: "Koppel T3 bij Verbindingen" }).click();
	await expect(page).toHaveURL(/tab=connections.*#callbacks/);
	const callbacks = page.locator("#callbacks");
	await expect(
		callbacks.getByText(/^Zet T3-start aan bij de webhook/),
	).toBeVisible();
	await shot("none");

	const openBot = callbacks.getByRole("switch", {
		name: "T3-start voor Webhook · OpenBot",
	});
	await expect(openBot).toHaveAttribute("aria-checked", "false");
	await openBot.click();
	await expect(openBot).toHaveAttribute("aria-checked", "true");
	await expect(
		callbacks.getByText("Voorbereiden in T3 stuurt hierheen"),
	).toBeVisible();
	await expect(callbacks.getByText(/^Zet T3-start aan/)).toHaveCount(0);
	await shot("on");

	await openBot.click();
	await expect(page.getByTestId("toast")).toContainText("Geen T3-start meer");
	await shot("off-toast");
	await page
		.getByTestId("toast")
		.getByRole("button", { name: "Ongedaan maken" })
		.click();
	await expect(openBot).toHaveAttribute("aria-checked", "true");

	await page.goBack();
	await expect(card).toBeVisible();
	await expect(card.getByText("Nog geen T3-verbinding.")).toHaveCount(0);
	await expect(
		card.getByRole("button", { name: "Voorbereiden in T3" }),
	).toBeVisible();
	await card.scrollIntoViewIfNeeded();
	await shot("card");
});

test("T prepares in T3 from the keyboard (APP-1099)", async ({ page }) => {
	test.skip(isPhone(page), "keyboard shortcuts are for desktop");
	await page.goto("/i/app-19");
	const card = page.getByRole("group", { name: "Samen afmaken in T3" });
	await expect(card).toBeVisible();
	await page.keyboard.press("t");
	await expect(
		card.getByRole("button", { name: "Voorbereiden…" }),
	).toBeDisabled();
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
