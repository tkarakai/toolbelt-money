// The `accounts` service Money provides (docs/architecture.md, "The accounts service"): for World
// arrangement ids, the financial accounts linked to each (an account's Arrangement in World) with
// their balances as Money shows them and where Money shows them. Everything here reads; nothing is
// kept for callers.
import { InvalidInput } from "@toolbelt/sdk";
import { accountKind, type AccountKind, type Money } from "./model";

export const ACCOUNTS_SERVICE = "accounts";
/** The most arrangement ids one call or one change signal names. */
export const ARRANGEMENTS_LIMIT = 100;
/** The screen that shows financial accounts; `select` is the account's id there. */
export const ACCOUNTS_SCREEN = "accounts";

/**
 * One linked financial account. `balance` and `cleared` are in minor units of its chart's currency
 * (`currency`, `decimals`), signed as Money shows them: what the account holds, negative when it's
 * owed (a credit card or a loan owing reads below zero). `type` is its ledger account's type.
 */
export type LinkedAccount = {
	id: number;
	name: string;
	kind: AccountKind;
	type: "asset" | "liability";
	chart: string;
	currency: string;
	decimals: number;
	balance: number;
	cleared: number;
	opened: string;
	archived: boolean;
	screen: string;
	select: string;
};
export type LinkedItem = { arrangement: string; accounts: LinkedAccount[] };

const isId = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 200;

/** Checks `linked`'s params as untrusted input: 1 to `ARRANGEMENTS_LIMIT` arrangement ids, repeats answered once. */
export function linkedParams(params: unknown): string[] {
	if (typeof params !== "object" || params === null || Array.isArray(params)) throw new InvalidInput("Params must be an object.");
	const ids = (params as Record<string, unknown>).arrangements;
	if (!Array.isArray(ids) || !ids.length || ids.length > ARRANGEMENTS_LIMIT || !ids.every(isId)) throw new InvalidInput(`arrangements must be a list of 1 to ${ARRANGEMENTS_LIMIT} World arrangement ids.`);
	return [...new Set(ids as string[])];
}

/** Every linked financial account by the arrangement it's linked to, in Accounts' order. */
function byArrangement(m: Money): Map<string, LinkedAccount[]> {
	const balances = m.balances();
	const charts = new Map(m.charts().map((c) => [c.id, c.name]));
	const out = new Map<string, LinkedAccount[]>();
	for (const a of m.accounts()) {
		if (a.arrangement === null) continue;
		const c = m.chartCurrency(a.chart);
		const b = balances.get(a.id) ?? { balance: 0, cleared: 0 };
		const item: LinkedAccount = {
			id: a.id,
			name: a.name,
			kind: a.kind,
			type: accountKind(a.kind).type,
			chart: charts.get(a.chart) ?? "",
			currency: c.code,
			decimals: c.decimals,
			balance: b.balance,
			cleared: b.cleared,
			opened: a.opened,
			archived: a.archived,
			screen: ACCOUNTS_SCREEN,
			select: String(a.id),
		};
		out.set(a.arrangement, [...(out.get(a.arrangement) ?? []), item]);
	}
	return out;
}

/** One item per arrangement id, in the order asked; one with no linked account answers an empty list. */
export function linked(m: Money, arrangements: string[]): { items: LinkedItem[] } {
	const all = byArrangement(m);
	return { items: arrangements.map((arrangement) => ({ arrangement, accounts: all.get(arrangement) ?? [] })) };
}

/**
 * A fingerprint of what `linked` answers for every arrangement an account is linked to: two differ
 * for an id exactly when its answer did. Money compares them after its writes; an id that loses
 * its last account differs too (it's missing afterwards).
 */
export function linkedFingerprints(m: Money): Map<string, string> {
	return new Map([...byArrangement(m)].map(([id, accounts]) => [id, JSON.stringify(accounts)]));
}
