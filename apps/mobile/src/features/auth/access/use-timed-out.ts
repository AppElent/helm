import { useEffect, useState } from "react";

/**
 * True once `active` has held for `ms` without a break. A new `attempt`
 * starts the wait again. Only decides when to offer recovery, never access.
 */
export function useTimedOut(active: boolean, ms: number, attempt = 0) {
	const [timedOut, setTimedOut] = useState(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt restarts the wait.
	useEffect(() => {
		setTimedOut(false);
		if (!active) return;
		const timer = setTimeout(() => setTimedOut(true), ms);
		return () => clearTimeout(timer);
	}, [active, ms, attempt]);
	return active && timedOut;
}
