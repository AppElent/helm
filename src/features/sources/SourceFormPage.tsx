import { errorMessage } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import {
	SOURCE_LIMITS,
	type SourceCatalog,
	type SourceExample,
	type SourceView,
	STATE_TYPE_PREFIX,
	type StateType,
	UNSURE_MISSING,
	type UnsureMissing,
} from "@helm/core/sources";
import type { Connection } from "@helm/core/view";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { Trash2 } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";
import {
	Button,
	cx,
	Icon,
	Modal,
	Panel,
	RowSkeleton,
	SECTION_ICONS,
	Switch,
} from "../../components/ui";
import { useHelm, useHelmApi } from "../../lib/helm";
import { type Messages, useI18n } from "../../lib/i18n";
import { useAnswerQueue } from "../answering/answer-queue";
import {
	changedFields,
	type FormField,
	type FormProblem,
	formFromExample,
	formFromSource,
	labelGroups,
	labelOptions,
	type SourceForm,
	stateOptions,
	toSourceDraft,
	validate,
} from "./form";
import { Crumbs, crumbLink, useSourceCatalog } from "./shared";
import { TestPanel } from "./TestPanel";
import { TokenInput, type TokenOption } from "./TokenInput";

/**
 * A new or existing source (W8): the rule, Twijfel and the row fields on
 * the left, Test on the right (under the form from 1024 to 1279 px, a
 * section after "Velden op de rij" below 1024 px).
 */
export function SourceFormPage({
	connectionId,
	sourceId,
	example,
}: {
	connectionId: string;
	sourceId?: string;
	example?: SourceExample["key"];
}) {
	const snapshot = useHelm();
	const { messages } = useI18n();
	const connection = snapshot?.connections.find((c) => c.id === connectionId);
	const source = sourceId
		? connection?.sources.find((s) => s.id === sourceId)
		: undefined;
	const missing = snapshot && (!connection || (sourceId && !source));

	if (!snapshot || missing)
		return (
			<div className="mx-auto grid max-w-[760px] gap-5 px-4 pt-6 pb-24 sm:px-6">
				{snapshot ? (
					<p className="m-0 rounded-[var(--radius-panel)] border border-line bg-surface px-6 py-10 text-center text-sm text-ink-2">
						{messages.sources.connection.notFound}
					</p>
				) : (
					<RowSkeleton label={messages.common.loading} />
				)}
			</div>
		);
	return (
		<Editor
			connection={connection as Connection}
			source={source}
			example={example}
		/>
	);
}

