import { rowIssuesText } from "@helm/core/issue-refs";
import { SECTION_GROUPS } from "@helm/core/model";
import type { App } from "@modelcontextprotocol/ext-apps";
import { useEffect, useState } from "react";
import type { InboxResult, InboxSection, ItemCardResult } from "../types";
import { ItemCard } from "./ItemCard";
import { viewText } from "./i18n";
import { Mark } from "./Mark";
import { callTool, openWeb, Skeleton } from "./ViewRoot";

type Open =
	| { type: "list" }
	| { type: "loading"; section: InboxSection["key"] }
	| { type: "card"; section: InboxSection["key"]; card: ItemCardResult }
	| { type: "failed"; section: InboxSection["key"] };

export function Inbox({
	app,
	result: initial,
}: {
	app: App;
	result: InboxResult;
}) {
	const [result, setResult] = useState(initial);
	const text = viewText(result.locale);
	const { m, v } = text;
	const [expanded, setExpanded] = useState<Set<string>>(
		() => new Set(result.section ? [result.section] : []),
	);
	const [open, setOpen] = useState<Open>({ type: "list" });
	// A new result from the host replaces the list and closes any open card.
	useEffect(() => {
		setResult(initial);
		setOpen({ type: "list" });
	}, [initial]);

	const show = async (section: InboxSection["key"], itemId: string) => {
		setOpen({ type: "loading", section });
		try {
			// The view asks for the card itself; the model is not involved.
			const card = await callTool<ItemCardResult>(app, "show_item", { itemId });
			setOpen({ type: "card", section, card });
		} catch {
			setOpen({ type: "failed", section });
		}
	};
	const backLabel = (section: InboxSection["key"]) =>
		text.fmt(v.inbox.back, { section: m.sections[section] });
	const toList = () => {
		const fromCard = open.type === "card";
		setOpen({ type: "list" });
		// An item may have been answered on the card: count again.
		if (fromCard)
			callTool<InboxResult>(
				app,
				"show_inbox",
				result.section ? { section: result.section } : {},
			).then(setResult, () => {});
	};

	if (open.type === "card")
		return (
			<ItemCard
				app={app}
				result={open.card}
				back={{ label: backLabel(open.section), onBack: toList }}
			/>
		);
	if (open.type === "loading" || open.type === "failed")
		return (
			<div className="stack">
				<button type="button" className="back" onClick={toList}>
					{backLabel(open.section)}
				</button>
				{open.type === "loading" ? (
					<Skeleton />
				) : (
					<p className="card muted" role="alert">
						{v.failed}
					</p>
				)}
			</div>
		);

	const groups = Object.entries(SECTION_GROUPS).flatMap(([group, keys]) => {
		const sections = result.sections.filter((s) =>
			(keys as readonly string[]).includes(s.key),
		);
		return sections.length
			? [{ group: group as keyof typeof SECTION_GROUPS, sections }]
			: [];
	});

	return (
		<article className="card">
			<div className="eyebrow-row">
				<span className="eyebrow">
					<Mark />
					Helm
				</span>
				<span className="muted small">
					{text.fmt(v.inbox.updated, { time: text.time(result.now) })}
				</span>
			</div>
			{result.open === 0 ? (
				<p className="empty">{v.inbox.empty}</p>
			) : (
				<>
					<h2>{text.plural(result.open, m.inbox.waiting)}</h2>
					<p className="muted small">
						{[
							result.oldest !== undefined &&
								text.fmt(m.inbox.oldest, {
									age: text.wait(result.oldest, result.now),
								}),
							result.blocking > 0 &&
								text.plural(result.blocking, m.inbox.blocking),
						]
							.filter(Boolean)
							.join(" · ")}
					</p>
					{groups.map(({ group, sections }) => (
						<section key={group} className="group">
							<h3 className="group-title">{m.groups[group]}</h3>
							<ul className="sections">
								{sections.map((section) => {
									const isOpen = expanded.has(section.key);
									const listId = `section-${section.key}`;
									return (
										<li key={section.key}>
											<button
												type="button"
												className="section-row"
												aria-expanded={isOpen}
												aria-controls={listId}
												onClick={() =>
													setExpanded((now) => {
														const next = new Set(now);
														if (next.has(section.key)) next.delete(section.key);
														else next.add(section.key);
														return next;
													})
												}
											>
												<span className="section-name">
													{m.sections[section.key]}
												</span>
												{section.key === "triaged" ? (
													section.unsure > 0 && (
														<span className="chip">
															{text.fmt(v.inbox.unsure, {
																count: section.unsure,
															})}
														</span>
													)
												) : (
													<>
														{section.blocking > 0 && (
															<span className="chip warn">
																{section.blocking} {v.blocksWork}
															</span>
														)}
														<span className="count">{section.open}</span>
													</>
												)}
											</button>
											{isOpen && (
												<ul id={listId} className="rows">
													{section.items.map((item) => (
														<li key={item.id}>
															<button
																type="button"
																className="row"
																onClick={() => void show(section.key, item.id)}
															>
																<span className="row-title">{item.title}</span>
																<span className="muted small">
																	{[
																		item.app,
																		item.issues &&
																			rowIssuesText(
																				item.issues,
																				text.m.issueRefs,
																			),
																		text.wait(item.waitingSince, result.now),
																	]
																		.filter(Boolean)
																		.join(" · ")}
																</span>
															</button>
														</li>
													))}
													{section.open > section.items.length && (
														<li className="muted small more">
															{text.fmt(v.inbox.more, {
																count: section.open - section.items.length,
															})}
														</li>
													)}
												</ul>
											)}
										</li>
									);
								})}
							</ul>
						</section>
					))}
				</>
			)}
			<footer className="card-footer">
				<span className="muted small">
					{result.open > 0 ? v.inbox.footer : ""}
				</span>
				<button
					type="button"
					className="link-button"
					onClick={() => openWeb(app, result.helmUrl)}
				>
					{v.openHelm}
				</button>
			</footer>
		</article>
	);
}
