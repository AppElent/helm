import type { ImagePreview } from "@helm/core/rich-text";
import type { Item } from "@helm/core/view";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { ImageViewer, useImageViewer } from "./ImageViewer";
import { PromptBody } from "./PromptBody";
import { RichText } from "./rich-text";

const IMAGES: ImagePreview[] = [
	{ alt: "Voor", url: "https://github.com/user-attachments/assets/a" },
	{ alt: "Na", url: "https://github.com/user-attachments/assets/b" },
	{ alt: "", url: "https://example.com/dark.png" },
];

/** Thumbnails that open the viewer, as the item page has them. */
function Gallery({ images }: { images: ImagePreview[] }) {
	const viewer = useImageViewer(images);
	return (
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			{images.map((image) => (
				<button
					key={image.url}
					type="button"
					onClick={(event) => viewer.show(image.url, event.currentTarget)}
				>
					{`thumb ${image.url}`}
				</button>
			))}
			<ImageViewer
				images={images}
				index={viewer.index}
				onIndex={viewer.setIndex}
				onClose={viewer.close}
			/>
		</LocaleProvider>
	);
}

const dialog = () =>
	document.querySelector("dialog[data-image-viewer]") as HTMLDialogElement;
const shown = () => screen.queryByRole("img")?.getAttribute("src");
const key = (name: string) => fireEvent.keyDown(dialog(), { key: name });