function Editor({
	connection,
	source,
	example,
}: {
	connection: Connection;
	source: SourceView | undefined;
	example: SourceExample["key"] | undefined;
}) {
	const { messages, locale } = useI18n();
	const copy = messages.sources.form;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const navigate = useNavigate();
	const base = useId();
	const provider = messages.providers[connection.provider];
	const { catalog, loading } = useSourceCatalog(connection.id);
	const [initial] = useState(() =>
		source
			? formFromSource(source)
			: formFromExample(example, (key) => messages.sources.examples[key].name),
	);
	const [form, setForm] = useState(initial);
	const [tried, setTried] = useState(false);
	const [saving, setSaving] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const changed = changedFields(initial, form);
	const dirty = changed.length > 0;
	const problems = tried ? validate(form, catalog) : [];
	const fieldId = (field: FormField) => `${base}-${field}`;
	const params = { connectionId: connection.id };

	// Leaving with changes asks first (W9f); saving and deleting do not.
	const leaving = useRef(false);
	const dirtyRef = useRef(dirty);
	dirtyRef.current = dirty;
	const blocker = useBlocker({
		shouldBlockFn: () => dirtyRef.current && !leaving.current,
		enableBeforeUnload: () => dirtyRef.current && !leaving.current,
		withResolver: true,
	});

	const set = <K extends keyof SourceForm>(key: K, value: SourceForm[K]) =>
		setForm((current) => ({ ...current, [key]: value }));

	const backToConnection = () =>
		navigate({ to: "/instellingen/verbindingen/$connectionId", params });

	const save = async () => {
		setTried(true);
		const found = validate(form, catalog);
		const first = found[0];
		if (first) {
			const inner = FOCUS_INSIDE[first.field];
			const target =
				(inner &&
					document.getElementById(`${fieldId(first.field)}-${inner}`)) ||
				document.getElementById(fieldId(first.field));
			target?.focus();
			return;
		}
		setSaving(true);
		try {
			await api.saveSource({
				connectionId: connection.id,
				sourceId: source?.id,
				...toSourceDraft(form),
			});
			leaving.current = true;
			queue.notify(copy.saved);
			void backToConnection();
		} catch (caught) {
			queue.notify(errorMessage(messages, caught, copy.errors.saveFailed));
		} finally {
			setSaving(false);
		}
	};

	const title = source ? source.name : copy.newTitle;
	const problemFor = (field: FormField) =>
		problems.filter((p) => p.field === field);
	const badIds = (field: FormField) =>
		problemFor(field).flatMap((p) => (p.kind === "gone" ? p.ids : []));

	const labels = labelOptions(catalog, form.team);
	const labelTokens: TokenOption[] = labels.map((label) => {
		const group = label.parentId
			? catalog?.labels.find((l) => l.id === label.parentId)
			: undefined;
		return {
			value: label.id,
			text: label.name,
			color: label.color,
			hint: group ? fmt(copy.group, { name: group.name }) : undefined,
		};
	});
	const stateTokens: TokenOption[] = stateOptions(catalog, form.team).map(
		(option) => ({
			value: option.value,
			text:
				option.name ??
				messages.sources.rule.stateTypes[option.type as StateType] ??
				option.type,
			hint: option.name
				? messages.sources.rule.stateTypes[option.type as StateType]
				: undefined,
		}),
	);
	// A team's state ids show by name even after switching back to "Alle teams".
	for (const value of form.states) {
		if (
			value.startsWith(STATE_TYPE_PREFIX) ||
			stateTokens.some((t) => t.value === value)
		)
			continue;
		const state = catalog?.states.find((s) => s.id === value);
		if (state) stateTokens.unshift({ value, text: state.name });
	}
	const missingTokens: TokenOption[] = UNSURE_MISSING.map((field) => ({
		value: field,
		text: copy.missing[field],
	}));
	const groups = labelGroups(catalog);
	const loadingText = loading
		? fmt(copy.loadingOptions, { provider })
		: undefined;

	const hint = (field: FormField, text?: string): ReactNode => {
		const found = problemFor(field);
		if (found.length === 0)
			return text ? <Hint id={`${fieldId(field)}-hint`}>{text}</Hint> : null;
		return (
			<Hint id={`${fieldId(field)}-hint`} bad>
				{found.map((problem) => (
					<span key={problemKey(problem)} className="block">
						{problemText(problem, messages, catalog, provider)}
					</span>
				))}
			</Hint>
		);
	};
	const describedBy = (field: FormField) =>
		problemFor(field).length ? `${fieldId(field)}-hint` : undefined;
	const invalid = (field: FormField) => problemFor(field).length > 0;

	const selectOptions = <T extends { id: string; name: string }>(
		list: T[] | undefined,
		value: string,
	) => {
		const options = (list ?? []).map((entry) => (
			<option key={entry.id} value={entry.id}>
				{entry.name}
			</option>
		));
		if (value && !(list ?? []).some((entry) => entry.id === value))
			options.push(
				<option key={value} value={value}>
					{catalog ? value : messages.sources.rule.unknown}
				</option>,
			);
		return options;
	};

	return (
		<div className="mx-auto grid max-w-[1008px] gap-5 px-4 pt-6 pb-24 sm:px-6 xl:grid-cols-[minmax(0,600px)_380px] xl:gap-x-7">
			<header className="grid gap-2.5 xl:col-span-2">
				<Crumbs
					label={messages.sources.trail}
					steps={[
						{
							key: "settings",
							text: messages.settings.title,
							link: (
								<Link to="/instellingen" className={crumbLink}>
									{messages.settings.title}
								</Link>
							),
						},
						{
							key: "connections",
							text: messages.sources.connection.breadcrumb,
							link: (
								<Link
									to="/instellingen"
									search={{ tab: "connections" }}
									className={crumbLink}
								>
									{messages.sources.connection.breadcrumb}
								</Link>
							),
						},
						{
							key: "provider",
							text: provider,
							link: (
								<Link
									to="/instellingen/verbindingen/$connectionId"
									params={params}
									className={crumbLink}
								>
									{provider}
								</Link>
							),
						},
						{ key: "source", text: title },
					]}
				/>
				<div className="grid gap-0.5">
					<h1 className="m-0 text-[22px] leading-7 font-semibold break-words">
						{title}
					</h1>
					<p className="m-0 text-[13px] text-ink-2">
						{fmt(copy.subtitle, { provider, account: connection.account })}
						{dirty ? ` · ${copy.dirty}` : null}
					</p>
				</div>
			</header>

			<form
				noValidate
				onSubmit={(event) => {
					event.preventDefault();
					void save();
				}}
				id={`${base}-form`}
				className="grid min-w-0 content-start gap-4 xl:col-start-1 xl:row-start-2"
			>
				<Panel>
					<FieldRow label={copy.name} htmlFor={fieldId("name")}>
						<input
							id={fieldId("name")}
							type="text"
							value={form.name}
							maxLength={SOURCE_LIMITS.name}
							placeholder={copy.namePlaceholder}
							aria-invalid={invalid("name") || undefined}
							aria-describedby={describedBy("name")}
							onChange={(event) => set("name", event.target.value)}
							className={inputClass(invalid("name"), "w-full")}
						/>
						{hint("name")}
					</FieldRow>
					<FieldRow label={copy.section}>
						<Segmented
							id={fieldId("section")}
							label={copy.section}
							value={form.section}
							onChange={(value) => set("section", value)}
							options={(["new", "triaged"] as const).map((key) => ({
								value: key,
								text: messages.sections[key],
								icon: SECTION_ICONS[key],
							}))}
						/>
						<Hint>{copy.sectionHint}</Hint>
					</FieldRow>
					<FieldRow label={copy.enabled}>
						<Switch
							checked={form.enabled}
							label={copy.enabled}
							onChange={(value) => set("enabled", value)}
						/>
					</FieldRow>
				</Panel>

				<Panel title={copy.which} aside={copy.whichNote}>
					<FieldRow label={copy.team} htmlFor={fieldId("team")}>
						<Select
							id={fieldId("team")}
							value={form.team}
							invalid={invalid("team")}
							describedBy={describedBy("team")}
							onChange={(value) => set("team", value)}
						>
							<option value="">{copy.allTeams}</option>
							{selectOptions(catalog?.teams, form.team)}
						</Select>
						{hint("team")}
					</FieldRow>
					<FieldRow label={copy.project} htmlFor={fieldId("project")}>
						<Select
							id={fieldId("project")}
							value={form.project}
							invalid={invalid("project")}
							describedBy={describedBy("project")}
							onChange={(value) => set("project", value)}
						>
							<option value="">{copy.allProjects}</option>
							{selectOptions(catalog?.projects, form.project)}
						</Select>
						{hint("project")}
					</FieldRow>
					<FieldRow label={copy.labels} htmlFor={fieldId("labels")}>
						<TokenInput
							id={fieldId("labels")}
							values={form.labels}
							options={labelTokens}
							onChange={(value) => set("labels", value)}
							addLabel={copy.fieldNames.label.toLowerCase()}
							emptyText={copy.noRequirement}
							loading={loadingText}
							bad={badIds("labels")}
							describedBy={describedBy("labels")}
						/>
						{hint("labels")}
					</FieldRow>
					<FieldRow
						label={copy.excludeLabels}
						htmlFor={fieldId("excludeLabels")}
					>
						<TokenInput
							id={fieldId("excludeLabels")}
							values={form.excludeLabels}
							options={labelTokens}
							onChange={(value) => set("excludeLabels", value)}
							addLabel={copy.fieldNames.label.toLowerCase()}
							loading={loadingText}
							bad={badIds("excludeLabels")}
							describedBy={describedBy("excludeLabels")}
						/>
						{hint("excludeLabels")}
					</FieldRow>
					<FieldRow label={copy.states} htmlFor={fieldId("states")}>
						<TokenInput
							id={fieldId("states")}
							values={form.states}
							options={stateTokens}
							onChange={(value) => set("states", value)}
							addLabel={copy.fieldNames.state.toLowerCase()}
							bad={badIds("states")}
							describedBy={describedBy("states")}
						/>
						{hint("states", form.states.length ? undefined : copy.statesHint)}
					</FieldRow>
					<FieldRow label={copy.assignee} htmlFor={fieldId("assignee")}>
						<Select
							id={fieldId("assignee")}
							value={form.assignee}
							invalid={invalid("assignee")}
							describedBy={describedBy("assignee")}
							onChange={(value) => set("assignee", value)}
						>
							<option value="">{copy.anyone}</option>
							<option value="me">{copy.me}</option>
							<option value="none">{copy.noOne}</option>
							{selectOptions(
								catalog?.users,
								form.assignee === "me" || form.assignee === "none"
									? ""
									: form.assignee,
							)}
						</Select>
						{hint("assignee")}
					</FieldRow>
					<FieldRow label={copy.time} htmlFor={fieldId("time")}>
						<div className="flex flex-wrap items-center gap-1.5">
							<Select
								id={fieldId("time")}
								value={form.ageField}
								onChange={(value) =>
									set("ageField", value as SourceForm["ageField"])
								}
							>
								<option value="">{copy.noTime}</option>
								<option value="created">{copy.created}</option>
								<option value="updated">{copy.updated}</option>
							</Select>
							{form.ageField ? (
								<>
									<Select
										value={form.ageOp}
										label={`${copy.time}: ${copy.within} / ${copy.olderThan}`}
										onChange={(value) =>
											set("ageOp", value as SourceForm["ageOp"])
										}
									>
										<option value="within">{copy.within}</option>
										<option value="olderThan">{copy.olderThan}</option>
									</Select>
									<input
										id={`${fieldId("time")}-amount`}
										type="text"
										inputMode="numeric"
										aria-label={`${copy.time}: ${copy.hoursUnit} / ${copy.daysUnit}`}
										aria-invalid={invalid("time") || undefined}
										aria-describedby={describedBy("time")}
										value={form.ageAmount}
										onChange={(event) => set("ageAmount", event.target.value)}
										className={cx(
											inputClass(invalid("time")),
											"w-14 text-center tabular-nums",
										)}
									/>
									<Select
										value={form.ageUnit}
										label={`${copy.hoursUnit} / ${copy.daysUnit}`}
										onChange={(value) =>
											set("ageUnit", value as SourceForm["ageUnit"])
										}
									>
										<option value="hours">{copy.hoursUnit}</option>
										<option value="days">{copy.daysUnit}</option>
									</Select>
									{form.ageOp === "olderThan" ? (
										<span className="text-[13px] text-ink-2">{copy.ago}</span>
									) : null}
								</>
							) : null}
						</div>
						{hint(
							"time",
							fmt(copy.timeHint, {
								section: messages.sections[form.section],
							}),
						)}
					</FieldRow>
				</Panel>

				{form.section === "triaged" ? (
					<Panel title={copy.unsure} aside={copy.unsureNote}>
						<div className="grid gap-3 px-4 py-3">
							<div className="flex flex-wrap items-center gap-2.5 text-[13.5px]">
								<label className="inline-flex items-center gap-2.5">
									<input
										type="checkbox"
										checked={form.unsureLabelOn}
										onChange={(event) =>
											set("unsureLabelOn", event.target.checked)
										}
										className="size-4 accent-[var(--accent)]"
									/>
									{copy.unsureLabel}
								</label>
								{form.unsureLabelOn ? (
									<TokenInput
										id={fieldId("unsureLabels")}
										values={form.unsureLabels}
										options={labelTokens}
										onChange={(value) => set("unsureLabels", value)}
										addLabel={copy.fieldNames.label.toLowerCase()}
										loading={loadingText}
										bad={badIds("unsureLabels")}
										describedBy={describedBy("unsureLabels")}
									/>
								) : null}
							</div>
							{hint("unsureLabels")}
							<div className="flex flex-wrap items-center gap-2.5 text-[13.5px]">
								<label className="inline-flex items-center gap-2.5">
									<input
										id={fieldId("unsureMissing")}
										type="checkbox"
										checked={form.unsureMissingOn}
										onChange={(event) =>
											set("unsureMissingOn", event.target.checked)
										}
										className="size-4 accent-[var(--accent)]"
									/>
									{copy.unsureMissing}
								</label>
								{form.unsureMissingOn ? (
									<TokenInput
										id={`${fieldId("unsureMissing")}-fields`}
										values={form.unsureMissing}
										options={missingTokens}
										onChange={(value) =>
											set("unsureMissing", value as UnsureMissing[])
										}
										addLabel={copy.fieldNames.field}
									/>
								) : null}
							</div>
							<Hint>{copy.unsureHint}</Hint>
						</div>
					</Panel>
				) : null}

				<Panel title={copy.rowFields} aside={copy.rowFieldsNote}>
					<FieldRow label={copy.app} htmlFor={fieldId("app")}>
						<div className="flex flex-wrap items-center gap-1.5">
							<Select
								id={fieldId("app")}
								value={form.appFrom}
								onChange={(value) =>
									set("appFrom", value as SourceForm["appFrom"])
								}
							>
								<option value="project">{copy.appFrom.project}</option>
								<option value="team">{copy.appFrom.team}</option>
								<option value="labelPrefix">{copy.appFrom.labelPrefix}</option>
							</Select>
							{form.appFrom === "labelPrefix" ? (
								<>
									<input
										id={`${fieldId("app")}-prefix`}
										type="text"
										aria-label={copy.prefix}
										aria-invalid={invalid("app") || undefined}
										aria-describedby={describedBy("app")}
										value={form.appPrefix}
										maxLength={SOURCE_LIMITS.prefix}
										placeholder="app:"
										onChange={(event) => set("appPrefix", event.target.value)}
										className={cx(inputClass(invalid("app")), "w-24 font-mono")}
									/>
									<span className="text-[12px] text-ink-3">
										{copy.prefixExample}
									</span>
								</>
							) : null}
						</div>
						{hint("app")}
					</FieldRow>
					<FieldRow label={copy.priority}>
						<span className="text-[13.5px] text-ink-2">
							{fmt(copy.fromProvider, { provider })}
						</span>
					</FieldRow>
					{(["type", "risk"] as const).map((field) => {
						const key = field === "type" ? "typeGroup" : "riskGroup";
						const on = field === "type" ? "typeOn" : "riskOn";
						const value = form[key];
						return (
							<FieldRow
								key={field}
								label={copy[field]}
								htmlFor={fieldId(field)}
							>
								<GroupPicker
									id={fieldId(field)}
									on={form[on]}
									onToggle={(next) => set(on, next)}
									value={value}
									groups={groups}
									invalid={invalid(field)}
									describedBy={describedBy(field)}
									onChange={(next) => set(key, next)}
									catalogLoaded={Boolean(catalog)}
								/>
								{hint(field)}
							</FieldRow>
						);
					})}
				</Panel>
			</form>

			<div className="min-w-0 lg:order-3 xl:order-none xl:col-start-2 xl:row-span-2 xl:row-start-2">
				<TestPanel
					connectionId={connection.id}
					form={form}
					provider={provider}
					runOnOpen={Boolean(source)}
				/>
			</div>

			<div className="flex flex-wrap items-center justify-end gap-2 lg:order-2 xl:order-none xl:col-start-1 xl:row-start-3">
				{source ? (
					<button
						type="button"
						onClick={() => setDeleting(true)}
						className="mr-auto inline-flex min-h-9 items-center gap-1.5 rounded-[var(--radius-control)] px-1 text-[13px] font-semibold text-danger hover:underline focus-visible:outline-2 focus-visible:outline-accent"
					>
						<Icon icon={Trash2} size={14} />
						{copy.delete}
					</button>
				) : null}
				<Button onClick={() => void backToConnection()}>{copy.cancel}</Button>
				<Button
					variant="primary"
					type="submit"
					form={`${base}-form`}
					disabled={(Boolean(source) && !dirty) || saving}
				>
					{saving ? copy.saving : copy.save}
				</Button>
			</div>

			<LeaveDialog
				open={blocker.status === "blocked"}
				changed={changed}
				locale={locale}
				onKeep={() => blocker.reset?.()}
				onDiscard={() => blocker.proceed?.()}
			/>
			{source ? (
				<DeleteDialog
					open={deleting}
					source={source}
					provider={provider}
					onClose={() => setDeleting(false)}
					onDeleted={() => {
						leaving.current = true;
						queue.notify(copy.deleted);
						void backToConnection();
					}}
				/>
			) : null}
		</div>
	);
}

