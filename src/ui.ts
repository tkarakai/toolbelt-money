// How Money's screens look, all drawn from the declaration (declared.ts) so they can't drift from
// what agents are told, with every label from labels.ts. Amounts and dates are typed values
// (`ui.typed-values`) that ToolBelt formats by the person's region; each amount carries its chart's
// currency. Journal entries (each seen from one financial account: a register with running
// balances), Financial accounts (by chart, with balances), Counterparties, Monetary obligations
// (what's overdue and due soon first) and Settings (charts of accounts and ledger accounts).
import { HUES, typed, type Context, type Dialog, type Node, type Row, type TypedValue, type View } from "@toolbelt/sdk";
import { existsSync } from "node:fs";
import { accountFacts, ACCOUNTS, ARCHIVED, chartFacts, CHARTS_SIDEBAR, COUNTERPARTIES, DATE_RANGES, expectedFacts, ledgerFacts, OBLIGATIONS, obligationFacts, TRANSACTIONS, transactionFacts, ui, UNCLASSIFIED, UPCOMING } from "./declared";
import { ACCOUNT_KIND_LABELS, ACCOUNT_KIND_SECTIONS, DIRECTION_LABELS, L, LEDGER_TYPE_LABELS, N, STATUS_LABELS } from "./labels";
import { repaymentOn } from "./loans";
import {
	ACCOUNT_KINDS,
	accountKind,
	addDays,
	currency,
	daysBetween,
	fileName,
	graceUntil,
	HORIZON_DAYS,
	isCategoryType,
	kindLabel,
	LEDGER_TYPES,
	listWords,
	moneyText,
	monthText,
	keptDay,
	NEW_LEDGER,
	lateFrom,
	type Account,
	type AccountKind,
	type Chart,
	type Counterparty,
	type Doc,
	type Entry,
	type Expected,
	type Ledger,
	type Money,
	type Obligation,
	type ObligationStatus,
	type Portion,
	type Posting,
	type Preferences,
	type ScheduleTerms,
	type SplitPlan,
} from "./model";
import { Invalid } from "./store";
import type { World } from "./world";

// ── drafts ──────────────────────────────────────────────────────────────

/** Whether a new entry's amount is money out of the financial account or into it. */
export type Flow = "out" | "in";
/**
 * New journal entry's draft until Save: the account's id, the counterparty's name, the amount
 * (unsigned minor units, its sign from `flow`), a category id ("" none), World ids. `flowSet`: the
 * person chose the flow, so a category no longer picks it.
 */
export type TransactionDraft = { dialog: "transaction-new"; account: string; counterparty: string; amount: number | null; flow: Flow; flowSet: boolean; date: string; category: string; categorySet: boolean; subject: string; context: string; cleared: boolean; clearedSet: boolean; notes: string; error?: string };
export type TransferDraft = { dialog: "transfer-new"; from: string; to: string; amount: number | null; date: string; notes: string; error?: string };
/** A split's draft on the entry seen from posting `from`: Add split, or Edit split (`key`). `amount` is as booked to the split: positive is money out of the account for it. */
export type SplitDraft = { dialog: "split-new" | "split-edit"; entry: number; from: number; key?: number; ledger: string; amount: number | null; memo: string; subject: string; context: string; portions: boolean; error?: string };
/** A portion's draft: Attribution (edit portion `index`) or Split off part (from portion `index`); `amount` unsigned. */
export type PortionDraft = { dialog: "portion-edit" | "portion-split"; entry: number; posting: number; index: number; amount: number | null; subject: string; context: string; classified: boolean; error?: string };
export type SettleEntryDraft = { dialog: "settle-entry"; entry: number; obligation: string; amount: number | null; error?: string };
export type SettleObligationDraft = { dialog: "settle-obligation"; obligation: number; posting: string; amount: number | null; error?: string };
/** Add receipt or Add document (on an entry or an obligation), or Edit (with the document's id). */
export type DocumentDraft = { dialog: "document-new" | "document-edit"; entry?: number; obligation?: number; document?: number; path: string; title: string; notes: string; error?: string };
export type AccountDraft = { dialog: "account-new"; name: string; kind: AccountKind; chart: string; opening: number | null; opened: string; arrangement: string; notes: string; error?: string };
export type ValueDraft = { dialog: "account-value"; account: number; amount: number | null; date: string; notes: string; error?: string };
export type CounterpartyDraft = { dialog: "counterparty-new"; name: string; ledger: string; subject: string; notes: string; error?: string };
export type ObligationDraft = { dialog: "obligation-new"; direction: "receivable" | "payable"; chart: string; counterparty: string; reference: string; amount: number | null; due: string; context: string; notes: string; error?: string };
export type AdjustmentDraft = { dialog: "adjustment-new"; obligation: number; amount: number | null; date: string; reason: string; error?: string };
export type ChartDraft = { dialog: "chart"; id?: number; name: string; entity: string; entityName: string; currency: string; error?: string };
export type LedgerDraft = { dialog: "ledger"; chart: string; name: string; type: "income" | "expense"; parent: string; error?: string };
export type LedgerMoveDraft = { dialog: "ledger-delete"; id: number; to: string; error?: string };
export type Draft =
	| TransactionDraft
	| TransferDraft
	| SplitDraft
	| PortionDraft
	| SettleEntryDraft
	| SettleObligationDraft
	| DocumentDraft
	| AccountDraft
	| ValueDraft
	| CounterpartyDraft
	| ObligationDraft
	| AdjustmentDraft
	| ChartDraft
	| LedgerDraft
	| LedgerMoveDraft;

export const transactionDraft = (today: string, account = ""): TransactionDraft => ({ dialog: "transaction-new", account, counterparty: "", amount: null, flow: "out", flowSet: false, date: today, category: "", categorySet: false, subject: "", context: "", cleared: false, clearedSet: false, notes: "" });
/**
 * A New journal entry draft with what the person hasn't set filled in: In or out by the ledger
 * account; the ledger account by the financial account's kind (Health savings: Health), else the
 * counterparty's default; Cleared on for an account that clears itself.
 */
export function withDefaults(m: Money, d: TransactionDraft): TransactionDraft {
	const account = m.account(Number(d.account));
	const theirs = d.counterparty ? m.counterpartyNamed(d.counterparty)?.ledger : undefined;
	const usual = theirs != null && (!account || m.ledger(theirs)?.chart === account.chart) ? m.ledger(theirs) : undefined;
	const chosen = d.categorySet ? (d.category ? m.ledger(Number(d.category)) : undefined) : usual;
	const flow = d.flowSet ? d.flow : chosen?.type === "income" ? "in" : "out";
	const category = d.categorySet ? chosen : ((account && m.suggestedCategory(account.id, flow)) ?? usual);
	return { ...d, flow, category: category ? String(category.id) : "", cleared: d.clearedSet ? d.cleared : !!account && m.clearsItself(account.ledger) };
}
export const transferDraft = (today: string, from = "", to = ""): TransferDraft => ({ dialog: "transfer-new", from, to, amount: null, date: today, notes: "" });
export const accountDraft = (today: string, chart: string): AccountDraft => ({ dialog: "account-new", name: "", kind: "checking", chart, opening: null, opened: today, arrangement: "", notes: "" });
export const counterpartyDraft = (): CounterpartyDraft => ({ dialog: "counterparty-new", name: "", ledger: "", subject: "", notes: "" });
export const obligationDraft = (chart: string, due: string): ObligationDraft => ({ dialog: "obligation-new", direction: "receivable", chart, counterparty: "", reference: "", amount: null, due, context: "", notes: "" });

/** How many transactions a drawer lists; the rest are on Journal entries. */
export const RECENT_SHOWN = 10;
/** Obligations due within this many days are "due soon". */
export const SOON_DAYS = 7;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const words = (search: string) => search.toLowerCase().split(/\s+/).filter(Boolean);
const history = (ctx: Context, row: number, created: number): Node[] =>
	ctx.capabilities.has("ui.history") ? [{ type: "card", title: "History", children: [{ type: "history", row: String(row), created }] }] : [];
const errorText = (error?: string): Node[] => (error ? [{ type: "text", text: error, tone: "danger" }] : []);
const idText = (id: number | string | null | undefined) => (id === null || id === undefined ? "" : String(id));
const muted = (text: string) => ({ text, tone: "muted" as const });
/** Two to four short, exclusive options as a segmented control (`ui.segmented-field`; a dropdown on older hosts). */
const SEGMENTED = { appearance: "segmented" as const };

// ── typed values ────────────────────────────────────────────────────────

/** An amount ToolBelt writes by the person's region, with the currency's symbol and decimals. */
export const amount = (minor: number, code: string): TypedValue => typed.money(minor, code);
/** An amount with "+" for money in: "+$20.00", "-$12.50". */
export const signed = (minor: number, code: string): TypedValue => (minor > 0 ? typed.text(["+", typed.money(minor, code)]) : typed.money(minor, code));
/** A day ToolBelt writes by the person's region, with its year: "Dec 28, 2026" (US), "28 Dec 2026". */
export const day = (date: string): TypedValue => typed.date(date.slice(0, 10));
/**
 * A day where this year's year is noise (a due day, a register's day under its month, a recent
 * entry): "Dec 28" ("28 Dec") this year, with the year in another ("Jan 5, 2027"), so it can't be misread.
 */
export const nearDay = (date: string, today: string): TypedValue => (date.slice(0, 4) === today.slice(0, 4) ? typed.date(date.slice(0, 10), "day") : day(date));
/** A money field's value: minor units in the field's currency, or null when empty. */
export const moneyValue = (minor: number | null | undefined, code: string) => (minor === null || minor === undefined ? null : { minor, currency: code });
/** Amounts per currency, as one typed text: "$1,200.00", or "$1,200.00 and €90.00" across currencies. */
function perCurrency(totals: Map<string, number>, sign = false, order: string[] = []): TypedValue {
	const at = (code: string) => (order.includes(code) ? order.indexOf(code) : order.length);
	const nonzero = [...totals].filter(([, v]) => v !== 0).sort(([a], [b]) => at(a) - at(b));
	const list: [string, number][] = nonzero.length ? nonzero : [[[...totals.keys()][0] ?? "USD", 0]];
	const parts: (string | TypedValue)[] = [];
	list.forEach(([code, minor], i) => {
		if (i) parts.push(i === list.length - 1 ? " and " : ", ");
		parts.push(sign ? signed(minor, code) : amount(minor, code));
	});
	return typed.text(parts);
}
const add = (totals: Map<string, number>, code: string, minor: number) => totals.set(code, (totals.get(code) ?? 0) + minor);
/** A page summary: text and typed values joined with " · ". */
function summaryOf(items: (string | TypedValue | (string | TypedValue)[])[]): TypedValue {
	const parts: (string | TypedValue)[] = [];
	items.forEach((x, i) => {
		if (i) parts.push(" · ");
		parts.push(...(Array.isArray(x) ? x : [x]));
	});
	return typed.text(parts);
}

