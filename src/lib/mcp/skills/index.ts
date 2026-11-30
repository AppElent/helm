import {
	memorySkillFiles,
	type SkillCatalog,
	SkillsExtension,
} from "@modelcontextprotocol/server/ext/skills";
import { MCP_SCOPES, type McpAccess } from "../auth";

/**
 * Each skill's files, bundled at build time: the Worker has no file system.
 * Keys are paths under this folder, such as `post-a-decision/SKILL.md`.
 */
const FILES: Record<string, string> = Object.fromEntries(
	Object.entries(
		import.meta.glob<string>("./*/**/*.md", {
			query: "?raw",
			import: "default",
			eager: true,
		}),
	).map(([path, text]) => [path.slice(2), text]),
);

export type SkillAccess = "read" | "write";

/** A skill's `metadata.access`: who may list and read it. */
export function skillAccess(skill: {
	frontmatter: Record<string, unknown>;
}): SkillAccess {
	const metadata = skill.frontmatter.metadata as
		| Record<string, unknown>
		| undefined;
	const access = metadata?.access;
	if (access !== "read" && access !== "write")
		throw new Error("A Helm skill needs metadata.access: read or write.");
	return access;
}

function folderOf(path: string) {
	return path.slice(0, path.indexOf("/"));
}

async function buildCatalogs() {
	const all = await SkillsExtension.load(memorySkillFiles(FILES), {
		strict: true,
	});
	const readFolders = new Set(
		all.entries
			.filter((skill) => skillAccess(skill) === "read")
			.map((skill) => skill.frontmatter.name),
	);
	const read = await SkillsExtension.load(
		memorySkillFiles(
			Object.fromEntries(
				Object.entries(FILES).filter(([path]) =>
					readFolders.has(folderOf(path)),
				),
			),
		),
		{ strict: true },
	);
	return { read, write: all };
}

let catalogs: ReturnType<typeof buildCatalogs> | undefined;

/**
 * The catalog a token's scopes may see, built once per Worker: a skill about
 * writes is listed and readable only with `helm:write`, as its tools are.
 * A skill grants nothing; the tools and Convex still decide.
 */
export async function skillCatalogFor(
	access: Pick<McpAccess, "scopes">,
): Promise<SkillCatalog> {
	catalogs ??= buildCatalogs();
	catalogs.catch(() => {
		catalogs = undefined;
	});
	const built = await catalogs;
	return access.scopes.has(MCP_SCOPES.write) ? built.write : built.read;
}
