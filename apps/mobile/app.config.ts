/**
 * One identity per EAS profile, so Helm, Helm Preview and Helm Dev install side
 * by side (the mobile-distribution standard; Eric, 9 Dec 2026). `app.json`
 * holds everything shared; this file swaps the per-variant name (also the
 * Dutch and English home-screen name), scheme, bundle ID, badged icons, and
 * the Live Activity widget's bundle ID and app group.
 *
 * `APP_VARIANT` is set per profile in `eas.json`, and per channel by
 * `scripts/publish-update.mjs` and `scripts/fingerprint.mjs`. Unset means a
 * local development build, so a local run never replaces the Preview or
 * production install. An unknown value stops the build.
 */
import type { ConfigContext, ExpoConfig } from "expo/config";

export type AppVariant = "production" | "preview" | "development";

/** Every build this app has; also its EAS Update channel, except development. */
export const APP_VARIANTS = {
	production: { suffix: "", name: "Helm", scheme: "helm", icon: "" },
	preview: {
		suffix: ".preview",
		name: "Helm Preview",
		scheme: "helm-preview",
		icon: "-preview",
	},
	development: {
		suffix: ".dev",
		name: "Helm Dev",
		scheme: "helm-dev",
		icon: "-dev",
	},
} as const satisfies Record<AppVariant, object>;

export function appVariant(value = process.env.APP_VARIANT): AppVariant {
	if (!value) return "development";
	if (Object.hasOwn(APP_VARIANTS, value)) return value as AppVariant;
	throw new Error(
		`Unknown APP_VARIANT "${value}": use ${Object.keys(APP_VARIANTS).join(", ")}`,
	);
}

type PluginEntry = NonNullable<ExpoConfig["plugins"]>[number];

/**
 * The Live Activity extension and its app group follow the app's bundle ID,
 * so each variant's widget talks only to its own app. Production keeps
 * `com.appelent.helm.widgets` and `group.com.appelent.helm`.
 */
function withVariantWidgets(
	plugins: PluginEntry[] | undefined,
	id: string,
): PluginEntry[] | undefined {
	return plugins?.map((plugin) => {
		if (!Array.isArray(plugin) || plugin[0] !== "expo-widgets") return plugin;
		const [name, options] = plugin;
		return [
			name,
			{
				...options,
				bundleIdentifier: `${id}.widgets`,
				groupIdentifier: `group.${id}`,
			},
		];
	});
}

/** The home-screen name in every locale is the variant's name. */
function withVariantDisplayName(
	locales: ExpoConfig["locales"],
	name: string,
): ExpoConfig["locales"] {
	if (!locales) return locales;
	return Object.fromEntries(
		Object.entries(locales).map(([locale, values]) => [
			locale,
			typeof values === "object" && values !== null
				? { ...values, CFBundleDisplayName: name }
				: values,
		]),
	);
}

export default ({ config }: ConfigContext): ExpoConfig => {
	const { suffix, name, scheme, icon } = APP_VARIANTS[appVariant()];
	const id = `com.appelent.helm${suffix}`;
	return {
		...config,
		name,
		// ExpoConfig requires it; `config` types every field as optional.
		slug: "helm",
		scheme,
		icon: `./assets/images/icon${icon}.png`,
		ios: {
			...config.ios,
			bundleIdentifier: id,
			icon: {
				light: `./assets/images/icon${icon}.png`,
				dark: `./assets/images/icon-dark${icon}.png`,
				tinted: `./assets/images/icon-tinted${icon}.png`,
			},
		},
		plugins: withVariantWidgets(config.plugins, id),
		locales: withVariantDisplayName(config.locales, name),
	};
};
