import { act, render } from "@testing-library/react-native";
import { fakeState } from "../../../data/fake-fixtures";
import { createFakeHelmData } from "../../../data/fake-helm-data";
import {
	type HelmActions,
	type HelmData,
	HelmDataProvider,
} from "../../../data/helm-data";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { AnswerQueueProvider } from "../../answer/queue/answer-queue";
import { TriagedList } from "./triaged-list";

jest.mock("expo-router", () => {
	const Pass = ({ children }: { children?: unknown }) => children ?? null;
	const Link = Object.assign(Pass, {
		Trigger: Pass,
		Menu: () => null,
		MenuAction: () => null,
	});
	return { Link };
});
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("expo-network", () => ({
	useNetworkState: () => ({ isConnected: true }),
}));

/** The fake data, with `sourceOptions` counting its reads and failing on cue. */
function counting() {
	const data = createFakeHelmData();
	const reads = { calls: 0, fail: false };
	// One wrapper per actions object, so `actions` stays stable as in the app.
	const wrapped = new WeakMap<HelmActions, HelmActions>();
	const source: HelmData = {
		...data,
		useActions() {
			const actions = data.useActions();
			const known = wrapped.get(actions);
			if (known) return known;
			const counted: HelmActions = {
				...actions,
				async sourceOptions(connectionId) {
					reads.calls += 1;
					if (reads.fail) throw new Error("providerUnreachable");
					return await actions.sourceOptions(connectionId);
				},
			};
			wrapped.set(actions, counted);
			return counted;
		},
	};
	return { source, reads };
}

/** One session (one provider); Triaged mounts, leaves and comes back. */
function Section({ source, shown }: { source: HelmData; shown: boolean }) {
	return (
		<LocaleProvider config={i18nConfig}>
			<HelmDataProvider source={source}>
				{shown ? (
					<TriagedList
						items={[]}
						now={0}
						segment="unsure"
						onSegment={() => undefined}
					/>
				) : null}
			</HelmDataProvider>
		</LocaleProvider>
	);
}

it("reads each connection's catalog once across section switches (APP-1328)", async () => {
	const { source, reads } = counting();
	const view = await render(<Section source={source} shown />);
	await act(async () => {});
	const first = reads.calls;
	expect(first).toBeGreaterThan(0);
	for (let visit = 0; visit < 3; visit++) {
		await view.rerender(<Section source={source} shown={false} />);
		await view.rerender(<Section source={source} shown />);
		await act(async () => {});
	}
	expect(reads.calls).toBe(first);
});

it("reads again after a failed catalog (APP-1328)", async () => {
	const { source, reads } = counting();
	reads.fail = true;
	const view = await render(<Section source={source} shown />);
	await act(async () => {});
	const failed = reads.calls;
	reads.fail = false;
	await view.rerender(<Section source={source} shown={false} />);
	await view.rerender(<Section source={source} shown />);
	await act(async () => {});
	expect(reads.calls).toBe(failed * 2);
	await view.rerender(<Section source={source} shown={false} />);
	await view.rerender(<Section source={source} shown />);
	await act(async () => {});
	expect(reads.calls).toBe(failed * 2);
});

it("starts empty in a new session (APP-1328)", async () => {
	const { source, reads } = counting();
	const first = await render(<Section source={source} shown />);
	await act(async () => {});
	const once = reads.calls;
	await first.unmount();
	await render(<Section source={source} shown />);
	await act(async () => {});
	expect(reads.calls).toBe(once * 2);
});

it("shows a row's issues, and no short ID without one (APP-1993)", async () => {
	const [unsure] = fakeState(0, "default").items.filter(
		(item) => item.id === "it_triaged_unsure",
	);
	if (!unsure) throw new Error("fixture missing");
	const bare = { ...unsure, id: "it_bare", displayId: "a1b2c3", refs: [] };
	const view = await render(
		<LocaleProvider config={i18nConfig}>
			<HelmDataProvider source={createFakeHelmData()}>
				<AnswerQueueProvider>
					<TriagedList
						items={[unsure, bare]}
						now={0}
						segment="unsure"
						onSegment={() => undefined}
					/>
				</AnswerQueueProvider>
			</HelmDataProvider>
		</LocaleProvider>,
	);
	await act(async () => {});
	expect(view.getAllByTestId("row-issues")).toHaveLength(1);
	expect(view.getByText("APP-1040")).toBeTruthy();
	expect(view.queryByText("a1b2c3")).toBeNull();
});
