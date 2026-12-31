import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	deployedCommit,
	parseHotfix,
	selectCandidate,
	soakedCommit,
} from "./production-candidate.mjs";

const SHA = "a".repeat(40);

describe("parseHotfix", () => {
	it("reads no input as a daily run", () => {
		expect(parseHotfix("", "")).toBeNull();
		expect(parseHotfix(undefined, undefined)).toBeNull();
	});

	it("accepts release/<version> with the approved commit", () => {
		expect(parseHotfix("release/1.12.0", SHA)).toEqual({
			ref: "release/1.12.0",
			sha: SHA,
		});
	});

	it("accepts an uppercase approved commit as its lowercase name", () => {
		expect(parseHotfix("release/1.12.0", SHA.toUpperCase())).toEqual({
			ref: "release/1.12.0",
			sha: SHA.toLowerCase(),
		});
	});

	it.each([
		"main",
		"release/1.0",
		"release/1.0.0-rc.1",
		"release/v1.0.0",
		"refs/heads/release/1.0.0",
		"release/1.0.0\n",
		" release/1.0.0",
		"release/1.0.0; rm -rf .",
		"--upload-pack=x",
	])("refuses ref %j", (ref) => {
		expect(() => parseHotfix(ref, SHA)).toThrow("Invalid ref");
	});

	it("refuses a hotfix without a full commit, and a commit without a ref", () => {
		expect(() => parseHotfix("release/1.0.0", "")).toThrow("Invalid sha");
		expect(() => parseHotfix("release/1.0.0", "aaaaaaa")).toThrow(
			"Invalid sha",
		);
		expect(() => parseHotfix("", SHA)).toThrow("Invalid ref");
	});
});

describe("soakedCommit", () => {
	const now = Date.parse("2026-12-16T06:23:00Z");
	const pick = (groups) =>
		soakedCommit(([command, group]) => {
			if (command === "update:list") {
				return {
					currentPage: groups.map(({ rollback }, index) => ({
						group: String(index),
						isRollBackToEmbedded: Boolean(rollback),
					})),
				};
			}
			const { at, commit } = groups[Number(group)];
			return [{ platform: "ios", createdAt: at, gitCommitHash: commit }];
		}, now);

	it("takes the newest update that is at least 24 hours old", () => {
		expect(
			pick([
				{ at: "2026-12-15T06:23:01Z", commit: "fresh" },
				{ at: "2026-12-15T06:23:00Z", commit: "soaked" },
				{ at: "2026-12-10T06:00:00Z", commit: "older" },
			]),
		).toBe("soaked");
	});

	it("finds nothing when every update is too fresh, or there is none", () => {
		expect(pick([{ at: "2026-12-16T06:00:00Z", commit: "fresh" }])).toBeNull();
		expect(pick([])).toBeNull();
	});

	it("does not look behind a rollback", () => {
		expect(
			pick([
				{ rollback: true },
				{ at: "2026-12-10T06:00:00Z", commit: "rolled back" },
			]),
		).toBeNull();
	});
});

