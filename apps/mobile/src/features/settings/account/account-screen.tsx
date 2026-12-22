import { useAuth, useClerk, useUser } from "@clerk/expo";
import {
	accountExportFileName,
	collectAccountExport,
	deleteAllAccountData,
} from "@helm/core/account";
import { serverErrorCode } from "@helm/core/errors";
import { useAction, useConvex } from "convex/react";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, Share, StyleSheet } from "react-native";
import { HelmDeviceKey } from "../../../../modules/helm-device-key";
import { api } from "../../../convex/api";
import { useMessages } from "../../../i18n";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";

/**
 * Account: name, Clerk account, sign out (also forgets the device key), and
 * Je gegevens (APP-1953): download, delete Helm data, privacy policy.
 */
export function AccountScreen() {
	const t = useMessages();
	const copy = t.accountData;
	const colors = useColors();
	const { user } = useUser();
	const { signOut } = useClerk();
	const { getToken } = useAuth();
	const convex = useConvex();
	const deleteData = useAction(api.account.deleteData);
	const [busy, setBusy] = useState<"export" | "delete" | null>(null);
	const email = user?.primaryEmailAddress?.emailAddress ?? "";

	const leave = () => {
		void HelmDeviceKey?.deleteKey();
		void signOut();
	};

	const exportData = async () => {
		const expectedSubject = user?.id;
		if (!expectedSubject) return;
		setBusy("export");
		try {
			const file = await collectAccountExport((cursor) =>
				convex.query(api.account.exportPage, { expectedSubject, cursor }),
			);
			// No file module in this build: the share sheet takes the JSON as
			// text, which Save to Files keeps.
			await Share.share({
				title: accountExportFileName(),
				message: JSON.stringify(file, null, 2),
			});
		} catch {
			Alert.alert(copy.exportFailed);
		} finally {
			setBusy(null);
		}
	};

	const runDelete = async () => {
		const expectedSubject = user?.id;
		if (!expectedSubject) return;
		setBusy("delete");
		try {
			await deleteAllAccountData(async () => {
				// Skip the cache: the token carries the sign-in age (`fva`).
				const sessionToken = await getToken({ skipCache: true });
				if (!sessionToken) throw new Error("signed out");
				return await deleteData({ expectedSubject, sessionToken });
			});
			leave();
		} catch (caught) {
			const code = serverErrorCode(caught);
			if (code === "recentSignInRequired")
				Alert.alert(copy.deleteRow, copy.recentSignInNeeded, [
					{ text: copy.cancel, style: "cancel" },
					{ text: copy.signInAgain, onPress: leave },
				]);
			else
				Alert.alert(
					copy.deleteRow,
					code === "accountChanged"
						? t.serverErrors.accountChanged
						: copy.deleteFailed,
				);
		} finally {
			setBusy(null);
		}
	};

	const confirmDelete = () =>
		Alert.alert(copy.confirmTitle, copy.confirmBody, [
			{ text: copy.cancel, style: "cancel" },
			{
				text: copy.confirm,
				style: "destructive",
				onPress: () => void runDelete(),
			},
		]);

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<GroupedSection>
				<GroupedRow
					title={user?.fullName ?? email}
					subtitle={user?.fullName ? email : undefined}
				/>
				<GroupedRow
					title={t.auth.signOut}
					tone="danger"
					chevron={false}
					onPress={leave}
				/>
			</GroupedSection>
			<GroupedSection header={copy.title} footer={copy.deleteHint}>
				<GroupedRow
					title={busy === "export" ? copy.exporting : copy.exportRow}
					subtitle={copy.exportHint}
					chevron={false}
					onPress={busy ? undefined : () => void exportData()}
				/>
				<GroupedRow
					title={busy === "delete" ? copy.deleting : copy.deleteRow}
					tone="danger"
					chevron={false}
					onPress={busy ? undefined : confirmDelete}
				/>
				<GroupedRow
					title={t.privacy.link}
					onPress={() => router.push("/instellingen/privacy")}
				/>
			</GroupedSection>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, gap: 28 },
});
