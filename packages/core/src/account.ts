/**
 * Delete Helm data and export it (APP-1953): the loops both apps run against
 * `account.deleteData` and `account.exportPage`, so web and iOS behave the
 * same. The server does the checks; these only drive it to the end.
 */

/** Where the privacy page sends questions and requests. */
export const PRIVACY_EMAIL = "contact@appelent.nl";

/** The web app's public privacy page; iOS links to it from sign-in too. */
export const PRIVACY_PATH = "/privacy";

export type ExportCursor = { table: string; cursor: string | null };
export type ExportPage = {
	table: string;
	rows: unknown[];
	next: ExportCursor | null;
};

export type AccountExport = {
	app: "helm";
	format: 1;
	exportedAt: string;
	tables: Record<string, unknown[]>;
};

/** More pages than any account can have: a broken cursor ends, not loops. */
const MAX_EXPORT_PAGES = 10_000;

/** Reads every export page and returns the file's content. */
export async function collectAccountExport(
	page: (cursor: ExportCursor | undefined) => Promise<ExportPage>,
	now: Date = new Date(),
): Promise<AccountExport> {
	const tables: Record<string, unknown[]> = {};
	let cursor: ExportCursor | undefined;
	for (let read = 0; read < MAX_EXPORT_PAGES; read++) {
		const result = await page(cursor);
		const rows = tables[result.table] ?? [];
		rows.push(...result.rows);
		tables[result.table] = rows;
		if (!result.next) {
			return {
				app: "helm",
				format: 1,
				exportedAt: now.toISOString(),
				tables,
			};
		}
		cursor = result.next;
	}
	throw new Error("The export did not end.");
}

/** `helm-export-2026-12-21.json`, in the local date. */
export function accountExportFileName(now: Date = new Date()): string {
	const pad = (value: number) => String(value).padStart(2, "0");
	const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	return `helm-export-${day}.json`;
}

/** One call deletes up to 5 000 rows; Helm accounts stay far below this. */
const MAX_DELETE_CALLS = 200;

/**
 * Repeats one deletion call until the server says `done`. Each call gets a
 * fresh session token from `call`, since a token lives about a minute.
 * `onBatch` runs after every call that returned: that batch deleted rows, so
 * a later failure leaves the account partly deleted (APP-1970).
 */
export async function deleteAllAccountData(
	call: () => Promise<{ done: boolean }>,
	onBatch?: () => void,
): Promise<void> {
	for (let round = 0; round < MAX_DELETE_CALLS; round++) {
		const { done } = await call();
		onBatch?.();
		if (done) return;
	}
	throw new Error("Deletion did not finish.");
}
