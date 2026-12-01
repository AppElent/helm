import * as AppleAuthentication from "expo-apple-authentication";
import {
	ActivityIndicator,
	Pressable,
	StyleSheet,
	useColorScheme,
	View,
} from "react-native";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { radius, useColors } from "../../../ui/theme";
import { useSocialSignIn } from "./use-social-sign-in";

/** `PrimaryButton`'s height, so the column reads as one set. */
const BUTTON_HEIGHT = 50;

/**
 * "or", then Sign in with Apple and Continue with Microsoft, under the email
 * form. Ported from Gather's `SocialButtons` (APP-1084).
 *
 * Apple is the system `AppleAuthenticationButton`: App Review asks for
 * Apple's own artwork, so it is not themed like the rest: black on a light
 * screen, white on a dark one. It localizes itself from the device language.
 * Microsoft is an outlined button with Microsoft's four-square mark before
 * the label, as Microsoft's branding guide asks.
 *
 * While one provider runs, or an email code is on its way, both are inert,
 * so a second tap cannot start a second flow on top of the first.
 */
export function SocialButtons({ disabled = false }: { disabled?: boolean }) {
	const t = useMessages();
	const colors = useColors();
	const dark = useColorScheme() === "dark";
	const { start, pending, error } = useSocialSignIn();
	// An email code on its way also holds both buttons.
	const inert = disabled || pending !== null;

	return (
		<View style={styles.wrap}>
			<View style={styles.orRow}>
				<View style={[styles.rule, { backgroundColor: colors.line2 }]} />
				<AppText variant="footnote" tone="text2">
					{t.auth.or}
				</AppText>
				<View style={[styles.rule, { backgroundColor: colors.line2 }]} />
			</View>

			<View
				pointerEvents={inert ? "none" : "auto"}
				style={inert ? styles.inert : null}
			>
				<AppleAuthentication.AppleAuthenticationButton
					testID="sign-in-apple"
					buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
					buttonStyle={
						dark
							? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
							: AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
					}
					cornerRadius={radius.card}
					style={styles.apple}
					onPress={() => void start("apple")}
				/>
			</View>

			<Pressable
				testID="sign-in-microsoft"
				accessibilityRole="button"
				accessibilityLabel={t.auth.continueWithMicrosoft}
				accessibilityState={{
					busy: pending === "microsoft",
					disabled: inert,
				}}
				disabled={inert}
				onPress={() => void start("microsoft")}
				style={({ pressed }) => [
					styles.microsoft,
					{ borderColor: colors.line2, backgroundColor: colors.surface },
					{
						opacity: inert && pending !== "microsoft" ? 0.5 : pressed ? 0.7 : 1,
					},
				]}
			>
				{pending === "microsoft" ? (
					<ActivityIndicator color={colors.text2} />
				) : (
					<>
						<MicrosoftMark />
						<AppText variant="headline">{t.auth.continueWithMicrosoft}</AppText>
					</>
				)}
			</Pressable>

			{error ? (
				<AppText variant="footnote" tone="danger" accessibilityRole="alert">
					{t.auth.errors[error]}
				</AppText>
			) : null}
		</View>
	);
}

/** Microsoft's four squares, in Microsoft's own colours. */
function MicrosoftMark() {
	return (
		<View style={styles.mark} accessibilityElementsHidden>
			{["#F25022", "#7FBA00", "#00A4EF", "#FFB900"].map((color) => (
				<View key={color} style={[styles.square, { backgroundColor: color }]} />
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: 12 },
	orRow: { flexDirection: "row", alignItems: "center", gap: 12 },
	rule: { flex: 1, height: StyleSheet.hairlineWidth },
	apple: { height: BUTTON_HEIGHT, width: "100%" },
	inert: { opacity: 0.5 },
	microsoft: {
		minHeight: BUTTON_HEIGHT,
		borderRadius: radius.card,
		borderWidth: StyleSheet.hairlineWidth,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 10,
		paddingHorizontal: 16,
	},
	mark: {
		width: 17,
		height: 17,
		flexDirection: "row",
		flexWrap: "wrap",
		gap: 1,
	},
	square: { width: 8, height: 8 },
});
