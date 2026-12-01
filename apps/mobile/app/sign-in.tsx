import { useAuth } from "@clerk/expo";
import { Redirect } from "expo-router";
import { SignInScreen } from "../src/features/auth/sign-in/sign-in-screen";

export default function SignIn() {
	const { isSignedIn } = useAuth();
	if (isSignedIn) return <Redirect href="/" />;
	return <SignInScreen />;
}
