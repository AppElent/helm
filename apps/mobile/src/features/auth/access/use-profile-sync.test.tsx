import { renderHook } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { useProfileSync } from "./use-profile-sync";

const mockEnsure = jest.fn(() => Promise.resolve(null));
jest.mock("convex/react", () => ({ useMutation: () => mockEnsure }));
jest.mock("expo-localization", () => ({
	getCalendars: () => [{ timeZone: "Europe/Amsterdam" }],
	getLocales: () => [{ languageTag: "nl-NL", languageCode: "nl" }],
}));

type Profile = Parameters<typeof useProfileSync>[0];

const wrapper = ({ children }: { children: ReactNode }) => (
	<LocaleProvider config={i18nConfig}>{children}</LocaleProvider>
);

const sync = (profile: Profile, userId: string) =>
	renderHook(
		(props: { profile: Profile; userId: string }) =>
			useProfileSync(props.profile, "Eric", props.userId),
		{ wrapper, initialProps: { profile, userId } },
	);

beforeEach(() => mockEnsure.mockClear());

it("creates the profile on a first sign-in", async () => {
	const view = await sync(null, "user_eric");
	expect(mockEnsure).toHaveBeenCalledTimes(1);
	expect(view.result.current.deleted).toBe(false);
});

it("does not recreate a profile deleted elsewhere (APP-1953)", async () => {
	const view = await sync({ locale: "nl" }, "user_eric");
	await view.rerender({ profile: null, userId: "user_eric" });
	expect(mockEnsure).not.toHaveBeenCalled();
	expect(view.result.current.deleted).toBe(true);
});

it("still creates one for another account on this phone", async () => {
	const view = await sync({ locale: "nl" }, "user_eric");
	await view.rerender({ profile: null, userId: "user_anna" });
	expect(mockEnsure).toHaveBeenCalledTimes(1);
});