/** Where focus goes inside a field with several controls. */
const FOCUS_INSIDE: Partial<Record<FormField, string>> = {
	time: "amount",
	app: "prefix",
	type: "group",
	risk: "group",
};

function problemKey(problem: FormProblem): string {
	return problem.kind === "gone"
		? `${problem.field}-${problem.ids.join(",")}`
		: `${problem.field}-${problem.kind}`;
}

/** W9e's words: "Label "klant" bestaat niet meer in Linear. Haal het weg…". */
function problemText(
	problem: FormProblem,
	messages: Messages,
	catalog: SourceCatalog | undefined,
	provider: string,
): string {
	const errors = messages.sources.form.errors;
	if (problem.kind !== "gone") return errors[problem.kind];
	const field = messages.sources.form.fieldNames[problem.what];
	return problem.ids
		.map((id) =>
			fmt(errors.gone, {
				field,
				name: nameOf(id, catalog),
				provider,
			}),
		)
		.join(" ");
}

/** A gone id has no name any more; the id is all there is. */
function nameOf(id: string, catalog: SourceCatalog | undefined): string {
	const lists = catalog
		? [
				catalog.labels,
				catalog.teams,
				catalog.projects,
				catalog.states,
				catalog.users,
			]
		: [];
	for (const list of lists) {
		const found = (list as { id: string; name: string }[]).find(
			(entry) => entry.id === id,
		);
		if (found) return found.name;
	}
	return id;
}

