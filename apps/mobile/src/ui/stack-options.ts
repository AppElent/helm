import type { Colors } from "./theme";

/**
 * Native large-title headers on the Helm background. No `headerStyle`
 * background: on iOS 26 it hides the large title.
 */
export function stackOptions(colors: Colors) {
	return {
		headerLargeTitle: true,
		headerShadowVisible: false,
		headerLargeTitleShadowVisible: false,
		headerTintColor: colors.accentText,
		headerTitleStyle: { color: colors.text },
		headerLargeTitleStyle: { color: colors.text },
		contentStyle: { backgroundColor: colors.bg },
	} as const;
}
