// Clerk on the shared AppElent instance; the `convex` JWT template issues the
// tokens. CLERK_JWT_ISSUER_DOMAIN is set per deployment (env.manifest.ts).
export default {
	providers: [
		{
			domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
			applicationID: "convex",
		},
	],
};
