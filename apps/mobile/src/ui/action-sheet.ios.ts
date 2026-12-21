import { ActionSheetIOS } from "react-native";
import type { ActionSheet } from "./action-sheet";

/** The native iOS action sheet. */
export function showActionSheet(sheet: ActionSheet): void {
	ActionSheetIOS.showActionSheetWithOptions(
		{
			title: sheet.title,
			message: sheet.message,
			options: sheet.options,
			destructiveButtonIndex: sheet.destructiveIndex,
			cancelButtonIndex: sheet.cancelIndex,
		},
		sheet.onSelect,
	);
}
