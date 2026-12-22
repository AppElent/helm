import { act, render } from "@testing-library/react-native";
import { createFakeHelmData } from "../../../data/fake-helm-data";
import {
	type HelmActions,
	type HelmData,
	HelmDataProvider,
} from "../../../data/helm-data";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { TriagedList } from "./triaged-list";

jest.mock("expo-router", () => ({ Link: () => null }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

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