function inputClass(bad: boolean, extra?: string) {
	return cx(
		"min-h-9 min-w-0 rounded-[var(--radius-control)] border bg-surface px-2.5 text-[13.5px] text-ink placeholder:text-ink-3 focus-visible:outline-none",
		bad
			? "border-danger shadow-[0_0_0_3px_color-mix(in_srgb,var(--danger)_18%,transparent)]"
			: "border-line-2 focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)]",
		extra,
	);
}

function Select({
	id,
	value,
	onChange,
	invalid = false,
	describedBy,
	label,
	children,
}: {
	id?: string;
	value: string;
	onChange: (value: string) => void;
	invalid?: boolean;
	describedBy?: string;
	label?: string;
	children: ReactNode;
}) {
	return (
		<select
			id={id}
			value={value}
			aria-label={label}
			aria-invalid={invalid || undefined}
			aria-describedby={describedBy}
			onChange={(event) => onChange(event.target.value)}
			className={cx(
				inputClass(invalid),
				"max-w-full pr-7",
				!value && "text-ink-3",
			)}
		>
			{children}
		</select>
	);
}

/** Soort or Risico: read from a label group, or not shown. */
function GroupPicker({
	id,
	on,
	onToggle,
	value,
	groups,
	invalid,
	describedBy,
	onChange,
	catalogLoaded,
}: {
	id: string;
	/** "Labelgroep" is chosen; the group may still be empty. */
	on: boolean;
	onToggle: (on: boolean) => void;
	value: string;
	groups: { id: string; name: string }[];
	invalid: boolean;
	describedBy?: string;
	onChange: (value: string) => void;
	catalogLoaded: boolean;
}) {
	const copy = useI18n().messages.sources.form;
	const unknown = value && !groups.some((g) => g.id === value);
	return (
		<div className="flex flex-wrap items-center gap-1.5">
			<Select
				id={id}
				value={on ? "group" : "hidden"}
				onChange={(next) => onToggle(next === "group")}
			>
				<option value="group">{copy.labelGroup}</option>
				<option value="hidden">{copy.hide}</option>
			</Select>
			{on ? (
				<Select
					id={`${id}-group`}
					value={value}
					label={copy.labelGroup}
					invalid={invalid}
					describedBy={describedBy}
					onChange={onChange}
				>
					<option value="">{copy.chooseGroup}</option>
					{groups.map((group) => (
						<option key={group.id} value={group.id}>
							{group.name}
						</option>
					))}
					{unknown ? (
						<option value={value}>{catalogLoaded ? value : "…"}</option>
					) : null}
				</Select>
			) : null}
		</div>
	);
}

