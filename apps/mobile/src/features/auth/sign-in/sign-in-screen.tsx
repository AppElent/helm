import { fmt } from "@helm/core/i18n";
import { router } from "expo-router";
import { useEffect, useState } from "react";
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
import { SocialButtons } from "./social-buttons";
import { useAutoFillField } from "./use-autofill-field";
import { useEmailCodeSignIn } from "./use-email-code-sign-in";

/**
 * Email, then the code Clerk mailed; or Sign in with Apple or Microsoft under
 * the email form (APP-1084). All three land on the same Clerk user when the
 * provider returns the same verified email.
 */
export function SignInScreen() {
	const t = useMessages();
	const colors = useColors();
	const { busy, error, setError, step, send, verify, startOver } =
		useEmailCodeSignIn();
	const [email, setEmail] = useState("");
	const [code, setCode] = useState("");

	const field = [
		styles.field,
		type.body,
		{
			color: colors.text,
			backgroundColor: colors.surface,
			borderColor: colors.line2,
		},
	];

	function submitEmail(value: string) {
		if (busy) return;
		if (!isPlausibleEmail(value)) {
			setError("invalidEmail");
			return;
		}
		void send(value);
	}

	function submitCode(value: string) {
		const normalized = normalizeCode(value);
		if (busy) return;
		if (normalized.length !== CODE_LENGTH) {
			setError("invalidCode");
			return;
		}
		void verify(normalized);
	}

	const emailField = useAutoFillField(setEmail, submitEmail);
	const codeField = useAutoFillField(
		(value) => setCode(normalizeCode(value)),
		submitCode,
	);

	// A new step asks for a new code; a wrong code stays to be corrected.
	// biome-ignore lint/correctness/useExhaustiveDependencies: clears on each new step.
	useEffect(() => {
		setCode("");
	}, [step]);

	async function onOtherEmail() {
		await startOver();
	}

	const subtitle =
		step.kind === "email"
			? t.auth.subtitle
			: step.kind === "code"
				? fmt(t.auth.codeSent, { email: email.trim() })
				: t.auth.secondFactor[step.strategy];

	return (
		<SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
			<KeyboardAvoidingView behavior="padding" style={styles.body}>
				<View style={styles.header}>
					<AppText variant="largeTitle" accessibilityRole="header">
						{t.auth.title}
					</AppText>
					<AppText tone="text2">{subtitle}</AppText>
				</View>

				{step.kind === "email" ? (
					<TextInput
						accessibilityLabel={t.auth.email}
						autoCapitalize="none"
						autoComplete="username"
						autoCorrect={false}
						autoFocus
						inputMode="email"
						onChangeText={setEmail}
						{...emailField.inputProps}
						placeholder={t.auth.email}
						placeholderTextColor={colors.text3}
						returnKeyType="send"
						style={field}
						textContentType="username"
						value={email}
					/>
				) : (
					<TextInput
						key={step.kind}
						accessibilityLabel={t.auth.code}
						autoComplete="one-time-code"
						autoFocus
						inputMode="numeric"
						maxLength={CODE_LENGTH}
						onChangeText={(value) => setCode(normalizeCode(value))}
						{...codeField.inputProps}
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

				{step.kind === "email" ? (
					<>
						<PrimaryButton
							label={t.auth.sendCode}
							busy={busy}
							onPress={() => emailField.press(email)}
						/>
						<SocialButtons disabled={busy} />
					</>
				) : (
					<>
						<PrimaryButton
							label={t.auth.verify}
							busy={busy}
							// AutoFill may hold a code React has not seen yet.
							disabled={code.length !== CODE_LENGTH && !codeField.focused}
							onPress={() => codeField.press(code)}
						/>
						<Pressable
							accessibilityRole="button"
							accessibilityState={{ disabled: busy }}
							disabled={busy}
							onPress={onOtherEmail}
							style={styles.link}
						>
							<AppText tone="accentText">{t.auth.otherEmail}</AppText>
						</Pressable>
					</>
				)}

				<Pressable
					accessibilityRole="link"
					onPress={() => router.push("/privacy")}
					style={styles.link}
				>
					<AppText variant="footnote" tone="text2">
						{t.privacy.link}
					</AppText>
				</Pressable>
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
