import { deviceRuleMessage, type Section } from "@helm/core/model";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	ANNA,
	agent,
	clearEnv,
	ERIC,
	postAs,
	sessionToken,
	setup,
	setupEnv,
	stubClerkJwks,
} from "../test/helm";
import { api } from "./_generated/api";
import { toBase64 } from "./lib/crypto";

const asker = agent("helm:write");
const delegate = agent("helm:write", ERIC.subject, "client_delegate");
const rules = api.delegation;
const headSha = "a".repeat(40);
const error = (code: string) => ({ data: { code } });
const draft = {
	name: "Design",
	answerer: {
		type: "agent" as const,
		clientId: delegate.client_id,
		name: "Studio",
	},
	match: { sections: ["design"] as Section[], maxTier: "high" as const },
	allowHighMerge: false,
};
beforeEach(() => {
	setupEnv();
	stubClerkJwks();
});
afterEach(() => {
	clearEnv();
	vi.unstubAllGlobals();
});

async function fixture(overrides: Record<string, unknown> = {}) {
	const t = setup();
	const owner = t.withIdentity(ERIC);
	const client = t.withIdentity(delegate);
	const own = await postAs(t, delegate, {
		dedupeKey: "delegate",
		agent: "Studio",
	});
	const { item } = await postAs(t, asker, { kind: "design", ...overrides });
	const args = {
		itemId: item.id,
		itemVersion: item.updatedAt,
		choiceIndex: 0,
		reason: "Fits the brief.",
	};
	return { t, owner, client, own, item, args };
}

it("keeps all rule operations app-only and isolated by owner", async () => {
	const { t, owner, client } = await fixture();
	expect(await owner.query(rules.options, {})).toMatchObject({
		agents: expect.arrayContaining([
			{ clientId: delegate.client_id, name: "Studio" },
		]),
		apps: ["helm"],
	});
	const id = await owner.action(rules.save, draft);
	for (const [actor, code] of [
		[t, "signInRequired"],
		[client, "connectedAppRefused"],
	] as const) {
		for (const fn of [rules.list, rules.options] as const)
			await expect(actor.query(fn, {})).rejects.toMatchObject(error(code));
		await expect(actor.action(rules.save, draft)).rejects.toMatchObject(
			error(code),
		);
		await expect(
			actor.action(rules.setEnabled, { id, enabled: false, updatedAt: 1 }),
		).rejects.toMatchObject(error(code));
		await expect(actor.mutation(rules.remove, { id })).rejects.toMatchObject(
			error(code),
		);
	}
	const other = t.withIdentity(ANNA);
	expect(await other.query(rules.list, {})).toEqual([]);
	await expect(other.mutation(rules.remove, { id })).rejects.toMatchObject(
		error("notFound"),
	);
	await expect(
		other.action(rules.save, { ...draft, id }),
	).rejects.toMatchObject(error("notFound"));
	await expect(
		owner.action(rules.save, { ...draft, name: " design " }),
	).rejects.toMatchObject(error("nameTaken"));
});

it("validates the agent, askers, wait, name and sections", async () => {
	const { owner } = await fixture();
	const timer = { type: "default" as const, afterMinutes: 30 };
	for (const patch of [
		{ name: " " },
		{ answerer: { ...draft.answerer, clientId: "unknown" } },
		{ match: { ...draft.match, askers: ["unknown"] } },
		{ match: { ...draft.match, sections: [] } },
		...[29, 30.5, 10081].map((afterMinutes) => ({
			answerer: { ...timer, afterMinutes },
		})),
		...(["merge", "release"] as const).map((section) => ({
			answerer: timer,
			match: { ...draft.match, sections: [section] },
		})),
	]) {
		await expect(
			owner.action(rules.save, { ...draft, ...patch }),
		).rejects.toMatchObject(error("invalidInput"));
	}
	await owner.action(rules.save, { ...draft, answerer: timer });
});

