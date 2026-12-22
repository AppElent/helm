import type { Item } from "@helm/core/view";
import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { expect, it } from "vitest";
import { HelmDataProvider, type HelmSnapshot } from "../../lib/helm";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { IssueRefs } from "./IssueRefs";
import { Links } from "./ItemDetail";

const THREAD = "t3-thread://v2/env/mcp:launch:abc";
const base = demoState(Date.UTC(2026, 11, 21, 12)).items[0];
if (!base) throw new Error("seed has no items");
const snapshot = { prStatus: {}, connections: [] } as unknown as HelmSnapshot;
const linear = { kind: "issues", provider: "Linear", status: "active" };

const view = (refs: Item["refs"], snap = snapshot) =>
	render(
		<HelmDataProvider
			api={createFakeHelm(demoState(Date.UTC(2026, 11, 21, 12)))}
		>
			<LocaleProvider config={i18nConfig} initialLocale="en">
				<IssueRefs item={{ ...base, refs, links: [] }} snapshot={snap} />
				<Links item={{ ...base, refs, links: [] }} snapshot={snap} />
			</LocaleProvider>
		</HelmDataProvider>,
	);

const thread = { kind: "thread", provider: "t3", externalId: "mcp:launch:abc" };

it("links a T3 thread ref with its URL to T3, in this tab (APP-1940)", () => {
	view([{ ...thread, url: THREAD } as Item["refs"][number]]);
	const link = screen.getByRole("link");
	expect(link.getAttribute("href")).toBe(THREAD);
	expect(link.getAttribute("target")).toBeNull();
});

it("shows a T3 thread ref without a URL as text, not as a link", () => {
	const { container } = view([thread as Item["refs"][number]]);
	expect(screen.queryByRole("link")).toBeNull();
	expect(container.querySelector("li")?.textContent).toContain("Thread");
	expect(container.querySelector("svg")).toBeNull();
});

const ISSUE = "https://linear.app/appelent/issue/APP-1944";
const issueRef = {
	kind: "issue",
	provider: "linear",
	externalId: "APP-1944",
	url: ISSUE,
} as Item["refs"][number];

it("opens a preview of a Linear issue Helm can read (APP-1944)", async () => {
	view([issueRef], {
		...snapshot,
		connections: [linear],
	} as unknown as HelmSnapshot);
	fireEvent.click(screen.getByRole("link", { name: /APP-1944/ }));
	const dialog = await screen.findByRole("dialog");
	expect(
		await within(dialog).findByText(
			"Link preview: first in Helm, then the app",
		),
	).toBeTruthy();
	const open = screen.getByRole("link", { name: /Open in Linear/ });
	expect(open.getAttribute("href")).toBe(ISSUE);
	expect(open.getAttribute("target")).toBe("_blank");
	fireEvent.keyDown(document, { key: "Escape" });
	expect(dialog.isConnected).toBe(false);
});

it("lets a ⌘-click open the issue in a new tab without a preview", () => {
	view([issueRef], {
		...snapshot,
		connections: [linear],
	} as unknown as HelmSnapshot);
	fireEvent.click(screen.getByRole("link", { name: /APP-1944/ }), {
		metaKey: true,
	});
	expect(screen.queryByRole("dialog")).toBeNull();
});

it("opens the issue directly without a Linear connection", () => {
	view([issueRef]);
	const link = screen.getByRole("link", { name: /APP-1944/ });
	fireEvent.click(link);
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(link.getAttribute("target")).toBe("_blank");
});

const withLinear = {
	...snapshot,
	connections: [linear],
} as unknown as HelmSnapshot;

it("offers only the open link when Helm cannot read the issue", async () => {
	const elsewhere = "https://linear.app/elsewhere/issue/ENG-7/a-slug";
	view([{ ...issueRef, externalId: "ENG-7", url: elsewhere }], withLinear);
	fireEvent.click(screen.getByRole("link", { name: /ENG-7/ }));
	const open = await screen.findByRole("link", { name: /Open in Linear/ });
	expect(open.getAttribute("href")).toBe(elsewhere);
	expect(screen.queryByText("Status")).toBeNull();
});

it("keeps the item's own link and gives focus back to the row on Esc", async () => {
	const slugged = `${ISSUE}/link-preview`;
	view([{ ...issueRef, url: slugged }], withLinear);
	const row = screen.getByRole("link", { name: /APP-1944/ });
	row.focus();
	fireEvent.click(row);
	await within(await screen.findByRole("dialog")).findByText(
		"Link preview: first in Helm, then the app",
	);
	expect(
		screen.getByRole("link", { name: /Open in Linear/ }).getAttribute("href"),
	).toBe(slugged);
	expect(screen.getByRole("dialog").hasAttribute("data-shortcuts-off")).toBe(
		true,
	);
	const esc = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
	document.dispatchEvent(esc);
	expect(esc.defaultPrevented).toBe(true);
	await waitFor(() => expect(document.activeElement).toBe(row));
});

it("closes on a second click of the same row instead of reopening", async () => {
	view([issueRef], withLinear);
	const row = screen.getByRole("link", { name: /APP-1944/ });
	fireEvent.click(row);
	await screen.findByRole("dialog");
	fireEvent.mouseDown(row);
	fireEvent.click(row);
	expect(screen.queryByRole("dialog")).toBeNull();
});

it("lists issues in their own block with title and status, not in Links (APP-1993)", async () => {
	const pr = {
		kind: "pr",
		provider: "github",
		externalId: "94",
		url: "https://github.com/AppElent/helm/pull/94",
	} as Item["refs"][number];
	view([issueRef, pr], withLinear);
	const issues = screen.getByRole("region", { name: "Issues" });
	expect(within(issues).getByText("APP-1944")).toBeTruthy();
	expect(
		await within(issues).findByText(
			"Link preview: first in Helm, then the app",
		),
	).toBeTruthy();
	const links = screen.getByText("Links").closest("section");
	if (!links) throw new Error("no Links section");
	expect(within(links).queryByText(/APP-1944/)).toBeNull();
	expect(within(links).getByText(/#94/)).toBeTruthy();
});

it("keeps the key and link of an issue Helm cannot read", async () => {
	const elsewhere = "https://linear.app/elsewhere/issue/ENG-7/a-slug";
	view([{ ...issueRef, externalId: "ENG-7", url: elsewhere }], withLinear);
	const row = screen.getByRole("link", { name: /ENG-7/ });
	expect(row.getAttribute("href")).toBe(elsewhere);
	expect(await screen.findByText(/Title and status unavailable/)).toBeTruthy();
});

it("shows no Links section when issues are the only refs", () => {
	view([issueRef]);
	expect(screen.queryByText("Links")).toBeNull();
	expect(screen.getByRole("region", { name: "Issues" })).toBeTruthy();
});
