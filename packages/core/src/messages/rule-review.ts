/**
 * Stats per rule and the weekly suggestion (APP-1624, delegation_final.md
 * V4 and K1–K4): web and iOS share this catalog, and Convex writes the
 * suggestion's title and options in the owner's language from it.
 */
const en = {
	ruleStats: {
		thisWeek: "this week",
		reversed: "reversed",
		reversedShare: "reversed",
		weekStats: "This week {n} answered · {r} reversed",
		offStats: "Off since {date} · {n} answered · {r} reversed",
		sinceStats: "since {date} · {n} answered · {r} back",
		lastWeeks: "Last 4 weeks",
		legendAnswered: "answered",
		legendReversed: "reversed",
		totals: "{n} answered · {r} reversed in 4 weeks",
		capped: "{n}+",
		lastAnswers: "Recent answers",
		noAnswers: "No answers under this rule yet.",
		youChose: "you: {answer}",
		backInNow: "back in Now",
		weekColumn: "This week",
		weekCell: "{n} · {r} back",
		a11yWeek: "Week {week}: {n} answered, {r} reversed",
		a11yStats: "{n} answered this week, {r} reversed, {p} percent reversed",
	},
	ruleReview: {
		kindChip: "rule",
		title: "Weekly suggestion: {rule}",
		question: "Keep, widen or narrow this rule?",
		answered: "{n} answered",
		reversed: "{n} reversed",
		quietWeeks: "{n} weeks without",
		reversedShare: "{p} % reversed",
		widen: "Suggestion: widen",
		narrow: "Suggestion: narrow",
		disableTitle: "Suggestion: turn off",
		changed: "1 changed",
		applyWiden: "Widen: {change}",
		applyNarrow: "Narrow: {change}",
		keep: "Keep",
		keepHint: "Nothing changes.",
		disable: "Turn off",
		disableHint: "The rule turns off.",
		upToTier: "up to risk {tier}",
		lowOnly: "low only",
		alsoSection: "also {section}",
		withoutSection: "without {section}",
		onlyApps: "only {apps}",
		fieldTier: "Up to risk",
		fieldSections: "Sections",
		fieldApps: "Apps",
		allApps: "All",
		highMergeStays:
			"High-risk merges stay off; the separate switch is for that.",
		widenReason: "4 weeks without a reversal and {n} answers last week.",
		narrowReasonApp: "The {n} reversed answers were all for {name}.",
		narrowReasonSection: "The {n} reversed answers were all {name}.",
		narrowReasonTier: "{n} of {total} answers were reversed last week.",
		disableReason:
			"{n} of {total} answers were reversed, and the rule already covers only low risk.",
		footer:
			"From Helm · every Monday, per rule with answers. Answer only in the Helm app.",
		stale:
			"You changed the rule after this suggestion ({when}). The suggestion is off; Keep and Turn off still work.",
		staleChip: "outdated",
		ruleGone: "The rule was deleted, so this suggestion no longer applies.",
		applied: "Widened on {date} at {time}. The rule now covers {change}.",
		appliedNarrow:
			"Narrowed on {date} at {time}. The rule now covers {change}.",
		kept: "Kept on {date} at {time}. Nothing changed.",
		disabled: "Turned off on {date} at {time}.",
		viewRule: "View rule",
		confirmMerge:
			"Confirm it is you. This change adds Merge to the rule. It is applied right after.",
		appOnly: "Answer this suggestion in the Helm app.",
	},
};

const nl = {
	ruleStats: {
		thisWeek: "deze week",
		reversed: "teruggedraaid",
		reversedShare: "terug",
		weekStats: "Deze week {n} beantwoord · {r} teruggedraaid",
		offStats: "Uit sinds {date} · {n} beantwoord · {r} teruggedraaid",
		sinceStats: "sinds {date} · {n} beantwoord · {r} terug",
		lastWeeks: "Laatste 4 weken",
		legendAnswered: "beantwoord",
		legendReversed: "teruggedraaid",
		totals: "{n} beantwoord · {r} teruggedraaid in 4 weken",
		capped: "{n}+",
		lastAnswers: "Laatste antwoorden",
		noAnswers: "Nog geen antwoorden onder deze regel.",
		youChose: "jij: {answer}",
		backInNow: "terug in Nu",
		weekColumn: "Deze week",
		weekCell: "{n} · {r} terug",
		a11yWeek: "Week {week}: {n} beantwoord, {r} teruggedraaid",
		a11yStats:
			"Deze week {n} beantwoord, {r} teruggedraaid, {p} procent teruggedraaid",
	},
	ruleReview: {
		kindChip: "regel",
		title: "Weekvoorstel: {rule}",
		question: "Deze regel houden, verruimen of inperken?",
		answered: "{n} beantwoord",
		reversed: "{n} teruggedraaid",
		quietWeeks: "{n} weken zonder",
		reversedShare: "{p} % terug",
		widen: "Voorstel: verruimen",
		narrow: "Voorstel: inperken",
		disableTitle: "Voorstel: uitzetten",
		changed: "1 gewijzigd",
		applyWiden: "Verruim: {change}",
		applyNarrow: "Inperk: {change}",
		keep: "Houden",
		keepHint: "Er verandert niets.",
		disable: "Uitzetten",
		disableHint: "De regel gaat uit.",
		upToTier: "tot risico {tier}",
		lowOnly: "alleen laag",
		alsoSection: "ook {section}",
		withoutSection: "zonder {section}",
		onlyApps: "alleen {apps}",
		fieldTier: "Tot risico",
		fieldSections: "Secties",
		fieldApps: "Apps",
		allApps: "Alle",
		highMergeStays:
			"Merges met risico hoog blijven uit; daar is de aparte schakelaar voor.",
		widenReason: "4 weken zonder terugdraaien en {n} antwoorden vorige week.",
		narrowReasonApp:
			"De {n} teruggedraaide antwoorden waren allemaal voor {name}.",
		narrowReasonSection:
			"De {n} teruggedraaide antwoorden waren allemaal {name}.",
		narrowReasonTier:
			"{n} van de {total} antwoorden zijn vorige week teruggedraaid.",
		disableReason:
			"{n} van de {total} antwoorden zijn teruggedraaid, en de regel geldt al alleen voor laag risico.",
		footer:
			"Van Helm · elke maandag, per regel met antwoorden. Alleen in de Helm-app te beantwoorden.",
		stale:
			"Je hebt de regel gewijzigd na dit voorstel ({when}). Het voorstel staat uit; Houden en Uitzetten kunnen nog.",
		staleChip: "verouderd",
		ruleGone: "De regel is verwijderd, dus dit voorstel geldt niet meer.",
		applied: "Verruimd op {date} om {time}. De regel geldt nu {change}.",
		appliedNarrow: "Ingeperkt op {date} om {time}. De regel geldt nu {change}.",
		kept: "Gehouden op {date} om {time}. Er is niets veranderd.",
		disabled: "Uitgezet op {date} om {time}.",
		viewRule: "Regel bekijken",
		confirmMerge:
			"Bevestig dat jij het bent. Deze wijziging voegt Mergen toe aan de regel. Daarna wordt hij meteen toegepast.",
		appOnly: "Beantwoord dit voorstel in de Helm-app.",
	},
} satisfies typeof en;

export const ruleReview = { en, nl };
