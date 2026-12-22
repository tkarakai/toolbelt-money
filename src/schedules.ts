// World's commitment schedules, as Money reads them: `subjects.arrangements` (World's subjects 1.4)
// answers each arrangement's roles (who is in each, from when to when, with shares in basis
// points) and its terms, each a timeline of segments. A `commitment-schedule` term says who pays
// whom (`debtor`, `creditor`: roles), how much (`amount`, or a `variable` amount with an optional
// `estimate`), in which `currency`, how often (`recurrence`, null for once) and from when (`due`).
// From subjects 1.8 a schedule also says whether it is paid automatically (`autopay`), after how
// many days a payment is late (`graceDays`, with the contract's `lateFee` in words), and which loan
// it repays (`repays`, with the `escrow` part of each payment); a `deposit` term answers its one or
// two payments as `flows`. A World before 1.8 answers none of these, and nothing changes.
// This file turns those into occurrences for each chart whose reporting entity is in the debtor or
// creditor role on the occurrence's date (LifeOR2 §12.1); model.ts keeps them as expected flows
// and, once due, monetary obligations. Pure functions: World's answer in, occurrences out.
import { isRecurrence, occurrences as ruleDates, type Recurrence } from "@toolbelt/sdk";
import { addDays, keptDay, monthText } from "./amounts";

/** The types of term Money reads: a schedule's occurrences, a deposit's flows, and a loan with its rate (loans.ts). */
export const SCHEDULE = "commitment-schedule";
export const DEPOSIT = "deposit";
/** The most days after its due day a payment can be before it is late (World's `graceDays`). */
export const GRACE_MAX = 90;
/** Whole, in basis points: a share of 6000 is 60%. */
export const WHOLE = 10_000;

export type Assignment = { thing: string; thingLabel: string; from: string; to: string; share: number | null };
export type RoleDetail = { id: string; name: string; participation: string; shares: boolean; assignments: Assignment[] };
export type Segment = { from: string; until: string; fields: Record<string, unknown> };
/** One payment of a deposit term as World answers it (subjects 1.8): the roles are ids, `amount` minor units. */
export type FlowDetail = { date: string; from: string; to: string; amount: number; currency: string; name: string };
export type TermDetail = { id: string; type: string; name: string; timeline: Segment[]; flows?: FlowDetail[] };
/** An arrangement as `subjects.arrangements` answers it: what Money reads of it. */
export type ArrangementDetail = { id: string; name: string; starts: string; ends: string; roles: RoleDetail[]; terms: TermDetail[] };

/** A commitment schedule's fields in one segment, as World answers them (a role field resolved to `{ role, roleLabel, things }`). */
export type ScheduleFields = {
	debtor: string | null;
	creditor: string | null;
	variable: boolean;
	amount: number | null;
	estimate: number | null;
	currency: string;
	recurrence: Recurrence | null;
	due: string;
	/** Paid automatically (1.8); false when World doesn't say. */
	autopay: boolean;
	/** Days after the due day before a payment is late (1.8), 0 to `GRACE_MAX`; null when World doesn't say. */
	graceDays: number | null;
	/** The late fee in the contract's words (1.8), or "". */
	lateFee: string;
	/** The loan term these payments repay (1.8), or null. */
	repays: { term: string; name: string } | null;
	/** The part of each payment that goes to escrow, in minor units (1.8), or null. */
	escrow: number | null;
};

const str = (v: unknown) => (typeof v === "string" ? v : "");
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dateOrEmpty = (v: unknown) => (typeof v === "string" && DATE.test(v) ? v : "");
const minor = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null);
const code = (v: unknown) => (typeof v === "string" && /^[A-Z]{3}$/.test(v) ? v : "");
/** A role field as World resolves it (`{ role, roleLabel, things }`): the role's id, or null. */
export const roleOf = (v: unknown) => (v && typeof v === "object" && typeof (v as { role?: unknown }).role === "string" ? (v as { role: string }).role : null);

/** A deposit term's flows, read defensively: on the term, else in its segments' fields. Malformed ones are left out. */
function flowsOf(t: Record<string, unknown>): FlowDetail[] {
	const lists = Array.isArray(t.flows) ? [t.flows] : (Array.isArray(t.timeline) ? t.timeline : []).map((s: { fields?: { flows?: unknown } }) => s?.fields?.flows).filter(Array.isArray);
	const out: FlowDetail[] = [];
	for (const f of lists.flat() as Record<string, unknown>[]) {
		if (!f || typeof f !== "object") continue;
		const role = (v: unknown) => roleOf(v) ?? (typeof v === "string" ? v : "");
		const flow = { date: dateOrEmpty(f.date), from: role(f.from), to: role(f.to), amount: minor(f.amount) ?? 0, currency: code(f.currency), name: str(f.name).replace(/\s+/g, " ").trim() };
		if (!flow.date || !flow.from || !flow.to || flow.from === flow.to || !flow.amount || !flow.currency) continue;
		if (!out.some((x) => x.date === flow.date)) out.push(flow);
	}
	return out;
}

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
		const terms = (Array.isArray(a.terms) ? a.terms : []).flatMap((t: Record<string, unknown>): TermDetail[] => {
			if (!t || typeof t.id !== "string" || typeof t.type !== "string" || !Array.isArray(t.timeline)) return [];
			const flows = t.type === DEPOSIT ? flowsOf(t) : [];
			return [{ id: t.id, type: t.type, name: str(t.name) || str(t.typeLabel), timeline: t.timeline.flatMap((s: Record<string, unknown>): Segment[] => (s && typeof s.fields === "object" && s.fields ? [{ from: dateOrEmpty(s.from), until: dateOrEmpty(s.until), fields: s.fields as Record<string, unknown> }] : [])), ...(flows.length && { flows }) }];
		});
		return [{ id: a.id, name: str(a.name) || str(a.label), starts: dateOrEmpty(a.starts), ends: dateOrEmpty(a.ends), roles, terms }];
	});
}