/** The first and last day of a Date filter option, as local dates, today being `today` (the person's). */
export function dateRange(option: string, today: string): [string, string] | undefined {
	const [y, m] = today.split("-").map(Number);
	const first = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}-01`;
	const thisMonth = first(y, m);
	switch (option) {
		case "this-month":
			return [thisMonth, today];
		case "last-month":
			return [m === 1 ? first(y - 1, 12) : first(y, m - 1), addDays(thisMonth, -1)];
		case "30d":
			return [addDays(today, -29), today];
		case "90d":
			return [addDays(today, -89), today];
		case "this-year":
			return [`${y}-01-01`, today];
		case "last-year":
			return [`${y - 1}-01-01`, `${y - 1}-12-31`];
	}
	return undefined;
}

// ── what a render needs ─────────────────────────────────────────────────

/** A World schedule left out because its currency isn't its chart's. */
export type Skipped = { term: string; arrangement: string; currency: string; chart: number };

/** Everything a page needs to draw names, computed once per render. */
export type Names = {
	m: Money;
	w: World;
	prefs: Preferences;
	accounts: Map<number, Account>;
	byLedger: Map<number, Account>;
	labels: Map<number, string>;
	counterparties: Map<number, Counterparty>;
	charts: Map<number, Chart>;
	portions: Map<string, Portion[]>;
	/** The obligations still owed, for settlement suggestions. */
	open: Obligation[];
	/** World's schedules left out for their currency. */
	otherCurrency: Skipped[];
	/** The currency code a chart keeps its books in. */
	cur: (chart: number) => string;
	/** The charts' currencies, in the charts' order: amounts across currencies are listed so. */
	codes: string[];
	/** Today in the person's time zone, once per render. */
	today: string;
};
export const namesOf = (m: Money, w: World): Names => {
	const accounts = m.accounts();
	const charts = m.charts();
	const codes = new Map(charts.map((c) => [c.id, m.chartCurrency(c.id).code]));
	return {
		m,
		w,
		prefs: m.prefs(),
		accounts: new Map(accounts.map((a) => [a.id, a])),
		byLedger: new Map(accounts.map((a) => [a.ledger, a])),
		labels: m.ledgerLabels(),
		counterparties: new Map(m.counterparties().map((c) => [c.id, c])),
		charts: new Map(charts.map((c) => [c.id, c])),
		portions: m.allPortions(),
		open: m.obligations().filter((o) => !o.void && m.outstanding(o) > 0),
		otherCurrency: [],
		cur: (chart) => codes.get(chart) ?? m.chartCurrency(chart).code,
		codes: [...new Set(codes.values())],
		today: m.today(),
	};
};

/** An amount as plain text for searching: as the person reads it, and in plain digits ("45.20"). */
function searchMoney(n: Names, minor: number, code: string): string {
	const d = currency(code)?.decimals ?? 2;
	const plainDigits = (Math.abs(minor) / 10 ** d).toFixed(d);
	return `${moneyText(minor, code, n.prefs)}\n${plainDigits}`;
}

/** A ledger account as a split names it: an account by its name, uncategorized as none, a category by its label in its chart. */
const ledgerWords = (n: Names, ledger: number) => {
	const a = n.byLedger.get(ledger);
	if (a) return L.accountChoice(a.name);
	if (n.m.isUncategorized(ledger)) return L.noCategory;
	return n.m.ledgerLabel(ledger);
};
const chartName = (n: Names, id: number) => n.charts.get(id)?.name ?? "—";
/** A chart's reporting entity as it reads now: World's name, else the one last seen or kept. */
export const entityWords = (n: Pick<Names, "w">, c: Chart) => (c.entity !== null ? n.w.name(c.entity, c.entityName) : c.entityName);

/** A portion as it reads: its subject and context, or Unclassified. */
export function portionWords(n: Names, p: Portion): string {
	const parts = [p.subject !== null ? n.w.name(p.subject, p.subjectName) : "", p.context !== null ? n.w.name(p.context, p.contextName) : ""].filter(Boolean);
	return parts.length ? parts.join(" · ") : p.unclassified ? L.unclassified : L.general;
}

/** An entry seen from one of its postings on the register. */
export type Seen = { entry: Entry; posting: Posting; account: Account };
const portionsOf = (n: Names, e: Entry, p: Posting) => n.portions.get(`${e.id}:${p.key}`) ?? [{ amount: p.amount, subject: null, subjectName: "", context: null, contextName: "", unclassified: true }];
/** The postings of an entry to attribute: those on income and expense ledger accounts. */
const categoryPostings = (n: Names, e: Entry) => e.postings.filter((p) => isCategoryType(n.m.ledger(p.ledger)?.type));

/** How a transaction reads: its counterparty, or "Transfer to/from" the other account, else "No counterparty". */
export function transactionTitle(n: Names, s: Seen): string {
	const shape = n.m.shape(s.entry, n.byLedger);
	if (shape === "transfer") {
		const other = n.m.cashPostings(s.entry, n.byLedger).find((c) => c.posting.key !== s.posting.key);
		const name = other?.account.name ?? "—";
		return s.posting.amount < 0 ? L.transferTo(name) : L.transferFrom(name);
	}
	if (n.m.isValueUpdate(s.entry)) return L.valueUpdate;
	return s.entry.counterparty !== null ? (n.counterparties.get(s.entry.counterparty)?.name ?? L.noCounterparty) : L.noCounterparty;
}

/** What an entry was for, as the register's second line says it: its ledger account, "3 postings", or a transfer. */
function whatFor(n: Names, s: Seen): { text: string; muted: boolean } {
	const shape = n.m.shape(s.entry, n.byLedger);
	if (shape === "transfer") {
		const other = n.m.cashPostings(s.entry, n.byLedger).find((c) => c.posting.key !== s.posting.key);
		return { text: other && other.account.chart !== s.account.chart ? `${N.Transfer} · ${chartName(n, other.account.chart)}` : N.Transfer, muted: true };
	}
	if (shape === "split") return { text: L.splitCount(s.entry.postings.length - 1), muted: true };
	const other = s.entry.postings.find((p) => p.key !== s.posting.key);
	if (!other || n.m.isUncategorized(other.ledger)) return { text: L.noCategory, muted: true };
	return { text: n.m.ledgerLabel(other.ledger), muted: false };
}

/** An entry seen from the first of `accounts` it is on (the Account filter), else its own perspective. */
export function seenFrom(n: Names, e: Entry, accounts: number[] = []): Seen {
	const posting = n.m.perspective(e, accounts, n.byLedger);
	return { entry: e, posting, account: n.byLedger.get(posting.ledger)! };
}

/**
 * What Settle and split would do to an entry whose suggested settlement repays a loan
 * (`Money.planSplit`), by World's terms as last answered (loans.ts `repaymentOn`): the schedule's
 * loan and escrow on the occurrence's day, the rate on the day it was due. Undefined when it isn't
 * offered: without World, a loan the schedule repays, a rate, or a loan account linked to the arrangement.
 */
export function splitOf(n: Names, e: Entry, hit: { obligation: Obligation; posting: Posting }): SplitPlan | undefined {
	const x = hit.obligation.occurrence !== null ? n.m.expectedOf(hit.obligation.id) : undefined;
	if (!x) return undefined;
	const terms = repaymentOn(n.w.arrangements(), x.arrangement, x.term, x.date, hit.obligation.due);
	if (!terms || terms.rate === null) return undefined;
	return n.m.planSplit(e, hit.posting.key, hit.obligation, { arrangement: x.arrangement, rate: terms.rate, escrow: terms.escrow });
}
/** A ledger account as a loan payment's part names where it goes: a financial account by its name, any other by its label. */
/** Where a part of a split goes: a financial account by name, else a ledger account's label; the interest ledger account a plan still has to add by its label and "(new)". */
export const splitTarget = (n: Names, ledger: number, plan?: Pick<SplitPlan, "create">) =>
	ledger === NEW_LEDGER && plan?.create ? `${plan.create.label} (${L.addedMark})` : (n.byLedger.get(ledger)?.name ?? n.m.ledgerLabel(ledger));

/** Facts of an entry as seen. */
export function factsOf(n: Names, s: Seen) {
	const shape = n.m.shape(s.entry, n.byLedger);
	const cats = categoryPostings(n, s.entry);
	const one = shape === "simple" ? cats[0] : undefined;
	const hit = shape !== "transfer" && n.open.length > 0 ? n.m.suggestSettlement(s.entry, n.open) : undefined;
	return transactionFacts({
		cleared: s.posting.cleared,
		transfer: shape === "transfer",
		split: shape === "split",
		cross: shape === "transfer" && n.m.crossChart(s.entry),
		portions: !!one && portionsOf(n, s.entry, one).length > 1,
		// Subject, Context and Classified show with World, or when they name something in it.
		world: n.w.connected() || (!!one && portionsOf(n, s.entry, one).some((p) => p.subject !== null || p.context !== null)),
		category: cats.length > 0,
		suggested: !!hit,
		splittable: !!hit && !!splitOf(n, s.entry, hit),
	});
}

/** The words a transaction is found by. */
function searchText(n: Names, s: Seen): string {
	const e = s.entry;
	const parts = [transactionTitle(n, s), e.notes, s.account.name, searchMoney(n, s.posting.amount, n.cur(s.account.chart))];
	for (const p of e.postings) {
		parts.push(p.memo, ledgerWords(n, p.ledger));
		for (const x of portionsOf(n, e, p)) parts.push(portionWords(n, x));
	}
	return parts.join("\n").toLowerCase();
}

/** The transactions a view shows: its search and filters applied, newest first, each seen from the filtered account. */
export function visibleTransactions(n: Names, view: Pick<View, "search" | "filters">): Seen[] {
	const { m } = n;
	const f = view.filters;
	const accounts = (f.account ?? []).map(Number);
	const ledgers = new Set(accounts.map((id) => n.accounts.get(id)?.ledger));
	const ranges = (f.date ?? []).map((o) => dateRange(o, n.today)).filter((r) => r !== undefined);
	// A group in the Category filter takes the categories in it.
	const categories = new Set((f.category ?? []).flatMap((id) => [Number(id), ...m.childrenOf(Number(id)).map((c) => c.id)]));
	const counterparties = new Set((f.counterparty ?? []).map(Number));
	const unclassifiedOnly = (f.attribution ?? []).includes(UNCLASSIFIED);
	const w = words(view.search);
	return m
		.entries()
		.filter((e) => n.m.cashPostings(e, n.byLedger).length > 0)
		.filter((e) => !accounts.length || e.postings.some((p) => ledgers.has(p.ledger)))
		.filter((e) => !categories.size || e.postings.some((p) => categories.has(p.ledger)))
		.filter((e) => !counterparties.size || (e.counterparty !== null && counterparties.has(e.counterparty)))
		.filter((e) => !ranges.length || ranges.some(([a, b]) => e.date >= a && e.date <= b))
		.filter((e) => !unclassifiedOnly || m.unclassifiedIn(e, n.portions))
		.map((e) => seenFrom(n, e, accounts))
		.filter((s) => !w.length || w.every((x) => searchText(n, s).includes(x)));
}

// ── Journal entries ─────────────────────────────────────────────────────

/** An entry's or an obligation's documents: links to files where they are, each with whether it's there. */
function documentsCard(m: Money, docs: Doc[], title: string, list: "receipts" | "documents", action: "add-receipt" | "add-document", empty: string): Node {
	return {
		type: "card",
		title,
		actions: [ui.action(action)],
		children: !docs.length
			? [{ type: "text", text: empty, tone: "muted" }]
			: [
					{
						type: "list",
						id: list,
						of: list,
						items: docs.map((d) => {
							const file = m.filePath(d);
							const there = existsSync(file);
							return { id: String(d.id), title: d.title, subtitle: m.shownPath(d), icon: there ? `file:${file}` : "file-x", ...(!there && { meta: "File missing" }), actions: ui.itemActions(list) };
						}),
					},
				],
	};
}

/** The entry's other postings, seen from the account (amounts in its sign: they add up to its amount). */
function splitsCard(n: Names, s: Seen, facts: ReturnType<typeof factsOf>): Node {
	const others = s.entry.postings.filter((p) => p.key !== s.posting.key);
	const myChart = s.account.chart;
	const code = n.cur(myChart);
	return {
		type: "card",
		title: N.Postings,
		// Add is a plus; Split attribution is named, as a split icon alone doesn't say what it divides.
		actions: [ui.action("add-split"), ...(facts.split || facts.portions || !facts.category ? [] : [ui.action("split-attribution", undefined, { showLabel: true })])],
		children: facts.split
			? [
					{
						type: "list",
						id: "splits",
						of: "splits",
						items: others.map((p) => {
							const chart = n.m.ledger(p.ledger)?.chart ?? myChart;
							const ps = portionsOf(n, s.entry, p);
							const sub = [p.memo, chart !== myChart ? chartName(n, chart) : "", isCategoryType(n.m.ledger(p.ledger)?.type) ? (ps.length > 1 ? plural(ps.length, N.portion, N.portions) : portionWords(n, ps[0])) : ""].filter(Boolean).join(" · ");
							return { id: String(p.key), title: ledgerWords(n, p.ledger), ...(sub && { subtitle: sub }), meta: signed(-p.amount, code), icon: n.byLedger.has(p.ledger) ? "arrow-left-right" : "tag", actions: ui.itemActions("splits") };
						}),
					},
					{ type: "text", text: L.splitsAddUp(s.account.name), tone: "muted" },
				]
			: [{ type: "text", text: `One payment for several things? Add a ${N.posting} for each ${N.ledger} it went to, or split off part of its ${N.attribution} to say what each part was for.`, tone: "muted" }],
	};
}

/** Every portion of every income and expense posting: what each part was for. */
function attributionCard(n: Names, s: Seen, facts: ReturnType<typeof factsOf>): Node {
	const cats = categoryPostings(n, s.entry);
	const code = n.cur(s.account.chart);
	const open = cats.flatMap((p) => portionsOf(n, s.entry, p)).filter((x) => x.unclassified).reduce((t, x) => t - x.amount, 0);
	return {
		type: "card",
		title: N.Attribution,
		description: `What each part was for (a ${N.Subject.toLowerCase()} in World) and what it was part of (a ${N.Context.toLowerCase()}: ${N.contextIs}).`,
		children: [
			{
				type: "list",
				id: "portions",
				of: "portions",
				items: cats.flatMap((p) =>
					portionsOf(n, s.entry, p).map((x, i) => ({
						id: `${p.key}:${i}`,
						title: portionWords(n, x),
						...(facts.split && { subtitle: ledgerWords(n, p.ledger) }),
						meta: signed(-x.amount, code),
						icon: x.unclassified ? "circle-dashed" : x.subject !== null ? "box" : x.context !== null ? "handshake" : "circle-check",
						...(x.unclassified && { tone: "muted" as const }),
						actions: ui.itemActions("portions"),
					})),
				),
			},
			...(open ? [{ type: "text" as const, text: typed.text([signed(open, code), " still unclassified"]), tone: "muted" as const }] : []),
		],
	};
}

function settlesCard(n: Names, s: Seen, ctx: Context, facts: ReturnType<typeof factsOf>): Node {
	const list = n.m.settlementsOfEntry(s.entry.id);
	const hit = facts.suggested ? n.m.suggestSettlement(s.entry, n.open) : undefined;
	const o = hit?.obligation;
	const plan = hit && facts.splittable ? splitOf(n, s.entry, hit) : undefined;
	const code = n.cur(s.account.chart);
	return {
		type: "card",
		title: L.settles,
		// The suggestion's Settle it is the section's main action, filled and named; a loan payment's
		// Settle and split is named beside it; the plain Settle stays an icon. Alone, Settle is named
		// too, or its check mark reads as a status.
		actions: hit ? [ui.action("settle-suggested", undefined, { primary: true, showLabel: true }), ...(plan ? [ui.action("settle-and-split", undefined, { showLabel: true })] : []), ui.action("settle-transaction")] : [ui.action("settle-transaction", undefined, { showLabel: true })],
		children: o
			? [
					{ type: "text", text: typed.text([`${L.suggested} ${n.m.obligationTitle(o)}${o.context !== null ? ` (${n.w.name(o.context, o.contextName)})` : ""}: `, amount(n.m.outstanding(o), n.cur(o.chart)), ` ${L.due.toLowerCase()} `, nearDay(o.due, n.today), "."]) },
					// What Settle and split would book, in figures, before the person (or an agent) chooses it.
					...(plan ? [{ type: "text" as const, text: typed.text([`${L.splitLead} `, ...plan.parts.flatMap((x, i) => [i ? ", " : "", `${L.splitParts[x.kind]} `, amount(x.amount, code), ` to ${splitTarget(n, x.ledger, plan)}`]), "."]) }] : []),
				]
			: !list.length
				? [{ type: "text", text: `Paid an invoice or a bill with it? Settle the ${N.obligation} here.`, tone: "muted" }]
				: [
						{
							type: "list",
							id: "settles",
							of: "settles",
							items: list.map((x) => {
								const o = n.m.obligation(x.obligation)!;
								return { id: String(x.id), title: n.m.obligationTitle(o), subtitle: typed.text([`${STATUS_LABELS[n.m.status(o)]} · ${L.due} `, nearDay(o.due, n.today)]), meta: amount(x.amount, n.cur(o.chart)), icon: "badge-check", actions: ui.itemActions("settles") };
							}),
							...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-obligation") }),
						},
					],
	};
}

function transactionRow(n: Names, s: Seen, ctx: Context, month: { label: string; net?: TypedValue }, running?: Map<number, number>, receipts = 0): Row {
	const { m } = n;
	const e = s.entry;
	const code = n.cur(s.account.chart);
	const facts = factsOf(n, s);
	const shape = m.shape(e, n.byLedger);
	const cats = categoryPostings(n, e);
	const other = e.postings.find((p) => p.key !== s.posting.key)!;
	const settles = m.settlementsOfEntry(e.id).length;
	let form: Node;
	if (facts.transfer) {
		const cash = m.cashPostings(e, n.byLedger);
		const out = cash.find((x) => x.posting.amount < 0)!;
		const into = cash.find((x) => x.posting.amount > 0)!;
		const counters = m.counterPostings(e, n.byLedger);
		form = ui.form("transfer", {
			appearance: "inline",
			facts,
			values: {
				from: String(out.account.id),
				to: String(into.account.id),
				amount: moneyValue(Math.abs(s.posting.amount), code),
				date: e.date,
				...(facts.cross && { fromBooked: idText(counters.get(out.account.chart)?.ledger), toBooked: idText(counters.get(into.account.chart)?.ledger) }),
				cleared: s.posting.cleared,
				notes: e.notes,
			},
			fields: {
				amount: { currency: code },
				cleared: { description: `Cleared in ${s.account.name}` },
				notes: { markdown: true },
				...(facts.cross && { fromBooked: { description: `In ${chartName(n, out.account.chart)}'s books` }, toBooked: { description: `In ${chartName(n, into.account.chart)}'s books` } }),
			},
		});
	} else {
		const one = shape === "simple" ? cats[0] : undefined;
		const portion = one ? portionsOf(n, e, one)[0] : undefined;
		form = ui.form("transaction", {
			appearance: "inline",
			facts,
			values: {
				counterparty: e.counterparty !== null ? (n.counterparties.get(e.counterparty)?.name ?? "") : "",
				amount: moneyValue(Math.abs(s.posting.amount), code),
				flow: s.posting.amount < 0 ? "out" : "in",
				date: e.date,
				...(!facts.split && { category: m.isUncategorized(other.ledger) ? "" : String(other.ledger) }),
				...(!facts.split && !facts.portions && { subject: idText(portion?.subject), context: idText(portion?.context), classified: !!portion && !portion.unclassified }),
				account: String(s.account.id),
				cleared: s.posting.cleared,
				notes: e.notes,
			},
			fields: {
				counterparty: { placeholder: L.noCounterparty },
				amount: { currency: code, ...(facts.split && { description: `The ${N.postings} add up to it.` }) },
				flow: SEGMENTED,
				...(!facts.split && { category: { placeholder: L.noCategory } }),
				...(!facts.split && !facts.portions && { subject: { placeholder: n.w.connected() ? "Nothing in particular" : "World isn't connected" }, context: { placeholder: "None" } }),
				notes: { markdown: true, placeholder: "What it was, who it was with" },
			},
		});
	}
	const otherSide = facts.transfer ? m.cashPostings(e, n.byLedger).find((x) => x.posting.key !== s.posting.key) : undefined;
	const marks = [...(s.posting.cleared ? [{ icon: "circle-check", tooltip: L.cleared }] : []), ...(receipts ? [{ icon: "paperclip", tooltip: plural(receipts, N.document, N.documents) }] : []), ...(settles ? [{ icon: "file-check", tooltip: `${L.settles} ${plural(settles, N.obligation, N.obligations)}` }] : [])];
	const what = whatFor(n, s);
	return ui.row("transactions", {
		id: String(e.id),
		group: [{ id: e.date.slice(0, 7), label: month.label, icon: "calendar", ...(month.net && { summary: { label: L.net, value: month.net, column: "amount" } }) }],
		facts,
		cells: {
			counterparty: { text: transactionTitle(n, s), sub: what.text, icon: facts.transfer ? "arrow-left-right" : facts.split ? "split" : s.posting.amount > 0 ? "arrow-down-left" : "receipt", ...(e.counterparty === null && !facts.transfer && { tone: "muted" as const }), ...(marks.length && { marks }) },
			account: s.account.name,
			date: nearDay(e.date, n.today),
			amount: { text: signed(s.posting.amount, code), ...(s.posting.amount > 0 && { tone: "success" as const }) },
			...(running && { balance: { text: amount(running.get(e.id) ?? 0, code), ...((running.get(e.id) ?? 0) < 0 && { tone: "danger" as const }) } }),
		},
		pane: [
			form,
			...(otherSide
				? [
						{
							type: "card",
							title: L.otherSide,
							children: [
								{
									type: "list",
									id: "transfer",
									items: [{ id: String(e.id), title: otherSide.account.name, subtitle: [otherSide.posting.cleared ? L.cleared : `Not ${L.cleared.toLowerCase()}`, ...(facts.cross ? [chartName(n, otherSide.account.chart)] : [])].join(" · "), meta: signed(otherSide.posting.amount, n.cur(otherSide.account.chart)), icon: accountKind(otherSide.account.kind).icon }],
								},
							],
						} satisfies Node,
					]
				: []),
			...(!facts.transfer ? [splitsCard(n, s, facts)] : []),
			...(cats.length && (facts.split || facts.portions) ? [attributionCard(n, s, facts)] : []),
			...(!facts.transfer ? [settlesCard(n, s, ctx, facts)] : []),
			documentsCard(m, m.documentsOf({ entry: e.id }), N.Documents, "receipts", "add-receipt", "Link a receipt or an invoice where it is: Money never copies it."),
			...history(ctx, e.id, e.created),
		],
	});
}

/** The currency a draft's account books in, else the first chart's. */
const draftCurrency = (n: Names, account: string) => n.cur(n.accounts.get(Number(account))?.chart ?? [...n.charts.keys()][0] ?? 0);
/**
 * A New dialog's money field offers the other charts' currencies beside the amount when the books
 * are kept in several (with `onAccount`, those with an open account): picking one while the amount
 * is empty moves the dialog to a chart, or an account, in it (plugin.ts, `inCurrency`). Every amount
 * stays in its chart's currency.
 */
const currencyChoices = (n: Names, code: string, onAccount = false) => {
	const codes = n.codes.filter((c) => c !== code && (!onAccount || [...n.accounts.values()].some((a) => !a.archived && n.cur(a.chart) === c)));
	return codes.length ? { currencies: codes } : {};
};

function transactionDialog(d: TransactionDraft, n: Names) {
	const code = draftCurrency(n, d.account);
	const facts: Record<string, boolean> = n.w.connected() || d.subject || d.context ? { world: true } : {};
	return ui.dialog("transaction-new", {
	submit: { label: L.save },
	facts,
		children: [
			...errorText(d.error),
			ui.form("transaction-draft", {
			facts,
			values: { counterparty: d.counterparty, amount: moneyValue(d.amount, code), flow: d.flow, category: d.category, date: d.date, account: d.account, subject: d.subject, context: d.context, cleared: d.cleared, notes: d.notes },
				fields: {
					counterparty: { placeholder: `Choose or type a ${N.counterparty}…`, autofocus: true },
					amount: { currency: code, ...currencyChoices(n, code, true) },
					flow: SEGMENTED,
					category: { placeholder: L.noCategory },
					subject: { placeholder: n.w.connected() ? "Nothing in particular" : "World isn't connected" },
					context: { placeholder: "None", description: L.contextHint },
					notes: { markdown: true },
				},
			}),
		],
	});
}

function transferDialog(d: TransferDraft, n: Names) {
	const from = n.accounts.get(Number(d.from));
	const to = n.accounts.get(Number(d.to));
	const same = !!from && from.id === to?.id;
	const cross = from && to && from.chart !== to.chart;
	const otherCurrency = from && to && n.cur(from.chart) !== n.cur(to.chart);
	// One account on both sides, or two currencies: the description says why, once; Save waits for a pair it can move.
	const why = same ? L.sameAccount(from.name) : otherCurrency ? `${from.name} is in ${n.cur(from.chart)}, ${to.name} in ${n.cur(to.chart)}: moving money between currencies comes later.` : undefined;
	return ui.dialog("transfer-new", {
		submit: { label: L.save, ...(why && { disabled: true }) },
		...(why ? { description: why } : cross && { description: `Between ${chartName(n, from.chart)} and ${chartName(n, to.chart)}: each books it as Between charts. Change that in its drawer (a salary: Salaries and Salary).` }),
		children: [...(why ? [] : errorText(d.error)), ui.form("transfer-draft", { values: { from: d.from, to: d.to, amount: moneyValue(d.amount, draftCurrency(n, d.from)), date: d.date, notes: d.notes }, fields: { amount: { currency: draftCurrency(n, d.from), ...currencyChoices(n, draftCurrency(n, d.from), true), autofocus: true }, notes: { markdown: true } } })],
	});
}

function splitDialog(d: SplitDraft, n: Names) {
	const e = n.m.entry(d.entry);
	const from = e?.postings.find((p) => p.key === d.from);
	const code = n.cur(from ? (n.m.ledger(from.ledger)?.chart ?? 0) : 0);
	return ui.dialog(d.dialog, {
		facts: { ...(d.portions && { portions: true }) },
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("split-draft", {
				facts: { ...(d.portions && { portions: true }) },
				values: { ledger: d.ledger, amount: moneyValue(d.amount, code), memo: d.memo, ...(!d.portions && { subject: d.subject, context: d.context }) },
				fields: { ledger: { placeholder: `A ${N.ledger}, or a ${N.account}…`, autofocus: d.dialog === "split-new" }, amount: { currency: code, description: "What went to it, the same way as the rest; negative for money back." }, ...(!d.portions && { subject: { placeholder: "Nothing in particular" }, context: { placeholder: "None", description: L.contextHint } }) },
			}),
		],
	});
}

function portionDialog(d: PortionDraft, n: Names) {
	const p = n.m.entry(d.entry)?.postings.find((x) => x.key === d.posting);
	const code = n.cur(p ? (n.m.ledger(p.ledger)?.chart ?? 0) : 0);
	return ui.dialog(d.dialog, {
		submit: { label: L.save },
		...(d.dialog === "portion-split" && { description: `The part split off comes out of the ${N.portion} it splits.` }),
		children: [
			...errorText(d.error),
			ui.form("portion-draft", {
				values: { amount: moneyValue(d.amount, code), subject: d.subject, context: d.context, classified: d.classified },
				fields: { amount: { currency: code, autofocus: d.dialog === "portion-split" }, subject: { placeholder: "Nothing in particular" }, context: { placeholder: "None", description: L.contextHint }, classified: { description: "Off: nobody has said yet." } },
			}),
		],
	});
}

/** An open obligation as settling choices name it: its title, due day and what's outstanding. */
export const obligationChoice = (n: Names, o: Obligation) => `${n.m.obligationTitle(o)} · due ${n.m.day(o.due)} · ${n.m.moneyIn(o.chart, n.m.outstanding(o))}`;
/** A cash posting as settling choices name it: its day, title, amount and account. */
export const postingChoice = (n: Names, c: { entry: Entry; posting: Posting; account: Account }) => `${n.m.day(c.entry.date)} · ${transactionTitle(n, c)} · ${n.m.moneyIn(c.account.chart, c.posting.amount, true)} · ${c.account.name}`;

/** Whether a cash posting can pay an obligation: its chart, money in for a receivable and out for a payable. */
const pays = (n: Names, o: Obligation, c: { posting: Posting; account: Account }) => c.account.chart === o.chart && Math.sign(c.posting.amount) === (n.m.direction(o) === "receivable" ? 1 : -1);

/** The open obligations, as the `open-obligations` vocabulary and settling dialogs list them. */
export function openObligations(n: Names) {
	return n.m.obligations().filter((o) => !o.void && n.m.outstanding(o) > 0).map((o) => ({ id: String(o.id), label: obligationChoice(n, o), obligation: o }));
}

/**
 * The cash postings that could settle an open obligation (newest first, at most 400), as the
 * `settle-postings` vocabulary and settling dialogs list them, by "entry:posting".
 */
export function settlePostings(n: Names) {
	const open = openObligations(n).map((x) => x.obligation);
	const byLedger = n.m.accountsByLedger();
	const labels = new Set<string>();
	const out: { id: string; label: string; entry: Entry; posting: Posting; account: Account }[] = [];
	for (const entry of n.m.entries()) {
		for (const c of n.m.cashPostings(entry, byLedger)) {
			if (out.length >= 400) return out;
			if (n.m.capacity(entry.id, c.posting.key) <= 0 || !open.some((o) => pays(n, o, c))) continue;
			let label = postingChoice(n, { entry, posting: c.posting, account: c.account });
			if (labels.has(label)) label = `${label} (${entry.id})`;
			labels.add(label);
			out.push({ id: `${entry.id}:${c.posting.key}`, label, entry, posting: c.posting, account: c.account });
		}
	}
	return out;
}

function settleEntryDialog(d: SettleEntryDraft, n: Names) {
	// Every open obligation (the vocabulary), those this entry's money can settle first.
	const e = n.m.entry(d.entry);
	const cash = e ? n.m.cashPostings(e).filter((c) => n.m.capacity(e.id, c.posting.key) > 0) : [];
	const all = openObligations(n);
	const fits = all.filter((x) => cash.some((c) => pays(n, x.obligation, c)));
	const options = [...fits, ...all.filter((x) => !fits.includes(x))].map((x) => ({ value: x.id, label: x.label }));
	const code = n.cur(cash[0]?.account.chart ?? 0);
	return ui.dialog("settle-entry", {
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("settle-entry-draft", {
				values: { obligation: d.obligation, amount: moneyValue(d.amount, code) },
				fields: { obligation: { options, placeholder: fits.length ? `Choose the ${N.obligation}…` : `No open ${N.obligation} this can settle` }, amount: { currency: code, placeholder: "What's outstanding", description: `Empty: what's outstanding, or what's left of this ${N.entry}.` } },
			}),
		],
	});
}

function documentDialog(d: DocumentDraft) {
	const title = d.obligation !== undefined ? L.addDocumentTitle : L.addReceipt;
	return ui.dialog(d.dialog, {
		...(d.dialog === "document-new" && { values: { title } }),
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("document-draft", {
				values: { path: d.path, title: d.title, notes: d.notes },
				fields: { path: { placeholder: d.obligation !== undefined ? "~/Documents/Invoices/INV-2231.pdf" : "~/Documents/Receipts/Groceries.pdf", autofocus: d.dialog === "document-new", description: "Finder: select the file, hold ⌥ and choose Copy as Pathname." }, title: { placeholder: d.path.trim() ? fileName(d.path.trim()) : "The file's name" } },
			}),
		],
	});
}

/** The dialogs Journal entries shows. */
function transactionDialogs(draft: Draft | undefined, n: Names): { dialog?: Dialog } {
	if (draft?.dialog === "transaction-new") return { dialog: transactionDialog(draft, n) };
	if (draft?.dialog === "transfer-new") return { dialog: transferDialog(draft, n) };
	if (draft?.dialog === "split-new" || draft?.dialog === "split-edit") return { dialog: splitDialog(draft, n) };
	if (draft?.dialog === "portion-edit" || draft?.dialog === "portion-split") return { dialog: portionDialog(draft, n) };
	if (draft?.dialog === "settle-entry") return { dialog: settleEntryDialog(draft, n) };
	if (draft?.dialog === "document-new" || draft?.dialog === "document-edit") return { dialog: documentDialog(draft) };
	return {};
}

export function transactionsPage(n: Names, view: View, ctx: Context, draft: Draft | undefined): Node {
	const { m } = n;
	const all = m.entries();
	const shown = visibleTransactions(n, view);
	const only = (view.filters.account ?? []).length === 1 ? n.accounts.get(Number(view.filters.account![0])) : undefined;
	const running = only ? m.runningBalances(only.id) : undefined;
	const receipts = m.receiptCounts();
	// Money in and out of what's shown, per currency: a transfer between two accounts moves nothing, unless one is filtered.
	const into = new Map<string, number>();
	const out = new Map<string, number>();
	const months = new Map<string, Map<string, number>>();
	for (const s of shown) {
		const code = n.cur(s.account.chart);
		const month = months.get(s.entry.date.slice(0, 7)) ?? (months.set(s.entry.date.slice(0, 7), new Map()), months.get(s.entry.date.slice(0, 7))!);
		add(month, code, s.posting.amount);
		if (m.shape(s.entry, n.byLedger) === "transfer" && !only) continue;
		add(s.posting.amount > 0 ? into : out, code, s.posting.amount);
	}
	const shownCodes = new Set(shown.map((s) => n.cur(s.account.chart)));
	for (const c of shownCodes) {
		if (!into.has(c)) into.set(c, 0);
		if (!out.has(c)) out.set(c, 0);
	}
	if (!shownCodes.size) {
		const code = n.cur([...n.charts.keys()][0] ?? 0);
		into.set(code, 0);
		out.set(code, 0);
	}
	const balance = only ? m.balance(only.id) : undefined;
	const onlyCode = only ? n.cur(only.chart) : "";
	const summary = summaryOf([
		plural(shown.length, N.entry, N.entries),
		...(balance ? [[`${L.balance} `, amount(balance.balance, onlyCode)], [`${L.cleared} `, amount(balance.cleared, onlyCode)]] : [["In ", perCurrency(into, false, n.codes)], ["Out ", perCurrency(out, false, n.codes)]]),
	]);
	const count = (keys: (e: Entry) => (number | null)[]) => {
		const counts = new Map<string, number>();
		for (const e of all) for (const k of new Set(keys(e))) if (k !== null) counts.set(String(k), (counts.get(String(k)) ?? 0) + 1);
		return Object.fromEntries([...counts].map(([k, v]) => [k, { count: v }]));
	};
	const today = n.today;
	const dateCounts = Object.fromEntries(DATE_RANGES.map((r) => [r.value, { count: all.filter((e) => { const [a, b] = dateRange(r.value, today)!; return e.date >= a && e.date <= b; }).length }]));
	const filtered = !!view.search.trim() || Object.values(view.filters).some((v) => v.length);
	const unclassifiedCount = all.filter((e) => m.unclassifiedIn(e, n.portions)).length;
	// Each month's net, in its header's Amount column, when the month is in one currency.
	const monthOf = new Map([...months].map(([k, totals]) => [k, { label: monthText(`${k}-01`, true), ...(totals.size === 1 && { net: signed([...totals.values()][0], [...totals.keys()][0]) }) }]));
	return {
		type: "page",
		search: { placeholder: `Search ${N.entries}` },
		actions: ui.toolbar(TRANSACTIONS),
		filters: [
			ui.filter(TRANSACTIONS, "account", { options: count((e) => e.postings.map((p) => n.byLedger.get(p.ledger)?.id ?? null)) }),
			ui.filter(TRANSACTIONS, "category", { options: count((e) => e.postings.flatMap((p) => [p.ledger, m.ledger(p.ledger)?.parent ?? null])) }),
			ui.filter(TRANSACTIONS, "counterparty", { options: count((e) => [e.counterparty]) }),
			ui.filter(TRANSACTIONS, "date", { options: dateCounts }),
			ui.filter(TRANSACTIONS, "attribution", { options: { [UNCLASSIFIED]: { count: unclassifiedCount } } }),
		],
		summary,
		children: [
			{
				type: "table",
				id: "transactions",
				columns: [
					// On a narrow screen the account goes first, then the running balance, then the date: the amount stays.
					{ key: "counterparty", title: L.counterparty, grow: true, minWidth: 150 },
					{ key: "account", title: L.account, width: 170, optional: true, priority: 10 },
					// On a phone the date joins the line under the title ("Date Dec 28").
					{ key: "date", title: L.date, width: 104, priority: 5, fold: true },
					{ key: "amount", title: L.amount, align: "right", width: 136, priority: 1 },
					...(running ? [{ key: "balance", title: L.balance, align: "right" as const, width: 136, optional: true, priority: 7 }] : []),
				],
				actions: ui.rowActions("transactions"),
				rows: shown.map((s) => transactionRow(n, s, ctx, monthOf.get(s.entry.date.slice(0, 7))!, running, receipts.get(s.entry.id) ?? 0)),
				empty: !n.accounts.size
					? { title: `Add a ${N.account} first`, description: `Every ${N.entry} moves money in or out of one. On ${N.Accounts}, press N for your checking account, a card or cash.`, icon: "landmark" }
					: filtered
						? { title: "Nothing matches", description: "Try other words, or clear the filters.", icon: "search" }
						: { title: `No ${N.entries} yet`, description: `Press N to record what you spent or received, T to move money between ${N.accounts}.`, icon: "receipt" },
			},
		],
		...transactionDialogs(draft, n),
	};
}

// ── Financial accounts ──────────────────────────────────────────────────

/** A list of transactions, newest first, for an account's or a counterparty's drawer. */
function recentCard(n: Names, list: Seen[], ctx: Context, title: string, empty: string, actions: ReturnType<typeof ui.action>[] = [], description?: string): Node {
	const shown = list.slice(0, RECENT_SHOWN);
	return {
		type: "card",
		title,
		...(description && { description }),
		...(actions.length && { actions }),
		children: !list.length
			? [{ type: "text", text: empty, tone: "muted" }]
			: [
					{
						type: "list",
						id: "recent",
						items: shown.map((s) => {
							const what = whatFor(n, s);
							return { id: String(s.entry.id), title: transactionTitle(n, s), subtitle: typed.text([nearDay(s.entry.date, n.today), ` · ${what.text}`]), meta: signed(s.posting.amount, n.cur(s.account.chart)), icon: n.m.shape(s.entry, n.byLedger) === "transfer" ? "arrow-left-right" : s.posting.amount > 0 ? "arrow-down-left" : "receipt" };
						}),
						...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-transaction") }),
					},
					...(list.length > shown.length ? [{ type: "text" as const, text: `${plural(list.length - shown.length, "earlier one")} on ${N.Entries}.`, tone: "muted" as const }] : []),
				],
	};
}

function accountRow(n: Names, a: Account, ctx: Context, balances: ReturnType<Money["balances"]>, total?: TypedValue, sectionTotal?: TypedValue): Row {
	const { m } = n;
	const code = n.cur(a.chart);
	const b = balances.get(a.id) ?? { balance: 0, cleared: 0, count: 0 };
	const kind = accountKind(a.kind);
	const facts = accountFacts(a, b.count > 0);
	const chart = n.charts.get(a.chart);
	return ui.row("accounts", {
		id: String(a.id),
		group: [
			{ id: String(a.chart), label: chart ? (n.codes.length > 1 ? `${chart.name} · ${code}` : chart.name) : "—", icon: "book-open", ...(total && { summary: { label: L.total, value: total, column: "balance" } }) },
			{ id: `${a.chart}:${kind.section}`, label: ACCOUNT_KIND_SECTIONS[kind.section], ...(sectionTotal && { summary: { label: L.total, value: sectionTotal, column: "balance" } }) },
		],
		facts,
		cells: {
			name: { text: a.name, icon: kind.icon, sub: kindLabel(a.kind), ...(a.archived && { tone: "muted" as const }) },
			cleared: { text: amount(b.cleared, code), ...(b.cleared < 0 ? { tone: "danger" as const } : b.cleared === b.balance && { tone: "muted" as const }) },
			balance: { text: amount(b.balance, code), ...(b.balance < 0 && { tone: "danger" as const }) },
		},
		pane: [
			ui.form("account", {
				appearance: "inline",
				facts,
				values: { name: a.name, kind: a.kind, chart: String(a.chart), opening: moneyValue(m.opening(a.id), code), opened: a.opened, arrangement: idText(a.arrangement), notes: a.notes },
				fields: {
					name: { heading: true, placeholder: L.name },
					opening: { currency: code, description: "Negative for what is owed" },
					chart: { description: b.count ? `It has ${N.entries}: it stays in this ${N.chart}.` : `Whose books it is in.` },
					arrangement: { placeholder: n.w.connected() ? "None" : a.arrangement !== null ? n.w.name(a.arrangement, a.arrangementName) : "World isn't connected" },
					notes: { markdown: true, placeholder: "Account number, branch, what it's for" },
				},
			}),
			{
				type: "stats",
				items: [
					{ label: L.balance, value: amount(b.balance, code), ...(b.balance < 0 && { tone: "danger" as const }) },
					{ label: L.cleared, value: amount(b.cleared, code), hint: b.balance === b.cleared ? "Everything cleared" : `${moneyText(b.balance - b.cleared, code, n.prefs, true)} not cleared` },
				],
			},
			recentCard(n, m.entriesOf(a.id).map((e) => seenFrom(n, e, [a.id])), ctx, N.Entries, `No ${N.entries} yet. Filter ${N.Entries} by this ${N.account} to see its running balance.`, a.archived ? [] : [ui.action("account-transaction")], plural(b.count, N.entry, N.entries)),
			...history(ctx, a.id, a.created),
		],
	});
}

function accountDialog(d: AccountDraft, n: Names) {
	const code = n.cur(Number(d.chart));
	return ui.dialog("account-new", {
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("account-draft", {
				values: { name: d.name, kind: d.kind, chart: d.chart, opening: moneyValue(d.opening, code), opened: d.opened, arrangement: d.arrangement, notes: d.notes },
				fields: { name: { placeholder: "Everyday checking, Visa card, Wallet…", autofocus: true }, chart: { description: `Its amounts are in ${code}, the currency of its ${N.chart}.` }, opening: { currency: code, ...currencyChoices(n, code), description: "What was in it on the day you start; negative for what is owed." }, arrangement: { placeholder: "None" }, notes: { markdown: true } },
			}),
		],
	});
}

/** The Kind filter's counts; with `ui.filter-sections`, every kind in its section, those with none dimmed. */
function kindOptions(pool: Account[], ctx: Context) {
	const count = (k: string) => pool.filter((a) => a.kind === k).length;
	if (!ctx.capabilities.has("ui.filter-sections")) return Object.fromEntries(ACCOUNT_KINDS.filter((k) => count(k.value)).map((k) => [k.value, { count: count(k.value) }]));
	return Object.fromEntries(ACCOUNT_KINDS.map((k) => [k.value, { count: count(k.value), section: ACCOUNT_KIND_SECTIONS[k.section] }]));
}

/** What Update value's Save would book, or why it can't, in words. */
function valueWords(d: ValueDraft, n: Names): string {
	const a = n.accounts.get(d.account);
	if (!a) return "";
	try {
		if (d.amount === null) return `${a.name} is at ${n.m.moneyIn(a.chart, n.m.valueChange(a.id, 0, d.date).before)} on ${n.m.day(d.date)}. Give what it is worth: the difference is a gain or a loss.`;
		const { before, change } = n.m.valueChange(a.id, d.amount, d.date);
		if (!change) return `${a.name} is at ${n.m.moneyIn(a.chart, before)} already: there's nothing to record.`;
		return `From ${n.m.moneyIn(a.chart, before)}: a ${change > 0 ? "gain" : "loss"} of ${n.m.moneyIn(a.chart, Math.abs(change))}, booked to ${n.m.systemLedger(a.chart, "gains").name}.`;
	} catch (e) {
		if (e instanceof Invalid) return e.message;
		throw e;
	}
}

