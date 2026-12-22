import { previewTarget, type RefPreview } from "./ref-preview.ts";

/**
 * The preview the demo and test data (both apps' fakes) answer with: made
 * from the link alone. A link in workspace or owner `elsewhere` has none, like
 * one Helm cannot read.
 */
export function demoPreview(ref: {
	kind: string;
	url: string;
}): RefPreview | null {
	const target = previewTarget(ref);
	if (!target) return null;
	if (target.provider === "linear")
		return target.workspace === "elsewhere"
			? null
			: {
					kind: "issue",
					url: ref.url,
					key: target.key,
					title: "Link preview: first in Helm, then the app",
					state: "In Progress",
					stateType: "started",
					assignee: "Eric Jansen",
					project: "Helm",
					priority: 2,
				};
	return target.owner === "elsewhere"
		? null
		: {
				kind: "pr",
				url: ref.url,
				repo: `${target.owner}/${target.repo}`,
				number: target.number,
				title: "feat: link preview in Helm, then the Linear or GitHub app",
				state: "open",
				checks: "passing",
				review: "approved",
				headSha: "92f9de4a1b2c",
			};
}
