import type { FeedbackKind } from "@helm/core/feedback";
import { Stack } from "expo-router";
import { Alert } from "react-native";
import { useMessages } from "../../../i18n";
import { feedbackAvailable, showFeedback } from "../../../observability/sentry";

/**
 * The item's ••• menu in the navigation bar (APP-1834): Melden opens a
 * submenu with Probleem and Verbetering, so the report says which one it is
 * and which item it is about. Shake and the Settings row still work.
 */
export function ItemMenu({ itemId }: { itemId: string }) {
	const t = useMessages();
	const report = (kind: FeedbackKind) => {
		if (!feedbackAvailable()) {
			Alert.alert(t.feedback.unavailable);
			return;
		}
		showFeedback({ kind, entry: "item", route: `/item/${itemId}`, itemId });
	};
	return (
		<Stack.Toolbar placement="right">
			<Stack.Toolbar.Menu
				icon="ellipsis.circle"
				accessibilityLabel={t.feedback.more}
			>
				<Stack.Toolbar.Menu
					title={t.feedback.entry}
					icon="exclamationmark.bubble"
				>
					<Stack.Toolbar.MenuAction
						icon="exclamationmark.triangle"
						subtitle={t.feedback.problemHint}
						onPress={() => report("problem")}
					>
						{t.feedback.problem}
					</Stack.Toolbar.MenuAction>
					<Stack.Toolbar.MenuAction
						icon="lightbulb"
						subtitle={t.feedback.improvementHint}
						onPress={() => report("improvement")}
					>
						{t.feedback.improvement}
					</Stack.Toolbar.MenuAction>
				</Stack.Toolbar.Menu>
			</Stack.Toolbar.Menu>
		</Stack.Toolbar>
	);
}
