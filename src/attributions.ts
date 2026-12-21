// The `attributions` service Money provides (docs/architecture.md, "The attributions service"):
// for World subject ids, what was spent on and earned from each, as subject or as context, how many
// portions say so, and the latest lines with the screen and row that show their entry. Everything
// here reads; nothing is kept for callers.
import { InvalidInput } from "@toolbelt/sdk";
import { checkDate, isCategoryType, type Money, type Portion } from "./model";
import { Invalid } from "./store";

export const ATTRIBUTIONS = "attributions";
/** The most ids one call or one change signal names. */
export const IDS_LIMIT = 100;
export const LINES_DEFAULT = 5;
export const LINES_LIMIT = 20;
/** The screen that shows an entry, and the row id it has there (the entry's id as text). */
export const ENTRY_SCREEN = "transactions";

export type As = "subject" | "context";
export type AboutParams = { ids: string[]; from?: string; to?: string; as: As; lines: number };
/** One line: a portion of an income or expense posting, signed as money in (+) or out (−), in its chart's currency. */
export type Line = { entry: number; date: string; amount: number; currency: string; decimals: number; counterparty: string; account: string; chart: string; screen: string; select: string };
/** What was spent and earned in one currency (API 1.1). */
export type Total = { currency: string; decimals: number; spent: number; earned: number; portions: number };
/**
 * `currency`, `decimals`, `spent` and `earned` are the totals in the currency most of the id's
 * portions are in (the first chart's on a tie or without any); `totals` gives every currency's, that one
 * first (API 1.1). `portions` counts them all.
 */
export type About = { id: string; currency: string; decimals: number; spent: number; earned: number; portions: number; totals: Total[]; lines: Line[] };
export type AboutAnswer = { as: As; from: string | null; to: string | null; items: About[] };

/** One attributed portion, flattened with what a line shows; `kind` from its ledger account's type. */
type Hit = { entry: number; posting: number; date: string; kind: "income" | "expense"; amount: number; currency: string; decimals: number; subject: string | null; context: string | null; counterparty: string; account: string; chart: string };

const isId = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 200;

/** Checks `about`'s params as untrusted input. */
export function aboutParams(params: unknown): AboutParams {
	if (typeof params !== "object" || params === null || Array.isArray(params)) throw new InvalidInput("Params must be an object.");
	const p = params as Record<string, unknown>;
	if (!Array.isArray(p.ids) || !p.ids.length || p.ids.length > IDS_LIMIT || !p.ids.every(isId)) throw new InvalidInput(`ids must be a list of 1 to ${IDS_LIMIT} subject ids.`);
	const date = (v: unknown, field: string) => {
		if (v === undefined || v === null) return undefined;
		if (typeof v !== "string") throw new InvalidInput(`${field} must be a date (YYYY-MM-DD).`);
		try {
			return checkDate(v, field);
		} catch (e) {
			if (e instanceof Invalid) throw new InvalidInput(`${field} must be a date (YYYY-MM-DD).`);
			throw e;
		}
	};
	const from = date(p.from, "from");
	const to = date(p.to, "to");
	if (from && to && from > to) throw new InvalidInput("from must not be after to.");
	const as = p.as ?? "subject";
	if (as !== "subject" && as !== "context") throw new InvalidInput('as must be "subject" or "context".');
	const lines = p.lines ?? LINES_DEFAULT;
	if (typeof lines !== "number" || !Number.isInteger(lines) || lines < 0 || lines > LINES_LIMIT) throw new InvalidInput(`lines must be a whole number from 0 to ${LINES_LIMIT}.`);
	return { ids: [...new Set(p.ids as string[])], from, to, as, lines };
}

