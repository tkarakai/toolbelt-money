// The `obligations` service Money provides (docs/architecture.md, "The obligations service"): for
// World's schedule occurrences, by Money's key (`world:<term>:<YYYY-MM-DD>`), whether the money is
// paid, as a record facet status (the SDK's `RecordStatusFacet`), with the amount, what's still
// outstanding and where Money shows it. Everything here reads; nothing is kept for callers.
import { InvalidInput, type RecordStatusFacet } from "@toolbelt/sdk";
import type { Expected, Money, Obligation } from "./model";

export const OBLIGATIONS_SERVICE = "obligations";
/** The most keys one call names. */
export const KEYS_LIMIT = 200;
/** The most keys one change signal names; more say "anything may have changed". */
export const SIGNAL_LIMIT = 100;
/** The screen that shows obligations and expected flows; `select` is the row's id there. */
export const OBLIGATIONS_SCREEN = "obligations";

/**
 * One occurrence as `status` answers it. `amount` and `outstanding` are in minor units of the
 * currency its chart of accounts keeps (`currency`, `decimals`), null for a variable amount without an estimate; `due` the
 * day it's due; `late` (1.1) the first day it is late when its schedule gives grace days, else null
 * (late the day after it's due); `settledOn` the day of the last settlement once nothing is outstanding.
 */
export type StatusItem = {
	key: string;
	status: RecordStatusFacet;
	amount: number | null;
	outstanding: number | null;
	currency: string;
	decimals: number;
	due: string;
	late: string | null;
	settledOn?: string;
	estimate: boolean;
	screen: string;
	select: string;
};

const isKey = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 200;

/** Checks `status`'s params as untrusted input: 1 to `KEYS_LIMIT` keys, repeats answered once. */
export function statusParams(params: unknown): string[] {
	if (typeof params !== "object" || params === null || Array.isArray(params)) throw new InvalidInput("Params must be an object.");
	const keys = (params as Record<string, unknown>).keys;
	if (!Array.isArray(keys) || !keys.length || keys.length > KEYS_LIMIT || !keys.every(isKey)) throw new InvalidInput(`keys must be a list of 1 to ${KEYS_LIMIT} occurrence keys (world:<term>:<YYYY-MM-DD>).`);
	return [...new Set(keys as string[])];
}

/**
 * What Money keeps for each occurrence key: the obligation it was incurred as, else the expected
 * flow still to come (or void). An occurrence can be kept for several charts (Me pays, a company I
 * run receives): the person's own chart answers, else the first chart in the person's order.
 */
function kept(m: Money): Map<string, { obligation?: Obligation; expected?: Expected }> {
	const personal = Number(m.store.meta("personal-chart"));
	const order = new Map(m.charts().map((c, i) => [c.id, c.id === personal ? -1 : i]));
	const rank = (chart: number) => order.get(chart) ?? order.size;
	const out = new Map<string, { chart: number; obligation?: Obligation; expected?: Expected }>();
	const obligations = new Map(m.obligations().map((o) => [o.id, o]));
	const offer = (key: string, chart: number, v: { obligation?: Obligation; expected?: Expected }) => {
		const had = out.get(key);
		if (!had || rank(chart) < rank(had.chart)) out.set(key, { chart, ...v });
	};
	for (const o of obligations.values()) if (o.occurrence !== null) offer(o.occurrence, o.chart, { obligation: o });
	for (const e of m.expectedFlows()) {
		// Incurred: its obligation answers (above); one the person deleted answers nothing.
		if (e.obligation !== null) continue;
		const had = out.get(e.occurrence);
		if (had?.obligation && had.chart === e.chart) continue;
		offer(e.occurrence, e.chart, { expected: e });
	}
	return out;
}

/** Whether an obligation is paid, as a record facet status: settled succeeded, void canceled, anything else open. */
function obligationItem(m: Money, key: string, o: Obligation): StatusItem {
	const c = m.chartCurrency(o.chart);
	const outstanding = m.outstanding(o);
	const settlements = m.settlementsOf(o.id);
	const settled = settlements.reduce((t, s) => t + s.amount, 0);
	const lastDay = settlements.map((s) => m.entry(s.entry)?.date ?? "").sort().at(-1) || undefined;
	let status: RecordStatusFacet;
	if (o.void) status = { state: "canceled", reason: "Voided in Money" };
	else if (outstanding <= 0) status = { state: "succeeded", reason: lastDay ? `Paid on ${m.day(lastDay)}` : "Nothing outstanding", ...(lastDay && { since: lastDay }) };
	else if (settled > 0) status = { state: "open", reason: `${m.moneyIn(o.chart, settled)} paid, ${m.moneyIn(o.chart, outstanding)} outstanding` };
	else status = { state: "open", reason: "Not paid yet" };
	return {
		key,
		status,
		amount: o.amount,
		outstanding: o.void ? 0 : Math.max(0, outstanding),
		currency: c.code,
		decimals: c.decimals,
		due: o.due,
		late: o.late ?? null,
		...(status.state === "succeeded" && lastDay && { settledOn: lastDay }),
		estimate: o.estimate === true,
		screen: OBLIGATIONS_SCREEN,
		select: String(o.id),
	};
}

/** An expected flow not yet incurred: open, with its predicted amount; void (World no longer schedules it): canceled. */
function expectedItem(m: Money, key: string, e: Expected): StatusItem {
	const c = m.chartCurrency(e.chart);
	return {
		key,
		status: e.void ? { state: "canceled", reason: "No longer scheduled" } : { state: "open", reason: "Expected, not due yet" },
		amount: e.amount,
		outstanding: e.void ? 0 : e.amount,
		currency: c.code,
		decimals: c.decimals,
		due: e.date,
		late: e.late ?? null,
		estimate: e.estimate,
		screen: OBLIGATIONS_SCREEN,
		select: String(e.id),
	};
}

/** Each key Money has an obligation or an expected flow for, in the order asked; unknown keys are left out. */
export function status(m: Money, keys: string[]): { items: StatusItem[] } {
	const all = kept(m);
	return {
		items: keys.flatMap((key) => {
			const k = all.get(key);
			if (k?.obligation) return [obligationItem(m, key, k.obligation)];
			if (k?.expected) return [expectedItem(m, key, k.expected)];
			return [];
		}),
	};
}

/**
 * A fingerprint of what `status` answers for every key Money keeps: two differ for a key exactly
 * when its status, amounts, due day, late day or currency did. Money compares them after its writes.
 */
export function statusFingerprints(m: Money): Map<string, string> {
	const all = kept(m);
	const { items } = status(m, [...all.keys()]);
	return new Map(items.map((i) => [i.key, JSON.stringify([i.status.state, i.status.reason, i.amount, i.outstanding, i.due, i.late, i.settledOn, i.currency, i.decimals, i.estimate, i.select])]));
}
