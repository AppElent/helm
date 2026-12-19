import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { parseBlocks, RichText } from "./rich-text";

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
			<RichText source={"Zo:\n```ts\nif (x) {\n  y();\n}\n```"} inlineSteps />,
			{ wrapper },
		);
		const pre = container.querySelector("pre");
		expect(pre?.className).toContain("font-mono");
		expect(pre?.className).toContain("whitespace-pre");
		expect(pre?.textContent).toBe("if (x) {\n  y();\n}");
	});

	it("turns the code in a step into its own copy row", () => {
		render(<RichText source={"1. Run: `pnpm verify`"} />, { wrapper });
		expect(screen.getByText("Run:")).toBeInTheDocument();
		expect(screen.getByText("pnpm verify")).toBeInTheDocument();
	});

	it("keeps a plan step's code in its sentence with inlineSteps", () => {
		const { container } = render(
			<RichText source={"1. Create `notes.md` in the folder"} inlineSteps />,
			{ wrapper },
		);
		expect(container.querySelector("li")?.textContent).toContain(
			"Create notes.md in the folder",
		);
		expect(container.querySelector("code")?.textContent).toBe("notes.md");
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
