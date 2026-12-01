import { useAuth } from "@clerk/expo";
import { Redirect } from "expo-router";
import { SAMPLE_DATA } from "../src/data/data-mode";
import { SignInScreen } from "../src/features/auth/sign-in/sign-in-screen";

function ClerkSignIn() {
	const { isSignedIn } = useAuth();
	if (isSignedIn) return <Redirect href="/" />;
	return <SignInScreen />;
}

export default function SignIn() {
	if (SAMPLE_DATA) return <Redirect href="/" />;
	return <ClerkSignIn />;
}
