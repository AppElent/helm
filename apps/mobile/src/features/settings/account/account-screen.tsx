import { useClerk, useUser } from "@clerk/expo";
import { ScrollView, StyleSheet } from "react-native";
import { HelmDeviceKey } from "../../../../modules/helm-device-key";
import { useMessages } from "../../../i18n";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";

/** Account: name, Clerk account, sign out (also forgets the device key). */
export function AccountScreen() {
	const t = useMessages();
	const colors = useColors();
	const { user } = useUser();
	const { signOut } = useClerk();
	const email = user?.primaryEmailAddress?.emailAddress ?? "";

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
					onPress={() => {
						void HelmDeviceKey?.deleteKey();
						void signOut();
					}}
				/>
			</GroupedSection>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, gap: 28 },
});