/** A segment's commitment-schedule fields, or undefined when they don't read as one. */
export function scheduleFields(f: Record<string, unknown>): ScheduleFields | undefined {
	const due = dateOrEmpty(f.due);
	const currency = code(f.currency);
	if (!due || !currency) return undefined;
	const recurrence = f.recurrence === null || f.recurrence === undefined ? null : isRecurrence(f.recurrence) ? (f.recurrence as Recurrence) : undefined;
	if (recurrence === undefined) return undefined;
	const repays = f.repays as { term?: unknown; name?: unknown } | null | undefined;
	return {
		debtor: roleOf(f.debtor),
		creditor: roleOf(f.creditor),
		variable: f.variable === true,
		amount: minor(f.amount),
		estimate: minor(f.estimate),
		currency,
		recurrence,
		due,
		autopay: f.autopay === true,
		graceDays: typeof f.graceDays === "number" && Number.isInteger(f.graceDays) && f.graceDays >= 0 && f.graceDays <= GRACE_MAX ? f.graceDays : null,
		lateFee: str(f.lateFee).replace(/\s+/g, " ").trim().slice(0, 200),
		repays: repays && typeof repays === "object" && typeof repays.term === "string" && repays.term ? { term: repays.term, name: str(repays.name) } : null,
		escrow: minor(f.escrow),
	};
}

/** The first day a payment due on `due` is late: the day after its grace days ran out. */
export const lateDay = (due: string, graceDays: number) => addDays(due, graceDays + 1);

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
	/** The first day it is late (`lateDay`), when its schedule gives grace days; null otherwise: late the day after it's due. */
	late: string | null;
	/** Its schedule is paid automatically. */
	autopay: boolean;
	/** Its schedule's late fee, in the contract's words, or "". */
	lateFee: string;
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
 * form whatever the person's region: "Jan 2027", "Jan 5, 2027".
 */
function periodName(f: ScheduleFields, date: string): string {
	if (f.recurrence === null) return "";
	return f.recurrence.freq === "monthly" || f.recurrence.freq === "yearly" ? monthText(date) : keptDay(date);
}

/**
 * Every occurrence of every commitment schedule from each chart's `from` to `to` (inclusive),
 * for the charts whose reporting entity is in the schedule's debtor or creditor role on the day.
 * Each comes from the segment that holds that day and lies within the arrangement's start and end.
 * The chart's amount is its entity's share of its role (`shareOn`), rounded to the minor unit.
 * A deposit's flows (its payment, and its return once World can date it) are occurrences by the same
 * rules: the entity in a flow's `from` role pays, in its `to` role receives.
 */
export function scheduleOccurrences(arrangements: ArrangementDetail[], charts: ChartScope[], to: string): Occurrence[] {
	if (!charts.length) return [];
	const earliest = charts.reduce((d, c) => (c.from < d ? c.from : d), charts[0].from);
	const out: Occurrence[] = [];
	for (const a of arrangements) {
		const subjects = a.roles.filter((r) => r.participation === "subject");
		for (const t of a.terms) {
			for (const s of t.type === SCHEDULE ? t.timeline : []) {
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
							late: f.graceDays === null ? null : lateDay(date, f.graceDays),
							autopay: f.autopay,
							lateFee: f.lateFee,
						});
					}
				}
			}
			// A deposit's payment and its return (subjects 1.8): World gives the dates, so nothing is worked out here.
			for (const flow of t.type === DEPOSIT ? (t.flows ?? []) : []) {
				const payer = a.roles.find((r) => r.id === flow.from);
				const receiver = a.roles.find((r) => r.id === flow.to);
				if (!payer || !receiver || flow.date > to) continue;
				// Who is in a role on a day outside the arrangement (paid before it starts, returned after it ends) is who was in it then.
				const day = a.starts && flow.date < a.starts ? a.starts : a.ends && flow.date > a.ends ? a.ends : flow.date;
				for (const c of charts) {
					if (flow.date < c.from) continue;
					const owes = shareOn(payer, c.entity, day);
					const owed = shareOn(receiver, c.entity, day);
					if ((owes > 0) === (owed > 0)) continue;
					const amount = Math.round((flow.amount * (owes || owed)) / WHOLE);
					if (amount === 0) continue;
					out.push({
						chart: c.id,
						key: occurrenceKey(t.id, flow.date),
						term: t.id,
						termName: t.name,
						arrangement: a.id,
						arrangementName: a.name,
						date: flow.date,
						reference: flow.name || t.name,
						amount,
						estimate: false,
						direction: owed > 0 ? "receivable" : "payable",
						parties: thingsOn(owed > 0 ? payer : receiver, day),
						subject: subjects.flatMap((r) => thingsOn(r, day))[0] ?? null,
						currency: flow.currency,
						late: null,
						autopay: false,
						lateFee: "",
					});
				}
			}
		}
	}
	return out.sort((x, y) => x.date.localeCompare(y.date) || x.key.localeCompare(y.key) || x.chart - y.chart);
}
