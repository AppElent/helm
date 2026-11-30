import { type Locale, SUPPORTED_LOCALES } from "@helm/core/i18n";
import { useMutation } from "convex/react";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { api } from "../../../convex/api";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { radius, useColors } from "../../../ui/theme";

/** Nederlands or English, saved to the profile so every device follows. */
export function LanguageSetting() {
	const { locale, setLocale, messages: t } = useI18n();
	const colors = useColors();
	const save = useMutation(api.profiles.setLocale);
	const [failed, setFailed] = useState(false);

	function choose(next: Locale) {
		if (next === locale) return;
		const previous = locale;
		setFailed(false);
		setLocale(next);
		save({ locale: next }).catch(() => {
			setLocale(previous);
			setFailed(true);
		});
	}

	return (
		<View style={styles.section}>
			<AppText variant="footnote" tone="text2" style={styles.label}>
				{t.settings.language.title.toUpperCase()}
			</AppText>
			<View
				accessibilityRole="radiogroup"
				style={[
					styles.group,
					{ backgroundColor: colors.surface, borderColor: colors.line },
				]}
			>
				{SUPPORTED_LOCALES.map((option, index) => (
					<Pressable
						key={option}
						accessibilityRole="radio"
						accessibilityState={{ checked: option === locale }}
						onPress={() => choose(option)}
						style={[
							styles.row,
							index > 0 && {
								borderTopColor: colors.line,
								borderTopWidth: StyleSheet.hairlineWidth,
							},
						]}
					>
						<AppText>{t.languages[option]}</AppText>
						{option === locale ? (
							<SymbolView
								name="checkmark"
								size={17}
								tintColor={colors.accentText}
							/>
						) : null}
					</Pressable>
				))}
			</View>
			{failed ? (
				<AppText
					variant="footnote"
					tone="danger"
					accessibilityRole="alert"
					style={styles.label}
				>
					{t.settings.language.saveFailed}
				</AppText>
			) : (
				<AppText variant="footnote" tone="text2" style={styles.label}>
					{t.settings.language.hint}
				</AppText>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	section: { gap: 6 },
	label: { paddingHorizontal: 16 },
	group: {
		borderRadius: radius.card,
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	row: {
		minHeight: 44,
		paddingHorizontal: 16,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
	},
});