function valueDialog(d: ValueDraft, n: Names) {
	const code = n.cur(n.accounts.get(d.account)?.chart ?? 0);
	const words = valueWords(d, n);
	return ui.dialog("account-value", {
		submit: { label: L.save },
		description: words,
		children: [...(d.error === words ? [] : errorText(d.error)), ui.form("value-draft", { values: { amount: moneyValue(d.amount, code), date: d.date, notes: d.notes }, fields: { amount: { currency: code, autofocus: true }, notes: { markdown: true } } })],
	});
}

export function accountsPage(n: Names, view: View, ctx: Context, draft: Draft | undefined): Node {
	const { m } = n;
	const all = [...n.accounts.values()];
	const balances = m.balances();
	const archived = (view.filters.archived ?? []).includes(ARCHIVED);
	const kinds = view.filters.kind ?? [];
	const charts = view.filters.chart ?? [];
	const pool = all.filter((a) => a.archived === archived);
	const shown = pool.filter((a) => (!kinds.length || kinds.includes(a.kind)) && (!charts.length || charts.includes(String(a.chart))) && words(view.search).every((w) => `${a.name}\n${kindLabel(a.kind)}\n${a.notes}\n${chartName(n, a.chart)}`.toLowerCase().includes(w)));
	const totals = m.chartTotals();
	const countBy = (key: (a: Account) => string) => Object.fromEntries([...new Set(pool.map(key))].map((k) => [k, { count: pool.filter((a) => key(a) === k).length }]));
	const filtered = !!view.search.trim() || kinds.length > 0 || charts.length > 0;
	const shownCharts = [...n.charts.values()].filter((ch) => shown.some((a) => a.chart === ch.id));
	const chartTotal = new Map(shownCharts.map((ch) => [ch.id, amount(totals.get(ch.id)?.balance ?? 0, n.cur(ch.id))]));
	// Each section's total in its chart: like the chart's, of all its accounts that aren't archived, whatever the filters show.
	const sectionKey = (a: Account) => `${a.chart}:${accountKind(a.kind).section}`;
	const sectionTotals = new Map<string, number>();
	if (!archived) for (const a of pool) sectionTotals.set(sectionKey(a), (sectionTotals.get(sectionKey(a)) ?? 0) + (balances.get(a.id)?.balance ?? 0));
	const summary = archived
		? plural(shown.length, `archived ${N.account}`, `archived ${N.accounts}`)
		: shownCharts.length === 1
			? summaryOf([plural(shown.length, N.account, N.accounts), [`${L.total} `, chartTotal.get(shownCharts[0].id)!]])
			: plural(shown.length, N.account, N.accounts);
	return {
		type: "page",
		search: { placeholder: `Search ${N.accounts}` },
		actions: ui.toolbar(ACCOUNTS),
		filters: [ui.filter(ACCOUNTS, "chart", { options: countBy((a) => String(a.chart)) }), ui.filter(ACCOUNTS, "kind", { options: kindOptions(pool, ctx) }), ui.filter(ACCOUNTS, "archived")],
		summary,
		children: [
			{
				type: "table",
				id: "accounts",
				columns: [
					{ key: "name", title: L.account, grow: true, minWidth: 160 },
					{ key: "cleared", title: L.cleared, align: "right", width: 136, optional: true, priority: 5 },
					{ key: "balance", title: L.balance, align: "right", width: 136, priority: 1 },
				],
				actions: ui.rowActions("accounts"),
				rows: shown.map((a) => accountRow(n, a, ctx, balances, archived ? undefined : chartTotal.get(a.chart), archived ? undefined : amount(sectionTotals.get(sectionKey(a)) ?? 0, n.cur(a.chart)))),
				empty: filtered
					? { title: "Nothing matches", description: "Try other words, or clear the filters.", icon: "search" }
					: archived
						? { title: "Nothing archived", description: `Archive a closed ${N.account} to keep its ${N.entries} out of the way.`, icon: "archive" }
						: { title: `No ${N.accounts} yet`, description: "Press N for your checking and savings accounts, credit cards, cash and loans, each with what was in it the day you start.", icon: "landmark" },
			},
		],
		...(draft?.dialog === "account-new" && { dialog: accountDialog(draft, n) }),
		...(draft?.dialog === "account-value" && { dialog: valueDialog(draft, n) }),
		...(draft?.dialog === "transaction-new" && { dialog: transactionDialog(draft, n) }),
	};
}

