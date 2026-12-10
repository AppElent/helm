import { fmt } from "@helm/core/i18n";
import { useId, useRef } from "react";
import { Modal } from "../../components/ui";
import { useHelm, useHelmApi } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { WebhookSecret } from "../settings/WebhookSecret";

/**
 * After an approved setup proposal (APP-1176, choice 2A): the "Webhook
 * toegevoegd" modal, one per new callback ("1 van 2"). The secrets live only
 * in this tab's memory and are dropped as each is saved.
 */
export function SetupSecrets() {
	const snapshot = useHelm();
	const api = useHelmApi();
	const { messages } = useI18n();
	const titleId = useId();
	const secrets = snapshot?.setupSecrets ?? [];
	// "{i} van {n}" counts the batch: n is the most waiting since it was empty.
	const batch = useRef(0);
	if (secrets.length === 0) batch.current = 0;
	batch.current = Math.max(batch.current, secrets.length);
	const [secret] = secrets;
	if (!secret) return null;
	const step = batch.current - secrets.length + 1;
	return (
		<Modal
			open
			onClose={() => undefined}
			labelledBy={titleId}
			dismissable={false}
		>
			<WebhookSecret
				key={secret.connectionId}
				titleId={titleId}
				secret={secret.secret}
				context={[
					batch.current > 1
						? fmt(messages.setup.secretStep, { i: step, n: batch.current })
						: undefined,
					secret.name,
					secret.host,
				]
					.filter(Boolean)
					.join(" · ")}
				onSaved={() => api.dismissSetupSecret(secret.connectionId)}
			/>
		</Modal>
	);
}