it("audits refusals, honors the oldest matching rule and keeps deleted-rule history", async () => {
	const { t, owner, client, args, own } = await fixture();
	await expect(t.action(rules.answerForUser, args)).rejects.toMatchObject(
		error("signInRequired"),
	);
	await expect(
		t.withIdentity(agent("helm:read")).action(rules.answerForUser, args),
	).rejects.toMatchObject(error("connectedAppReadOnly"));
	await expect(owner.action(rules.answerForUser, args)).rejects.toMatchObject(
		error("connectedAppRefused"),
	);
	await expect(client.action(rules.answerForUser, args)).rejects.toMatchObject(
		error("delegateNotAllowed"),
	);
	await expect(
		client.action(rules.answerForUser, {
			...args,
			itemId: own.item.id,
			itemVersion: own.item.updatedAt,
		}),
	).rejects.toMatchObject(error("delegateOwnItem"));
	await expect(
		t
			.withIdentity(agent("helm:write", ANNA.subject))
			.action(rules.answerForUser, args),
	).rejects.toMatchObject(error("notFound"));
	const id = await owner.action(rules.save, draft);
	const [rule] = await owner.query(rules.list, {});
	await owner.action(rules.setEnabled, {
		id,
		updatedAt: rule.updatedAt,
		enabled: false,
	});
	await expect(client.action(rules.answerForUser, args)).rejects.toMatchObject(
		error("delegateNotAllowed"),
	);
	await expect(
		owner.action(rules.setEnabled, {
			id,
			updatedAt: rule.updatedAt,
			enabled: true,
		}),
	).rejects.toMatchObject(error("itemChanged"));
	const [disabled] = await owner.query(rules.list, {});
	await owner.action(rules.setEnabled, {
		id,
		updatedAt: disabled.updatedAt,
		enabled: true,
	});
	await owner.action(rules.save, { ...draft, name: "Another" });
	await expect(
		client.action(rules.answerForUser, { ...args, reason: " " }),
	).rejects.toMatchObject(error("invalidInput"));
	const answer = await client.action(rules.answerForUser, args);
	expect(answer.rule?.id).toBe(id);
	await expect(client.action(rules.answerForUser, args)).rejects.toMatchObject(
		error("itemClosed"),
	);
	await owner.mutation(rules.remove, { id });
	const history = await owner.query(api.items.get, { itemId: args.itemId });
	expect(history.answer?.rule).toBeUndefined();
	expect(history.answer?.delegate?.name).toBe("Studio");
	expect(history.answer?.choice).toBe("Helm");
	const audit = await t.run((ctx) => ctx.db.query("audit").collect());
	expect(audit).toContainEqual(
		expect.objectContaining({
			action: "delegateRefused",
			detail: "delegateOwnItem",
		}),
	);
});

it("filters by app, asker, tier and section and excludes internal kinds and non-MCP posts", async () => {
	const { t, owner, client, args } = await fixture();
	await owner.action(rules.save, {
		...draft,
		match: {
			...draft.match,
			apps: ["Helm"],
			askers: [asker.client_id],
			maxTier: "med",
		},
	});
	for (const patch of [
		{ tier: "high" as const },
		{ tier: undefined },
		{ section: "feedback" as const },
		{ appKey: "other" },
		{ origin: { type: "mcp" as const, clientId: "another" } },
		{ origin: { type: "app" as const } },
		{ kind: "setup" as const },
		{ kind: "ruleReview" as const },
		{ kind: "release" as const },
	]) {
		await t.run((ctx) =>
			ctx.db.patch(args.itemId, {
				tier: "med",
				appKey: "helm",
				origin: { type: "mcp", clientId: asker.client_id },
				section: "design",
				kind: "design",
				...patch,
			}),
		);
		await expect(
			client.action(rules.answerForUser, args),
		).rejects.toMatchObject(error("delegateNotAllowed"));
	}
	await expect(postAs(t, asker, { kind: "ruleReview" })).rejects.toMatchObject(
		error("invalidInput"),
	);
});

it("rejects reordered merge options even when the reviewed head is unchanged", async () => {
	const { t, owner, client, args } = await fixture({
		kind: "merge",
		tier: "low",
		refs: [{ kind: "pr", provider: "github", externalId: "A/B#1", headSha }],
		options: [{ label: "Stop" }, { label: "Merge", merges: true }],
	});
	await owner.action(rules.save, {
		...draft,
		match: { ...draft.match, sections: ["merge"] },
		sessionToken: await sessionToken({}),
	});
	const { itemId } = args;
	const reviewed = await client.query(api.items.get, { itemId });
	const decision = { ...args, headSha, itemVersion: reviewed.item.updatedAt };
	const changed = await t.withIdentity(asker).mutation(api.items.update, {
		itemId,
		patch: { options: [{ label: "Merge", merges: true }, { label: "Stop" }] },
	});
	await expect(
		client.action(rules.answerForUser, decision),
	).rejects.toMatchObject(error("itemChanged"));
	expect(await client.query(api.items.get, { itemId })).toMatchObject({
		item: { status: "open" },
		answer: null,
		deliveries: [],
	});
	expect(await t.run((ctx) => ctx.db.query("audit").collect())).toContainEqual(
		expect.objectContaining({
			action: "delegateRefused",
			itemId,
			detail: "itemChanged",
		}),
	);
	expect(changed.updatedAt).toBeGreaterThan(reviewed.item.updatedAt);
	const answer = await client.action(rules.answerForUser, {
		...args,
		headSha,
		itemVersion: changed.updatedAt,
		choiceIndex: 1,
	});
	expect(answer.choice).toBe("Stop");
});