// ── Counterparties ──────────────────────────────────────────────────────

function obligationsCard(n: Names, list: Obligation[], ctx: Context): Node {
	return {
		type: "card",
		title: N.Obligations,
		children: !list.length
			? [{ type: "text", text: `No ${N.obligations} with them.`, tone: "muted" }]
			: [
					{
						type: "list",
						id: "obligations",
						items: list.map((o) => ({ id: String(o.id), title: o.reference || DIRECTION_LABELS[n.m.direction(o)], subtitle: typed.text([`${STATUS_LABELS[n.m.status(o)]} · ${L.due} `, nearDay(o.due, n.today)]), meta: amount(n.m.outstanding(o), n.cur(o.chart)), icon: n.m.direction(o) === "receivable" ? "arrow-down-left" : "arrow-up-right" })),
						...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-obligation") }),
					},
				],
	};
}

function counterpartyRow(n: Names, p: Counterparty, ctx: Context, entries: Entry[]): Row {
	const subject = p.subject !== null ? n.w.name(p.subject, p.subjectName) : "";
	return ui.row("counterparties", {
		id: String(p.id),
		cells: {
			name: { text: p.name, icon: subject ? "user" : "store", sub: p.ledger !== null ? (n.labels.get(p.ledger) ?? L.noDefault) : L.noDefault },
			subject: subject || null,
			count: entries.length,
			last: entries[0] ? nearDay(entries[0].date, n.today) : null,
		},
		pane: [
			ui.form("counterparty", {
				appearance: "inline",
				values: { name: p.name, ledger: idText(p.ledger), subject: idText(p.subject), notes: p.notes },
				fields: { name: { heading: true, placeholder: L.name }, ledger: { placeholder: "None", description: `Picking them fills in this ${N.ledger}.` }, subject: { placeholder: n.w.connected() ? "None" : "World isn't connected" }, notes: { markdown: true, placeholder: "Who they are, account numbers" } },
			}),
			recentCard(n, entries.map((e) => seenFrom(n, e)), ctx, N.Entries, `No ${N.entries} with them yet.`, [], plural(entries.length, N.entry, N.entries)),
			obligationsCard(n, n.m.obligationsWith(p.id), ctx),
			...history(ctx, p.id, p.created),
		],
	});
}

