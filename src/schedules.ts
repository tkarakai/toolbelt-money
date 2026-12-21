// World's commitment schedules, as Money reads them: `subjects.arrangements` (World's subjects 1.4)
// answers each arrangement's roles (who is in each, from when to when, with shares in basis
// points) and its terms, each a timeline of segments. A `commitment-schedule` term says who pays
// whom (`debtor`, `creditor`: roles), how much (`amount`, or a `variable` amount with an optional
// `estimate`), in which `currency`, how often (`recurrence`, null for once) and from when (`due`).
// This file turns those into occurrences for each chart whose reporting entity is in the debtor or
// creditor role on the occurrence's date (LifeOR2 §12.1); model.ts keeps them as expected flows
// and, once due, monetary obligations. Pure functions: World's answer in, occurrences out.
import { isRecurrence, occurrences as ruleDates, type Recurrence } from "@toolbelt/sdk";
import { addDays, dateWords, periodWords } from "./amounts";

/** The type of term Money reads. */
export const SCHEDULE = "commitment-schedule";
/** Whole, in basis points: a share of 6000 is 60%. */
export const WHOLE = 10_000;

export type Assignment = { thing: string; thingLabel: string; from: string; to: string; share: number | null };
export type RoleDetail = { id: string; name: string; participation: string; shares: boolean; assignments: Assignment[] };
export type Segment = { from: string; until: string; fields: Record<string, unknown> };
export type TermDetail = { id: string; type: string; name: string; timeline: Segment[] };
/** An arrangement as `subjects.arrangements` answers it: what Money reads of it. */
export type ArrangementDetail = { id: string; name: string; starts: string; ends: string; roles: RoleDetail[]; terms: TermDetail[] };

/** A commitment schedule's fields in one segment, as World answers them (a role field resolved to `{ role, roleLabel, things }`). */
export type ScheduleFields = { debtor: string | null; creditor: string | null; variable: boolean; amount: number | null; estimate: number | null; currency: string; recurrence: Recurrence | null; due: string };

const str = (v: unknown) => (typeof v === "string" ? v : "");
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dateOrEmpty = (v: unknown) => (typeof v === "string" && DATE.test(v) ? v : "");
const minor = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null);

/** World's `arrangements` answer, read defensively: anything malformed is left out. */
export function parseArrangements(answer: unknown): ArrangementDetail[] {
	const list = (answer as { arrangements?: unknown })?.arrangements;
	if (!Array.isArray(list)) return [];
	return list.flatMap((a): ArrangementDetail[] => {
		if (!a || typeof a !== "object" || typeof a.id !== "string" || !/^\d{1,18}$/.test(a.id)) return [];
		const roles = (Array.isArray(a.roles) ? a.roles : []).flatMap((r: Record<string, unknown>): RoleDetail[] =>
			r && typeof r.id === "string"
				? [
						{
							id: r.id,
							name: str(r.name),
							participation: str(r.participation),
							shares: r.shares === true,
							assignments: (Array.isArray(r.assignments) ? r.assignments : []).flatMap((x: Record<string, unknown>): Assignment[] =>
								x && typeof x.thing === "string" ? [{ thing: x.thing, thingLabel: str(x.thingLabel), from: dateOrEmpty(x.from), to: dateOrEmpty(x.to), share: typeof x.share === "number" && Number.isInteger(x.share) && x.share >= 0 && x.share <= WHOLE ? x.share : null }] : [],
							),
						},
					]
				: [],
		);
		const terms = (Array.isArray(a.terms) ? a.terms : []).flatMap((t: Record<string, unknown>): TermDetail[] =>
			t && typeof t.id === "string" && typeof t.type === "string" && Array.isArray(t.timeline)
				? [{ id: t.id, type: t.type, name: str(t.name) || str(t.typeLabel), timeline: t.timeline.flatMap((s: Record<string, unknown>): Segment[] => (s && typeof s.fields === "object" && s.fields ? [{ from: dateOrEmpty(s.from), until: dateOrEmpty(s.until), fields: s.fields as Record<string, unknown> }] : [])) }]
				: [],
		);
		return [{ id: a.id, name: str(a.name) || str(a.label), starts: dateOrEmpty(a.starts), ends: dateOrEmpty(a.ends), roles, terms }];
	});
}

