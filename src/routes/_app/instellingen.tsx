import { useAuth, useUser } from "@clerk/react";
import { fmt } from "@helm/core/i18n";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import { LanguageSetting } from "../../components/LanguageSetting";
import { type Locale, useI18n } from "../../lib/i18n";

export const Route = createFileRoute("/_app/instellingen")({
	component: SettingsPage,
});

/** Instellingen: language and account for now; the other tabs come with APP-1049. */
function SettingsPage() {
	const { messages, locale, setLocale } = useI18n();
	const saveLocale = useMutation(api.profiles.setLocale);
	const { user } = useUser();
	const { signOut } = useAuth();
	const email = user?.primaryEmailAddress?.emailAddress;

	const [saveFailed, setSaveFailed] = useState(false);

	// The profile carries the choice to every device. A failed save puts the
	// saved language back and says so.
	const choose = (next: Locale) => {
		if (next === locale) return;
		const previous = locale;
		setSaveFailed(false);
		setLocale(next);
		saveLocale({ locale: next }).catch(() => {
			setLocale(previous);
			setSaveFailed(true);
		});
	};

	return (
		<>
			<h1 className="m-0 mb-6 text-[22px] font-semibold">
				{messages.settings.title}
			</h1>
			<div className="grid gap-8">
				<LanguageSetting
					value={locale}
					onChange={choose}
					saveFailed={saveFailed}
				/>
				<section className="grid gap-2">
					<h2 className="m-0 mb-1 text-[11px] font-semibold tracking-[0.07em] text-ink-3 uppercase">
						{messages.settings.account.title}
					</h2>
					<div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-line bg-surface px-4 py-3 text-sm">
						<span className="text-ink-2">
							{email ? fmt(messages.auth.signedInAs, { email }) : null}
						</span>
						<button
							type="button"
							onClick={() => void signOut({ redirectUrl: "/sign-in" })}
							className="min-h-9 rounded-[var(--radius-control)] border border-line-2 px-3 font-medium text-ink hover:bg-surface-2"
						>
							{messages.auth.signOut}
						</button>
					</div>
				</section>
			</div>
		</>
	);
}