function counterpartyDialog(d: CounterpartyDraft) {
	return ui.dialog("counterparty-new", {
		submit: { label: L.save },
		children: [...errorText(d.error), ui.form("counterparty-draft", { values: { name: d.name, ledger: d.ledger, subject: d.subject, notes: d.notes }, fields: { name: { placeholder: "Greenleaf Market, Employer Ltd…", autofocus: true }, ledger: { placeholder: "None", description: `Picking them in a ${N.entry} fills in this ${N.ledger}.` }, subject: { placeholder: "None" }, notes: { markdown: true } } })],
	});
}

export function counterpartiesPage(n: Names, view: View, ctx: Context, draft: Draft | undefined): Node {
	const byCounterparty = new Map<number, Entry[]>();
	const linked = [...n.counterparties.values()].some((p) => p.subject !== null);
	for (const e of n.m.entries()) if (e.counterparty !== null) byCounterparty.set(e.counterparty, [...(byCounterparty.get(e.counterparty) ?? []), e]);
	const shown = [...n.counterparties.values()].filter((p) => words(view.search).every((w) => `${p.name}\n${p.ledger !== null ? n.labels.get(p.ledger) : ""}\n${p.subject !== null ? n.w.name(p.subject, p.subjectName) : ""}\n${p.notes}`.toLowerCase().includes(w)));
	return {
		type: "page",
		search: { placeholder: `Search ${N.counterparties}` },
		actions: ui.toolbar(COUNTERPARTIES),
		summary: plural(shown.length, N.counterparty, N.counterparties),
		children: [
			{
				type: "table",
				id: "counterparties",
				columns: [
					{ key: "name", title: L.counterparty, grow: true, minWidth: 160 },
					...(linked ? [{ key: "subject", title: L.worldThing, width: 160, optional: true, priority: 9 }] : []),
					{ key: "count", title: N.Entries, align: "right", width: 128, optional: true, priority: 7 },
					{ key: "last", title: L.lastUsed, width: 116, priority: 5, fold: true },
				],
				actions: ui.rowActions("counterparties"),
				rows: shown.map((p) => counterpartyRow(n, p, ctx, byCounterparty.get(p.id) ?? [])),
				empty: view.search.trim() ? { title: "Nothing matches", description: "Try other words.", icon: "search" } : { title: `No ${N.counterparties} yet`, description: `Who money goes to or comes from. Press N, or type a new name in a ${N.entry}'s ${N.Counterparty}.`, icon: "store" },
			},
		],
		...(draft?.dialog === "counterparty-new" && { dialog: counterpartyDialog(draft) }),
	};
}

