import { CONNECTION_KINDS } from "@helm/core/model";
import type { App } from "@modelcontextprotocol/ext-apps";
import type { ConnectionsResult, ViewConnection } from "../types";
import { viewText } from "./i18n";
import { Mark } from "./Mark";
import { openWeb } from "./ViewRoot";

export function Connections({
	app,
	result,
}: {
	app: App;
	result: ConnectionsResult;
}) {
	const text = viewText(result.locale);
	const { v } = text;
	const c = v.connections;
	const statusLabel: Record<ViewConnection["status"], string> = {
		active: c.connected,
		error: c.error,
		revoked: c.revoked,
	};
	const groups = CONNECTION_KINDS.flatMap((kind) => {
		const rows = result.connections.filter((row) => row.kind === kind);
		return rows.length ? [{ kind, rows }] : [];
	});
	return (
		<article className="card">
			<div className="eyebrow-row">
				<span className="eyebrow">
					<Mark />
					Helm
				</span>
			</div>
			<h2>
				{result.needsAttention === 0
					? c.allConnected
					: text.plural(result.needsAttention, c.attention)}
			</h2>
			{groups.length === 0 && result.agents.length === 0 && (
				<p className="empty">{c.none}</p>
			)}
			{groups.map(({ kind, rows }) => (
				<section key={kind} className="group">
					<h3 className="group-title">{v.kinds[kind]}</h3>
					<ul className="rows">
						{rows.map((row) => (
							<li
								key={`${row.provider}:${row.name}:${row.account ?? ""}`}
								className="row static"
							>
								<span className="row-main">
									<span className="row-title">{row.name}</span>
									<span className="muted small">
										{[
											row.provider,
											row.account,
											row.lastUsedAt
												? text.fmt(c.lastUsed, {
														time: text.wait(row.lastUsedAt, result.now),
													})
												: c.never,
										]
											.filter(Boolean)
											.join(" · ")}
									</span>
								</span>
								<span
									className={row.status === "active" ? "chip ok" : "chip warn"}
								>
									{statusLabel[row.status]}
								</span>
							</li>
						))}
					</ul>
				</section>
			))}
			{result.agents.length > 0 && (
				<section className="group">
					<h3 className="group-title">{c.agents}</h3>
					<ul className="rows">
						{result.agents.map((agent) => (
							<li key={agent.name} className="row static">
								<span className="row-main">
									<span className="row-title">{agent.name}</span>
									<span className="muted small">
										{text.fmt(c.lastPosted, {
											time: `${text.wait(agent.lastPostedAt, result.now)}`,
										})}
									</span>
								</span>
								<span className="chip ok">{c.active}</span>
							</li>
						))}
					</ul>
				</section>
			)}
			<footer className="card-footer">
				<span className="muted small">{c.footer}</span>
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
