import { Redirect } from "expo-router";
import { DEMO_SCENARIO } from "../../../src/data/demo-mode";
import { AccountScreen } from "../../../src/features/settings/account/account-screen";

export default function AccountRoute() {
	// The demo shows no real Clerk account and cannot sign it out (APP-1897).
	if (DEMO_SCENARIO) return <Redirect href="/instellingen" />;
	return <AccountScreen />;
}