beforeEach(() => {
	// jsdom has no modal dialogs.
	HTMLDialogElement.prototype.showModal = vi.fn(function (
		this: HTMLDialogElement,
	) {
		this.open = true;
	});
	HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
		this.open = false;
	});
	vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
		cb(0);
		return 0;
	});
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("image viewer (APP-1836)", () => {
	it("opens at the clicked image", () => {
		render(<Gallery images={IMAGES} />);
		expect(dialog().open).toBe(false);
		fireEvent.click(screen.getByText(`thumb ${IMAGES[1]?.url}`));
		expect(dialog().open).toBe(true);
		expect(shown()).toBe(IMAGES[1]?.url);
		expect(screen.getByText("Afbeelding 2 van 3")).toBeTruthy();
	});

	it("moves with the arrow keys and stops at both ends", () => {
		render(<Gallery images={IMAGES} />);
		fireEvent.click(screen.getByText(`thumb ${IMAGES[0]?.url}`));
		key("ArrowLeft");
		expect(shown()).toBe(IMAGES[0]?.url);
		key("ArrowRight");
		expect(shown()).toBe(IMAGES[1]?.url);
		key("ArrowRight");
		key("ArrowRight");
		expect(shown()).toBe(IMAGES[2]?.url);
		key("ArrowLeft");
		expect(shown()).toBe(IMAGES[1]?.url);
	});

	it("moves with the buttons, which are disabled at the ends", () => {
		render(<Gallery images={IMAGES} />);
		fireEvent.click(screen.getByText(`thumb ${IMAGES[0]?.url}`));
		const previous = screen.getByRole("button", { name: "Vorige afbeelding" });
		const next = screen.getByRole("button", { name: "Volgende afbeelding" });
		expect(previous).toHaveProperty("disabled", true);
		fireEvent.click(next);
		fireEvent.click(next);
		expect(shown()).toBe(IMAGES[2]?.url);
		expect(next).toHaveProperty("disabled", true);
		fireEvent.click(previous);
		expect(shown()).toBe(IMAGES[1]?.url);
	});

	it("closes on Escape and gives focus back to the clicked image", () => {
		render(<Gallery images={IMAGES} />);
		const thumb = screen.getByText(`thumb ${IMAGES[2]?.url}`);
		fireEvent.click(thumb);
		act(() => {
			dialog().dispatchEvent(new Event("cancel", { cancelable: true }));
		});
		expect(dialog().open).toBe(false);
		expect(document.activeElement).toBe(thumb);
	});

	it("closes with the close button", () => {
		render(<Gallery images={IMAGES} />);
		fireEvent.click(screen.getByText(`thumb ${IMAGES[0]?.url}`));
		fireEvent.click(screen.getByRole("button", { name: "Sluiten" }));
		expect(dialog().open).toBe(false);
	});

	it("shows one image without previous and next", () => {
		render(<Gallery images={IMAGES.slice(0, 1)} />);
		fireEvent.click(screen.getByText(`thumb ${IMAGES[0]?.url}`));
		expect(screen.queryByRole("button", { name: "Volgende afbeelding" })).toBe(
			null,
		);
		expect(screen.queryByText(/Afbeelding 1 van/)).toBe(null);
		key("ArrowRight");
		expect(shown()).toBe(IMAGES[0]?.url);
	});

	it("keeps an open-original link, and offers it when the image fails", () => {
		render(<Gallery images={IMAGES} />);
		fireEvent.click(screen.getByText(`thumb ${IMAGES[0]?.url}`));
		const original = screen.getByRole("link", { name: "Open origineel" });
		expect(original.getAttribute("href")).toBe(IMAGES[0]?.url);
		fireEvent.error(screen.getByRole("img"));
		expect(screen.getByText("Deze afbeelding laadt niet.")).toBeTruthy();
		expect(
			screen.getAllByRole("link", { name: /Open origineel/ }),
		).toHaveLength(2);
		key("ArrowRight");
		expect(shown()).toBe(IMAGES[1]?.url);
	});

	it("opens from an inline image in the item text", () => {
		const onImage = vi.fn();
		render(
			<LocaleProvider config={i18nConfig} initialLocale="nl">
				<RichText
					source={`Kijk:\n![Voor](${IMAGES[0]?.url})`}
					onImage={onImage}
				/>
			</LocaleProvider>,
		);
		const button = screen.getByRole("button", { name: "Bekijk Voor" });
		fireEvent.click(button);
		expect(onImage).toHaveBeenCalledWith(IMAGES[0]?.url, button);
	});

	it("starts on the close button", () => {
		render(<Gallery images={IMAGES} />);
		fireEvent.click(screen.getByText(`thumb ${IMAGES[1]?.url}`));
		expect(document.activeElement).toBe(
			screen.getByRole("button", { name: "Sluiten" }),
		);
	});

	it("keeps focus in the viewer when a side button turns off at an end", () => {
		render(<Gallery images={IMAGES} />);
		fireEvent.click(screen.getByText(`thumb ${IMAGES[1]?.url}`));
		const previous = screen.getByRole("button", { name: "Vorige afbeelding" });
		const next = screen.getByRole("button", { name: "Volgende afbeelding" });
		next.focus();
		fireEvent.click(next);
		expect(next).toHaveProperty("disabled", true);
		expect(document.activeElement).toBe(previous);
		previous.focus();
		fireEvent.click(previous);
		fireEvent.click(previous);
		expect(document.activeElement).toBe(next);
	});

	it("tries a failed image again when it opens again", () => {
		render(<Gallery images={IMAGES} />);
		const thumb = screen.getByText(`thumb ${IMAGES[0]?.url}`);
		fireEvent.click(thumb);
		fireEvent.error(screen.getByRole("img"));
		expect(screen.getByText("Deze afbeelding laadt niet.")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Sluiten" }));
		fireEvent.click(thumb);
		expect(screen.queryByText("Deze afbeelding laadt niet.")).toBe(null);
		expect(shown()).toBe(IMAGES[0]?.url);
	});

	it("closes on a click beside the image, not on the image", () => {
		render(<Gallery images={IMAGES} />);
		fireEvent.click(screen.getByText(`thumb ${IMAGES[0]?.url}`));
		fireEvent.click(screen.getByRole("img"));
		expect(dialog().open).toBe(true);
		const stage = screen.getByRole("img").parentElement as HTMLElement;
		fireEvent.click(stage);
		expect(dialog().open).toBe(false);
	});

	it("opens from an image in a plan", () => {
		const onImage = vi.fn();
		const plan = {
			kind: "plan",
			details: `Plan:\n![Na](${IMAGES[1]?.url})`,
		} as Item;
		render(
			<LocaleProvider config={i18nConfig} initialLocale="nl">
				<PromptBody item={plan} onImage={onImage} />
			</LocaleProvider>,
		);
		const button = screen.getByRole("button", { name: "Bekijk Na" });
		fireEvent.click(button);
		expect(onImage).toHaveBeenCalledWith(IMAGES[1]?.url, button);
	});

	it("stays closed when the images go away and come back", () => {
		const view = render(<Gallery images={IMAGES} />);
		fireEvent.click(screen.getByText(`thumb ${IMAGES[0]?.url}`));
		expect(dialog().open).toBe(true);
		view.rerender(<Gallery images={[]} />);
		expect(dialog().open).toBe(false);
		view.rerender(<Gallery images={IMAGES} />);
		expect(dialog().open).toBe(false);
	});
});
