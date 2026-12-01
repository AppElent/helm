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

	it("turns the code in a step into its own copy row", () => {
		render(<RichText source={"1. Run: `pnpm verify`"} />, { wrapper });
		expect(screen.getByText("Run:")).toBeInTheDocument();
		expect(screen.getByText("pnpm verify")).toBeInTheDocument();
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
});