// ── Monetary obligations ────────────────────────────────────────────────

const STATUS_TONES = { open: undefined, partly: "warning", paid: "success", overdue: "danger", void: "muted" } as const;
/** Without a Status filter, the obligations still owed. */
const OWED = ["open", "partly", "overdue"];

/** Where an obligation stands, as its group says it: overdue, due within `SOON_DAYS`, later, settled or void. */
export type Urgency = "overdue" | "soon" | "later" | "paid" | "void";
const URGENCY_ORDER: Urgency[] = ["overdue", "soon", "later", "paid", "void"];
export function urgencyOf(status: ObligationStatus, due: string, today: string): Urgency {
	if (status === "void") return "void";
	if (status === "paid") return "paid";
	if (status === "overdue") return "overdue";
	return daysBetween(today, due) <= SOON_DAYS ? "soon" : "later";
}
/** The day an obligation's "N days overdue" counts from: its last day on time (its due day, or the last of its days of grace). */
const onTimeUntil = (o: { late?: string; due: string }) => addDays(lateFrom(o), -1);
/** How a due day reads beside it: "in 5 days", "today", "3 days overdue". */
export function dueWords(due: string, today: string): string {
	const d = daysBetween(today, due);
	if (d === 0) return "Due today";
	if (d === 1) return "Due tomorrow";
	if (d > 1) return `In ${d} days`;
	return d === -1 ? "1 day overdue" : `${-d} days overdue`;
}

function obligationRow(n: Names, o: Obligation, ctx: Context, group: { id: Urgency; label: string; total?: TypedValue }): Row {
	const { m } = n;
	const code = n.cur(o.chart);
	const status = m.status(o);
	const outstanding = m.outstanding(o);
	const settlements = m.settlementsOf(o.id);
	const adjustments = m.adjustmentsOf(o.id);
	const counterparty = n.counterparties.get(m.counterpartyOf(o));
	const direction = m.direction(o);
	const owed = status === "open" || status === "partly" || status === "overdue";
	// Due, and not late yet: its schedule gives days before a payment is late.
	const grace = owed ? graceUntil(o, n.today) : undefined;
	const facts = obligationFacts(o, settlements.length > 0, status === "paid", grace !== undefined);
	const fromWorld = scheduleCard(n, o.occurrence !== null ? m.expectedOf(o.id) : undefined, o, o.due);
	const settledSum = settlements.reduce((t, s) => t + s.amount, 0);
	return ui.row("obligations", {
		id: String(o.id),
		group: [{ id: group.id, label: group.label, icon: group.id === "overdue" ? "alarm-clock" : group.id === "soon" ? "clock" : group.id === "later" ? "calendar" : group.id === "paid" ? "badge-check" : "ban", ...(group.total && { summary: { label: L.outstanding, value: group.total, column: "outstanding" } }) }],
		facts,
		cells: {
			title: {
				text: periodTitle(m.obligationTitle(o), occurrenceDate(o), n.today),
				// Which way and how soon first: on a phone the Due column gives way, and this line stays.
				// Within its days of grace the two days come first: a phone shows about thirty characters of this line.
				sub: dotted([...(grace ? [graceWords(o.due, grace, n.today)] : []), DIRECTION_LABELS[direction], ...(owed && !grace ? [dueWords(status === "overdue" ? onTimeUntil(o) : o.due, n.today)] : []), ...(owed && o.autopay ? [L.autopay] : []), ...(o.context !== null ? [n.w.name(o.context, o.contextName)] : []), ...(n.charts.size > 1 ? [chartName(n, o.chart)] : [])]),
				icon: direction === "receivable" ? "arrow-down-left" : "arrow-up-right",
				...(o.void && { tone: "muted" as const }),
				...titleMarks(o.estimate, owed && o.autopay),
			},
			due: { text: nearDay(o.due, n.today), ...(status === "overdue" && { tone: "danger" as const }) },
			amount: amount(o.amount, code),
			outstanding: { text: amount(outstanding, code), ...(outstanding === 0 ? { tone: "muted" as const } : status === "overdue" && { tone: "danger" as const }) },
			status: { text: STATUS_LABELS[status], ...(STATUS_TONES[status] && { tone: STATUS_TONES[status] }) },
		},
		pane: [
			ui.form("obligation", {
				appearance: "inline",
				facts,
				values: { direction, chart: String(o.chart), counterparty: counterparty?.name ?? "", reference: o.reference, amount: moneyValue(o.amount, code), due: o.due, context: idText(o.context), notes: o.notes },
				fields: { direction: SEGMENTED, reference: { placeholder: "INV-2231, December rent" }, amount: { currency: code }, context: { placeholder: n.w.connected() ? "None" : o.context !== null ? n.w.name(o.context, o.contextName) : "World isn't connected" }, notes: { markdown: true } },
			}),
			{
				type: "stats",
				items: [
					{ label: L.outstanding, value: amount(outstanding, code), ...(owed && { hint: grace ? `${sentence(L.lateAfter)} ${m.day(grace)}` : dueWords(status === "overdue" ? onTimeUntil(o) : o.due, n.today) }), ...(status === "overdue" && { tone: "danger" as const }) },
					{ label: N.Settlements, value: amount(settledSum, code), ...(settlements.length && { hint: plural(settlements.length, "payment") }) },
					// Three figures don't fit a narrow drawer: adjustments only when there are any.
					...(adjustments.length ? [{ label: N.Adjustments, value: signed(adjustments.reduce((t, a) => t + a.amount, 0), code) }] : []),
				],
			},
			// What its schedule says about paying it, before what was paid: paid automatically, late after which day.
			...(fromWorld ? [fromWorld] : []),
			{
				type: "card",
				title: N.Settlements,
				// The section's main action, named and outlined.
				actions: !o.void && status !== "paid" ? [ui.action("settle-obligation", undefined, { showLabel: true })] : [],
				children: !settlements.length
					? [{ type: "text", text: o.void ? "Void: it owes nothing." : `Paid? Press S to settle it with the ${N.entry} that paid it.`, tone: "muted" }]
					: [
							{
								type: "list",
								id: "settlements",
								of: "settlements",
								items: settlements.map((s) => {
									const e = m.entry(s.entry)!;
									const p = e.postings.find((x) => x.key === s.posting);
									const account = p ? n.byLedger.get(p.ledger) : undefined;
									return { id: String(s.id), title: e.counterparty !== null ? (n.counterparties.get(e.counterparty)?.name ?? L.noCounterparty) : L.noCounterparty, subtitle: typed.text([nearDay(e.date, n.today), ` · ${account?.name ?? "—"}`]), meta: amount(s.amount, code), icon: "badge-check", actions: ui.itemActions("settlements") };
								}),
								...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-transaction") }),
							},
						],
			},
			{
				type: "card",
				title: N.Adjustments,
				// Named: a ± alone doesn't say it adds a credit or a fee.
				actions: [ui.action("add-adjustment", undefined, { showLabel: true })],
				children: !adjustments.length
					? [{ type: "text", text: "A credit or a late fee changes what it claims.", tone: "muted" }]
					: [{ type: "list", id: "adjustments", of: "adjustments", items: adjustments.map((a) => ({ id: String(a.id), title: a.reason.split("\n")[0] || (a.amount < 0 ? "Credit" : "Fee"), subtitle: nearDay(a.date, n.today), meta: signed(a.amount, code), icon: a.amount < 0 ? "minus" : "plus", actions: ui.itemActions("adjustments") })) }],
			},
			documentsCard(m, m.documentsOf({ obligation: o.id }), N.Documents, "documents", "add-document", "Link the invoice where it is: Money never copies it."),
			...history(ctx, o.id, o.created),
		],
	});
}

function obligationDialog(d: ObligationDraft, n: Names) {
	const code = n.cur(Number(d.chart));
	return ui.dialog("obligation-new", {
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("obligation-draft", {
				values: { direction: d.direction, chart: d.chart, counterparty: d.counterparty, reference: d.reference, amount: moneyValue(d.amount, code), due: d.due, context: d.context, notes: d.notes },
				fields: { direction: SEGMENTED, counterparty: { placeholder: `Choose or type a ${N.counterparty}…`, autofocus: true }, reference: { placeholder: "INV-2231, December rent" }, amount: { currency: code, ...currencyChoices(n, code) }, context: { placeholder: "None", description: L.contextHint }, notes: { markdown: true } },
			}),
		],
	});
}

function settleObligationDialog(d: SettleObligationDraft, n: Names) {
	// Every posting the vocabulary has, those that can pay this obligation first.
	const o = n.m.obligation(d.obligation);
	const all = settlePostings(n);
	const fits = o ? all.filter((x) => pays(n, o, x)) : [];
	const options = [...fits, ...all.filter((x) => !fits.includes(x))].map((x) => ({ value: x.id, label: x.label }));
	const code = n.cur(o?.chart ?? 0);
	return ui.dialog("settle-obligation", {
		submit: { label: L.save },
		...(o && { description: `${n.m.obligationTitle(o)}: ${moneyText(n.m.outstanding(o), code, n.prefs)} outstanding.` }),
		children: [
			...errorText(d.error),
			ui.form("settle-obligation-draft", {
				values: { posting: d.posting, amount: moneyValue(d.amount, code) },
				fields: { posting: { options, placeholder: fits.length ? `Choose the ${N.entry}…` : `No ${N.entry} can settle it yet` }, amount: { currency: code, placeholder: "What's outstanding", description: `Empty: what's outstanding, or what's left of the ${N.entry}.` } },
			}),
		],
	});
}

function adjustmentDialog(d: AdjustmentDraft, n: Names) {
	const code = n.cur(n.m.obligation(d.obligation)?.chart ?? 0);
	return ui.dialog("adjustment-new", {
		submit: { label: L.save },
		children: [...errorText(d.error), ui.form("adjustment-draft", { values: { amount: moneyValue(d.amount, code), date: d.date, reason: d.reason }, fields: { amount: { currency: code, autofocus: true, description: "Negative for a credit, positive for a fee." } } })],
	});
}

