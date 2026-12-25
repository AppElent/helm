export type TestCheck = { id: string; scenario: string; expected: string };
export type CheckResult = {
	id: string;
	result: "ok" | "problem";
	comment?: string;
};
export type CheckSnapshot = TestCheck & CheckResult;
export function allOk(checks: TestCheck[]): CheckResult[] {
	return checks.map(({ id }) => ({ id, result: "ok" }));
}
export function overall(results: CheckResult[]) {
	return results.some((r) => r.result === "problem") ? 1 : 0;
}
export function snapshot(
	checks: TestCheck[],
	results: CheckResult[],
): CheckSnapshot[] {
	return checks.map((check, i) => ({ ...check, ...results[i] }));
}

export type Draft = Partial<CheckResult>[];
export function complete(checks: TestCheck[], draft: Draft) {
	const rows: CheckResult[] = [];
	for (const [i, { id }] of checks.entries()) {
		const row = draft[i];
		if (!row?.result) return;
		rows.push({
			id,
			result: row.result,
			comment: row.comment?.trim() || undefined,
		});
	}
	return rows;
}
export function change(draft: Draft, i: number, patch: Partial<CheckResult>) {
	const next = draft.slice();
	next[i] = { ...next[i], ...patch };
	return next;
}
