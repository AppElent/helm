import { createFileRoute } from "@tanstack/react-router";
import { PrivacyPolicy } from "../features/privacy/PrivacyPolicy";

/** Public, outside `_app`: readable before signing in (APP-1953). */
export const Route = createFileRoute("/privacy")({
	head: () => ({ meta: [{ title: "Privacy · Helm" }] }),
	component: PrivacyPolicy,
});
