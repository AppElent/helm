import { SymbolView } from "expo-symbols";
import { useState } from "react";
import type { FakeScenario } from "../../../data/fake-fixtures";
import type { FakeHelmData } from "../../../data/fake-helm-data";
import { useMessages } from "../../../i18n";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";

const SCENARIOS: FakeScenario[] = ["default", "empty", "providerDown"];

/** Development builds without a backend: switch the sample data. */
export function SampleDataSetting({ store }: { store: FakeHelmData }) {
	const t = useMessages();
	const colors = useColors();
	const [scenario, setScenario] = useState<FakeScenario>("default");
	return (
		<GroupedSection
			header={t.settings.sampleData.title}
			footer={t.settings.sampleData.hint}
		>
			{SCENARIOS.map((option) => (
				<GroupedRow
					key={option}
					title={t.settings.sampleData.scenarios[option]}
					chevron={false}
					accessory={
						option === scenario ? (
							<SymbolView
								name="checkmark"
								size={17}
								tintColor={colors.accentText}
							/>
						) : undefined
					}
					onPress={() => {
						setScenario(option);
						store.setScenario(option);
					}}
				/>
			))}
		</GroupedSection>
	);
}
