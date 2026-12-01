import { errorMessage } from "@helm/core/errors";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useAction } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { PrimaryButton, StatusScreen } from "../../components/StatusScreen";
import { oauthRedirectUri } from "../../lib/helm/convex";
import { useI18n } from "../../lib/i18n";

const PROVIDERS = ["linear", "github"] as const;
type Provider = (typeof PROVIDERS)[number];

/**
 * Where Linear or GitHub sends the user back after "+ Verbinding". The
 * origin and path are fixed with the OAuth apps (`OAUTH_ORIGINS` in
 * `convex/lib/oauth.ts`). Finishes the flow, then opens Verbindingen.
 */
export const Route = createFileRoute("/_app/connections/$provider/callback")({
	validateSearch: (search: Record<string, unknown>) => ({
		code: typeof search.code === "string" ? search.code : "",
		state: typeof search.state === "string" ? search.state : "",
	}),
	component: OAuthCallback,
});

function OAuthCallback() {
	const { provider } = Route.useParams();
	const { code, state } = Route.useSearch();
	const complete = useAction(api.connections.oauthComplete);
	const navigate = useNavigate();
	const { messages } = useI18n();
	const [failure, setFailure] = useState<string | null>(null);
	const started = useRef(false);

	useEffect(() => {
		if (started.current) return;
		started.current = true;
		if (!(PROVIDERS as readonly string[]).includes(provider) || !code) {
			setFailure(messages.serverErrors.invalidInput);
			return;
		}
		complete({
			provider: provider as Provider,
			code,
			state,
			redirectUri: oauthRedirectUri(
				window.location.origin,
				provider as Provider,
			),
		})
			.then(() =>
				navigate({
					to: "/instellingen",
					search: { tab: "connections" },
					replace: true,
				}),
			)
			.catch((caught) =>
				setFailure(errorMessage(messages, caught, messages.common.error)),
			);
	}, [provider, code, state, complete, navigate, messages]);

	if (!failure)
		return <StatusScreen title={messages.prefs.connections.connecting} busy />;
	return (
		<StatusScreen
			title={messages.prefs.connections.connectFailed}
			body={failure}
			action={
				<PrimaryButton
					onClick={() =>
						void navigate({
							to: "/instellingen",
							search: { tab: "connections" },
						})
					}
				>
					{messages.nav.settings}
				</PrimaryButton>
			}
		/>
	);
}
