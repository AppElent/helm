import { NativeTabs } from "expo-router/native-tabs";
import { useItems, useSettings } from "../../../src/data/helm-data";
import { useLater } from "../../../src/features/items/row/later-store";
import { visibleInNow } from "../../../src/features/now/inbox/visible-items";
import { useMessages } from "../../../src/i18n";
import { useColors } from "../../../src/ui/theme";

export default function TabsLayout() {
	const t = useMessages();
	const colors = useColors();
	const items = useItems() ?? [];
	const hidden = useSettings()?.hiddenSections ?? [];
	const later = useLater();
	const open = visibleInNow(items, hidden, later).length;
	const actions = visibleInNow(items, hidden, later, "actions").length;
	return (
		<NativeTabs tintColor={colors.accent}>
			<NativeTabs.Trigger name="(nu)">
				<NativeTabs.Trigger.Label>{t.tabs.now}</NativeTabs.Trigger.Label>
				<NativeTabs.Trigger.Icon sf="tray.full" />
				{open > 0 ? (
					<NativeTabs.Trigger.Badge>{String(open)}</NativeTabs.Trigger.Badge>
				) : null}
			</NativeTabs.Trigger>
			<NativeTabs.Trigger name="secties">
				<NativeTabs.Trigger.Label>{t.tabs.sections}</NativeTabs.Trigger.Label>
				<NativeTabs.Trigger.Icon sf="checklist" />
				{actions > 0 ? (
					<NativeTabs.Trigger.Badge>{String(actions)}</NativeTabs.Trigger.Badge>
				) : null}
			</NativeTabs.Trigger>
			<NativeTabs.Trigger name="beantwoord">
				<NativeTabs.Trigger.Label>{t.tabs.answered}</NativeTabs.Trigger.Label>
				<NativeTabs.Trigger.Icon sf="checkmark.circle" />
			</NativeTabs.Trigger>
		</NativeTabs>
	);
}