function FieldRow({
	label,
	htmlFor,
	children,
}: {
	label: string;
	htmlFor?: string;
	children: ReactNode;
}) {
	return (
		<div className="grid gap-1.5 px-4 py-2.5 sm:grid-cols-[150px_minmax(0,1fr)] sm:items-center sm:gap-x-3">
			{htmlFor ? (
				<label htmlFor={htmlFor} className="text-[13.5px] text-ink-2">
					{label}
				</label>
			) : (
				<span className="text-[13.5px] text-ink-2">{label}</span>
			)}
			<div className="grid min-w-0 gap-1.5">{children}</div>
		</div>
	);
}

function Hint({
	id,
	bad = false,
	children,
}: {
	id?: string;
	bad?: boolean;
	children: ReactNode;
}) {
	return (
		<p
			id={id}
			className={cx(
				"m-0 text-[12px] leading-5",
				bad ? "text-danger" : "text-ink-3",
			)}
		>
			{children}
		</p>
	);
}

function Segmented<T extends string>({
	id,
	label,
	value,
	onChange,
	options,
}: {
	id: string;
	label: string;
	value: T;
	onChange: (value: T) => void;
	options: { value: T; text: string; icon: typeof Trash2 }[];
}) {
	return (
		<fieldset className="m-0 inline-flex w-fit gap-0.5 rounded-[9px] border-0 bg-surface-2 p-[3px]">
			<legend className="sr-only">{label}</legend>
			{options.map((option, index) => (
				<label
					key={option.value}
					className={cx(
						"inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[7px] px-3 text-[13px] font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
						value === option.value
							? "bg-surface text-ink shadow-sm"
							: "text-ink-2",
					)}
				>
					<input
						id={index === 0 ? id : undefined}
						type="radio"
						name={id}
						value={option.value}
						checked={value === option.value}
						onChange={() => onChange(option.value)}
						className="sr-only"
					/>
					<Icon icon={option.icon} size={14} />
					{option.text}
				</label>
			))}
		</fieldset>
	);
}

