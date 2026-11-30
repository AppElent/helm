import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { modules } from "./convexModules";

const ISSUER = "https://clerk.test";

export const ERIC = { subject: "user_eric", issuer: ISSUER };
export const ANNA = { subject: "user_anna", issuer: ISSUER };
export const STRANGER = { subject: "user_stranger", issuer: ISSUER };

/** Eric's agent: a Clerk OAuth token with the given scopes. */
export function agent(
	scope: string,
	subject = "user_eric",
	clientId = "client_t3",
) {
	return { subject, issuer: ISSUER, client_id: clientId, scope };
}

/** Eric's app session, signed in `minutes` ago (Clerk `fva`). */
export function recentEric(minutes = 1) {
	return { ...ERIC, fva: [minutes, -1] };
}

/** 32 zero-free test bytes, base64. */
export const TEST_ENCRYPTION_KEY = btoa(
	String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i + 1)),
);

export function setupEnv() {
	process.env.HELM_ALLOWED_USER_IDS = "user_eric, user_anna";
	process.env.HELM_ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
}

export function clearEnv() {
	delete process.env.HELM_ALLOWED_USER_IDS;
	delete process.env.HELM_ENCRYPTION_KEY;
}

export function setup() {
	return convexTest(schema, modules);
}

export type T = ReturnType<typeof setup>;

/** A decision item as an agent posts it. */
export function decision(overrides: Record<string, unknown> = {}) {
	return {
		dedupeKey: "app-1:choice",
		kind: "choice" as const,
		title: "Pick a name",
		why: "Only you decide names.",
		question: "Which name?",
		options: [{ label: "Helm", consequence: "Keep it" }, { label: "Rudder" }],
		recommended: 0,
		app: "Helm",
		...overrides,
	};
}

export async function postAs(
	t: T,
	identity: Parameters<T["withIdentity"]>[0],
	overrides: Record<string, unknown> = {},
) {
	return await t
		.withIdentity(identity)
		.action(api.items.post, decision(overrides) as never);
}
