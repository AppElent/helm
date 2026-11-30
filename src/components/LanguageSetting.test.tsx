import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { i18nConfig, type Locale, LocaleProvider } from "../lib/i18n";
import { LanguageSetting } from "./LanguageSetting";
import { NowEmpty } from "./NowEmpty";

function renderIn(locale: Locale, ui: React.ReactNode) {
	return render(
		<LocaleProvider config={i18nConfig} initialLocale={locale}>
			{ui}
		</LocaleProvider>,
	);
}

describe("LanguageSetting", () => {
	it("labels both languages and marks the current one", () => {
		renderIn("nl", <LanguageSetting value="nl" onChange={() => {}} />);
		expect(
			screen.getByRole("group", { name: "Taal · Language" }),
		).toBeInTheDocument();
		expect(screen.getByRole("radio", { name: "Systeem" })).not.toBeChecked();
		expect(screen.getByRole("radio", { name: "Nederlands" })).toBeChecked();
		expect(screen.getByRole("radio", { name: "English" })).not.toBeChecked();
	});

	it("reports the chosen language", () => {
		const onChange = vi.fn();
		renderIn("nl", <LanguageSetting value="nl" onChange={onChange} />);
		fireEvent.click(screen.getByRole("radio", { name: "English" }));
		expect(onChange).toHaveBeenCalledWith("en");
	});

	it("says so when the choice could not be saved", () => {
		renderIn(
			"nl",
			<LanguageSetting value="nl" onChange={() => {}} saveFailed />,
		);
		expect(screen.getByRole("alert")).toHaveTextContent(
			"Je taal kon niet worden opgeslagen",
		);
	});

	it("offers following the system language", () => {
		const onChange = vi.fn();
		renderIn("nl", <LanguageSetting value="system" onChange={onChange} />);
		expect(screen.getByRole("radio", { name: "Systeem" })).toBeChecked();
		fireEvent.click(screen.getByRole("radio", { name: "Nederlands" }));
		expect(onChange).toHaveBeenCalledWith("nl");
	});

	it("reads in English for an English reader", () => {
		renderIn("en", <LanguageSetting value="en" onChange={() => {}} />);
		expect(screen.getByRole("group", { name: "Language" })).toBeInTheDocument();
	});
});

describe("NowEmpty", () => {
	it("says nothing is waiting, in the reader's language", () => {
		renderIn("nl", <NowEmpty />);
		expect(
			screen.getByRole("heading", { name: "Niets wacht op jou" }),
		).toBeInTheDocument();
	});

	it("reads in English for an English reader", () => {
		renderIn("en", <NowEmpty />);
		expect(
			screen.getByRole("heading", { name: "Nothing is waiting for you" }),
		).toBeInTheDocument();
	});
});
