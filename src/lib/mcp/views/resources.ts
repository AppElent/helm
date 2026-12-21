import { VIEW_HTML, VIEW_PLACEHOLDER } from "virtual:helm-mcp-views";
import {
	RESOURCE_MIME_TYPE,
	registerAppResource,
} from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import type { ToolContext } from "../tools/define";
import { VIEW_NAMES, type ViewName, viewUri } from "./types";

const VIEWS: Record<ViewName, { title: string; description: string }> = {
	item: {
		title: "Helm item",
		description:
			"One decision card: why you, the question, the options and the recommendation.",
	},
	inbox: {
		title: "Helm inbox",
		description: "What is waiting for the user, per section.",
	},
	connections: {
		title: "Helm connections",
		description: "Whether the user's connections work. Status only.",
	},
};

/** The placeholder's first occurrence is the body's data-view attribute. */
export function viewHtml(view: ViewName) {
	return VIEW_HTML.replace(VIEW_PLACEHOLDER, view);
}

/**
 * The sandbox origin Claude serves this endpoint's views from: the first 32
 * hex characters of SHA-256(endpoint URL) under claudemcpcontent.com.
 */
export async function claudeViewDomain(endpointUrl: string) {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(endpointUrl),
	);
	const hex = Array.from(new Uint8Array(digest), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");
	return `${hex.slice(0, 32)}.claudemcpcontent.com`;
}

/**
 * The views, one bundled document each. They load nothing from elsewhere, so
 * no CSP allowances. Any token reaching the server may read, so every token
 * gets them; a view writes only through `answer_item`, which needs write.
 */
export function registerViewResources(server: McpServer, context: ToolContext) {
	for (const view of VIEW_NAMES) {
		const uri = viewUri(view);
		const { title, description } = VIEWS[view];
		registerAppResource(
			server,
			title,
			uri,
			{ description, mimeType: RESOURCE_MIME_TYPE },
			async () => ({
				contents: [
					{
						uri,
						mimeType: RESOURCE_MIME_TYPE,
						text: viewHtml(view),
						_meta: {
							ui: {
								domain: await claudeViewDomain(context.endpointUrl),
								prefersBorder: false,
							},
						},
					},
				],
			}),
		);
	}
}
