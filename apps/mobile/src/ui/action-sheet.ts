import { Alert } from "react-native";

export type ActionSheet = {
	title?: string;
	message?: string;
	options: string[];
	destructiveIndex?: number;
	cancelIndex?: number;
	onSelect(index: number): void;
};

/**
 * A list of choices from the bottom of the screen. iOS uses its native sheet
 * (`action-sheet.ios.ts`); elsewhere, such as tests, an alert with buttons.
 */
export function showActionSheet(sheet: ActionSheet): void {
	Alert.alert(
		sheet.title ?? "",
		sheet.message,
		sheet.options.map((text, index) => ({
			text,
			style:
				index === sheet.cancelIndex
					? "cancel"
					: index === sheet.destructiveIndex
						? "destructive"
						: "default",
			onPress: () => sheet.onSelect(index),
		})),
	);
}
