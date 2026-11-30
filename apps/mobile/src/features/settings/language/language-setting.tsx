import { type Locale, SUPPORTED_LOCALES } from "@helm/core/i18n";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { useHelmActions } from "../../../data/helm-data";
import { deviceLocale, useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";

/** Systeem, Nederlands or English. A choice is saved to the profile so every device follows. */
export function LanguageSetting() {
	const { locale, setLocale, explicit, followSystem, messages: t } = useI18n();
	const colors = useColors();
	const actions = useHelmActions();
	const [failed, setFailed] = useState(false);
	const check = (
		<SymbolView name="checkmark" size={17} tintColor={colors.accentText} />
	);

	function choose(next: Locale) {
		if (explicit && next === locale) return;
		const wasExplicit = explicit;
		const previous = locale;
		setFailed(false);
		setLocale(next);
		actions.saveLocale(next).catch(() => {
			if (wasExplicit) setLocale(previous);
			else followSystem();
			setFailed(true);
		});
	}

	return (
		<GroupedSection
			header={t.settings.language.title}
			footer={
				failed ? (
					<AppText
						variant="footnote"
						tone="danger"
						accessibilityRole="alert"
						style={styles.footer}
					>
						{t.settings.language.saveFailed}
					</AppText>
				) : (
					t.settings.language.hint
				)
			}
		>
			<GroupedRow
				title={t.settings.language.system}
				accessory={explicit ? undefined : check}
				onPress={() => {
					setFailed(false);
					followSystem();
					// Agents write in the profile's language: save the one the phone now shows.
					actions.saveLocale(deviceLocale()).catch(() => setFailed(true));
				}}
				chevron={false}
			/>
			{SUPPORTED_LOCALES.map((option) => (
				<GroupedRow
					key={option}
					title={t.languages[option]}
					accessory={explicit && option === locale ? check : undefined}
					onPress={() => choose(option)}
					chevron={false}
				/>
			))}
		</GroupedSection>
	);
}

const styles = StyleSheet.create({
	footer: { paddingHorizontal: 16 },
});
