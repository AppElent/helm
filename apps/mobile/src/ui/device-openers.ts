import * as WebBrowser from "expo-web-browser";
import { Linking } from "react-native";
import type { Openers } from "./open-link";

/** The openers `openLink` and `openRef` use on the phone. */
export const deviceOpeners: Openers = {
	openApp: (url) => Linking.openURL(url),
	openWeb: (url) => WebBrowser.openBrowserAsync(url),
};
