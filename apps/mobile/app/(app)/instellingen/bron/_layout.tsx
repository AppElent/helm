import { Redirect, Stack, useGlobalSearchParams } from "expo-router";
import { useState } from "react";
import { SourceDismissGuard } from "../../../../src/features/settings/sources/source-dismiss-guard";
import { SourceEditorProvider } from "../../../../src/features/settings/sources/use-source-editor";
import { useMessages } from "../../../../src/i18n";
import { stackOptions } from "../../../../src/ui/stack-options";
import { useColors } from "../../../../src/ui/theme";

type Params = { connectionId?: string; sourceId?: string; example?: string };

/**
 * The source form modal (V5) with its pickers (V7) and test sheet (V6).
 * One draft for the whole stack, created from the params the form opened
 * with: `connectionId`, plus `sourceId` to edit or `example` to prefill.
 */
export default function SourceLayout() {
	const t = useMessages();
	const colors = useColors();
	const params = useGlobalSearchParams<Params>();
	const [start] = useState(params);
	if (!start.connectionId)
		return <Redirect href="/instellingen/verbindingen" />;
	return (
		<SourceEditorProvider
			connectionId={start.connectionId}
			sourceId={start.sourceId || undefined}
			example={start.example || undefined}
		>
			<SourceDismissGuard />
			<Stack
				screenOptions={{
					...stackOptions(colors),
					headerLargeTitle: false,
					headerBackButtonDisplayMode: "default",
				}}
			>
				<Stack.Screen name="index" options={{ title: t.sources.source }} />
				<Stack.Screen name="kies" />
				<Stack.Screen name="tijd" options={{ title: t.sources.form.time }} />
				<Stack.Screen
					name="test"
					options={{ title: t.sources.test.title, presentation: "modal" }}
				/>
			</Stack>
		</SourceEditorProvider>
	);
}
