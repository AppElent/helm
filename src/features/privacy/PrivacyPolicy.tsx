import { PRIVACY_EMAIL } from "@helm/core/account";
import { fmt } from "@helm/core/i18n";
import { Link } from "@tanstack/react-router";
import { HelmMark } from "../../components/HelmMark";
import { useI18n } from "../../lib/i18n";

/**
 * The privacy policy (APP-1953), public: linked from sign-in and from
 * Instellingen, Account, on web and iOS. The text lives in the catalog
 * (`messages/account.ts`), so the iPhone shows the same words.
 */
export function PrivacyPolicy() {
	const { messages, locale } = useI18n();
	const copy = messages.privacy;
	return (
		<main lang={locale} className="min-h-svh bg-bg px-4 py-8 text-ink">
			<article className="mx-auto grid max-w-[680px] gap-6">
				<header className="grid gap-2">
					<Link
						to="/"
						className="flex items-center gap-2 text-sm text-ink-2 no-underline hover:text-ink"
					>
						<span className="text-accent-text">
							<HelmMark size={20} />
						</span>
						{messages.app.name}
					</Link>
					<h1 className="m-0 text-[26px] leading-8 font-semibold">
						{copy.title}
					</h1>
					<p className="m-0 text-[13px] text-ink-3">{copy.updated}</p>
				</header>
				{copy.sections.map((section) => (
					<section key={section.title} className="grid gap-2">
						<h2 className="m-0 text-[17px] font-semibold">{section.title}</h2>
						{section.paragraphs.map((paragraph) => (
							<p
								key={paragraph}
								className="m-0 text-[14.5px] leading-6 text-ink-2"
							>
								{fmt(paragraph, { email: PRIVACY_EMAIL })}
							</p>
						))}
					</section>
				))}
			</article>
		</main>
	);
}
