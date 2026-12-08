import type { SetupSecret } from "@helm/core/setup";
import { useSyncExternalStore } from "react";

/**
 * The signing secrets of callbacks an approved setup proposal just added
 * (APP-1176, choice 2A). Shown once in the "Webhook toegevoegd" sheet, one
 * per callback, then dropped. Only in memory: never stored on the phone.
 */
let secrets: SetupSecret[] = [];
const listeners = new Set<() => void>();

function emit() {
	for (const listener of listeners) listener();
}

export function addSetupSecrets(added: SetupSecret[]) {
	if (added.length === 0) return;
	secrets = [...secrets, ...added];
	emit();
}

export function dismissSetupSecret(connectionId: string) {
	secrets = secrets.filter((s) => s.connectionId !== connectionId);
	emit();
}

export function getSetupSecrets(): SetupSecret[] {
	return secrets;
}

export function useSetupSecrets(): SetupSecret[] {
	return useSyncExternalStore((listener) => {
		listeners.add(listener);
		return () => listeners.delete(listener);
	}, getSetupSecrets);
}