describe("deployedCommit", () => {
	const api = (states) => (path) => {
		const id = path.match(/^deployments\/(\d+)\//)?.[1];
		return id
			? [{ state: states[id] }]
			: states.map((_, index) => ({ id: index, sha: `commit-${index}` }));
	};

	it("takes the newest deploy that succeeded", () => {
		expect(deployedCommit(api(["failure", "success", "success"]))).toBe(
			"commit-1",
		);
	});

	it("stops when none succeeded", () => {
		expect(() => deployedCommit(api(["failure"]))).toThrow(
			"No successful production deploy",
		);
	});
});

describe("selectCandidate", () => {
	let root;
	let repo;
	const git = (...args) =>
		execFileSync("git", args, {
			cwd: repo,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		}).trim();
	/** Commits `files` on the current branch and returns the commit. */
	const commit = (files) => {
		for (const [path, content] of Object.entries(files)) {
			mkdirSync(dirname(join(repo, path)), { recursive: true });
			writeFileSync(join(repo, path), content);
		}
		git("add", "-A");
		git("commit", "-qm", "change");
		return git("rev-parse", "HEAD");
	};
	const app = (content) => commit({ "apps/mobile/app.ts": content });
	const push = () => git("push", "-q", "origin", "HEAD");
	const daily = (soaked, deployed = git("rev-parse", "main")) =>
		selectCandidate({
			cwd: join(repo, "apps/mobile"),
			findSoaked: () => soaked,
			findDeployed: () => deployed,
		});
	const hotfix = (sha, deployed = git("rev-parse", "main")) =>
		selectCandidate({
			ref: "release/0.2.0",
			sha,
			cwd: join(repo, "apps/mobile"),
			findSoaked: () => {
				throw new Error("a hotfix does not soak");
			},
			findDeployed: () => deployed,
		});

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "helm-candidate-"));
		repo = join(root, "repo");
		execFileSync("git", ["init", "-q", "--bare", join(root, "origin")]);
		execFileSync("git", ["init", "-q", "-b", "main", repo]);
		git("config", "user.name", "Test");
		git("config", "user.email", "test@example.com");
		git("config", "commit.gpgsign", "false");
		git("remote", "add", "origin", join(root, "origin"));
		commit({
			"apps/mobile/app.json": JSON.stringify({ expo: { version: "0.2.0" } }),
		});
		push();
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	describe("daily", () => {
		it("publishes a soaked commit, also before any tag exists", () => {
			const soaked = app("one");
			push();
			const result = daily(soaked);
			expect(result).toMatchObject({ commit: soaked, ref: "" });
			expect(result.label).toMatch(
				new RegExp(`^0\\.2\\.0 · \\d+ [a-z]{3} · ${soaked.slice(0, 7)}$`),
			);
		});

		it("skips when nothing soaked", () => {
			expect(daily(null).commit).toBeUndefined();
		});

		it("skips a commit that is not on main, known here or not", () => {
			git("switch", "-qc", "side");
			expect(daily(app("side")).summary).toContain("not on `main`");
			expect(daily(SHA).summary).toContain("not on `main`");
		});

		it("skips a commit production already has", () => {
			const soaked = app("one");
			app("two");
			git("tag", "ota-production");
			push();
			expect(daily(soaked).summary).toContain("production already has it");
		});

		it("publishes when the app changed since the last publish", () => {
			git("tag", "ota-production");
			const soaked = app("one");
			push();
			expect(daily(soaked).commit).toBe(soaked);
		});

		it("never goes back behind the newest store build", () => {
			git("tag", "ota-production");
			git("tag", "v0.9.0");
			const soaked = app("one");
			app("two");
			git("tag", "v0.10.0");
			push();
			expect(daily(soaked).summary).toContain("store build already has it");
		});

		it("publishes a change to the OTA label, which the app bundles", () => {
			git("tag", "ota-production");
			const soaked = commit({ "docs/standards/releases/ota-label.mjs": "new" });
			push();
			expect(daily(soaked).commit).toBe(soaked);
		});

		it("skips when the app bundles nothing new", () => {
			git("tag", "ota-production");
			const soaked = commit({ "src/web.ts": "web" });
			push();
			expect(daily(soaked).summary).toContain("nothing the app bundles");
		});

		it("skips until the production backend has the commit", () => {
			const before = git("rev-parse", "HEAD");
			const soaked = app("one");
			push();
			expect(daily(soaked, before).summary).toContain("production backend");
		});

		it("keeps a published hotfix until main says it has the fix", () => {
			git("switch", "-qc", "release/0.2.0");
			const live = app("fix");
			git("tag", "-am", "annotated", "ota-production");
			git("switch", "-q", "main");
			const before = app("other work");
			const after = commit({ ".github/landed-production-hotfix": `${live}\n` });
			push();
			expect(daily(before).summary).toContain(
				`production runs hotfix \`${live}`,
			);
			expect(daily(after).commit).toBe(after);
		});
	});

	describe("hotfix", () => {
		/** main moves on after v0.2.0; the branch has one fix. */
		const branch = (files = { "apps/mobile/app.ts": "fix" }) => {
			git("tag", "v0.2.0");
			app("main moved on");
			push();
			git("switch", "-qc", "release/0.2.0", "v0.2.0");
			const head = commit(files);
			push();
			return head;
		};

		it("publishes the branch head", () => {
			const head = branch();
			expect(hotfix(head)).toMatchObject({
				commit: head,
				ref: "release/0.2.0",
			});
		});

		it("fetches the branch, and refuses a head that was not approved", () => {
			const approved = branch();
			const moved = app("pushed after the yes");
			push();
			git("switch", "-q", "main");
			git("branch", "-qD", "release/0.2.0");
			git("update-ref", "refs/remotes/origin/release/0.2.0", approved);
			expect(() => hotfix(approved)).toThrow("not the approved");
			expect(hotfix(moved).commit).toBe(moved);
		});

		it("refuses a branch that does not exist on origin", () => {
			expect(() => hotfix(SHA)).toThrow("does the branch exist?");
		});

		it("refuses a branch that is not cut from the store build", () => {
			const head = branch();
			git("tag", "-d", "v0.2.0");
			expect(() => hotfix(head)).toThrow("not cut from");
			git("tag", "v0.2.0", "main");
			expect(() => hotfix(head)).toThrow("not cut from");
		});

		it("refuses a branch whose base the production backend lacks", () => {
			const before = git("rev-parse", "HEAD");
			app("released");
			const head = branch();
			expect(() => hotfix(head, before)).toThrow("production backend");
		});

		it("refuses backend changes", () => {
			const head = branch({ "convex/items.ts": "export {}" });
			expect(() => hotfix(head)).toThrow("changes convex/");
		});
	});
});