/**
 * An expected flow's title, as the obligation it becomes reads: the party who becomes its
 * counterparty (the first in the other role), then the reference ("Jordan Lee · Rent, Jan 2027").
 * Anyone else in that role is named in its drawer, so a narrow screen still shows the reference.
 */
export function expectedTitle(n: Names, e: Expected): string {
	const party = e.parties.length ? n.w.name(e.parties[0].id, e.parties[0].name) : L.nobody;
	return `${party} · ${e.reference}`;
}
/**
 * A title ending in a schedule period's kept name ("Rent, Jan 2027", "Cleaning, Jan 5, 2027";
 * schedules.ts) shown with the period typed: the month as `month`, a day by the person's region.
 * Any other title (one the person retitled) stays as it is.
 */
export function periodTitle(title: string, date: string | null | undefined, today: string): string | TypedValue {
	if (!date) return title;
	for (const [kept, shown] of [
		[monthText(date), typed.date(date, "month")],
		[keptDay(date), nearDay(date, today)],
	] as const)
		if (title.endsWith(`, ${kept}`)) return typed.text([title.slice(0, -kept.length), shown]);
	return title;
}
/** The date of the schedule occurrence an obligation was incurred from (`world:<term>:<date>`). */
const occurrenceDate = (o: Obligation) => o.occurrence?.match(/:(\d{4}-\d{2}-\d{2})$/)?.[1];

/** An expected flow, in the Monetary obligations table's last group: read only, not owed yet. */
function expectedRow(n: Names, e: Expected): Row {
	const arrangement = n.w.name(e.arrangement, e.arrangementName);
	const facts = expectedFacts(e);
	const code = n.cur(e.chart);
	const value = e.amount === null ? null : amount(e.amount, code);
	return ui.row("obligations", {
		id: String(e.id),
		group: [{ id: "expected", label: L.expectedGroup(HORIZON_DAYS), icon: "calendar-clock" }],
		facts,
		cells: {
			title: {
				text: periodTitle(expectedTitle(n, e), e.date, n.today),
				sub: [DIRECTION_LABELS[e.direction], dueWords(e.date, n.today), ...(e.autopay ? [L.autopay] : []), arrangement, ...(n.charts.size > 1 ? [chartName(n, e.chart)] : [])].join(" · "),
				icon: e.direction === "receivable" ? "arrow-down-left" : "arrow-up-right",
				...titleMarks(e.estimate, e.autopay),
			},
			due: nearDay(e.date, n.today),
			amount: value ?? muted("—"),
			// Nothing is owed yet: the amount it will claim, quiet, so a phone (which keeps this column) still shows it.
			outstanding: value === null ? muted("—") : { text: value, tone: "muted" as const },
			status: muted(L.expectedStatus),
		},
		pane: [
			{
				type: "stats",
				items: [
					{ label: e.estimate ? L.estimate : L.amount, value: e.amount === null ? "—" : amount(e.amount, code), hint: DIRECTION_LABELS[e.direction] },
					{ label: L.due, value: nearDay(e.date, n.today), hint: dueWords(e.date, n.today) },
				],
			},
			scheduleCard(n, e, e, e.date, `It becomes a ${N.obligation} on ${n.m.day(e.date)}. Change the schedule in World.`)!,
		],
	});
}

/** Parts of a line under a title, joined with " · ": plain text unless a part is a typed value. */
const dotted = (parts: (string | TypedValue)[]): string | TypedValue => (parts.every((x) => typeof x === "string") ? parts.join(" · ") : typed.text(parts.flatMap((x, i) => (i ? [" · ", x] : [x]))));
/** "Late after Dec 16 · due Dec 1": due, and not late until its grace days run out. The late day comes first: a phone cuts the line after it. */
const graceWords = (due: string, until: string, today: string): TypedValue => typed.text([`${sentence(L.lateAfter)} `, nearDay(until, today), ` · ${L.due.toLowerCase()} `, nearDay(due, today)]);
/** The marks beside an obligation's or an expected flow's title: an estimate's dashed circle, and a bolt for one paid automatically (a narrow row cuts the words under it short). */
const titleMarks = (estimate: boolean | undefined, autopay: boolean | undefined) => {
	const marks = [...(estimate ? [{ icon: "circle-dashed", tooltip: L.estimateHint }] : []), ...(autopay ? [{ icon: "zap", tooltip: L.autopay }] : [])];
	return marks.length ? { marks } : {};
};
const sentence = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/**
 * What World's schedule says about an expected flow, or the obligation it became: the term and its
 * arrangement, who pays or receives and what it is for (an expected flow's drawer), that it is paid
 * automatically, and the last day before it is late with the contract's late fee. For an obligation
 * (no `description`), undefined unless its schedule says how it is paid or when it is late.
 */
function scheduleCard(n: Names, e: Expected | undefined, terms: ScheduleTerms, due: string, description?: string): Node | undefined {
	const incurred = !description;
	const lateAfter = terms.late !== undefined ? addDays(terms.late, -1) : undefined;
	if (incurred && !terms.autopay && lateAfter === undefined) return undefined;
	const items = [
		...(e ? [{ id: "term", title: L.arrangementTerm(n.w.name(e.arrangement, e.arrangementName), e.termName), subtitle: L.schedule, icon: "repeat" }] : []),
		...(e && !incurred ? e.parties.map((p) => ({ id: `party-${p.id}`, title: n.w.name(p.id, p.name), subtitle: e.direction === "receivable" ? "Pays" : "Receives", icon: "user" })) : []),
		...(e?.subject && !incurred ? [{ id: "subject", title: n.w.name(e.subject, e.subjectName), subtitle: N.Subject, icon: "box" }] : []),
		...(terms.autopay ? [{ id: "autopay", title: L.autopay, subtitle: L.autopayHint, icon: "zap" }] : []),
		...(lateAfter !== undefined ? [{ id: "late", title: `${sentence(L.lateAfter)} ${n.m.day(lateAfter)}`, subtitle: terms.lateFee ? `${L.lateFee}: ${terms.lateFee}` : `${L.due} ${n.m.day(due)}`, icon: "alarm-clock" }] : []),
	];
	return { type: "card", title: L.fromWorld, ...(description && { description }), children: [{ type: "list", id: "schedule", items }] };
}

export function obligationsPage(n: Names, view: View, ctx: Context, draft: Draft | undefined): Node {
	const { m } = n;
	const today = n.today;
	const all = m.obligations();
	const statuses = view.filters.status ?? [];
	const directions = view.filters.direction ?? [];
	const charts = view.filters.chart ?? [];
	const wanted = statuses.length ? statuses : [UPCOMING, ...OWED];
	const status = new Map(all.map((o) => [o.id, m.status(o)]));
	const search = words(view.search);
	const urgency = new Map(all.map((o) => [o.id, urgencyOf(status.get(o.id)!, o.due, today)]));
	const shown = all
		.filter(
			(o) =>
				wanted.includes(status.get(o.id)!) &&
				(!directions.length || directions.includes(m.direction(o))) &&
				(!charts.length || charts.includes(String(o.chart))) &&
				search.every((w) => `${m.obligationTitle(o)}\n${o.notes}\n${o.context !== null ? n.w.name(o.context, o.contextName) : ""}\n${searchMoney(n, o.amount, n.cur(o.chart))}`.toLowerCase().includes(w)),
		)
		.sort((a, b) => URGENCY_ORDER.indexOf(urgency.get(a.id)!) - URGENCY_ORDER.indexOf(urgency.get(b.id)!) || a.due.localeCompare(b.due) || a.id - b.id);
	const upcomingAll = m.upcoming();
	const upcoming = !wanted.includes(UPCOMING)
		? []
		: upcomingAll.filter(
				(e) =>
					(!directions.length || directions.includes(e.direction)) &&
					(!charts.length || charts.includes(String(e.chart))) &&
					search.every((w) => `${e.reference}\n${e.parties.map((p) => n.w.name(p.id, p.name)).join("\n")}\n${n.w.name(e.arrangement, e.arrangementName)}\n${e.amount === null ? "" : searchMoney(n, e.amount, n.cur(e.chart))}`.toLowerCase().includes(w)),
			);
	const count = (key: (o: Obligation) => string) => Object.fromEntries([...new Set(all.map(key))].map((k) => [k, { count: all.filter((o) => key(o) === k).length }]));
	const owedBy = (pick: (o: Obligation) => boolean) => {
		const totals = new Map<string, number>();
		for (const o of shown) if (pick(o)) add(totals, n.cur(o.chart), m.outstanding(o));
		return totals;
	};
	const receivable = owedBy((o) => m.direction(o) === "receivable" && OWED.includes(status.get(o.id)!));
	const payable = owedBy((o) => m.direction(o) === "payable" && OWED.includes(status.get(o.id)!));
	const filtered = !!view.search.trim() || statuses.length > 0 || directions.length > 0 || charts.length > 0;
	const expectedIn = new Map<string, number>();
	const expectedOut = new Map<string, number>();
	for (const e of upcoming) if (e.amount !== null) add(e.direction === "receivable" ? expectedIn : expectedOut, n.cur(e.chart), e.direction === "receivable" ? e.amount : -e.amount);
	// Each urgency group's outstanding, in its header, when the group is in one currency.
	// Money owed to the person and money they owe are never added together: a group that holds both has no total.
	const groupTotals = new Map<Urgency, Map<string, number>>();
	const groupWays = new Map<Urgency, Set<string>>();
	for (const o of shown) {
		const u = urgency.get(o.id)!;
		add(groupTotals.get(u) ?? (groupTotals.set(u, new Map()), groupTotals.get(u)!), n.cur(o.chart), m.outstanding(o));
		(groupWays.get(u) ?? (groupWays.set(u, new Set()), groupWays.get(u)!)).add(m.direction(o));
	}
	const groupOf = (u: Urgency) => {
		const totals = groupTotals.get(u);
		return { id: u, label: L.urgency[u], ...(totals?.size === 1 && groupWays.get(u)?.size === 1 && (u === "overdue" || u === "soon" || u === "later") && { total: amount([...totals.values()][0], [...totals.keys()][0]) }) };
	};
	const skipped = n.otherCurrency.filter((x) => !charts.length || charts.includes(String(x.chart)));
	return {
		type: "page",
		search: { placeholder: `Search ${N.obligations}` },
		actions: ui.toolbar(OBLIGATIONS),
		filters: [
			ui.filter(OBLIGATIONS, "status", { options: { ...count((o) => status.get(o.id)!), [UPCOMING]: { count: upcomingAll.length } } }),
			ui.filter(OBLIGATIONS, "direction", { options: count((o) => m.direction(o)) }),
			ui.filter(OBLIGATIONS, "chart", { options: count((o) => String(o.chart)) }),
		],
		summary: summaryOf([
			...(!receivable.size && !payable.size ? [plural(shown.length, N.obligation, N.obligations)] : []),
			...(receivable.size ? [[`${DIRECTION_LABELS.receivable} `, perCurrency(receivable, false, n.codes)]] : []),
			...(payable.size ? [[`${DIRECTION_LABELS.payable} `, perCurrency(payable, false, n.codes)]] : []),
			...(expectedIn.size ? [[`${L.expectedIn} `, perCurrency(expectedIn, true, n.codes)]] : []),
			...(expectedOut.size ? [[`${L.expectedOut} `, perCurrency(expectedOut, true, n.codes)]] : []),
		]),
		children: [
			{
				type: "table",
				id: "obligations",
				columns: [
					{ key: "title", title: L.obligation, grow: true, minWidth: 150 },
					{ key: "due", title: L.due, width: 128, priority: 5 },
					{ key: "amount", title: L.original, align: "right", width: 124, optional: true, priority: 9 },
					{ key: "outstanding", title: L.outstanding, align: "right", width: 124, priority: 1 },
					{ key: "status", title: L.status, width: 116, optional: true, priority: 8 },
				],
				actions: ui.rowActions("obligations"),
				// Settled and void (shown only by the Status filter) stay after what's still to come.
				rows: [
					...shown.filter((o) => !["paid", "void"].includes(urgency.get(o.id)!)).map((o) => obligationRow(n, o, ctx, groupOf(urgency.get(o.id)!))),
					...upcoming.map((e) => expectedRow(n, e)),
					...shown.filter((o) => ["paid", "void"].includes(urgency.get(o.id)!)).map((o) => obligationRow(n, o, ctx, groupOf(urgency.get(o.id)!))),
				],
				empty: filtered
					? { title: "Nothing matches", description: "Try other words, or clear the filters.", icon: "search" }
					: { title: "Nothing owed", description: `Invoices you sent and bills you received wait here until they're settled. Press N to add one; the Status filter shows settled and void ones.${upcoming.length ? "" : " With World, its commitment schedules (rent, premiums) come here when due."}`, icon: "badge-check" },
			},
			...(upcoming.length && !n.w.connected() ? [{ type: "text", text: L.expectedAsLastSeen, tone: "muted" } satisfies Node] : []),
			...skipped.map((x) => ({ type: "text", text: L.otherCurrency(`${x.term} (${x.arrangement})`, x.currency, chartName(n, x.chart), n.cur(x.chart)), tone: "muted" }) satisfies Node),
		],
		...(draft?.dialog === "obligation-new" && { dialog: obligationDialog(draft, n) }),
		...(draft?.dialog === "settle-obligation" && { dialog: settleObligationDialog(draft, n) }),
		...(draft?.dialog === "adjustment-new" && { dialog: adjustmentDialog(draft, n) }),
		...((draft?.dialog === "document-new" || draft?.dialog === "document-edit") && { dialog: documentDialog(draft) }),
	};
}