it.each(["high", undefined])(
	"protects merges with tier %s, including on re-enable",
	async (tier) => {
		const { owner, client, args } = await fixture({
			kind: "merge",
			tier,
			refs: [{ kind: "pr", provider: "github", externalId: "A/B#1", headSha }],
			options: [{ label: "Merge", merges: true }, { label: "Stop" }],
		});
		const merge = {
			...draft,
			match: { ...draft.match, sections: ["merge"] as Section[] },
		};
		await expect(owner.action(rules.save, merge)).rejects.toMatchObject(
			error("recentSignInRequired"),
		);
		const token = await sessionToken({});
		const id = await owner.action(rules.save, {
			...merge,
			sessionToken: token,
		});
		await expect(
			client.action(rules.answerForUser, { ...args, headSha: "b".repeat(40) }),
		).rejects.toMatchObject(error("headMoved"));
		await expect(
			client.action(rules.answerForUser, { ...args, headSha }),
		).rejects.toMatchObject(error("delegateNotAllowed"));
		const version = async () =>
			(await owner.query(rules.list, {}))[0].updatedAt;
		await owner.action(rules.setEnabled, {
			id,
			updatedAt: await version(),
			enabled: false,
		});
		await expect(
			owner.action(rules.setEnabled, {
				id,
				updatedAt: await version(),
				enabled: true,
			}),
		).rejects.toMatchObject(error("recentSignInRequired"));
		await owner.action(rules.save, {
			...merge,
			id,
			updatedAt: await version(),
			sessionToken: token,
			allowHighMerge: true,
		});
		await owner.action(rules.setEnabled, {
			id,
			updatedAt: await version(),
			enabled: true,
			sessionToken: token,
		});
		expect(
			(await client.action(rules.answerForUser, { ...args, headSha })).headSha,
		).toBe(headSha);
	},
);

it("binds a device approval to the draft and prevents replay after deletion", async () => {
	const { owner } = await fixture();
	const keys = await crypto.subtle.generateKey(
		{ name: "ECDSA", namedCurve: "P-256" },
		true,
		["sign", "verify"],
	);
	const installationId = "phone";
	await owner.mutation(api.devices.register, {
		installationId,
		name: "iPhone",
	});
	await owner.action(api.devices.setDeviceKey, {
		installationId,
		publicKey: toBase64(
			new Uint8Array(await crypto.subtle.exportKey("spki", keys.publicKey)),
		),
		sessionToken: await sessionToken({}),
	});
	const args = {
		...draft,
		match: { ...draft.match, sections: ["release"] as Section[] },
	};
	const signedAt = Date.now();
	const data = new TextEncoder().encode(deviceRuleMessage(args, signedAt));
	const signature = toBase64(
		new Uint8Array(
			await crypto.subtle.sign(
				{ name: "ECDSA", hash: "SHA-256" },
				keys.privateKey,
				data,
			),
		),
	);
	const proof = { installationId, signedAt, signature };
	await expect(
		owner.action(rules.save, { ...args, name: "Other", proof }),
	).rejects.toMatchObject(error("deviceSignatureInvalid"));
	const id = await owner.action(rules.save, { ...args, proof });
	await owner.mutation(rules.remove, { id });
	await expect(
		owner.action(rules.save, { ...args, proof }),
	).rejects.toMatchObject(error("recentSignInRequired"));
});

it("reads a bounded picker, and still knows an agent past it whose post was answered", async () => {
	const { t, owner, own } = await fixture();
	// Enough large newer posts by another agent to spend the picker's read
	// budget push the delegate out of it.
	for (let batch = 0; batch < 10; batch++)
		await t.run(async (ctx) => {
			const item = await ctx.db.get(own.item.id);
			if (!item || item.origin.type !== "mcp") throw new Error("missing item");
			const { _id, _creationTime, ...fields } = item;
			for (let k = 0; k < 20; k++) {
				const i = batch * 20 + k;
				await ctx.db.insert("items", {
					...fields,
					details: "€".repeat(20000),
					summary: "€".repeat(4000),
					origin: { ...item.origin, clientId: asker.client_id, agent: "Other" },
					dedupeKey: `newer-${i}`,
					createdAt: item.createdAt + (i + 1) * 1000,
				});
			}
		});
	const { agents } = await owner.query(rules.options, {});
	expect(agents.map((a) => a.clientId)).not.toContain(delegate.client_id);
	await expect(owner.action(rules.save, draft)).rejects.toMatchObject(
		error("invalidInput"),
	);
	// Once one of its posts was answered, the delegate is known again.
	await t.run((ctx) =>
		ctx.db.insert("answers", {
			owner: ERIC.subject,
			itemId: own.item.id,
			choice: "A",
			choiceIndex: 0,
			via: "app",
			at: Date.now(),
			waiting: false,
			clientId: delegate.client_id,
		}),
	);
	expect(await owner.action(rules.save, draft)).toBeTruthy();
});