const FIELD_WORDS: Record<
	FormField,
	keyof Messages["sources"]["form"] | undefined
> = {
	name: "name",
	section: "section",
	enabled: "enabled",
	team: "team",
	project: "project",
	labels: "labels",
	excludeLabels: "excludeLabels",
	states: "states",
	assignee: "assignee",
	time: "time",
	unsureLabels: "unsure",
	unsureMissing: "unsure",
	app: "app",
	type: "type",
	risk: "risk",
};

function LeaveDialog({
	open,
	changed,
	locale,
	onKeep,
	onDiscard,
}: {
	open: boolean;
	changed: FormField[];
	locale: string;
	onKeep: () => void;
	onDiscard: () => void;
}) {
	const { messages } = useI18n();
	const copy = messages.sources.leave;
	const titleId = useId();
	const words = [
		...new Set(
			changed.map((field) => {
				const key = FIELD_WORDS[field];
				const text = key ? messages.sources.form[key] : field;
				return typeof text === "string" ? text.toLowerCase() : field;
			}),
		),
	];
	const fields = new Intl.ListFormat(locale, {
		style: "long",
		type: "conjunction",
	}).format(words);
	return (
		<Modal open={open} onClose={onKeep} labelledBy={titleId}>
			<h2 id={titleId} className="m-0 text-[17px] font-semibold">
				{copy.title}
			</h2>
			<p className="m-0 text-sm leading-6 text-ink-2">
				{fmt(copy.body, { fields })}
			</p>
			<div className="flex flex-wrap justify-end gap-2">
				<Button onClick={onKeep}>{copy.keep}</Button>
				<Button variant="danger" onClick={onDiscard}>
					{copy.discard}
				</Button>
			</div>
		</Modal>
	);
}

