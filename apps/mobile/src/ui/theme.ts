import { useColorScheme } from "react-native";

/**
 * Helm Design System tokens (designs/helm_final.md, "Tokens"), light and dark,
 * following the system. Keep in step with src/styles.css on the web.
 */
const light = {
	bg: "#F5F6F8",
	bg2: "#FFFFFF",
	surface: "#FFFFFF",
	surface2: "#F1F3F6",
	line: "#E6E9ED",
	line2: "#D6DBE1",
	text: "#14171C",
	text2: "#57606C",
	text3: "#626B77",
	accent: "#F2A93B",
	accentText: "#9A5800",
	onAccent: "#1C1406",
	accentSoft: "rgba(242, 169, 59, 0.14)",
	ok: "#1E9A5C",
	danger: "#CF4336",
	selected: "#FFF5E6",
};

const dark: typeof light = {
	bg: "#0E1013",
	bg2: "#121519",
	surface: "#171A1F",
	surface2: "#1F232A",
	line: "#232830",
	line2: "#30363F",
	text: "#ECEEF1",
	text2: "#A3ACB8",
	text3: "#8A939F",
	accent: "#F2A93B",
	accentText: "#F5B851",
	onAccent: "#1C1406",
	accentSoft: "rgba(242, 169, 59, 0.11)",
	ok: "#46C083",
	danger: "#F0705F",
	selected: "#1C2027",
};

export type Colors = typeof light;

/** iOS system text styles (Dynamic Type scales them). */
export const type = {
	largeTitle: { fontSize: 34, fontWeight: "700" },
	title: { fontSize: 22, fontWeight: "600" },
	/** The question in an item (helm_final.md: 19 px semibold on iOS). */
	question: { fontSize: 19, fontWeight: "600" },
	headline: { fontSize: 17, fontWeight: "600" },
	body: { fontSize: 17, fontWeight: "400" },
	subheadline: { fontSize: 15, fontWeight: "400" },
	footnote: { fontSize: 13, fontWeight: "400" },
} as const;

export const radius = { control: 8, card: 12, panel: 14 } as const;

export function useColors(): Colors {
	return useColorScheme() === "dark" ? dark : light;
}

/** Low-alpha tint of a token colour, as the web's color-mix does. */
export function tint(hex: string, alpha: number) {
	const n = Number.parseInt(hex.slice(1), 16);
	return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