// ── Settings ────────────────────────────────────────────────────────────

/** A top-level ledger account's row, with the ones under it nested (`children`), so they are indented under it. */
function ledgerTree(n: Names, l: Ledger, uses: Map<number, number>, ctx: Context): Row {
	const kids = n.m.childrenOf(l.id);
	const row = ledgerRow(n, l, uses.get(l.id) ?? 0, n.m.siblings(l), ctx);
	return kids.length ? { ...row, open: true, children: kids.map((k) => ledgerRow(n, k, uses.get(k.id) ?? 0, n.m.siblings(k), ctx)) } : row;
}

function ledgerRow(n: Names, l: Ledger, used: number, siblings: Ledger[], ctx: Context): Row {
	const at = siblings.findIndex((x) => x.id === l.id);
	const top = l.parent === null;
	const children = top ? n.m.childrenOf(l.id).length : 0;
	const account = n.byLedger.get(l.id);
	const fixed = l.system !== null || !!account;
	const type = LEDGER_TYPE_LABELS[l.type];
	const facts = ledgerFacts({ used: used > 0, first: at <= 0, last: at === siblings.length - 1 || at < 0, fixed, grouped: !top, holds: children > 0 });
	// What it is, where it is and what uses it, under its fields.
	const about = account
		? `The ${N.account} ${account.name}'s own ${N.ledger}: renaming it renames the ${N.account}.`
		: l.system
			? `A system ${N.ledger} every ${N.chart} has: it can be renamed only.`
			: !top
				? `${type.label}, like ${n.m.ledger(l.parent!)?.name ?? "the parent account"} it is under.`
				: children
					? `${plural(children, N.ledger, N.ledgers)} under it change type with it; it can't go under another.`
					: "";
	const uses = used ? `Used ${used === 1 ? "once" : `${used} times`}.` : "Not used yet.";
	return ui.row("ledgers", {
		id: String(l.id),
		// Its header's + adds an income or expense one there; the others come with their accounts or charts.
		// One under a parent account is nested in its parent's row and takes its group.
		...(top && { group: [{ id: `${l.chart}:${l.type}`, label: type.plural, icon: LEDGER_TYPES.find((t) => t.value === l.type)!.icon, ...(!isCategoryType(l.type) && { add: false }) }] }),
		facts,
		cells: {
			name: { text: l.name, icon: account ? accountKind(account.kind).icon : l.system ? "cog" : children ? "folder" : "tag", ...(l.system && { tone: "muted" as const }) },
			group: account ? muted(`${N.Account}: ${ACCOUNT_KIND_LABELS[account.kind].label}`) : l.system ? muted("System") : top ? (children ? muted(plural(children, N.ledger, N.ledgers)) : null) : (n.m.ledger(l.parent!)?.name ?? null),
			count: used,
		},
		pane: [
			ui.form("ledger", {
				appearance: "inline",
				facts,
				values: { name: l.name, ...(!fixed && top && { type: l.type === "income" ? "income" : "expense" }), ...(!fixed && !children && { parent: idText(l.parent) }) },
				fields: { name: { heading: true, placeholder: L.name }, ...(!fixed && top && { type: SEGMENTED }), ...(!fixed && !children && { parent: { placeholder: "None: top level", description: `A parent account holds ${N.ledgers} of its type, one level deep.` } }) },
			}),
			{ type: "text", text: [about, uses].filter(Boolean).join(" "), tone: "muted" },
			...history(ctx, l.id, l.created),
		],
	});
}

function chartDialog(n: Names, d: ChartDraft) {
	// A reporting entity chosen from World brings its name: the name field is for one that isn't there.
	const facts = { ...(d.entity && { worldEntity: true }) };
	return ui.dialog("chart", {
		facts,
		submit: { label: L.save },
		description: `A ${N.chart} keeps one ${N.entity}'s books (a company's), with its own ${N.ledgers}, in one currency.`,
		children: [
			...errorText(d.error),
			ui.form("chart-draft", {
				facts,
				values: { name: d.name, entity: d.entity, ...(!d.entity && { entityName: d.entityName }), currency: d.currency },
				fields: {
					name: { placeholder: "Acme Ltd", autofocus: true, description: "What Money calls these books." },
					entity: { placeholder: n.w.connected() ? "Choose from World…" : "World isn't connected", description: "Whose books these are: you, or a company." },
					...(!d.entity && { entityName: { placeholder: "Acme Ltd", description: n.w.connected() ? "Whose books, if they aren't in World." : "Whose books these are, by name." } }),
					currency: { placeholder: "USD, EUR, GBP…", description: `Every amount in its books. Fixed once it has ${N.entries}.` },
				},
			}),
		],
	});
}

function ledgerDialog(d: LedgerDraft) {
	return ui.dialog("ledger", {
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("ledger-draft", {
				values: { chart: d.chart, name: d.name, type: d.type, parent: d.parent },
				fields: { name: { placeholder: "Groceries, Childcare, Bonus…", autofocus: true }, type: SEGMENTED, parent: { placeholder: "None: top level", description: `A parent account holds ${N.ledgers} of its type, one level deep.` } },
			}),
		],
	});
}

function ledgerMoveDialog(n: Names, d: LedgerMoveDraft) {
	const l = n.m.ledger(d.id);
	const uses = n.m.ledgerUses(d.id);
	const what = [uses.entries.length ? plural(uses.entries.length, N.entry, N.entries) : "", uses.counterparties.length ? plural(uses.counterparties.length, N.counterparty, N.counterparties) : ""].filter(Boolean).join(" and ");
	return ui.dialog("ledger-delete", {
		values: { name: l?.name ?? N.ledger },
		submit: { label: L.delete, tone: "destructive" },
		children: [
			...errorText(d.error),
			{ type: "text", text: `${what || "Nothing"} ${uses.entries.length + uses.counterparties.length === 1 ? "uses" : "use"} ${l?.name ?? "it"}: choose the ${N.ledger} they move to, or none (Uncategorized income or expenses).${l && n.m.childrenOf(l.id).length ? ` The ${N.ledgers} under it move to the top level.` : ""}`, tone: "muted" },
			ui.form("ledger-move", { values: { to: d.to }, fields: { to: { placeholder: L.noCategory } } }),
		],
	});
}

/** The chart of accounts Settings shows: the sidebar's chosen one (`view.sidebar.charts`), else the first. */
export function chosenChart(n: Names, view: View | undefined): Chart {
	const charts = [...n.charts.values()];
	const id = view?.sidebar?.[CHARTS_SIDEBAR];
	return charts.find((c) => String(c.id) === id) ?? charts[0];
}

export function settingsPage(n: Names, draft: Draft | undefined, ctx: Context, view: View | undefined): Node {
	const { m } = n;
	const charts = [...n.charts.values()];
	const all = m.ledgers();
	const uses = new Map<number, number>();
	for (const e of m.store.all<{ postings: Posting[]; opening: number | null }>("entry")) if (e.opening === null) for (const p of new Set(e.postings.map((x) => x.ledger))) uses.set(p, (uses.get(p) ?? 0) + 1);
	for (const p of n.counterparties.values()) if (p.ledger !== null) uses.set(p.ledger, (uses.get(p.ledger) ?? 0) + 1);
	const codes = [...new Set(charts.map((ch) => n.cur(ch.id)))];
	// The sidebar: every chart of accounts, in the person's order, with how many ledger accounts it has.
	const items = charts.map((ch, i) => {
		const u = m.chartUses(ch.id);
		return ui.sidebarItem(CHARTS_SIDEBAR, {
			id: String(ch.id),
			title: ch.name,
			icon: "book-open",
			count: all.filter((l) => l.chart === ch.id).length,
			hue: HUES[(ch.id * 5) % HUES.length],
			facts: chartFacts({ used: u.accounts + u.entries + u.obligations > 0, first: i === 0, last: i === charts.length - 1, only: charts.length === 1 }),
		});
	});
	// Beside it, the chosen one: its name, entity and currency (saved as they change), what it holds, and its ledger accounts.
	const ch = chosenChart(n, view);
	const u = m.chartUses(ch.id);
	const locked = m.currencyFixed(ch.id);
	const c = m.chartCurrency(ch.id);
	const ledgers = all.filter((l) => l.chart === ch.id);
	const facts = { ...(locked && { locked: true }), ...(ch.entity !== null && { worldEntity: true }) };
	return {
		type: "page",
		summary: `${plural(charts.length, N.chart, N.charts)} in ${listWords(codes)} · ${plural(all.length, N.ledger, N.ledgers)}`,
		facts,
		sidebar: { id: CHARTS_SIDEBAR, title: N.Charts, items, actions: ui.sidebarActions(CHARTS_SIDEBAR), add: ui.action("new-chart"), reorder: true },
		children: [
			ui.form("chart", {
				appearance: "inline",
				facts,
				values: { name: ch.name, entity: ch.entity ?? "", ...(ch.entity === null && { entityName: ch.entityName }), ...(!locked && { currency: ch.currency }) },
				fields: {
					name: { heading: true, placeholder: L.name },
					entity: { placeholder: n.w.connected() ? "Choose from World…" : "World isn't connected" },
					...(ch.entity === null && { entityName: { placeholder: "Whose books, by name" } }),
					...(!locked && { currency: { placeholder: "USD, EUR, GBP…" } }),
				},
			}),
			{
				type: "text",
				text: `${locked ? `Its books are in ${c.code} (${c.name}): the currency is fixed once it has ${N.entries} or ${N.obligations}.` : `Its books are in ${c.code} (${c.name}) until it has ${N.entries}.`} Numbers and dates follow your region in ToolBelt's Settings → Language & region.`,
				tone: "muted",
			},
			{
				type: "stats",
				items: [
					{ label: N.Ledgers, value: typed.number(ledgers.length) },
					{ label: N.Accounts, value: typed.number(u.accounts) },
					{ label: N.Entries, value: typed.number(u.entries) },
					{ label: N.Obligations, value: typed.number(u.obligations) },
				],
			},
			{
				type: "card",
				id: "ledgers",
				title: N.Ledgers,
				description: `What money comes in for and goes out on (income and expense), the ${N.accounts}' own, and the system ones every ${N.chart} has, in the order choices list them.`,
				actions: [ui.action("new-ledger")],
				children: [
					{
						type: "table",
						id: "ledgers",
						columns: [
							{ key: "name", title: N.Ledger, grow: true, minWidth: 160 },
							{ key: "group", title: L.group, width: 150, optional: true },
							{ key: "count", title: L.used, align: "right", width: 70 },
						],
						actions: ui.rowActions("ledgers"),
						...(ctx.capabilities.has("ui.group-add") && { groupAdd: ui.action("new-ledger") }),
						rows: ledgers.filter((l) => l.parent === null).map((l) => ledgerTree(n, l, uses, ctx)),
						empty: { title: `No ${N.ledgers}`, icon: "tag" },
					},
				],
			},
		],
		...(draft?.dialog === "chart" && { dialog: chartDialog(n, draft) }),
		...(draft?.dialog === "ledger" && { dialog: ledgerDialog(draft) }),
		...(draft?.dialog === "ledger-delete" && { dialog: ledgerMoveDialog(n, draft) }),
	};
}

