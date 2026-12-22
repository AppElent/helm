import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { Line, parseBlocks, RichText } from "./rich-text";

const wrapper = ({ children }: { children: ReactNode }) => (
	<LocaleProvider config={i18nConfig} initialLocale="nl">
		{children}
	</LocaleProvider>
);

describe("item text", () => {
	it("groups numbered steps and bullets, and keeps other lines as text", () => {
		expect(
			parseBlocks("Doe dit:\n1. Open `x`\n2) Klik\n\n- een\n- twee\nKlaar"),
		).toEqual([
			{ type: "text", text: "Doe dit:" },
			{ type: "steps", items: ["Open `x`", "Klik"] },
			{ type: "bullets", items: ["een", "twee"] },
			{ type: "text", text: "Klaar" },
		]);
	});

	it("shows a fenced code block in a monospace block that keeps its indentation", () => {
		const { container } = render(
			<RichText source={"Zo:\n```ts\nif (x) {\n  y();\n}\n```"} />,
			{ wrapper },
		);
		const pre = container.querySelector("pre");
		expect(pre?.className).toContain("font-mono");
		expect(pre?.className).toContain("whitespace-pre");
		expect(pre?.textContent).toBe("if (x) {\n  y();\n}");
	});

	it("keeps a hand-off step's values in its sentence, in order, as chips that copy", async () => {
		const writeText = vi.fn(() => Promise.resolve());
		Object.assign(navigator, { clipboard: { writeText } });
		const { container } = render(
			<RichText
				handOff
				source={
					"1. Klik **Create app**: naam `Arcade Club content`, redirect URI `http://127.0.0.1:8888/callback`, vink **Web API** aan."
				}
			/>,
			{ wrapper },
		);
		expect(container.querySelector("li")?.textContent).toBe(
			"1Klik Create app: naam Arcade Club content, redirect URI http://127.0.0.1:8888/callback, vink Web API aan.",
		);
		const chips = screen.getAllByRole("button", { name: /^Kopieer / });
		expect(chips.map((chip) => chip.textContent)).toEqual([
			"Arcade Club content",
			"http://127.0.0.1:8888/callback",
		]);
		fireEvent.click(chips[1] as HTMLElement);
		expect(writeText).toHaveBeenCalledWith("http://127.0.0.1:8888/callback");
		expect(
			await screen.findByRole("button", { name: "Gekopieerd" }),
		).toBeInTheDocument();
	});

	it("puts a long value in a copy row right after the words that name it", () => {
		const { container } = render(
			<RichText
				handOff
				source={
					"1. Run `pnpm infisical secrets set spotify-client-secret --env=dev` en plak het secret."
				}
			/>,
			{ wrapper },
		);
		const parts = [...(container.querySelector("li > div")?.children ?? [])];
		expect(parts.map((part) => part.textContent)).toEqual([
			"Run",
			"pnpm infisical secrets set spotify-client-secret --env=dev",
			"en plak het secret.",
		]);
		expect(
			screen.queryByRole("button", { name: /^Kopieer / }),
		).not.toBeInTheDocument();
	});

	it("keeps numbering a hand-off after a code block, which copies whole", () => {
		const { container } = render(
			<RichText source={"1. Open\n```\na\n  b\n```\n2. Plak"} handOff />,
			{ wrapper },
		);
		const numbers = [...container.querySelectorAll("li > span:first-child")];
		expect(numbers.map((n) => n.textContent)).toEqual(["1", "2"]);
		expect(screen.getByRole("button", { name: "Kopieer" })).toBeInTheDocument();
	});

	it("keeps a step's code in its sentence outside a hand-off", () => {
		const { container } = render(
			<RichText source={"1. Create `notes.md` in the folder"} />,
			{ wrapper },
		);
		expect(container.querySelector("li")?.textContent).toContain(
			"Create notes.md in the folder",
		);
		expect(container.querySelector("code")?.textContent).toBe("notes.md");
	});

	it("gives a hands item's other lines copy chips too, and drops the comma after a copy row", () => {
		const { container } = render(
			<RichText
				source={
					"1. Zet `A` op `https://example.com/a/very/long/path/that/is/long`, daarna herstart.\nKlaar als: `spotify-client-id` staat er."
				}
				handOff
			/>,
			{ wrapper },
		);
		const parts = [...(container.querySelector("li > div")?.children ?? [])];
		expect(parts.at(-1)?.textContent).toBe("daarna herstart.");
		expect(
			screen.getByRole("button", { name: "Kopieer spotify-client-id" }),
		).toBeInTheDocument();
	});

	it("gives a long value outside a hand-off a copy row, and keeps short code plain (APP-1995)", () => {
		const writeText = vi.fn(() => Promise.resolve());
		Object.assign(navigator, { clipboard: { writeText } });
		const command =
			"pnpm exec convex run migrations:backfill --prod-like --batch 50";
		render(
			<RichText
				source={`Draai \`${command}\` eerst.\n- Daarna \`pnpm verify\`.`}
			/>,
			{ wrapper },
		);
		expect(screen.getByText("pnpm verify").tagName).toBe("CODE");
		const buttons = screen.getAllByRole("button", { name: "Kopieer" });
		expect(buttons).toHaveLength(1);
		fireEvent.click(buttons[0] as HTMLElement);
		expect(writeText).toHaveBeenCalledWith(command);
	});

	it("copies a summary's long value whole (APP-1995)", () => {
		const writeText = vi.fn(() => Promise.resolve());
		Object.assign(navigator, { clipboard: { writeText } });
		const command = "gh workflow run convex-dev.yml --ref main --field force=1";
		render(
			<RichText
				source={`Advies: mergen. Daarna \`${command}\`.`}
				hideImages
				className="gap-2 text-ink-2"
			/>,
			{ wrapper },
		);
		fireEvent.click(screen.getByRole("button", { name: "Kopieer" }));
		expect(writeText).toHaveBeenCalledWith(command);
	});

	it("gives a datamodel's existing-data line a copy row (APP-1995)", () => {
		const writeText = vi.fn(() => Promise.resolve());
		Object.assign(navigator, { clipboard: { writeText } });
		const command =
			"pnpm exec convex run migrations:backfillDevices --batch 50";
		render(<Line text={`Draai eerst \`${command}\`.`} />, { wrapper });
		fireEvent.click(screen.getByRole("button", { name: "Kopieer" }));
		expect(writeText).toHaveBeenCalledWith(command);
	});

	it("copies a multi-line fenced block outside a hand-off as one string (APP-1995)", () => {
		const writeText = vi.fn(() => Promise.resolve());
		Object.assign(navigator, { clipboard: { writeText } });
		render(
			<RichText
				source={"Zo:\n```sh\npnpm install\npnpm verify\n  && pnpm build\n```"}
			/>,
			{ wrapper },
		);
		fireEvent.click(screen.getByRole("button", { name: "Kopieer" }));
		expect(writeText).toHaveBeenCalledWith(
			"pnpm install\npnpm verify\n  && pnpm build",
		);
	});

	it("gives a heading's long value a copy row and keeps the && between commands (APP-1995)", () => {
		const writeText = vi.fn(() => Promise.resolve());
		Object.assign(navigator, { clipboard: { writeText } });
		const a = "pnpm exec convex run migrations:backfill --batch 50";
		const b = "pnpm exec convex run migrations:checkUsage --verbose";
		render(<RichText source={`## Run \`${a}\`\n\`${a}\` && \`${b}\``} />, {
			wrapper,
		});
		expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(a);
		expect(screen.getByText("&&")).toBeInTheDocument();
		const buttons = screen.getAllByRole("button", { name: "Kopieer" });
		expect(buttons).toHaveLength(3);
		fireEvent.click(buttons[0] as HTMLElement);
		expect(writeText).toHaveBeenCalledWith(a);
	});

	it("never interprets HTML", () => {
		const { container } = render(
			<RichText source={"<img src=x onerror=alert(1)>"} />,
			{ wrapper },
		);
		expect(container.querySelector("img")).toBeNull();
		expect(
			screen.getByText("<img src=x onerror=alert(1)>"),
		).toBeInTheDocument();
	});

	it("renders bold text, safe links, headings and markdown images", () => {
		const { container } = render(
			<RichText
				source={
					"## Bewijs\n**Advies: mergen.** Zie [PR #63](https://github.com/AppElent/helm/pull/63).\n![Startscherm](https://example.com/screen.png)"
				}
			/>,
			{ wrapper },
		);
		expect(screen.getByText("Bewijs")).toBeInTheDocument();
		expect(screen.getByText("Advies: mergen.").tagName).toBe("STRONG");
		const link = screen.getByRole("link", { name: "PR #63" });
		expect(link).toHaveAttribute(
			"href",
			"https://github.com/AppElent/helm/pull/63",
		);
		const img = container.querySelector("img");
		expect(img).toHaveAttribute("src", "https://example.com/screen.png");
		expect(img).toHaveAttribute("alt", "Startscherm");
	});

	it("uses the localized preview fallback when an image has no alt text", () => {
		const { container } = render(
			<RichText source={"![](https://example.com/no-alt.png)"} />,
			{ wrapper },
		);
		const img = container.querySelector("img");
		expect(img).toHaveAttribute("alt", "Voorbeeld");
	});
});