/** A segment's commitment-schedule fields, or undefined when they don't read as one. */
export function scheduleFields(f: Record<string, unknown>): ScheduleFields | undefined {
	const role = (v: unknown) => (v && typeof v === "object" && typeof (v as { role?: unknown }).role === "string" ? (v as { role: string }).role : null);
	const due = dateOrEmpty(f.due);
	const currency = typeof f.currency === "string" && /^[A-Z]{3}$/.test(f.currency) ? f.currency : "";
	if (!due || !currency) return undefined;
	const recurrence = f.recurrence === null || f.recurrence === undefined ? null : isRecurrence(f.recurrence) ? (f.recurrence as Recurrence) : undefined;
	if (recurrence === undefined) return undefined;
	return { debtor: role(f.debtor), creditor: role(f.creditor), variable: f.variable === true, amount: minor(f.amount), estimate: minor(f.estimate), currency, recurrence, due };
}

/** Whether an assignment holds on a day: `from` and `to` are inclusive, "" open. */
export const holds = (a: Pick<Assignment, "from" | "to">, day: string) => (a.from === "" || a.from <= day) && (a.to === "" || a.to >= day);

/**
 * A thing's share of a role on a day, in basis points: its recorded share in a role that holds
 * shares, the unrecorded rest split evenly among those in it without one, and the whole in a role
 * that doesn't hold shares. 0 when it isn't in the role that day.
 */
export function shareOn(role: RoleDetail, thing: string, day: string): number {
	const holders = role.assignments.filter((a) => holds(a, day));
	const mine = holders.filter((a) => a.thing === thing);
	if (!mine.length) return 0;
	if (!role.shares) return WHOLE;
	const recorded = holders.reduce((t, a) => t + (a.share ?? 0), 0);
	const unrecorded = holders.filter((a) => a.share === null).length;
	const rest = Math.max(0, WHOLE - recorded);
	return Math.min(WHOLE, mine.reduce((t, a) => t + (a.share ?? (unrecorded ? rest / unrecorded : 0)), 0));
}

/** The things in a role on a day, each once, in World's order, with their labels. */
export const thingsOn = (role: RoleDetail | undefined, day: string): { id: string; name: string }[] => {
	const out: { id: string; name: string }[] = [];
	for (const a of role?.assignments ?? []) if (holds(a, day) && !out.some((x) => x.id === a.thing)) out.push({ id: a.thing, name: a.thingLabel || a.thing });
	return out;
};

/** A chart as schedules see it: its reporting entity (a World thing) and the first day it wants occurrences from. */
export type ChartScope = { id: number; entity: string; from: string };

/** One occurrence of a schedule for one chart (LifeOR2's expected flow, before it is kept). */
export type Occurrence = {
	chart: number;
	/** Stable: the term's id and the occurrence's date (`world:<term>:<date>`). */
	key: string;
	term: string;
	termName: string;
	arrangement: string;
	arrangementName: string;
	date: string;
	/** "Rent, Jan 2027": the term and its period, as an obligation's reference. */
	reference: string;
	/** The chart's part in minor units, or null for a variable amount without an estimate. */
	amount: number | null;
	/** A variable amount, its estimate used. */
	estimate: boolean;
	/** Receivable when the chart's entity is the creditor, payable when the debtor. */
	direction: "receivable" | "payable";
	/** The things in the other role that day: the first is the obligation's counterparty. */
	parties: { id: string; name: string }[];
	/** The first thing in the arrangement's subject roles that day: what the money is for. */
	subject: { id: string; name: string } | null;
	currency: string;
};

