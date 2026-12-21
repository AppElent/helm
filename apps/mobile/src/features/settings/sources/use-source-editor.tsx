import type { Connection } from "@helm/core/connections";
import { cleanDraft, isDirty } from "@helm/core/source-draft";
import type {
	SourceCatalog,
	SourceDraft,
	SourceTest,
	SourceView,
} from "@helm/core/sources";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	useConnections,
	useHelmActions,
	useSources,
} from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import {
	blankDraft,
	exampleByKey,
	exampleDraft,
	sourceDraft,
	testFailure,
} from "./source-draft";

/**
 * One draft per editing session (docs/standards/editors.md): the form (V5),
 * its pickers (V7) and the test sheet (V6) all read and write it here. The
 * `bron` route layout creates it once, so pushing a picker keeps the draft.
 */

export type TestState =
	| { status: "idle" }
	| { status: "loading" }
	| { status: "done"; result: SourceTest; at: number; draft: string }
	| { status: "failed"; failure: "revoked" | "invalid" | "failed" };

export type SourceEditor = {
	connectionId: string;
	connection: Connection | undefined;
	/** The saved source being edited; undefined for a new one. */
	source: SourceView | undefined;
	isNew: boolean;
	/** Null until an existing source has loaded. */
	draft: SourceDraft | null;
	initial: SourceDraft | null;
	setDraft(update: (draft: SourceDraft) => SourceDraft): void;
	dirty: boolean;
	catalog: SourceCatalog | undefined;
	catalogFailure: "revoked" | "invalid" | "failed" | undefined;
	test: TestState;
	runTest(): void;
	save(): Promise<void>;
	remove(): Promise<void>;
};

const Context = createContext<SourceEditor | null>(null);

export function SourceEditorProvider({
	connectionId,
	sourceId,
	example,
	children,
}: {
	connectionId: string;
	sourceId?: string;
	/** A `SOURCE_EXAMPLES` key that prefills a new source. */
	example?: string;
	children: ReactNode;
}) {
	const t = useMessages();
	const actions = useHelmActions();
	const connection = useConnections()?.connections.find(
		(candidate) => candidate.id === connectionId,
	);
	const sources = useSources();
	const source = sourceId
		? sources?.find((candidate) => candidate.id === sourceId)
		: undefined;

	const start = (): SourceDraft | null => {
		if (sourceId) return source ? sourceDraft(source) : null;
		const found = exampleByKey(example);
		return found
			? exampleDraft(found, t.sources.examples[found.key].name)
			: blankDraft();
	};
	const [initial, setInitial] = useState<SourceDraft | null>(start);
	const [draft, setDraftState] = useState<SourceDraft | null>(initial);
	// An existing source may still be loading when the form opens.
	if (initial === null && source) {
		const loaded = sourceDraft(source);
		setInitial(loaded);
		setDraftState(loaded);
	}

	const [catalog, setCatalog] = useState<SourceCatalog>();
	const [catalogFailure, setCatalogFailure] =
		useState<SourceEditor["catalogFailure"]>();
	useEffect(() => {
		let cancelled = false;
		actions
			.sourceOptions(connectionId)
			.then((result) => {
				if (!cancelled) setCatalog(result);
			})
			.catch((error: unknown) => {
				if (!cancelled) setCatalogFailure(testFailure(error));
			});
		return () => {
			cancelled = true;
		};
	}, [actions, connectionId]);

	const [test, setTest] = useState<TestState>({ status: "idle" });
	const testRun = useRef(0);
	const latest = useRef(draft);
	latest.current = draft;

	const runTest = useCallback(() => {
		const current = latest.current;
		if (!current) return;
		const run = ++testRun.current;
		const rule = cleanDraft(current);
		setTest({ status: "loading" });
		actions
			.testSource({
				connectionId,
				section: rule.section,
				filter: rule.filter,
				unsure: rule.unsure,
				fields: rule.fields,
			})
			.then((result) => {
				if (run === testRun.current)
					setTest({
						status: "done",
						result,
						at: Date.now(),
						draft: JSON.stringify(rule),
					});
			})
			.catch((error: unknown) => {
				if (run === testRun.current)
					setTest({ status: "failed", failure: testFailure(error) });
			});
	}, [actions, connectionId]);

	const value = useMemo<SourceEditor>(
		() => ({
			connectionId,
			connection,
			source,
			isNew: !sourceId,
			draft,
			initial,
			setDraft: (update) =>
				setDraftState((current) => (current ? update(current) : current)),
			dirty: Boolean(initial && draft && isDirty(initial, draft)),
			catalog,
			catalogFailure,
			test,
			runTest,
			async save() {
				if (!draft) return;
				await actions.saveSource({
					...cleanDraft(draft),
					sourceId,
					connectionId,
				});
				// Saved: leaving no longer asks to discard.
				setInitial(draft);
			},
			async remove() {
				if (sourceId) await actions.removeSource(sourceId);
				if (draft) setInitial(draft);
			},
		}),
		[
			actions,
			catalog,
			catalogFailure,
			connection,
			connectionId,
			draft,
			initial,
			runTest,
			source,
			sourceId,
			test,
		],
	);
	return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSourceEditor(): SourceEditor {
	const value = useContext(Context);
	if (!value)
		throw new Error("useSourceEditor must be used within SourceEditorProvider");
	return value;
}
