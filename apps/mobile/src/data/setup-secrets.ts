import type { SetupSecret } from "@helm/core/setup";
import { useSyncExternalStore } from "react";

/**
 * The signing secrets of callbacks an approved setup proposal just added
 * (APP-1176, choice 2A). Shown once in the "Webhook toegevoegd" sheet, one
 * per callback, then dropped. Only in memory: never stored on the phone.
 *
 * The queue belongs to one signed-in account (the auth standard's
 * account-specific state): `bindSetupSecrets` follows the session, and
 * binding another account, or none on sign-out, empties it. Secrets for an
 * account that is no longer bound, such as an approval that answers after
 * sign-out, are dropped.
 */
type Queue = { owner: string | null; secrets: SetupSecret[] };

const NONE: SetupSecret[] = [];
let queue: Queue = { owner: null, secrets: NONE };
const listeners = new Set<() => void>();

function emit() {
	for (const listener of listeners) listener();
}

/** Ties the queue to the signed-in account; another account or `null` empties it. */
export function bindSetupSecrets(owner: string | null) {
	if (queue.owner === owner) return;
	queue = { owner, secrets: NONE };
	emit();
}

/** Queues secrets for `owner`, only while that account is the bound one. */
export function addSetupSecrets(
	owner: string | null | undefined,
	added: SetupSecret[],
) {
	if (!owner || owner !== queue.owner || added.length === 0) return;
	queue = { owner, secrets: [...queue.secrets, ...added] };
	emit();
}

export function dismissSetupSecret(connectionId: string) {
	queue = {
		...queue,
		secrets: queue.secrets.filter((s) => s.connectionId !== connectionId),
	};
	emit();
}

/** The secrets waiting for `owner`; none when another account is bound. */
export function getSetupSecrets(
	owner: string | null | undefined,
): SetupSecret[] {
	return owner && queue.owner === owner ? queue.secrets : NONE;
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function useSetupSecrets(
	owner: string | null | undefined,
): SetupSecret[] {
	return useSyncExternalStore(subscribe, () => getSetupSecrets(owner));
}
