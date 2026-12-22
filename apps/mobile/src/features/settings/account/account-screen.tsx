import { useAuth, useClerk, useSession, useUser } from "@clerk/expo";
import {
	accountExportFileName,
	collectAccountExport,
	deleteAllAccountData,
} from "@helm/core/account";
import { serverErrorCode } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import { useAction, useConvex } from "convex/react";
import { File, Paths } from "expo-file-system";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, Share, StyleSheet } from "react-native";
import { HelmDeviceKey } from "../../../../modules/helm-device-key";
import { api } from "../../../convex/api";
import { useMessages } from "../../../i18n";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";
import { getInstallationId } from "../../devices/identity/device-identity";
import {
	type AskCode,
	confirmIdentity,
	type Identity,
	type VerifyingSession,
} from "./confirm-identity";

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
	const { session } = useSession();
	const convex = useConvex();
	const deleteData = useAction(api.account.deleteData);
	const [busy, setBusy] = useState<"export" | "verify" | "delete" | null>(null);
	const email = user?.primaryEmailAddress?.emailAddress ?? "";

	const leave = () => {
		void HelmDeviceKey?.deleteKey();
		// Stop this phone's notifications first (APP-2016): after sign-out
		// the server no longer knows who is asking.
		void getInstallationId()
			.then((installationId) =>
				convex.mutation(api.devices.releasePush, { installationId }),
			)
			.catch(() => undefined)
			.finally(() => void signOut());
	};

	const exportData = async () => {
		const expectedSubject = user?.id;
		if (!expectedSubject) return;
		setBusy("export");
		try {
			const file = await collectAccountExport((cursor) =>
				convex.query(api.account.exportPage, { expectedSubject, cursor }),
			);
			// A real .json file in the cache, so large exports are not cut off
			// and Save to Files keeps the name.
			const saved = new File(Paths.cache, accountExportFileName());
			if (saved.exists) saved.delete();
			saved.create();
			await saved.write(JSON.stringify(file, null, 2));
			await Share.share({ url: saved.uri, title: saved.name });
		} catch {
			Alert.alert(copy.exportFailed);
		} finally {
			setBusy(null);
		}
	};

	/** The emailed code, in the system's text prompt. */
	const askCode: AskCode = ({ email: address, wrong }) =>
		new Promise((resolve) =>
			Alert.prompt(
				copy.verifyTitle,
				wrong ? copy.verifyWrong : fmt(copy.verifyBody, { email: address }),
				[
					{ text: copy.cancel, style: "cancel", onPress: () => resolve(null) },
					{
						text: copy.verifyConfirm,
						onPress: (value) => resolve(value ?? ""),
					},
				],
				"plain-text",
				"",
				"number-pad",
			),
		);

	/**
	 * `false` when deleting must not go on: cancelled, or refused (already
	 * said, after `before`: what an earlier batch deleted).
	 */
	const confirmed = async (before?: string): Promise<boolean> => {
		const say = (message: string) =>
			before ? `${before}\n\n${message}` : message;
		let identity: Identity;
		try {
			if (!session) throw new Error("signed out");
			const verifying: VerifyingSession = session;
			identity = await confirmIdentity(verifying, askCode);
		} catch {
			Alert.alert(copy.deleteRow, say(copy.verifyFailed));
			return false;
		}
		if (identity === "unavailable")
			// No email code for this account: only a new sign-in can help.
			Alert.alert(copy.deleteRow, say(copy.recentSignInNeeded), [
				{ text: copy.cancel, style: "cancel" },
				{ text: copy.signInAgain, onPress: leave },
			]);
		else if (identity === "cancelled" && before)
			Alert.alert(copy.deleteRow, before);
		return identity === "confirmed";
	};

	/** The destructive confirm; resolves `true` on "Verwijder alles". */
	const confirmDelete = () =>
		new Promise<boolean>((resolve) =>
			Alert.alert(copy.confirmTitle, copy.confirmBody, [
				{ text: copy.cancel, style: "cancel", onPress: () => resolve(false) },
				{
					text: copy.confirm,
					style: "destructive",
					onPress: () => resolve(true),
				},
			]),
		);

	/** Why deleting stopped, keeping what an earlier batch already deleted. */
	const failure = (code: string | undefined, deletedSome: boolean) => {
		const reason =
			code === "accountChanged"
				? t.serverErrors.accountChanged
				: code === "recentSignInRequired"
					? copy.recentSignInNeeded
					: undefined;
		if (deletedSome)
			return reason ? `${copy.deletePartial}\n\n${reason}` : copy.deletePartial;
		return reason ?? copy.deleteFailed;
	};

	/**
	 * Confirm it's you, then the destructive confirm, then the batches; locked
	 * from the first tap until it ends, so a slow network can't start twice.
	 */
	const runDelete = async () => {
		const expectedSubject = user?.id;
		if (!expectedSubject || busy) return;
		setBusy("verify");
		try {
			if (!(await confirmed())) return;
			if (!(await confirmDelete())) return;
			// Once a batch has returned, rows are gone: a later failure says so.
			let deletedSome = false;
			const run = () =>
				deleteAllAccountData(
					async () => {
						// Skip the cache: the token carries the sign-in age (`fva`).
						const sessionToken = await getToken({ skipCache: true });
						if (!sessionToken) throw new Error("signed out");
						return await deleteData({ expectedSubject, sessionToken });
					},
					() => {
						deletedSome = true;
					},
				);
			setBusy("delete");
			try {
				try {
					await run();
				} catch (caught) {
					// The sign-in can expire halfway: confirm once more and continue
					// where it stopped.
					if (serverErrorCode(caught) !== "recentSignInRequired") throw caught;
					setBusy("verify");
					if (!(await confirmed(deletedSome ? copy.deletePartial : undefined)))
						return;
					setBusy("delete");
					await run();
				}
				leave();
			} catch (caught) {
				Alert.alert(
					copy.deleteRow,
					failure(serverErrorCode(caught), deletedSome),
				);
			}
		} finally {
			setBusy(null);
		}
	};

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
					onPress={busy ? undefined : () => void runDelete()}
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
