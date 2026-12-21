/**
 * "Systeem" in Instellingen › Taal: no explicit choice, so the browser's
 * language decides. The `lang` cookie then holds `system`, which no locale
 * matches, so the server and the client both fall back to the browser and
 * the saved profile language does not override it on this device.
 */
const COOKIE = "lang";
export const SYSTEM = "system";

export function followsSystemLocale(): boolean {
	if (typeof document === "undefined") return false;
	return document.cookie
		.split("; ")
		.some((entry) => entry === `${COOKIE}=${SYSTEM}`);
}

export function markSystemLocale(): void {
	document.cookie = `${COOKIE}=${SYSTEM}; path=/; max-age=31536000; samesite=lax`;
}
