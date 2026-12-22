import { useAuth } from "@clerk/expo";
import { fmt } from "@helm/core/i18n";
import * as Clipboard from "expo-clipboard";
import { useEffect, useRef, useState } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { DEMO_SCENARIO } from "../../../data/demo-mode";
import { FAKE_USER_ID } from "../../../data/fake-helm-data";
import {
	bindSetupSecrets,
	dismissSetupSecret,
	useSetupSecrets,
} from "../../../data/setup-secrets";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { SmallButton } from "../../../ui/small-button";
import { radius, useColors } from "../../../ui/theme";

/**
 * After an approved setup proposal (APP-1176, choice 2A): a form sheet per
 * new callback ("1 van 2") with its signing secret, shown once. The secret
 * lives only in memory and is dropped on "Ik heb het bewaard". The queue
 * follows the signed-in account: signing out or switching accounts empties it.
 */
export function SetupSecretSheet() {
	const { messages: t } = useI18n();
	const colors = useColors();
	const { userId: clerkUserId } = useAuth();
	// The demo's fake queues secrets for its own account (APP-1897).
	const userId = DEMO_SCENARIO ? FAKE_USER_ID : clerkUserId;
	useEffect(() => {
		bindSetupSecrets(userId ?? null);
		return () => bindSetupSecrets(null);
	}, [userId]);
	const secrets = useSetupSecrets(userId);
	const [copied, setCopied] = useState<string | null>(null);
	// "{i} van {n}" counts the batch: n is the most waiting since it was empty.
	const batch = useRef(0);
	if (secrets.length === 0) batch.current = 0;
	batch.current = Math.max(batch.current, secrets.length);
	const [secret] = secrets;
	const copy = t.prefs.connections.webhook;
	return (
		<Modal
			visible={secret !== undefined}
			animationType="slide"
			presentationStyle="formSheet"
			onRequestClose={() => undefined}
		>
			{secret ? (
				<ScrollView
					style={{ backgroundColor: colors.bg }}
					contentContainerStyle={styles.content}
				>
					<AppText variant="footnote" tone="text3">
						{[
							batch.current > 1
								? fmt(t.setup.secretStep, {
										i: batch.current - secrets.length + 1,
										n: batch.current,
									})
								: undefined,
							secret.name,
							secret.host,
						]
							.filter(Boolean)
							.join(" · ")}
					</AppText>
					<AppText variant="title" accessibilityRole="header">
						{copy.title}
					</AppText>
					<AppText tone="text2">{copy.body}</AppText>
					<View
						style={[
							styles.secret,
							{ backgroundColor: colors.surface2, borderColor: colors.line },
						]}
					>
						<AppText variant="footnote" tone="text2">
							{copy.label}
						</AppText>
						<AppText mono selectable>
							{secret.secret}
						</AppText>
						<SmallButton
							label={
								copied === secret.connectionId ? t.item.copied : t.item.copy
							}
							onPress={() => {
								void Clipboard.setStringAsync(secret.secret);
								setCopied(secret.connectionId);
							}}
						/>
					</View>
					<AppText variant="footnote" tone="text3">
						{copy.lost}
					</AppText>
					<SmallButton
						filled
						grow
						label={copy.saved}
						onPress={() => dismissSetupSecret(secret.connectionId)}
					/>
				</ScrollView>
			) : null}
		</Modal>
	);
}

const styles = StyleSheet.create({
	content: { padding: 20, gap: 14 },
	secret: {
		borderRadius: radius.card,
		borderWidth: StyleSheet.hairlineWidth,
		padding: 12,
		gap: 8,
		alignItems: "flex-start",
	},
});
