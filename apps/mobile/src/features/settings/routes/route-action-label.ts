import type { RouteAction } from "@helm/core/connections";
import { fmt } from "@helm/core/i18n";
import type { Messages } from "../../../i18n";

/** The chip text of a route action ("Issue-label → tested"). */
export function routeActionLabel(t: Messages, action: RouteAction): string {
	const template = t.routes.actions[action.kind];
	return fmt(template, {
		label: action.label ?? "",
		state: action.state ?? "",
		name: action.name ?? "",
	});
}

/** A stable key for a route action within its route. */
export function routeActionKey(action: RouteAction): string {
	return [
		action.kind,
		action.label,
		action.state,
		action.name,
		action.template,
	].join("|");
}