/** The stable key of an occurrence: the term and the date. */
export const occurrenceKey = (term: string, date: string) => `world:${term}:${date}`;

/** A segment's occurrence dates in [lo, hi] (both inclusive, local dates). */
function datesIn(f: ScheduleFields, lo: string, hi: string): string[] {
	if (lo > hi) return [];
	if (f.recurrence === null) return f.due >= lo && f.due <= hi ? [f.due] : [];
	const after = lo > f.due ? addDays(lo, -1) : undefined;
	return ruleDates(f.recurrence, f.due, { ...(after && { after }), limit: 1000 }).filter((d) => d <= hi);
}

/**
 * How a period is named: the month for monthly and yearly schedules, the day otherwise, nothing for
 * once. A name kept in the reference (and the obligation's, which the person may edit), so in one
 * form whatever the home currency: en-US's words ("Jan 2027").
 */
function periodName(f: ScheduleFields, date: string): string {
	if (f.recurrence === null) return "";
	return f.recurrence.freq === "monthly" || f.recurrence.freq === "yearly" ? periodWords(date, undefined) : dateWords(date, undefined);
}

/**
 * Every occurrence of every commitment schedule from each chart's `from` to `to` (inclusive),
 * for the charts whose reporting entity is in the schedule's debtor or creditor role on the day.
 * Each comes from the segment that holds that day and lies within the arrangement's start and end.
 * The chart's amount is its entity's share of its role (`shareOn`), rounded to the minor unit.
 */
export function scheduleOccurrences(arrangements: ArrangementDetail[], charts: ChartScope[], to: string): Occurrence[] {
	if (!charts.length) return [];
	const earliest = charts.reduce((d, c) => (c.from < d ? c.from : d), charts[0].from);
	const out: Occurrence[] = [];
	for (const a of arrangements) {
		const subjects = a.roles.filter((r) => r.participation === "subject");
		for (const t of a.terms) {
			if (t.type !== SCHEDULE) continue;
			for (const s of t.timeline) {
				const f = scheduleFields(s.fields);
				if (!f || !f.debtor || !f.creditor || f.debtor === f.creditor) continue;
				const debtor = a.roles.find((r) => r.id === f.debtor);
				const creditor = a.roles.find((r) => r.id === f.creditor);
				if (!debtor || !creditor) continue;
				const lo = [earliest, s.from, a.starts].reduce((x, y) => (y > x ? y : x), "");
				const hi = [to, s.until ? addDays(s.until, -1) : "", a.ends].filter(Boolean).reduce((x, y) => (y < x ? y : x));
				for (const date of datesIn(f, lo, hi)) {
					for (const c of charts) {
						if (date < c.from) continue;
						const owes = shareOn(debtor, c.entity, date);
						const owed = shareOn(creditor, c.entity, date);
						// Paying yourself moves nothing; a chart in neither role isn't party to it.
						if ((owes > 0) === (owed > 0)) continue;
						const share = owes || owed;
						const base = f.variable ? f.estimate : f.amount;
						const amount = base === null ? null : Math.round((base * share) / WHOLE);
						if (amount === 0) continue;
						const period = periodName(f, date);
						const subject = subjects.flatMap((r) => thingsOn(r, date))[0] ?? null;
						out.push({
							chart: c.id,
							key: occurrenceKey(t.id, date),
							term: t.id,
							termName: t.name,
							arrangement: a.id,
							arrangementName: a.name,
							date,
							reference: period ? `${t.name}, ${period}` : t.name,
							amount,
							estimate: f.variable,
							direction: owed > 0 ? "receivable" : "payable",
							parties: thingsOn(owed > 0 ? debtor : creditor, date),
							subject,
							currency: f.currency,
						});
					}
				}
			}
		}
	}
	return out.sort((x, y) => x.date.localeCompare(y.date) || x.key.localeCompare(y.key) || x.chart - y.chart);
}