/** Every classified portion of an income or expense posting naming a subject or a context, newest first. */
function hits(m: Money): Hit[] {
	const ledgers = new Map(m.ledgers().map((l) => [l.id, l]));
	const charts = new Map(m.charts().map((c) => [c.id, c.name]));
	const currencies = new Map(m.charts().map((c) => [c.id, m.chartCurrency(c.id)]));
	const labels = new Map<number, string>();
	const label = (id: number) => labels.get(id) ?? (labels.set(id, m.ledgerLabel(id)), labels.get(id)!);
	const counterparties = new Map(m.counterparties().map((c) => [c.id, c.name]));
	const all = m.allPortions();
	const out: Hit[] = [];
	for (const e of m.entries()) {
		for (const p of e.postings) {
			const l = ledgers.get(p.ledger);
			if (!l || !isCategoryType(l.type)) continue;
			const portions: Portion[] = all.get(`${e.id}:${p.key}`) ?? [];
			for (const x of portions) {
				if (x.unclassified || (x.subject === null && x.context === null)) continue;
				out.push({
					entry: e.id,
					posting: p.key,
					date: e.date,
					kind: l.type,
					amount: x.amount,
					currency: currencies.get(l.chart)?.code ?? "",
					decimals: currencies.get(l.chart)?.decimals ?? 2,
					subject: x.subject,
					context: x.context,
					counterparty: e.counterparty !== null ? (counterparties.get(e.counterparty) ?? "") : "",
					account: label(l.id),
					chart: charts.get(l.chart) ?? "",
				});
			}
		}
	}
	return out;
}

/**
 * What Money's books say about each subject id: spent (expense portions, debit positive, so a
 * refund takes it down) and earned (income portions, credit turned positive) in minor units of
 * each chart's currency, between `from` and `to` (inclusive, by the entry's date), with how many
 * portions name it and the latest lines. Amounts in different currencies are never added up.
 */
export function about(m: Money, q: AboutParams): AboutAnswer {
	const personal = m.chartCurrency(m.charts()[0].id);
	const all = hits(m).filter((h) => (!q.from || h.date >= q.from) && (!q.to || h.date <= q.to));
	const items = q.ids.map((id): About => {
		const mine = all.filter((h) => (q.as === "subject" ? h.subject : h.context) === id);
		const byCurrency = new Map<string, Total>();
		for (const h of mine) {
			const t = byCurrency.get(h.currency) ?? (byCurrency.set(h.currency, { currency: h.currency, decimals: h.decimals, spent: 0, earned: 0, portions: 0 }), byCurrency.get(h.currency)!);
			if (h.kind === "expense") t.spent += h.amount;
			else t.earned -= h.amount;
			t.portions++;
		}
		const totals = [...byCurrency.values()].sort((a, b) => b.portions - a.portions || Number(b.currency === personal.code) - Number(a.currency === personal.code) || a.currency.localeCompare(b.currency));
		const main = totals[0] ?? { currency: personal.code, decimals: personal.decimals, spent: 0, earned: 0, portions: 0 };
		return {
			id,
			currency: main.currency,
			decimals: main.decimals,
			spent: main.spent,
			earned: main.earned,
			portions: mine.length,
			totals,
			lines: mine.slice(0, q.lines).map((h) => ({ entry: h.entry, date: h.date, amount: -h.amount, currency: h.currency, decimals: h.decimals, counterparty: h.counterparty, account: h.account, chart: h.chart, screen: ENTRY_SCREEN, select: String(h.entry) })),
		};
	});
	return { as: q.as, from: q.from ?? null, to: q.to ?? null, items };
}

/**
 * A fingerprint of what `about` could answer for each subject or context id, over all time: two
 * fingerprints differ for an id exactly when one of its answers may have. Money compares them
 * after its writes to tell consumers which ids changed.
 */
export function fingerprints(m: Money): Map<string, string> {
	const parts = new Map<string, string[]>();
	const add = (id: string | null, as: As, h: Hit) => {
		if (id === null) return;
		const list = parts.get(id) ?? (parts.set(id, []), parts.get(id)!);
		list.push(`${as}|${h.entry}|${h.posting}|${h.date}|${h.kind}|${h.amount}|${h.currency}|${h.counterparty}|${h.account}|${h.chart}`);
	};
	for (const h of hits(m)) {
		add(h.subject, "subject", h);
		add(h.context, "context", h);
	}
	return new Map([...parts].map(([id, list]) => [id, list.join("\n")]));
}

/** The ids whose fingerprint differs between two readings. */
export function changedIds(before: Map<string, string>, after: Map<string, string>): string[] {
	const ids = new Set([...before.keys(), ...after.keys()]);
	return [...ids].filter((id) => before.get(id) !== after.get(id)).sort();
}
