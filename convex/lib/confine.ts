/**
 * The dev test identity's Linear limit (APP-1500). The test identity signs in
 * with Clerk's public test code, and its Linear connection acts as Eric on
 * the whole workspace, so on dev the server keeps it inside one Linear test
 * team: sources must name that team, sync pulls nothing else, and every
 * write first reads the issue's team from Linear.
 *
 * `HELM_TEST_USER_LINEAR_TEAM` pairs the two as `<clerk user id>:<linear team
 * id>`. It lands only on local and dev (env.manifest.ts; a name with
 * `TEST_USER` is refused anywhere else), so other users and other
 * deployments are never confined. The pair cannot be half set: a user with
 * an empty or malformed team id is refused every Linear read and write, and
 * a value that is not a pair (no `:`, or no user id) refuses everyone,
 * because Helm cannot tell whom it was meant for.
 */

const VARIABLE = "HELM_TEST_USER_LINEAR_TEAM";

/** Linear ids are UUIDs. */
const LINEAR_ID =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Null when the user may use Linear as their connection allows. Otherwise
 * the one team they are confined to, or `teamId: null` when the limit is
 * configured without a valid team: refuse every Linear read and write.
 */
export type Confinement = null | { teamId: string | null };

export function linearConfinement(userId: string): Confinement {
	const value = process.env[VARIABLE]?.trim();
	if (!value) return null;
	const at = value.indexOf(":");
	const user = (at < 0 ? value : value.slice(0, at)).trim();
	const team = at < 0 ? "" : value.slice(at + 1).trim();
	if (!user || at < 0) return { teamId: null };
	if (user !== userId) return null;
	return { teamId: LINEAR_ID.test(team) ? team : null };
}

/**
 * Whether a confined user may use a source with this team: only the one
 * they are confined to. Everyone else may use any source.
 */
export function teamAllowed(
	confinement: Confinement,
	team: string | undefined,
): boolean {
	if (!confinement) return true;
	return confinement.teamId !== null && team === confinement.teamId;
}
