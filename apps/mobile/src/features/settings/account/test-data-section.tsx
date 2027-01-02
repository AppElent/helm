import { useMutation } from "convex/react";
import { useState } from "react";
import { Alert } from "react-native";
import { api } from "../../../convex/api";
import { useOptionalQuery } from "../../../convex/query-cache";
import { useMessages } from "../../../i18n";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";

const NO_ARGS = {};

/**
 * Testdata (APP-2270, docs/standards/test-data.md): load or clear marked test
 * items. Shown only when `testData.availability` says this account is on
 * `TEST_DATA_EMAILS`; a failing check hides it.
 */
export function TestDataSection() {
	const copy = useMessages().testData;
	const status = useOptionalQuery(api.testData.availability, NO_ARGS);
	const load = useMutation(api.testData.load);
	const clear = useMutation(api.testData.clear);
	const [busy, setBusy] = useState<"load" | "clear" | null>(null);

	if (status?.available !== true) return null;

	const run = (kind: "load" | "clear") => {
		if (busy) return;
		const loading = kind === "load";
		Alert.alert(
			loading ? copy.loadConfirmTitle : copy.clearConfirmTitle,
			loading ? copy.loadConfirmBody : copy.clearConfirmBody,
			[
				{ text: copy.cancel, style: "cancel" },
				{
					text: loading ? copy.loadConfirm : copy.clearConfirm,
					style: loading ? "default" : "destructive",
					onPress: () => {
						setBusy(kind);
						void (loading ? load({}) : clear({}))
							.then(() => Alert.alert(loading ? copy.loaded : copy.cleared))
							.catch(() => Alert.alert(copy.title, copy.failed))
							.finally(() => setBusy(null));
					},
				},
			],
		);
	};

	return (
		<GroupedSection header={copy.title} footer={copy.description}>
			<GroupedRow
				title={busy === "load" ? copy.loading : copy.load}
				chevron={false}
				onPress={busy ? undefined : () => run("load")}
			/>
			<GroupedRow
				title={busy === "clear" ? copy.clearing : copy.clear}
				tone="danger"
				chevron={false}
				onPress={busy ? undefined : () => run("clear")}
			/>
		</GroupedSection>
	);
}