function DeleteDialog({
	open,
	source,
	provider,
	onClose,
	onDeleted,
}: {
	open: boolean;
	source: SourceView;
	provider: string;
	onClose: () => void;
	onDeleted: () => void;
}) {
	const { messages } = useI18n();
	const copy = messages.sources.remove;
	const api = useHelmApi();
	const queue = useAnswerQueue();
	const titleId = useId();
	const [busy, setBusy] = useState(false);
	const remove = async () => {
		setBusy(true);
		try {
			await api.removeSource(source.id);
			onClose();
			onDeleted();
		} catch (caught) {
			queue.notify(errorMessage(messages, caught, messages.common.error));
		} finally {
			setBusy(false);
		}
	};
	return (
		<Modal open={open} onClose={onClose} labelledBy={titleId}>
			<h2 id={titleId} className="m-0 text-[17px] font-semibold break-words">
				{fmt(copy.title, { name: source.name })}
			</h2>
			<p className="m-0 text-sm leading-6 text-ink-2">
				{fmt(copy.body, {
					n: source.openCount,
					section: messages.sections[source.section],
					provider,
				})}
			</p>
			<div className="flex flex-wrap justify-end gap-2">
				<Button onClick={onClose}>{copy.cancel}</Button>
				<Button variant="danger" disabled={busy} onClick={() => void remove()}>
					{copy.confirm}
				</Button>
			</div>
		</Modal>
	);
}
