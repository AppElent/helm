import type { Item } from "@helm/core/view";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { HelmSnapshot } from "../../lib/helm";
import { demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { Links } from "./ItemDetail";

const THREAD = "t3-thread://v2/env/mcp:launch:abc";
const base = demoState(Date.UTC(2026, 11, 21, 12)).items[0];
if (!base) throw new Error("seed has no items");
const snapshot = { prStatus: {} } as unknown as HelmSnapshot;

const view = (refs: Item["refs"]) =>
	render(
		<LocaleProvider config={i18nConfig} initialLocale="en">
			<Links item={{ ...base, refs, links: [] }} snapshot={snapshot} />
		</LocaleProvider>,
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
