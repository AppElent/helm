import * as WebBrowser from "expo-web-browser";

/** Adding or reconnecting a connection happens on the web (OAuth). */
export const WEB_CONNECTIONS =
	"https://helm.appelent.nl/instellingen?tab=connections";

export function openConnectionsOnWeb() {
	void WebBrowser.openBrowserAsync(WEB_CONNECTIONS);
}
