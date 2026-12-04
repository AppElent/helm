import { Stack, useLocalSearchParams } from "expo-router";
import { useConnections } from "../../../../src/data/helm-data";
import { ConnectionSourcesScreen } from "../../../../src/features/settings/sources/connection-sources-screen";

export default function ConnectionRoute() {
	const { connectionId } = useLocalSearchParams<{ connectionId: string }>();
	const provider = useConnections()?.connections.find(
		(connection) => connection.id === connectionId,
	)?.provider;
	return (
		<>
			<Stack.Screen options={{ title: provider ?? "" }} />
			<ConnectionSourcesScreen connectionId={connectionId} />
		</>
	);
}
