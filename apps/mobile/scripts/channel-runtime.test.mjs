import { spawnSync } from "node:child_process";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ spawnSync: vi.fn() }));

const original = process.argv;
afterEach(() => {
	process.argv = original;
	vi.restoreAllMocks();
	vi.resetModules();
});

async function check(branches) {
	process.argv = ["node", "channel-runtime.mjs", "preview"];
	const log = vi.spyOn(console, "log").mockImplementation(() => {});
	spawnSync.mockImplementation((_, args, { env }) => {
		expect(env.APP_VARIANT).toBe("preview");
		const ok = (value) => ({ status: 0, stdout: JSON.stringify(value) });
		switch (args[2]) {
			case "channel:view":
				if (!branches)
					return {
						status: 1,
						stderr: "Could not find channel with the name preview",
					};
				return ok({
					currentPage: { updateBranches: branches.map((name) => ({ name })) },
				});
			case "fingerprint:generate":
				return ok({ hash: "preview-runtime" });
			case "update:list":
				expect(args.slice(3, 7)).toEqual([
					"--branch",
					"release-candidate",
					"--runtime-version",
					"preview-runtime",
				]);
				return ok({ currentPage: [{ platforms: ["ios"] }] });
			case "build:list":
				expect(args).toContain("preview-runtime");
				return ok([]);
			default:
				throw new Error("Unexpected command");
		}
	});
	await import("./channel-runtime.mjs");
	return log.mock.calls.at(-1)[0];
}

it("checks the mapped branch using the channel's variant", async () => {
	expect(await check(["release-candidate"])).toContain(
		"publishing to `preview`",
	);
});

it("requires a rebuild for an unseeded channel without a build", async () => {
	expect(await check(null)).toContain("rebuild `preview-internal`");
});

it("stops rather than guessing which rollout branch receives an update", async () => {
	await expect(check(["a", "b"])).rejects.toThrow("Multiple branches");
});
