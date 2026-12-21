import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The icon, favicon and splash files that the web head, the manifest and the
// iOS app config point at (designs/icon/icon_final.md).
const root = join(__dirname, "..");
const mobile = join(root, "apps/mobile");

/** Width, height and whether the PNG has an alpha channel, from its header. */
function pngInfo(path: string) {
	const bytes = readFileSync(path);
	expect(bytes.subarray(1, 4).toString("ascii")).toBe("PNG");
	const colorType = bytes[25];
	return {
		width: bytes.readUInt32BE(16),
		height: bytes.readUInt32BE(20),
		alpha: colorType === 4 || colorType === 6,
	};
}

describe("web icons", () => {
	it.each([
		["apple-touch-icon.png", 180],
		["pwa-192x192.png", 192],
		["pwa-512x512.png", 512],
		["maskable-icon-512x512.png", 512],
	])("%s is %ipx square", (file, size) => {
		const { width, height } = pngInfo(join(root, "public", file));
		expect([width, height]).toEqual([size, size]);
	});

	it("favicon.ico holds 16, 32 and 48 px", () => {
		const ico = readFileSync(join(root, "public/favicon.ico"));
		expect(ico.readUInt16LE(2)).toBe(1);
		const count = ico.readUInt16LE(4);
		const sizes = Array.from({ length: count }, (_, i) => ico[6 + i * 16]);
		expect(sizes).toEqual([16, 32, 48]);
	});

	it("favicon.svg is the small drawing", () => {
		expect(readFileSync(join(root, "public/favicon.svg"), "utf8")).toBe(
			readFileSync(join(root, "designs/icon/favicon.svg"), "utf8"),
		);
	});

	it("the manifest names Helm and points at files that exist", () => {
		const manifest = JSON.parse(
			readFileSync(join(root, "public/manifest.webmanifest"), "utf8"),
		);
		expect(manifest).toMatchObject({
			name: "Helm",
			short_name: "Helm",
			start_url: "/",
			theme_color: "#0E1013",
			background_color: "#0E1013",
		});
		for (const icon of manifest.icons) {
			expect(existsSync(join(root, "public", icon.src))).toBe(true);
		}
		expect(manifest.icons.some((i: { purpose?: string }) => i.purpose)).toBe(
			true,
		);
	});
});

describe("iOS icon and splash", () => {
	const expo = JSON.parse(readFileSync(join(mobile, "app.json"), "utf8")).expo;

	it("the app icon is 1024px with no alpha channel", () => {
		expect(pngInfo(join(mobile, expo.icon))).toEqual({
			width: 1024,
			height: 1024,
			alpha: false,
		});
	});

	it("every iOS icon variant exists at 1024px", () => {
		for (const path of Object.values<string>(expo.ios.icon)) {
			const { width, height } = pngInfo(join(mobile, path));
			expect([width, height]).toEqual([1024, 1024]);
		}
	});

	// The Preview and Dev installs (apps/mobile/app.config.ts) carry a band,
	// drawn by apps/mobile/scripts/badge-icons.mjs from these sources.
	it.each(["preview", "dev"])(
		"the %s icons exist at 1024px, with alpha only on the dark one",
		(badge) => {
			for (const [name, alpha] of [
				["icon", false],
				["icon-dark", true],
				["icon-tinted", false],
			] as const) {
				expect(
					pngInfo(join(mobile, `assets/images/${name}-${badge}.png`)),
				).toEqual({ width: 1024, height: 1024, alpha });
			}
		},
	);

	it.each([
		["preview", "PREVIEW", "#7FBAFF"],
		["dev", "DEV", "#FF9C4C"],
	])(
		"the %s band sources sit beside the icon sources",
		(badge, label, fill) => {
			for (const source of ["icon-app", "icon-app-dark", "icon-app-tinted"]) {
				const svg = readFileSync(
					join(root, `designs/icon/${source}-${badge}.svg`),
					"utf8",
				);
				expect(svg).toContain(`fill="${fill}"`);
				expect(svg).toContain(`>${label}</text>`);
			}
		},
	);

	it("the splash shows the wheel on the light and dark page backgrounds", () => {
		const [, splash] = expo.plugins.find(
			(p: unknown) => Array.isArray(p) && p[0] === "expo-splash-screen",
		);
		expect(splash).toMatchObject({
			backgroundColor: "#F5F6F8",
			dark: { backgroundColor: "#0E1013" },
		});
		expect(pngInfo(join(mobile, splash.image)).alpha).toBe(true);
		expect(existsSync(join(mobile, splash.dark.image))).toBe(true);
	});
});
