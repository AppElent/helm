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

const sync = (profile: Profile, deleted: boolean) =>
	renderHook(
		(props: { profile: Profile; deleted: boolean }) =>
			useProfileSync(props.profile, "Eric", props.deleted),
		{ wrapper, initialProps: { profile, deleted } },
	);

beforeEach(() => mockEnsure.mockClear());

it("creates the profile on a first sign-in", async () => {
	await sync(null, false);
	expect(mockEnsure).toHaveBeenCalledTimes(1);
});

it("never creates one for an account that deleted its data (APP-1953)", async () => {
	const view = await sync({ locale: "nl" }, false);
	await view.rerender({ profile: null, deleted: true });
	expect(mockEnsure).not.toHaveBeenCalled();
});
