import { fmt } from "@helm/core/i18n";
import { useState } from "react";
import {
	KeyboardAvoidingView,
	Pressable,
	StyleSheet,
	TextInput,
	View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { PrimaryButton } from "../../../ui/primary-button";
import { radius, type, useColors } from "../../../ui/theme";
import { CODE_LENGTH, isPlausibleEmail, normalizeCode } from "./sign-in-input";
import { useEmailCodeSignIn } from "./use-email-code-sign-in";

/**
 * Email, then the code Clerk mailed. Apple and Microsoft sign-in follow once
 * the App ID and redirect URLs exist (APP-1047 Restpunten).
 */
export function SignInScreen() {
	const t = useMessages();
	const colors = useColors();
	const { busy, error, setError, send, verify, startOver } =
		useEmailCodeSignIn();
	const [email, setEmail] = useState("");
	const [code, setCode] = useState("");
	const [step, setStep] = useState<"email" | "code">("email");

	const field = [
		styles.field,
		type.body,
		{
			color: colors.text,
			backgroundColor: colors.surface,
			borderColor: colors.line2,
		},
	];

	async function onSend() {
		if (!isPlausibleEmail(email)) {
			setError("invalidEmail");
			return;
		}
		if (await send(email)) setStep("code");
	}

	async function onOtherEmail() {
		await startOver();
		setCode("");
		setStep("email");
	}

	return (
		<SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
			<KeyboardAvoidingView behavior="padding" style={styles.body}>
				<View style={styles.header}>
					<AppText variant="largeTitle" accessibilityRole="header">
						{t.auth.title}
					</AppText>
					<AppText tone="text2">
						{step === "email"
							? t.auth.subtitle
							: fmt(t.auth.codeSent, { email: email.trim() })}
					</AppText>
				</View>

				{step === "email" ? (
					<TextInput
						accessibilityLabel={t.auth.email}
						autoCapitalize="none"
						autoComplete="email"
						autoCorrect={false}
						autoFocus
						inputMode="email"
						onChangeText={setEmail}
						onSubmitEditing={onSend}
						placeholder={t.auth.email}
						placeholderTextColor={colors.text3}
						returnKeyType="send"
						style={field}
						textContentType="emailAddress"
						value={email}
					/>
				) : (
					<TextInput
						accessibilityLabel={t.auth.code}
						autoComplete="one-time-code"
						autoFocus
						inputMode="numeric"
						maxLength={CODE_LENGTH}
						onChangeText={(value) => setCode(normalizeCode(value))}
						placeholder={t.auth.code}
						placeholderTextColor={colors.text3}
						style={field}
						textContentType="oneTimeCode"
						value={code}
					/>
				)}

				{error ? (
					<AppText variant="footnote" tone="danger" accessibilityRole="alert">
						{t.auth.errors[error]}
					</AppText>
				) : null}

				{step === "email" ? (
					<PrimaryButton label={t.auth.sendCode} busy={busy} onPress={onSend} />
				) : (
					<>
						<PrimaryButton
							label={t.auth.verify}
							busy={busy}
							disabled={code.length !== CODE_LENGTH}
							onPress={() => verify(code)}
						/>
						<Pressable
							accessibilityRole="button"
							onPress={onOtherEmail}
							style={styles.link}
						>
							<AppText tone="accentText">{t.auth.otherEmail}</AppText>
						</Pressable>
					</>
				)}
			</KeyboardAvoidingView>
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	screen: { flex: 1 },
	body: { flex: 1, paddingHorizontal: 20, paddingTop: 48, gap: 16 },
	header: { gap: 8, marginBottom: 8 },
	field: {
		minHeight: 50,
		borderWidth: StyleSheet.hairlineWidth,
		borderRadius: radius.card,
		paddingHorizontal: 14,
	},
	link: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});
