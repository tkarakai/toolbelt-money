// What Money keeps and its rules, after LifeOR2's finance design (docs/architecture.md, "Glossary"):
// charts of accounts, one per reporting entity, each with its ledger accounts; financial accounts
// (bank, card, cash, loan) as typed metadata on one asset or liability ledger account; journal
// entries whose postings sum to zero in every chart; per-posting attribution to World's subjects
// and contexts; counterparties; links to receipts and documents; and monetary obligations with
// their settlements and adjustments. Each chart keeps its books in one currency: every amount on
// it is an integer in that currency's minor unit, debit positive. Checks throw `Invalid` with words
// for the person, amounts and dates in them written by the person's preferences.
import { homedir } from "node:os";
import { join } from "node:path";
import { addDays, checkDate, checkNotes, currency, daysBetween, DEFAULT_CURRENCY, DEFAULT_PREFERENCES, dateText, LIMITS, listWords, MAX_AMOUNT, moneyText, tidyName, todayIn, type Currency, type Preferences } from "./amounts";
import { ACCOUNT_KIND_LABELS, ACCOUNT_KIND_SECTIONS, L, LEDGER_TYPE_LABELS, N, SYSTEM_LEDGER_NAMES } from "./labels";
import { splitPayment, type PaymentParts } from "./loans";
import type { Occurrence } from "./schedules";
import { Invalid, type Current, type Store } from "./store";

export * from "./amounts";

// ── charts and ledger accounts ──────────────────────────────────────────

/**
 * A chart of accounts: the books of one reporting entity, a World thing (Me, a company), or a name
 * without World, kept in one currency (ISO 4217): every amount on it is in that currency's minor
 * unit. The currency can change until the chart has journal entries or monetary obligations.
 */
export type ChartState = { name: string; entity: string | null; entityName: string; order: number; currency: string };
export type Chart = Current<ChartState>;
export const CHART = "chart";

export type LedgerType = "asset" | "liability" | "equity" | "income" | "expense";
/** The types of ledger account, in the order Settings lists them, each with its normal balance and icon. */
export const LEDGER_TYPES: { value: LedgerType; normal: "debit" | "credit"; icon: string }[] = [
	{ value: "income", normal: "credit", icon: "trending-up" },
	{ value: "expense", normal: "debit", icon: "trending-down" },
	{ value: "asset", normal: "debit", icon: "landmark" },
	{ value: "liability", normal: "credit", icon: "credit-card" },
	{ value: "equity", normal: "credit", icon: "scale" },
];
export const isLedgerType = (v: unknown): v is LedgerType => LEDGER_TYPES.some((t) => t.value === v);
export const isCategoryType = (v: unknown): v is "income" | "expense" => v === "income" || v === "expense";
export const ledgerTypeLabel = (t: LedgerType) => LEDGER_TYPE_LABELS[t].label;

/**
 * The ledger accounts every chart has, made with it: opening balances and money between charts
 * (Equity), where money in or out without a category is booked, and what investments gained or
 * lost in value (`gains`, income: a loss is negative). Renamable, never deleted.
 */
export type SystemRole = keyof typeof SYSTEM_LEDGER_NAMES;
const SYSTEM_TYPES: Record<SystemRole, LedgerType> = { opening: "equity", between: "equity", "uncategorized-income": "income", "uncategorized-expense": "expense", gains: "income" };
/** `name`, or with the first number that makes it none of `taken` ("Name 2"). */
export function freeName(name: string, taken: string[]): string {
	const used = new Set(taken.map((t) => t.toLowerCase()));
	let free = name;
	for (let i = 2; used.has(free.toLowerCase()); i++) free = `${name} ${i}`;
	return free;
}

/** A ledger account in a chart, optionally under a parent of the same type (one level deep), in the person's order. */
export type LedgerState = { chart: number; name: string; type: LedgerType; parent: number | null; order: number; system: SystemRole | null };
export type Ledger = Current<LedgerState>;
export const LEDGER = "ledger";

/** The income and expense ledger accounts the person's chart starts with, once. */
export const DEFAULT_CATEGORIES: { type: "income" | "expense"; name: string; children?: string[] }[] = [
	{ type: "income", name: "Salary" },
	{ type: "income", name: "Interest" },
	{ type: "income", name: "Gifts received" },
	{ type: "income", name: "Other income" },
	{ type: "expense", name: "Home", children: ["Rent or mortgage", "Utilities", "Insurance", "Repairs"] },
	{ type: "expense", name: "Food", children: ["Groceries", "Eating out"] },
	{ type: "expense", name: "Transport", children: ["Fuel", "Public transport", "Car upkeep"] },
	{ type: "expense", name: "Health" },
	{ type: "expense", name: "Shopping" },
	{ type: "expense", name: "Subscriptions" },
	{ type: "expense", name: "Entertainment" },
	{ type: "expense", name: "Travel" },
	{ type: "expense", name: "Gifts & donations" },
	{ type: "expense", name: "Fees & interest" },
	{ type: "expense", name: "Taxes" },
	{ type: "expense", name: "Other" },
];
/** The income and expense ledger accounts a new chart (a company's) starts with. */
export const DEFAULT_BUSINESS_CATEGORIES: { type: "income" | "expense"; name: string; children?: string[] }[] = [
	{ type: "income", name: "Sales" },
	{ type: "income", name: "Interest" },
	{ type: "expense", name: "Salaries" },
	{ type: "expense", name: "Rent" },
	{ type: "expense", name: "Software & services" },
	{ type: "expense", name: "Bank fees" },
	{ type: "expense", name: "Taxes" },
	{ type: "expense", name: "Other" },
];
/** The words a refusal of money between two currencies starts with. */
export const BETWEEN_CURRENCIES = "Moving money between currencies comes later";
/** The expense ledger account a loan payment's interest goes to, when a chart has one by this name. */
export const FEES_AND_INTEREST = "Fees & interest";
/** The expense ledger account money out of a Health savings account starts on, when its chart has one by this name. */
export const HEALTH = "Health";
/** The income ledger account money into a Retirement or Health savings account starts on: made in a chart with its first such account. */
export const EMPLOYER_CONTRIBUTIONS = "Employer contributions";
/** The person's chart, made once: its name and the reporting entity's name without World. */
export const PERSONAL_CHART = { name: "Personal", entityName: "Me" };

// ── financial accounts ──────────────────────────────────────────────────

export type AccountKind = keyof typeof ACCOUNT_KIND_LABELS;
/** The kinds of financial account, in Accounts' order, each with its icon and the type of its ledger account. */
export const ACCOUNT_KINDS: { value: AccountKind; icon: string; type: "asset" | "liability"; section: keyof typeof ACCOUNT_KIND_SECTIONS }[] = [
	{ value: "checking", icon: "landmark", type: "asset", section: "banking" },
	{ value: "savings", icon: "piggy-bank", type: "asset", section: "banking" },
	{ value: "cash", icon: "wallet", type: "asset", section: "banking" },
	{ value: "wallet", icon: "smartphone", type: "asset", section: "banking" },
	{ value: "brokerage", icon: "chart-candlestick", type: "asset", section: "investing" },
	{ value: "retirement", icon: "sunset", type: "asset", section: "investing" },
	{ value: "hsa", icon: "heart-pulse", type: "asset", section: "investing" },
	{ value: "education", icon: "graduation-cap", type: "asset", section: "investing" },
	{ value: "crypto", icon: "bitcoin", type: "asset", section: "investing" },
	{ value: "other", icon: "coins", type: "asset", section: "otherAsset" },
	{ value: "credit", icon: "credit-card", type: "liability", section: "debt" },
	{ value: "line", icon: "gauge", type: "liability", section: "debt" },
	{ value: "loan", icon: "hand-coins", type: "liability", section: "debt" },
	{ value: "mortgage", icon: "house", type: "liability", section: "debt" },
	{ value: "other-debt", icon: "scroll-text", type: "liability", section: "debt" },
];
/** The kinds an employer may pay into: money in starts on Employer contributions. */
const takesContributions = (k: AccountKind) => k === "retirement" || k === "hsa";
/** The kinds whose worth changes without money moving: Update value books the difference. */
export const hasValue = (k: AccountKind) => k === "brokerage" || k === "retirement" || k === "crypto";
/** The kinds no bank statement confirms: what is booked on them is cleared as it is saved. */
const clearsItself = (k: AccountKind | undefined) => k === "cash" || k === "wallet";
/** The kinds a loan's repayment is booked to: Settle and split pays down one of these. */
export const isLoanKind = (k: AccountKind) => k === "loan" || k === "mortgage";
export const isAccountKind = (v: unknown): v is AccountKind => ACCOUNT_KINDS.some((t) => t.value === v);
export const accountKind = (k: AccountKind) => ACCOUNT_KINDS.find((x) => x.value === k) ?? ACCOUNT_KINDS.at(-1)!;
export const kindLabel = (k: AccountKind) => ACCOUNT_KIND_LABELS[k].label;

/**
 * A financial account: typed metadata on its designated asset or liability ledger account, which
 * holds its name and chart. `opened` is the day its opening balance was true; that balance is an
 * opening journal entry against the chart's Opening balances. `arrangement` optionally links the
 * banking relationship in World (its subject id), with the name it had then.
 */
export type AccountState = { ledger: number; kind: AccountKind; opened: string; arrangement: string | null; arrangementName: string; notes: string; archived: boolean };
/** A financial account with its ledger account's name and chart. */
export type Account = Current<AccountState> & { name: string; chart: number };
export const ACCOUNT = "account";

// ── counterparties ──────────────────────────────────────────────────────

/** Who money goes to or comes from: one list for money in and out, optionally a World thing. */
export type CounterpartyState = { name: string; ledger: number | null; subject: string | null; subjectName: string; notes: string };
export type Counterparty = Current<CounterpartyState>;
export const COUNTERPARTY = "counterparty";

// ── journal entries ─────────────────────────────────────────────────────

/**
 * A posting: an amount on one ledger account, debit positive. `key` names it within its entry
 * and is never reused there; `cleared` says the bank shows it (postings on financial accounts).
 */
export type Posting = { key: number; ledger: number; amount: number; memo: string; cleared: boolean };
/**
 * A journal entry: the day money moved (cash basis), who it was with, notes, and at least two
 * postings that sum to zero in every chart they touch. `opening` marks a financial account's
 * opening entry. `next` is the next posting key.
 */
export type EntryState = { date: string; counterparty: number | null; notes: string; postings: Posting[]; opening: number | null; next: number };
export type Entry = Current<EntryState>;
export const ENTRY = "entry";

/**
 * A portion of a posting's attribution: its amount (the posting's sign), the World thing it was
 * for (`subject`), the arrangement or event it was part of (`context`), each with the name it
 * had then. `unclassified` says nobody has said yet; a classified portion with neither is about
 * nothing in particular. Beneficiaries will be shares of a portion.
 */
export type Portion = { amount: number; subject: string | null; subjectName: string; context: string | null; contextName: string; unclassified: boolean };
/** A posting's attribution set: portions that sum exactly to it. Replaced whole; each replacement is a revision. */
export type AttributionState = { entry: number; posting: number; portions: Portion[] };
export type Attribution = Current<AttributionState>;
export const ATTRIBUTION = "attribution";
export const unclassified = (amount: number): Portion => ({ amount, subject: null, subjectName: "", context: null, contextName: "", unclassified: true });

/** A link to one of the person's files (a receipt, an invoice) on an entry or an obligation: Money never copies, moves or changes it. */
export type DocumentState = { entry: number | null; obligation: number | null; title: string; path: string; notes: string };
export type Doc = Current<DocumentState>;
export const DOCUMENT = "document";
export const PATH_LIMIT = 1024;

// ── obligations ─────────────────────────────────────────────────────────

/** A party to an obligation: the chart's reporting entity, or a counterparty. */
export type Party = { kind: "entity" } | { kind: "counterparty"; id: number };
/**
 * A monetary obligation in a chart: who owes (`debtor`) whom (`creditor`), one of them the chart's
 * reporting entity; when it is due; the original amount; an optional context in World;
 * `occurrence`, the key of the schedule occurrence it was incurred from (`world:<term>:<date>`);
 * `estimate`, set while its amount is a variable schedule's estimate (until the person changes
 * the amount). From its schedule, when World says so (`ScheduleTerms`): `late`, the first day it is
 * late (overdue only from then; without it, from the day after it's due), `autopay` and `lateFee`.
 * Outstanding and status are derived, never kept.
 */
export type ObligationState = { chart: number; creditor: Party; debtor: Party; reference: string; due: string; amount: number; context: string | null; contextName: string; notes: string; void: boolean; occurrence: string | null; estimate?: boolean } & ScheduleTerms;
/**
 * What a World schedule says about paying one of its occurrences (subjects 1.8), kept on the
 * expected flow and on the obligation it becomes; each is left out when World doesn't say it.
 */
export type ScheduleTerms = {
	/** The first day it is late: the day after its grace days ran out (`due + graceDays + 1`). */
	late?: string;
	/** It is paid automatically: the person still confirms its settlement. */
	autopay?: boolean;
	/** The late fee in the contract's words. */
	lateFee?: string;
};
export type Obligation = Current<ObligationState>;
export const OBLIGATION = "obligation";
/** A settlement: part of an obligation paid by a cash posting (an entry's posting on a financial account). */
export type SettlementState = { obligation: number; entry: number; posting: number; amount: number };
export type Settlement = Current<SettlementState>;
export const SETTLEMENT = "settlement";
/** An adjustment: a signed change to what an obligation claims (a credit, a late fee). */
export type AdjustmentState = { obligation: number; amount: number; date: string; reason: string };
export type Adjustment = Current<AdjustmentState>;
export const ADJUSTMENT = "adjustment";
export type Direction = "receivable" | "payable";
export type ObligationStatus = "open" | "partly" | "paid" | "overdue" | "void";
/**
 * An expected flow (LifeOR2 §13): one occurrence of a World commitment schedule for one chart, kept
 * by its stable key (`occurrence`, the term and the date). Before its date it is predicted cash: its
 * date, amount (null: a variable amount without an estimate), direction, the arrangement and term
 * it comes from, who is in the other role (`parties`, the first being the counterparty) and what it
 * is for (`subject`). Once due it is incurred: `obligation` names the monetary obligation it became,
 * and nothing changes it again. `void` marks one World no longer schedules (deleted, ended, changed).
 */
export type ExpectedState = {
	chart: number;
	occurrence: string;
	term: string;
	termName: string;
	arrangement: string;
	arrangementName: string;
	reference: string;
	date: string;
	amount: number | null;
	estimate: boolean;
	direction: Direction;
	parties: { id: string; name: string }[];
	subject: string | null;
	subjectName: string;
	obligation: number | null;
	void: boolean;
} & ScheduleTerms;
export type Expected = Current<ExpectedState>;
export const EXPECTED = "expected";
/** How many days ahead expected flows reach. */
export const HORIZON_DAYS = 90;
/** A suggested settlement: the payment's day within this many days of the due day. */
export const MATCH_DAYS = 20;
/** …and its amount within this part of what's outstanding (a variable schedule's estimate: `MATCH_ESTIMATE`). */
export const MATCH_TOLERANCE = 0.1;
export const MATCH_ESTIMATE = 0.3;

/** The first day an obligation or an expected flow is late: its schedule's, else the day after it's due. */
export const lateFrom = (x: { late?: string; due?: string; date?: string }) => x.late ?? addDays(x.due ?? x.date ?? "", 1);
/**
 * The last day before it is late, while it is due and in its grace days ("Late after
 * Dec 16"): undefined before or on its due day, once it is late, and without grace days.
 */
export const graceUntil = (x: { late?: string; due: string }, today: string) => (x.late !== undefined && today > x.due && today < x.late ? addDays(x.late, -1) : undefined);

/** The ledger id a split plan's parts and postings give the interest ledger account it is still to add (`SplitPlan.create`). */
export const NEW_LEDGER = 0;
/** The name of a loan's own interest ledger account: "Maple Street mortgage interest", within the name limit. */
export const interestName = (loan: string) => `${loan.slice(0, LIMITS.name - 9).trim()} interest`;

/** One part of a loan payment as "Settle and split" books it: how much, to which ledger account. */
export type SplitPart = { kind: keyof PaymentParts; ledger: number; amount: number };
/**
 * What "Settle and split" would do to a journal entry that pays a loan (`Money.planSplit`): its
 * payment divided into parts (those that aren't zero, in the order interest, principal, escrow),
 * and the entry's other postings before and after.
 */
export type SplitPlan = {
	entry: number;
	/** The cash posting the payment is: it stays as it is. */
	posting: number;
	/** The loan's financial account: principal goes to it. */
	loan: Account;
	/** What was owed on the loan before the payment, and the yearly rate interest is worked out at. */
	owed: number;
	rate: string;
	parts: SplitPart[];
	/**
	 * The loan's interest ledger account when the chart doesn't have it yet: Settle and split adds it
	 * (`name`, under `parent`), and its parts and postings name it as `NEW_LEDGER` until then.
	 */
	create?: { name: string; parent: number | null; label: string };
	/** The entry's postings as they would be, and its next posting key. */
	postings: Posting[];
	next: number;
};


// ── paths ───────────────────────────────────────────────────────────────

/** A path as written ("~/Documents/receipt.pdf", "file:///…") made absolute; refused unless it is. */
export function checkPath(v: string): string {
	const p = v.trim().replace(/^file:\/\//, "");
	const full = p === "~" || p.startsWith("~/") ? homedir() + p.slice(1) : p;
	if (!full) throw new Invalid("Give the file's path.");
	if (!full.startsWith("/")) throw new Invalid(`Give the file's full path (as Finder's Copy as Pathname gives it): "${v}".`);
	if (full.length > PATH_LIMIT) throw new Invalid(`A path can be at most ${PATH_LIMIT} characters.`);
	return full;
}
/** A path inside Money's own data folder (the sandbox's sample files), kept relative to it. The person's files are always absolute. */
export const IN_DATA = "money-data:";
export const shortPath = (p: string) => (p === homedir() || p.startsWith(`${homedir()}/`) ? `~${p.slice(homedir().length)}` : p);
export const fileName = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p;

/** A financial account's balances: everything, what the bank has cleared, and how many transactions. */
export type Balance = { balance: number; cleared: number; count: number };
/** What an entry is, seen on the register. */
export type Shape = "opening" | "simple" | "split" | "transfer";

const checkMinor = (v: number, what = "An amount") => {
	if (!Number.isSafeInteger(v) || Math.abs(v) > MAX_AMOUNT) throw new Invalid(`${what} must be a number.`);
	return v;
};
const WORLD_ID = /^\d{1,18}$/;
const checkWorldId = (v: string | null, what: string) => {
	if (v !== null && !WORLD_ID.test(v)) throw new Invalid(`${what} isn't one of World's.`);
	return v;
};
const byName = (a: { name: string; id: number }, b: { name: string; id: number }) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id;
const tidy = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const sign = (n: number) => (n > 0 ? 1 : n < 0 ? -1 : 0);

// ── money ───────────────────────────────────────────────────────────────

/** Money's data and its rules, over a store. */
export class Money {
	constructor(
		readonly store: Store,
		readonly now: () => number = Date.now,
		/** Money's data folder now, for paths kept relative to it (`IN_DATA`). */
		readonly dataRoot: () => string = () => "",
		/** The person's language and region preferences now: a new chart's currency, and how messages write amounts and dates. */
		readonly prefs: () => Preferences = () => DEFAULT_PREFERENCES,
	) {}

	/** Today in the person's time zone (`ctx.today()`, by Money's clock): what's overdue, due soon, or can't be in the future. */
	today(): string {
		return todayIn(this.prefs(), this.now());
	}

	/** The person's chart with its default ledger accounts, once (`meta.seeded`), in the person's currency. */
	seed() {
		if (this.store.meta("seeded")) return;
		this.store.transaction(() => {
			this.makeChart({ name: PERSONAL_CHART.name, entity: null, entityName: PERSONAL_CHART.entityName, currency: this.defaultCurrency() }, DEFAULT_CATEGORIES);
			this.store.setMeta("seeded", "1");
		});
	}

	// ── currencies ──

	/** The currency a new chart starts in: the person's (Language & region), else US dollars. */
	defaultCurrency(): string {
		return currency(this.prefs().currency)?.code ?? DEFAULT_CURRENCY;
	}

	/** The currency a chart keeps its books in. */
	chartCurrency(chart: number): Currency {
		return currency(this.chart(chart)?.currency) ?? currency(DEFAULT_CURRENCY)!;
	}

	/** The currency of a ledger account's chart. */
	ledgerCurrency(ledger: number): Currency {
		return this.chartCurrency(this.ledger(ledger)?.chart ?? 0);
	}

	/** An amount in a chart's currency as a message writes it, by the person's preferences. */
	moneyIn(chart: number, minor: number, plus = false): string {
		return moneyText(minor, this.chartCurrency(chart).code, this.prefs(), plus);
	}

	/** A day as a message writes it, by the person's preferences. */
	day(date: string): string {
		return dateText(date, this.prefs());
	}

	/** Whether a chart's currency is fixed: it has journal entries or monetary obligations. */
	currencyFixed(chart: number): boolean {
		const u = this.chartUses(chart);
		return u.entries > 0 || u.obligations > 0;
	}

	// ── charts ──

	/** Charts in the person's order. */
	charts(): Chart[] {
		this.seed();
		return this.store.all<ChartState>(CHART).sort((a, b) => a.order - b.order || a.id - b.id);
	}

	chart(id: number): Chart | undefined {
		return this.store.get<ChartState>(CHART, id);
	}

	chartNamed(name: string): Chart | undefined {
		const n = tidy(name);
		return this.charts().find((c) => c.name.toLowerCase() === n);
	}

	private checkChart(id: number | null, f: Partial<ChartState>): Partial<ChartState> {
		const out = { ...f };
		if (out.name !== undefined) {
			out.name = tidyName(out.name, `The name of a ${N.chart}`);
			const clash = this.store.all<ChartState>(CHART).find((c) => c.id !== id && c.name.toLowerCase() === out.name!.toLowerCase());
			if (clash) throw new Invalid(`There's a ${N.chart} named ${clash.name} already.`);
		}
		if (out.entity !== undefined) checkWorldId(out.entity, `The ${N.entity}`);
		if (out.entityName !== undefined) out.entityName = out.entityName.replace(/\s+/g, " ").trim().slice(0, 200);
		if (out.entity !== undefined && out.entity !== null) {
			const clash = this.store.all<ChartState>(CHART).find((c) => c.id !== id && c.entity === out.entity);
			if (clash) throw new Invalid(`${clash.name} keeps that ${N.entity}'s books already: one ${N.chart} per ${N.entity}.`);
		}
		if (out.currency !== undefined) {
			const c = currency(out.currency);
			if (!c) throw new Invalid(`"${out.currency}" isn't a currency ToolBelt knows: give its ISO code, like USD or EUR.`);
			out.currency = c.code;
			const before = id === null ? undefined : this.chart(id);
			if (before && before.currency !== c.code && this.currencyFixed(id!)) throw new Invalid(`${before.name} has ${N.entries} or ${N.obligations} in ${before.currency}: its currency stays.`);
		}
		return out;
	}

	private makeChart(f: Pick<ChartState, "name" | "entity" | "entityName" | "currency">, categories: typeof DEFAULT_CATEGORIES): Chart {
		const order = Math.max(0, ...this.store.all<ChartState>(CHART).map((c) => c.order)) + 1;
		const chart = this.store.add<ChartState>(CHART, { ...(this.checkChart(null, f) as ChartState), order }, this.now());
		let at = 0;
		const system = (role: SystemRole) => this.store.add<LedgerState>(LEDGER, { chart: chart.id, name: SYSTEM_LEDGER_NAMES[role], type: SYSTEM_TYPES[role], parent: null, order: ++at, system: role }, this.now());
		// Investment gains & losses can be chosen, so it lists with the others, after them.
		for (const role of Object.keys(SYSTEM_TYPES) as SystemRole[]) if (role !== "gains") system(role);
		for (const c of categories) {
			const parent = this.store.add<LedgerState>(LEDGER, { chart: chart.id, name: c.name, type: c.type, parent: null, order: ++at, system: null }, this.now());
			for (const name of c.children ?? []) this.store.add<LedgerState>(LEDGER, { chart: chart.id, name, type: c.type, parent: parent.id, order: ++at, system: null }, this.now());
		}
		system("gains");
		return chart;
	}

	/** Adds a chart with its system ledger accounts and a business's default categories, in `currency` or the person's. */
	addChart(f: { name: string; entity?: string | null; entityName?: string; currency?: string }): Chart {
		this.seed();
		return this.store.transaction(() => this.makeChart({ name: f.name, entity: f.entity ?? null, entityName: f.entityName ?? "", currency: f.currency || this.defaultCurrency() }, DEFAULT_BUSINESS_CATEGORIES));
	}

	changeChart(id: number, patch: Partial<Omit<ChartState, "order">>) {
		return this.store.change<ChartState>(CHART, id, this.checkChart(id, patch), this.now());
	}

	/** What keeps a chart: its financial accounts, entries and obligations. */
	chartUses(id: number): { accounts: number; entries: number; obligations: number } {
		const ledgers = new Set(this.ledgers(id).map((l) => l.id));
		return {
			accounts: this.accounts().filter((a) => a.chart === id).length,
			entries: this.store.all<EntryState>(ENTRY).filter((e) => e.postings.some((p) => ledgers.has(p.ledger))).length,
			obligations: this.store.all<ObligationState>(OBLIGATION).filter((o) => o.chart === id).length,
		};
	}

	/** Deletes an unused chart with its ledger accounts; counterparties that defaulted to one of them lose that default. */
	deleteChart(id: number): Chart | undefined {
		const chart = this.chart(id);
		if (!chart) return undefined;
		if (this.charts().length === 1) throw new Invalid(`It is the only ${N.chart}: Money needs one.`);
		const u = this.chartUses(id);
		const what = [u.accounts && `${u.accounts} ${u.accounts === 1 ? N.account : N.accounts}`, u.entries && `${u.entries} ${u.entries === 1 ? N.entry : N.entries}`, u.obligations && `${u.obligations} ${u.obligations === 1 ? N.obligation : N.obligations}`].filter(Boolean) as string[];
		if (what.length) throw new Invalid(`It has ${listWords(what)}: delete them first.`);
		return this.store.transaction(() => {
			const ledgers = new Set(this.ledgers(id).map((l) => l.id));
			for (const c of this.counterparties()) if (c.ledger !== null && ledgers.has(c.ledger)) this.store.change<CounterpartyState>(COUNTERPARTY, c.id, { ledger: null }, this.now());
			for (const l of ledgers) this.store.delete(LEDGER, l);
			this.store.delete(CHART, id);
			return chart;
		});
	}

	/** Moves a chart up or down in the person's order; undefined when it can't move. */
	moveChart(id: number, up: boolean): { from: number; to: number } | undefined {
		return this.reorder(this.charts(), id, up, CHART);
	}

	/** Moves a chart to just before another (null: to the end), as a drag in Settings' sidebar does; undefined when it stays. */
	moveChartBefore(id: number, before: number | null): { from: number; to: number } | undefined {
		const list = this.charts();
		const at = list.findIndex((c) => c.id === id);
		if (at < 0) throw new Invalid("That is no longer here.");
		if (before === id) return undefined;
		const orders = list.map((c) => c.order).sort((a, b) => a - b);
		const [moving] = list.splice(at, 1);
		const to = before === null ? list.length : list.findIndex((c) => c.id === before);
		if (to < 0) throw new Invalid("That is no longer here.");
		list.splice(to, 0, moving);
		if (to === at) return undefined;
		this.store.transaction(() => list.forEach((c, i) => c.order !== orders[i] && this.store.change<ChartState>(CHART, c.id, { order: orders[i] }, this.now())));
		return { from: at + 1, to: to + 1 };
	}

	private reorder<S extends { order: number }>(list: Current<S>[], id: number, up: boolean, type: string): { from: number; to: number } | undefined {
		const at = list.findIndex((x) => x.id === id);
		if (at < 0) throw new Invalid("That is no longer here.");
		const to = up ? at - 1 : at + 1;
		if (to < 0 || to >= list.length) return undefined;
		const orders = list.map((x) => x.order).sort((a, b) => a - b);
		const [moving] = list.splice(at, 1);
		list.splice(to, 0, moving);
		this.store.transaction(() => list.forEach((x, i) => x.order !== orders[i] && this.store.change<S>(type, x.id, { order: orders[i] } as Partial<S>, this.now())));
		return { from: at + 1, to: to + 1 };
	}

	// ── ledger accounts ──

	/** Ledger accounts in Settings' order: by chart, then type; each parent followed by the accounts under it. */
	ledgers(chart?: number): Ledger[] {
		const charts = this.charts();
		const all = this.store.all<LedgerState>(LEDGER);
		const byOrder = (a: Ledger, b: Ledger) => a.order - b.order || a.id - b.id;
		return charts
			.filter((c) => chart === undefined || c.id === chart)
			.flatMap((c) =>
				LEDGER_TYPES.flatMap(({ value }) =>
					all
						.filter((l) => l.chart === c.id && l.type === value && l.parent === null)
						.sort(byOrder)
						.flatMap((top) => [top, ...all.filter((l) => l.parent === top.id).sort(byOrder)]),
				),
			);
	}

	ledger(id: number): Ledger | undefined {
		return this.store.get<LedgerState>(LEDGER, id);
	}

	/** A chart's system ledger account for a role; made again if it went missing. */
	systemLedger(chart: number, role: SystemRole): Ledger {
		const found = this.store.all<LedgerState>(LEDGER).find((l) => l.chart === chart && l.system === role);
		if (found) return found;
		const order = Math.max(0, ...this.store.all<LedgerState>(LEDGER).map((l) => l.order)) + 1;
		const taken = this.ledgers(chart).filter((l) => l.parent === null).map((l) => l.name);
		return this.store.add<LedgerState>(LEDGER, { chart, name: freeName(SYSTEM_LEDGER_NAMES[role], taken), type: SYSTEM_TYPES[role], parent: null, order, system: role }, this.now());
	}

	/** Where a posting without a category is booked: uncategorized income for a credit, uncategorized expenses for a debit. */
	uncategorized(chart: number, amount: number): Ledger {
		return this.systemLedger(chart, amount < 0 ? "uncategorized-income" : "uncategorized-expense");
	}

	isUncategorized(id: number): boolean {
		const s = this.ledger(id)?.system;
		return s === "uncategorized-income" || s === "uncategorized-expense";
	}

	/** Whether a ledger account is a category an entry can be booked to by choice: income or expense, not a system one but Investment gains & losses. */
	isCategory(l: Ledger | undefined): boolean {
		return !!l && isCategoryType(l.type) && (l.system === null || l.system === "gains");
	}

	/** The categories (income and expense ledger accounts) in Settings' order, without the system ones. */
	categories(chart?: number): Ledger[] {
		return this.ledgers(chart).filter((l) => this.isCategory(l));
	}

	/**
	 * Each ledger account's name as choices show it: "Food: Groceries" under a parent, else its name;
	 * with more than one chart, the chart's name after it ("Food: Groceries · Personal").
	 */
	ledgerLabels(all = this.ledgers()): Map<number, string> {
		const names = new Map(this.store.all<LedgerState>(LEDGER).map((l) => [l.id, l.name]));
		const charts = this.charts();
		const chartName = new Map(charts.map((c) => [c.id, c.name]));
		const several = charts.length > 1;
		return new Map(all.map((l) => [l.id, `${l.parent !== null && names.has(l.parent) ? `${names.get(l.parent)}: ${l.name}` : l.name}${several ? ` · ${chartName.get(l.chart) ?? ""}` : ""}`]));
	}

	/** A ledger account's own label in its chart, without the chart's name. */
	ledgerLabel(id: number): string {
		const l = this.ledger(id);
		if (!l) return "—";
		const parent = l.parent !== null ? this.ledger(l.parent) : undefined;
		return parent ? `${parent.name}: ${l.name}` : l.name;
	}

	/** A category by its label ("Food: Groceries", with or without " · Chart") or its own name when only one has it, preferring `chart`. */
	categoryNamed(name: string, chart?: number): Ledger | undefined {
		const n = tidy(name);
		if (!n) return undefined;
		const all = this.categories();
		const labels = this.ledgerLabels(all);
		const byLabel = all.find((l) => labels.get(l.id)!.toLowerCase() === n);
		if (byLabel) return byLabel;
		const plain = all.filter((l) => this.ledgerLabel(l.id).toLowerCase() === n || l.name.toLowerCase() === n);
		const inChart = chart === undefined ? [] : plain.filter((l) => l.chart === chart);
		if (inChart.length === 1) return inChart[0];
		const exact = plain.filter((l) => this.ledgerLabel(l.id).toLowerCase() === n);
		if (exact.length === 1) return exact[0];
		return plain.length === 1 ? plain[0] : undefined;
	}

	childrenOf(id: number): Ledger[] {
		return this.ledgers().filter((l) => l.parent === id);
	}

	/** The ledger accounts a ledger account moves among: those of its chart and type under its parent, without the system ones. */
	siblings(l: Pick<LedgerState, "chart" | "type" | "parent">): Ledger[] {
		return this.ledgers(l.chart).filter((x) => x.type === l.type && x.parent === l.parent && x.system === null);
	}

	private checkLedger(id: number | null, f: Partial<LedgerState>, current?: LedgerState): Partial<LedgerState> {
		const out = { ...f };
		const next = { ...current, ...out } as LedgerState;
		if (out.chart !== undefined && !this.chart(out.chart)) throw new Invalid(`That ${N.chart} is no longer here.`);
		if (out.name !== undefined) out.name = next.name = tidyName(out.name, `A ${N.ledger}'s name`);
		if (out.type !== undefined && !isLedgerType(out.type)) throw new Invalid(`A ${N.ledger} is income, expense, asset, liability or equity.`);
		if (out.parent !== undefined && out.parent !== null) {
			const parent = this.ledger(out.parent);
			if (!parent || parent.chart !== next.chart) throw new Invalid("That parent account is no longer here.");
			if (parent.id === id) throw new Invalid(`A ${N.ledger} can't be under itself.`);
			if (parent.parent !== null) throw new Invalid(`${parent.name} is under a parent account itself: ${N.ledgers} are one level deep.`);
			if (parent.system !== null || this.accountOfLedger(parent.id)) throw new Invalid(`${parent.name} can't hold others.`);
			if (id !== null && this.childrenOf(id).length) throw new Invalid(`It is a parent account with ${N.ledgers} under it: it can't go under another.`);
			if (out.type === undefined) out.type = next.type = parent.type;
			else if (parent.type !== next.type) throw new Invalid(`${parent.name} is ${parent.type === "income" ? "an income" : `an ${parent.type}`} ${N.ledger}.`);
		}
		if (next.parent !== null && next.parent !== undefined && out.type !== undefined && out.parent === undefined) {
			const parent = this.ledger(next.parent);
			if (parent && parent.type !== out.type) throw new Invalid(`It is in ${parent.name}, ${parent.type === "income" ? "an income" : `an ${parent.type}`} ${N.ledger}: change its type, or move this one out from under it.`);
		}
		const siblings = this.store.all<LedgerState>(LEDGER).filter((l) => l.id !== id && l.chart === next.chart && l.parent === (next.parent ?? null));
		const clash = next.name !== undefined && siblings.find((l) => l.name.toLowerCase() === next.name.toLowerCase());
		if (clash) throw new Invalid(`There's a ${N.ledger} named ${clash.name}${next.parent ? ` under ${this.ledger(next.parent)?.name ?? "it"}` : ""} already.`);
		return out;
	}

	/** Adds a category (income or expense ledger account) to a chart. */
	addLedger(f: Pick<LedgerState, "chart" | "name"> & Partial<LedgerState>): Ledger {
		const fields = this.checkLedger(null, { type: "expense", parent: null, ...f, system: null });
		if (!isCategoryType(fields.type)) throw new Invalid(`A new ${N.ledger} is income or expense; asset and liability ${N.ledgers} come with ${N.accounts}.`);
		const order = Math.max(0, ...this.store.all<LedgerState>(LEDGER).map((l) => l.order)) + 1;
		return this.store.add<LedgerState>(LEDGER, { ...(fields as LedgerState), order }, this.now());
	}

	/** Changes a ledger account; a group's new type is its children's too. A system one can be renamed only; a financial account's through it. */
	changeLedger(id: number, patch: Partial<Pick<LedgerState, "name" | "type" | "parent">>) {
		const current = this.ledger(id);
		if (!current) return undefined;
		if ((current.system !== null || this.accountOfLedger(id)) && (patch.type !== undefined && patch.type !== current.type || patch.parent !== undefined && patch.parent !== current.parent))
			throw new Invalid(`${current.name} can be renamed, not moved or retyped.`);
		if (patch.type !== undefined && patch.type !== current.type && !(isCategoryType(patch.type) && isCategoryType(current.type))) throw new Invalid(`A ${N.ledger} is income or expense.`);
		const f = this.checkLedger(id, patch, current);
		return this.store.transaction(() => {
			const changed = this.store.change<LedgerState>(LEDGER, id, f, this.now());
			if (f.type !== undefined && f.type !== current.type) for (const c of this.childrenOf(id)) this.store.change<LedgerState>(LEDGER, c.id, { type: f.type }, this.now());
			return changed;
		});
	}

	/** The entries that post to a ledger account and the counterparties that default to it. */
	ledgerUses(id: number): { entries: Entry[]; counterparties: Counterparty[] } {
		return { entries: this.store.all<EntryState>(ENTRY).filter((e) => e.postings.some((p) => p.ledger === id)), counterparties: this.counterparties().filter((c) => c.ledger === id) };
	}

	/**
	 * Deletes a category. Its postings move to `moveTo` (another category of its chart) or, with
	 * none, to the chart's uncategorized account by their sign, a revision of each entry; the
	 * counterparties that defaulted to it default to `moveTo`; those under it, a group, come out.
	 */
	deleteLedger(id: number, moveTo: number | null = null): { ledger: Ledger; entries: Entry[]; counterparties: Counterparty[]; ungrouped: Ledger[] } | undefined {
		const ledger = this.ledger(id);
		if (!ledger) return undefined;
		if (!this.isCategory(ledger) || ledger.system !== null) throw new Invalid(`${ledger.name} can't be deleted.`);
		const target = moveTo === null ? undefined : this.ledger(moveTo);
		if (moveTo !== null && (moveTo === id || !target || !this.isCategory(target) || target.chart !== ledger.chart)) throw new Invalid(`Choose another ${N.ledger} of the same ${N.chart}: this one is going.`);
		if (target && target.parent === id) throw new Invalid(`${target.name} is under this one: choose a ${N.ledger} outside it, or none.`);
		const uses = this.ledgerUses(id);
		return this.store.transaction(() => {
			const entries = uses.entries.map((e) => {
				const postings = e.postings.map((p) => (p.ledger === id ? { ...p, ledger: target?.id ?? this.uncategorized(ledger.chart, p.amount).id } : p));
				return this.store.change<EntryState>(ENTRY, e.id, { postings }, this.now())!.after;
			});
			const counterparties = uses.counterparties.map((c) => this.store.change<CounterpartyState>(COUNTERPARTY, c.id, { ledger: target?.id ?? null }, this.now())!.after);
			const ungrouped = this.childrenOf(id).map((c) => this.store.change<LedgerState>(LEDGER, c.id, { parent: null }, this.now())!.after);
			this.store.delete(LEDGER, id);
			return { ledger, entries, counterparties, ungrouped };
		});
	}

	moveLedger(id: number, up: boolean): { from: number; to: number } | undefined {
		const l = this.ledger(id);
		if (!l) throw new Invalid(`That ${N.ledger} is no longer here.`);
		return this.reorder(this.siblings(l), id, up, LEDGER);
	}

	// ── financial accounts ──

	private withLedger(a: Current<AccountState>, ledgers: Map<number, Ledger>): Account {
		const l = ledgers.get(a.ledger);
		return { ...a, name: l?.name ?? "—", chart: l?.chart ?? 0 };
	}

	/** Financial accounts in Accounts' order: by chart, then kind, then name. */
	accounts(): Account[] {
		const ledgers = new Map(this.store.all<LedgerState>(LEDGER).map((l) => [l.id, l]));
		const charts = new Map(this.charts().map((c, i) => [c.id, i]));
		const kinds = new Map(ACCOUNT_KINDS.map((k, i) => [k.value, i]));
		return this.store
			.all<AccountState>(ACCOUNT)
			.map((a) => this.withLedger(a, ledgers))
			.sort((a, b) => (charts.get(a.chart) ?? 0) - (charts.get(b.chart) ?? 0) || kinds.get(a.kind)! - kinds.get(b.kind)! || byName(a, b));
	}

	account(id: number): Account | undefined {
		const a = this.store.get<AccountState>(ACCOUNT, id);
		const l = a && this.ledger(a.ledger);
		return a && { ...a, name: l?.name ?? "—", chart: l?.chart ?? 0 };
	}

	accountNamed(name: string): Account | undefined {
		const n = tidy(name);
		return this.accounts().find((a) => a.name.toLowerCase() === n);
	}

	/** The financial account whose designated ledger account this is. */
	accountOfLedger(ledger: number): Account | undefined {
		const a = this.store.all<AccountState>(ACCOUNT).find((x) => x.ledger === ledger);
		return a && this.account(a.id);
	}

	/** Every financial account by its ledger account's id. */
	accountsByLedger(): Map<number, Account> {
		return new Map(this.accounts().map((a) => [a.ledger, a]));
	}

	private checkAccountName(id: number | null, name: string): string {
		const n = tidyName(name, "An account's name");
		const clash = this.accounts().find((a) => a.id !== id && a.name.toLowerCase() === n.toLowerCase());
		if (clash) throw new Invalid(`There's a ${N.account} named ${clash.name} already.`);
		return n;
	}

	private checkOpened(id: number | null, opened: string): string {
		const date = checkDate(opened, "Opened");
		if (date > this.today()) throw new Invalid(`A ${N.account}'s opening date can't be after today.`);
		const first = id === null ? undefined : this.entriesOf(id).at(-1);
		if (first && first.date < date) throw new Invalid(`It has ${N.entries} from ${this.day(first.date)}: its opening date can't be after that.`);
		return date;
	}

	/** Adds a financial account: its ledger account in the chart, the account, and its opening entry. */
	addAccount(f: { name: string; kind?: AccountKind; chart?: number; opening?: number; opened?: string; notes?: string; arrangement?: string | null; arrangementName?: string }): Account {
		const kind = f.kind ?? "checking";
		if (!isAccountKind(kind)) throw new Invalid(`A ${N.account} is ${listWords(ACCOUNT_KINDS.map((k) => kindLabel(k.value).toLowerCase()), "or")}.`);
		const chart = f.chart ?? this.charts()[0].id;
		if (!this.chart(chart)) throw new Invalid(`That ${N.chart} is no longer here.`);
		const name = this.checkAccountName(null, f.name);
		const opened = this.checkOpened(null, f.opened ?? this.today());
		const opening = checkMinor(f.opening ?? 0, "An opening balance");
		checkNotes(f.notes ?? "");
		checkWorldId(f.arrangement ?? null, "The arrangement");
		return this.store.transaction(() => {
			const order = Math.max(0, ...this.store.all<LedgerState>(LEDGER).map((l) => l.order)) + 1;
			const ledger = this.store.add<LedgerState>(LEDGER, { ...(this.checkLedger(null, { chart, name, type: accountKind(kind).type, parent: null }) as LedgerState), order, system: null }, this.now());
			const a = this.store.add<AccountState>(ACCOUNT, { ledger: ledger.id, kind, opened, arrangement: f.arrangement ?? null, arrangementName: f.arrangementName ?? "", notes: f.notes ?? "", archived: false }, this.now(), opened);
			if (opening) this.writeOpening(a.id, opening);
			this.ensureContributions(chart, kind);
			return this.account(a.id)!;
		});
	}

	/** Gives a chart its Employer contributions (income) when an account an employer may pay into comes to it; one there by that name, of any type, stays as it is. */
	private ensureContributions(chart: number, kind: AccountKind) {
		if (!takesContributions(kind) || this.ledgers(chart).some((l) => l.name.toLowerCase() === EMPLOYER_CONTRIBUTIONS.toLowerCase())) return;
		this.addLedger({ chart, name: EMPLOYER_CONTRIBUTIONS, type: "income" });
	}

	/**
	 * The category a new entry on a financial account starts on for its kind: Health for money out
	 * of Health savings, Employer contributions for money into it or Retirement. Undefined for other
	 * kinds, and when the chart has none by that name.
	 */
	suggestedCategory(account: number, flow: "in" | "out"): Ledger | undefined {
		const a = this.account(account);
		if (!a) return undefined;
		if (flow === "in") return takesContributions(a.kind) ? this.categoryByName(a.chart, "income", EMPLOYER_CONTRIBUTIONS) : undefined;
		return a.kind === "hsa" ? this.categoryByName(a.chart, "expense", HEALTH) : undefined;
	}

	/** Whether what is booked on a ledger account is cleared as it is saved: a Cash or Digital wallet account's. */
	clearsItself(ledger: number): boolean {
		return clearsItself(this.accountOfLedger(ledger)?.kind);
	}

	/** Whether a posting moved from one ledger account to another is cleared: always where it clears itself, not when it only was for that, else as before. */
	private clearedAfterMove(p: Posting, to: number): boolean {
		if (p.ledger === to) return p.cleared;
		return this.clearsItself(to) || (p.cleared && !this.clearsItself(p.ledger));
	}

	/** A financial account's opening entry, if its opening balance isn't zero. */
	openingEntry(id: number): Entry | undefined {
		return this.store.all<EntryState>(ENTRY).find((e) => e.opening === id);
	}

	/** A financial account's opening balance. */
	opening(id: number): number {
		const a = this.account(id);
		return this.openingEntry(id)?.postings.find((p) => p.ledger === a?.ledger)?.amount ?? 0;
	}

	/** Writes the opening balance as its balanced opening entry (against the chart's Opening balances), or none for zero. */
	private writeOpening(id: number, amount: number) {
		const a = this.account(id)!;
		const before = this.openingEntry(id);
		if (!amount) {
			if (before) this.store.delete(ENTRY, before.id);
			return;
		}
		const equity = this.systemLedger(a.chart, "opening");
		const postings: Posting[] = [
			{ key: 1, ledger: a.ledger, amount, memo: "", cleared: true },
			{ key: 2, ledger: equity.id, amount: -amount, memo: "", cleared: false },
		];
		if (before) this.store.change<EntryState>(ENTRY, before.id, { date: a.opened, postings }, this.now(), a.opened);
		else this.store.add<EntryState>(ENTRY, { date: a.opened, counterparty: null, notes: "", postings, opening: id, next: 3 }, this.now(), a.opened);
	}

	/**
	 * Changes a financial account: its name (its ledger account's), kind (an asset or a liability
	 * ledger account), chart (only before it has transactions), opening balance and date, link to
	 * World, notes, archived.
	 */
	changeAccount(id: number, patch: { name?: string; kind?: AccountKind; chart?: number; opening?: number; opened?: string; notes?: string; archived?: boolean; arrangement?: string | null; arrangementName?: string }): { before: Account; after: Account } | undefined {
		const before = this.account(id);
		if (!before) return undefined;
		const f: Partial<AccountState> = {};
		if (patch.kind !== undefined) {
			if (!isAccountKind(patch.kind)) throw new Invalid(`A ${N.account} is ${listWords(ACCOUNT_KINDS.map((k) => kindLabel(k.value).toLowerCase()), "or")}.`);
			f.kind = patch.kind;
		}
		if (patch.opened !== undefined) f.opened = this.checkOpened(id, patch.opened);
		if (patch.notes !== undefined) f.notes = checkNotes(patch.notes);
		if (patch.archived !== undefined) f.archived = patch.archived;
		if (patch.arrangement !== undefined) f.arrangement = checkWorldId(patch.arrangement, "The arrangement");
		if (patch.arrangementName !== undefined) f.arrangementName = patch.arrangementName.slice(0, 200);
		const name = patch.name !== undefined ? this.checkAccountName(id, patch.name) : undefined;
		if (patch.opening !== undefined) checkMinor(patch.opening, "An opening balance");
		const openingBefore = this.opening(id);
		if (patch.chart !== undefined && patch.chart !== before.chart) {
			if (!this.chart(patch.chart)) throw new Invalid(`That ${N.chart} is no longer here.`);
			if (this.entriesOf(id).length) throw new Invalid(`It has ${N.entries} in ${this.chart(before.chart)?.name}: it stays in that ${N.chart}.`);
			const from = this.chartCurrency(before.chart);
			const to = this.chartCurrency(patch.chart);
			if (from.code !== to.code && (patch.opening ?? openingBefore) !== 0) throw new Invalid(`Its opening balance is in ${from.code} and ${this.chart(patch.chart)?.name} keeps ${to.code} books: ${BETWEEN_CURRENCIES}. Set the opening balance to zero first.`);
		}
		return this.store.transaction(() => {
			const ledgerPatch: Partial<LedgerState> = {};
			if (name !== undefined) ledgerPatch.name = name;
			if (f.kind !== undefined) ledgerPatch.type = accountKind(f.kind).type;
			if (patch.chart !== undefined && patch.chart !== before.chart) ledgerPatch.chart = patch.chart;
			if (Object.keys(ledgerPatch).length) {
				if (ledgerPatch.chart !== undefined || ledgerPatch.name !== undefined) this.checkLedger(before.ledger, { chart: ledgerPatch.chart ?? before.chart, name: ledgerPatch.name ?? before.name }, this.ledger(before.ledger));
				this.store.change<LedgerState>(LEDGER, before.ledger, ledgerPatch, this.now());
			}
			this.store.change<AccountState>(ACCOUNT, id, f, this.now(), f.opened ?? null);
			const kind = f.kind ?? before.kind;
			const chart = ledgerPatch.chart ?? before.chart;
			if (kind !== before.kind || chart !== before.chart) this.ensureContributions(chart, kind);
			const opening = patch.opening ?? this.opening(id);
			if (patch.opening !== undefined || f.opened !== undefined || ledgerPatch.chart !== undefined) this.writeOpening(id, opening);
			const after = this.account(id)!;
			const same = JSON.stringify([before, openingBefore]) === JSON.stringify([after, this.opening(id)]);
			return { before, after: same ? before : after };
		});
	}

	/** Deletes a financial account nothing is on but its opening balance: one with transactions is archived instead. */
	deleteAccount(id: number): Account | undefined {
		const a = this.account(id);
		if (!a) return undefined;
		const n = this.entriesOf(id).length;
		if (n) throw new Invalid(`It has ${n === 1 ? `a ${N.entry}` : `${n} ${N.entries}`}: archive it instead, or delete ${n === 1 ? "it" : "them"} first.`);
		return this.store.transaction(() => {
			const opening = this.openingEntry(id);
			if (opening) this.store.delete(ENTRY, opening.id);
			for (const c of this.counterparties()) if (c.ledger === a.ledger) this.store.change<CounterpartyState>(COUNTERPARTY, c.id, { ledger: null }, this.now());
			this.store.delete(ACCOUNT, id);
			this.store.delete(LEDGER, a.ledger);
			return a;
		});
	}

	/** Every financial account's balances, from one pass over the entries; the opening balance counts as cleared. */
	balances(): Map<number, Balance> {
		const byLedger = this.accountsByLedger();
		const out = new Map([...byLedger.values()].map((a) => [a.id, { balance: 0, cleared: 0, count: 0 }]));
		for (const e of this.store.all<EntryState>(ENTRY))
			for (const p of e.postings) {
				const a = byLedger.get(p.ledger);
				if (!a) continue;
				const b = out.get(a.id)!;
				b.balance += p.amount;
				if (p.cleared || e.opening !== null) b.cleared += p.amount;
				if (e.opening === null) b.count++;
			}
		return out;
	}

	balance(id: number): Balance {
		return this.balances().get(id) ?? { balance: 0, cleared: 0, count: 0 };
	}

	/** Each chart's total of its financial accounts that aren't archived: now, and cleared. */
	chartTotals(): Map<number, { balance: number; cleared: number }> {
		const b = this.balances();
		const out = new Map(this.charts().map((c) => [c.id, { balance: 0, cleared: 0 }]));
		for (const a of this.accounts()) {
			if (a.archived) continue;
			const t = out.get(a.chart);
			if (!t) continue;
			t.balance += b.get(a.id)!.balance;
			t.cleared += b.get(a.id)!.cleared;
		}
		return out;
	}

	// ── counterparties ──

	counterparties(): Counterparty[] {
		return this.store.all<CounterpartyState>(COUNTERPARTY).sort(byName);
	}

	counterparty(id: number): Counterparty | undefined {
		return this.store.get<CounterpartyState>(COUNTERPARTY, id);
	}

	counterpartyNamed(name: string): Counterparty | undefined {
		const n = tidy(name);
		return n ? this.counterparties().find((c) => c.name.toLowerCase() === n) : undefined;
	}

	private checkCounterparty(id: number | null, f: Partial<CounterpartyState>): Partial<CounterpartyState> {
		const out = { ...f };
		if (out.name !== undefined) {
			out.name = tidyName(out.name, `A ${N.counterparty}'s name`);
			const clash = this.counterparties().find((c) => c.id !== id && c.name.toLowerCase() === out.name!.toLowerCase());
			if (clash) throw new Invalid(`There's a ${N.counterparty} named ${clash.name} already.`);
		}
		if (out.ledger !== undefined && out.ledger !== null && !this.isCategory(this.ledger(out.ledger))) throw new Invalid(`That ${N.ledger} is no longer here.`);
		if (out.subject !== undefined) checkWorldId(out.subject, "That");
		if (out.subjectName !== undefined) out.subjectName = out.subjectName.slice(0, 200);
		if (out.notes !== undefined) checkNotes(out.notes);
		return out;
	}

	addCounterparty(f: Pick<CounterpartyState, "name"> & Partial<CounterpartyState>): Counterparty {
		return this.store.add<CounterpartyState>(COUNTERPARTY, this.checkCounterparty(null, { ledger: null, subject: null, subjectName: "", notes: "", ...f }) as CounterpartyState, this.now());
	}

	changeCounterparty(id: number, patch: Partial<CounterpartyState>) {
		return this.store.change<CounterpartyState>(COUNTERPARTY, id, this.checkCounterparty(id, patch), this.now());
	}

	/** The obligations a counterparty is a party to. */
	obligationsWith(id: number): Obligation[] {
		return this.obligations().filter((o) => (o.creditor.kind === "counterparty" && o.creditor.id === id) || (o.debtor.kind === "counterparty" && o.debtor.id === id));
	}

	/** Deletes a counterparty; its entries keep everything but it. One that is party to obligations stays. */
	deleteCounterparty(id: number): { counterparty: Counterparty; entries: Entry[] } | undefined {
		const n = this.obligationsWith(id).length;
		if (n) throw new Invalid(`It is a party to ${n === 1 ? `a ${N.obligation}` : `${n} ${N.obligations}`}: delete ${n === 1 ? "it" : "them"} first.`);
		return this.store.transaction(() => {
			const counterparty = this.store.delete<CounterpartyState>(COUNTERPARTY, id);
			if (!counterparty) return undefined;
			const entries = this.store
				.all<EntryState>(ENTRY)
				.filter((e) => e.counterparty === id)
				.map((e) => this.store.change<EntryState>(ENTRY, e.id, { counterparty: null }, this.now())!.after);
			return { counterparty, entries };
		});
	}

	// ── journal entries ──

	/** Every entry on the register (not opening entries), newest first: by date, then the later added first. */
	entries(): Entry[] {
		return this.store
			.all<EntryState>(ENTRY)
			.filter((e) => e.opening === null)
			.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
	}

	entry(id: number): Entry | undefined {
		return this.store.get<EntryState>(ENTRY, id);
	}

	/** The register's entries with a posting on a financial account, newest first. */
	entriesOf(account: number): Entry[] {
		const a = this.account(account);
		return a ? this.entries().filter((e) => e.postings.some((p) => p.ledger === a.ledger)) : [];
	}

	/** An entry's postings on financial accounts, with the account. */
	cashPostings(e: EntryState, byLedger = this.accountsByLedger()): { posting: Posting; account: Account }[] {
		return e.postings.flatMap((p) => (byLedger.has(p.ledger) ? [{ posting: p, account: byLedger.get(p.ledger)! }] : []));
	}

	/**
	 * What an entry is on the register: a financial account's opening; a transfer between two
	 * financial accounts (in one chart, two postings; across two charts, four: each account and its
	 * chart's counter-account); simple (one financial account and one other ledger account); or split.
	 */
	shape(e: EntryState, byLedger = this.accountsByLedger()): Shape {
		if (e.opening !== null) return "opening";
		const cash = this.cashPostings(e, byLedger);
		if (cash.length === 2 && e.postings.length === 2 && cash[0].account.chart === cash[1].account.chart) return "transfer";
		if (cash.length === 2 && e.postings.length === 4 && cash[0].account.chart !== cash[1].account.chart && sign(cash[0].posting.amount) === -sign(cash[1].posting.amount)) {
			const rest = e.postings.filter((p) => !byLedger.has(p.ledger));
			const charts = rest.map((p) => this.ledger(p.ledger)?.chart);
			if (charts.includes(cash[0].account.chart) && charts.includes(cash[1].account.chart)) return "transfer";
		}
		if (cash.length === 1 && e.postings.length === 2) return "simple";
		return "split";
	}

	/** Whether an entry's postings span two charts. */
	crossChart(e: EntryState): boolean {
		return new Set(e.postings.map((p) => this.ledger(p.ledger)?.chart)).size > 1;
	}

	/**
	 * The posting an entry is seen from on the register: the first on one of `accounts` (the
	 * Account filter), else a transfer's money out, else its first posting on a financial account.
	 */
	perspective(e: EntryState, accounts: number[] = [], byLedger = this.accountsByLedger()): Posting {
		const cash = this.cashPostings(e, byLedger);
		const wanted = cash.find((c) => accounts.includes(c.account.id));
		if (wanted) return wanted.posting;
		if (cash.length === 2 && this.shape(e, byLedger) === "transfer") return cash.find((c) => c.posting.amount < 0)?.posting ?? cash[0].posting;
		return cash[0]?.posting ?? e.postings[0];
	}

	/** A cross-chart transfer's counter-postings, by the chart they balance: each chart's own counter-account. */
	counterPostings(e: EntryState, byLedger = this.accountsByLedger()): Map<number, Posting> {
		return new Map(e.postings.filter((p) => !byLedger.has(p.ledger)).map((p) => [this.ledger(p.ledger)?.chart ?? 0, p]));
	}

	/** Checks an entry as it would be; `before` lets postings stay on an account archived since. */
	private checkEntry(e: EntryState, before?: Entry) {
		e.date = checkDate(e.date, "Date");
		if (e.date > this.today()) throw new Invalid(`A ${N.entry} is money that moved: its date can't be after today.`);
		if (e.counterparty !== null && !this.counterparty(e.counterparty)) throw new Invalid(`That ${N.counterparty} is no longer here.`);
		checkNotes(e.notes);
		if (e.postings.length < 2) throw new Invalid(`A ${N.entry} has at least two postings.`);
		const keys = new Set<number>();
		const sums = new Map<number, number>();
		const byLedger = this.accountsByLedger();
		for (const p of e.postings) {
			if (!Number.isSafeInteger(p.key) || p.key < 1 || p.key >= e.next || keys.has(p.key)) throw new Invalid("A posting's key must be new in its entry.");
			keys.add(p.key);
			checkMinor(p.amount);
			if (p.amount === 0) throw new Invalid("Give the amount: it can't be zero.");
			if (typeof p.memo !== "string" || p.memo.length > 1000) throw new Invalid("A memo can be at most 1,000 characters.");
			const ledger = this.ledger(p.ledger);
			if (!ledger) throw new Invalid(`That ${N.ledger} is no longer here.`);
			sums.set(ledger.chart, (sums.get(ledger.chart) ?? 0) + p.amount);
			const account = byLedger.get(p.ledger);
			if (account) {
				const kept = before?.postings.some((q) => q.ledger === p.ledger);
				if (account.archived && !kept) throw new Invalid(`${account.name} is archived: unarchive it first.`);
				if (e.date < account.opened && e.opening === null) throw new Invalid(`${account.name} opened on ${this.day(account.opened)}: a ${N.entry} can't be before that.`);
			}
		}
		const codes = [...new Set([...sums.keys()].map((chart) => this.chartCurrency(chart).code))];
		if (codes.length > 1) throw new Invalid(`${BETWEEN_CURRENCIES}: its ${N.postings} are in ${listWords(codes)}.`);
		for (const [chart, sum] of sums) if (sum !== 0) throw new Invalid(`Its postings in ${this.chart(chart)?.name ?? `a ${N.chart}`} don't balance: they are off by ${this.moneyIn(chart, Math.abs(sum))}.`);
		if (e.opening === null && !e.postings.some((p) => byLedger.has(p.ledger))) throw new Invalid(`A ${N.entry} moves money in or out of one of your ${N.accounts}.`);
	}

	/** Adds an entry from its postings (keys are given in order); one that doesn't say whether it is cleared is when its account clears itself. */
	addEntry(f: { date?: string; counterparty?: number | null; notes?: string; postings: { ledger: number; amount: number; memo?: string; cleared?: boolean }[] }): Entry {
		const e: EntryState = {
			date: f.date || this.today(),
			counterparty: f.counterparty ?? null,
			notes: f.notes ?? "",
			postings: f.postings.map((p, i) => ({ key: i + 1, ledger: p.ledger, amount: p.amount, memo: p.memo ?? "", cleared: p.cleared ?? this.clearsItself(p.ledger) })),
			opening: null,
			next: f.postings.length + 1,
		};
		this.checkEntry(e);
		return this.store.add<EntryState>(ENTRY, e, this.now(), e.date);
	}

	/**
	 * Changes an entry as a whole, in one transaction: checks it balances, keeps each changed
	 * posting's attribution summing to it, refuses to take a settled posting below what it settles,
	 * and drops the attribution and settlements of a removed posting.
	 */
	changeEntry(id: number, patch: Partial<Pick<EntryState, "date" | "counterparty" | "notes" | "postings" | "next">>): { before: Entry; after: Entry } | undefined {
		const before = this.entry(id);
		if (!before) return undefined;
		if (before.opening !== null && (patch.postings !== undefined || patch.counterparty !== undefined)) throw new Invalid(`An opening balance is changed on its ${N.account}.`);
		const next: EntryState = { ...stateOf(before), ...patch };
		this.checkEntry(next, before);
		const byLedger = this.accountsByLedger();
		for (const s of this.settlementsOfEntry(id)) {
			const p = next.postings.find((x) => x.key === s.posting);
			const o = this.obligation(s.obligation);
			const settled = this.settlementsOfEntry(id).filter((x) => x.posting === s.posting).reduce((t, x) => t + x.amount, 0);
			const okay = p && o && byLedger.get(p.ledger)?.chart === o.chart && sign(p.amount) === (this.direction(o) === "receivable" ? 1 : -1) && Math.abs(p.amount) >= settled;
			if (!okay) throw new Invalid(`It settles ${o ? this.obligationTitle(o) : `a ${N.obligation}`}: remove that ${N.settlement} first, or keep its amount at least ${o ? this.moneyIn(o.chart, settled) : settled}.`);
		}
		return this.store.transaction(() => {
			const changed = this.store.change<EntryState>(ENTRY, id, next, this.now(), next.date !== before.date ? next.date : null)!;
			if (changed.before !== changed.after) this.syncAttributions(id, before, changed.after);
			return changed;
		});
	}

	/** Deletes an entry for good with its attributions, settlements and receipt links (never the files). */
	deleteEntry(id: number): Entry | undefined {
		const e = this.entry(id);
		if (!e) return undefined;
		if (e.opening !== null) throw new Invalid(`An opening balance is changed on its ${N.account}.`);
		return this.store.transaction(() => {
			for (const a of this.attributionsOf(id)) this.store.delete(ATTRIBUTION, a.id);
			for (const s of this.settlementsOfEntry(id)) this.store.delete(SETTLEMENT, s.id);
			for (const d of this.documentsOf({ entry: id })) this.store.delete(DOCUMENT, d.id);
			this.store.delete(ENTRY, id);
			return e;
		});
	}

	// ── the register ──

	/**
	 * Adds a transaction on a financial account: `amount` (signed: negative is money out) against
	 * one category, or, with none, the chart's uncategorized account. An attribution, if given,
	 * classifies the category's posting.
	 */
	addTransaction(f: { account: number; amount: number; date?: string; counterparty?: number | null; category?: number | null; cleared?: boolean; notes?: string; attribution?: Omit<Portion, "amount"> }): Entry {
		const a = this.account(f.account);
		if (!a) throw new Invalid(`That ${N.account} is no longer here.`);
		const counter = this.counterLedger(a.chart, f.category ?? null, -f.amount);
		return this.store.transaction(() => {
			const e = this.addEntry({ date: f.date, counterparty: f.counterparty, notes: f.notes, postings: [{ ledger: a.ledger, amount: f.amount, cleared: f.cleared }, { ledger: counter, amount: -f.amount }] });
			if (f.attribution) this.replaceAttribution(e.id, 2, [{ ...f.attribution, amount: -f.amount }]);
			return e;
		});
	}

	/** A financial account's balance at the end of a day. */
	balanceOn(account: Account, date: string): number {
		let balance = 0;
		for (const e of this.store.all<EntryState>(ENTRY)) if (e.date <= date) for (const p of e.postings) if (p.ledger === account.ledger) balance += p.amount;
		return balance;
	}

	/** Whether an entry is a financial account's gain or loss in value: that account against Investment gains & losses, with no counterparty. */
	isValueUpdate(e: EntryState): boolean {
		return e.counterparty === null && e.postings.length === 2 && e.postings.some((p) => this.ledger(p.ledger)?.system === "gains");
	}

	/** What Update value would book for an account worth `value` at the end of `date`: the difference from its balance then. Refuses what it can't book. */
	valueChange(id: number, value: number, date: string): { account: Account; before: number; change: number } {
		const account = this.account(id);
		if (!account) throw new Invalid(`That ${N.account} is no longer here.`);
		if (!hasValue(account.kind)) throw new Invalid(`${account.name} is ${kindLabel(account.kind).toLowerCase()}: only the value of ${listWords(ACCOUNT_KINDS.filter((k) => hasValue(k.value)).map((k) => kindLabel(k.value).toLowerCase()), "or")} ${N.accounts} changes by itself.`);
		checkMinor(value, "A value");
		const day = checkDate(date, "Date");
		// A later gain or loss was worked out from the balance as it was: a change before it would move the value it set.
		const later = this.entriesOf(id).find((e) => e.date > day && this.isValueUpdate(e));
		if (later) throw new Invalid(`Its value was updated on ${this.day(later.date)}: choose that day or a later one, or delete that ${N.entry} first.`);
		const before = this.balanceOn(account, day);
		return { account, before, change: value - before };
	}

	/**
	 * Says what an investment account is worth at the end of a day: books the difference from its
	 * balance then against the chart's Investment gains & losses, cleared (its statement says so)
	 * and about nothing in particular.
	 */
	updateValue(f: { account: number; value: number; date?: string; notes?: string }): Entry {
		const date = f.date || this.today();
		const { account, before, change } = this.valueChange(f.account, f.value, date);
		if (!change) throw new Invalid(`${account.name} is at ${this.moneyIn(account.chart, before)} on ${this.day(date)} already: there's nothing to record.`);
		return this.store.transaction(() => {
			const gains = this.systemLedger(account.chart, "gains");
			const e = this.addEntry({ date, notes: f.notes, postings: [{ ledger: account.ledger, amount: change, cleared: true }, { ledger: gains.id, amount: -change }] });
			this.replaceAttribution(e.id, 2, [{ ...unclassified(-change), unclassified: false }]);
			return e;
		});
	}

	/** The ledger account a category choice books to in a chart: the category, or uncategorized by the posting's sign. */
	private counterLedger(chart: number, category: number | null, amount: number): number {
		if (category === null) return this.uncategorized(chart, amount).id;
		const l = this.ledger(category);
		if (!l || !this.isCategory(l)) throw new Invalid(`That ${N.ledger} is no longer here.`);
		if (l.chart !== chart) throw new Invalid(`${l.name} is in ${this.chart(l.chart)?.name}: choose a ${N.ledger} of ${this.chart(chart)?.name}.`);
		return l.id;
	}

	/**
	 * Moves money between two financial accounts. In one chart: money out of `from` and into `to`.
	 * Across charts, each chart stays balanced with its own counter-account (`fromBooked`,
	 * `toBooked`; each chart's Between charts unless given): from −x, its counter +x; to +x, its counter −x.
	 */
	addTransfer(f: { from: number; to: number; amount: number; date?: string; notes?: string; cleared?: boolean; counterparty?: number | null; fromBooked?: number; toBooked?: number }): Entry {
		if (f.from === f.to) throw new Invalid(`A transfer moves money between two ${N.accounts}: choose another one.`);
		const from = this.account(f.from);
		const to = this.account(f.to);
		if (!from || !to) throw new Invalid(`Choose the ${N.accounts} it moves between.`);
		this.sameCurrency(from, to);
		const amount = Math.abs(f.amount);
		if (!amount) throw new Invalid("Give the amount: it can't be zero.");
		const postings = [
			{ ledger: from.ledger, amount: -amount, cleared: f.cleared },
			{ ledger: to.ledger, amount, cleared: f.cleared },
		];
		if (from.chart !== to.chart)
			postings.push({ ledger: this.bookedLedger(from.chart, f.fromBooked), amount, cleared: false }, { ledger: this.bookedLedger(to.chart, f.toBooked), amount: -amount, cleared: false });
		return this.addEntry({ date: f.date, notes: f.notes, counterparty: f.counterparty, postings });
	}

	/** Refuses a transfer between financial accounts whose charts keep different currencies. */
	private sameCurrency(from: Account, to: Account) {
		const a = this.chartCurrency(from.chart).code;
		const b = this.chartCurrency(to.chart).code;
		if (a !== b) throw new Invalid(`${BETWEEN_CURRENCIES}: ${from.name} is in ${a}, ${to.name} in ${b}.`);
	}

	/** A cross-chart transfer's counter-account in a chart: one of its non-financial ledger accounts, else Between charts. */
	private bookedLedger(chart: number, ledger?: number): number {
		if (ledger === undefined) return this.systemLedger(chart, "between").id;
		const l = this.ledger(ledger);
		if (!l || l.chart !== chart || this.accountOfLedger(l.id)) throw new Invalid(`Choose a ${N.ledger} of ${this.chart(chart)?.name} to book it as.`);
		return l.id;
	}

	private postingOf(e: Entry, key: number): Posting {
		const p = e.postings.find((x) => x.key === key);
		if (!p) throw new Invalid("That posting is no longer here.");
		return p;
	}

	private entryOf(id: number): Entry {
		const e = this.entry(id);
		if (!e || e.opening !== null) throw new Invalid(`That ${N.entry} is no longer here.`);
		return e;
	}

	/**
	 * Sets the amount seen from posting `key` (a financial account's). Simple: its category posting
	 * mirrors it (moving between uncategorized income and expenses with its sign). Transfer: the other
	 * side, and across charts both counter-postings, mirror it. Split: the difference goes to an
	 * uncategorized split, added if there is none.
	 */
	setAmount(id: number, key: number, amount: number) {
		const e = this.entryOf(id);
		const p = this.postingOf(e, key);
		checkMinor(amount);
		if (!amount) throw new Invalid("Give the amount: it can't be zero.");
		const shape = this.shape(e);
		const diff = amount - p.amount;
		const chart = this.ledger(p.ledger)!.chart;
		let next = e.next;
		let postings = e.postings.map((x) => (x.key === key ? { ...x, amount } : x));
		if (shape === "simple") {
			postings = postings.map((x) => (x.key === key ? x : { ...x, amount: -amount, ledger: this.isUncategorized(x.ledger) ? this.uncategorized(chart, -amount).id : x.ledger }));
		} else if (shape === "transfer") {
			const byLedger = this.accountsByLedger();
			const myChart = chart;
			postings = postings.map((x) => {
				if (x.key === key) return x;
				const isCash = byLedger.has(x.ledger);
				const xChart = this.ledger(x.ledger)!.chart;
				// The other account mirrors; each counter-posting balances its chart.
				return { ...x, amount: isCash ? -amount : xChart === myChart ? -amount : amount };
			});
		} else {
			const rest = postings.filter((x) => x.key !== key && this.ledger(x.ledger)?.chart === chart && this.isUncategorized(x.ledger));
			const remainder = rest[0];
			if (remainder && remainder.amount - diff !== 0) postings = postings.map((x) => (x.key === remainder.key ? { ...x, amount: x.amount - diff, ledger: this.uncategorized(chart, x.amount - diff).id } : x));
			else if (remainder) postings = postings.filter((x) => x.key !== remainder.key);
			else postings = [...postings, { key: next++, ledger: this.uncategorized(chart, -diff).id, amount: -diff, memo: "", cleared: false }];
		}
		return this.changeEntry(id, { postings, next });
	}

	/** Sets a simple transaction's category (null: uncategorized by its sign). */
	setCategory(id: number, category: number | null) {
		const e = this.entryOf(id);
		if (this.shape(e) !== "simple") throw new Invalid(`It has several ${N.postings}: change the ${N.ledger} of each.`);
		const other = e.postings.find((p) => !this.accountOfLedger(p.ledger))!;
		const chart = this.ledger(other.ledger)!.chart;
		const ledger = this.counterLedger(chart, category, other.amount);
		return this.changeEntry(id, { postings: e.postings.map((p) => (p.key === other.key ? { ...p, ledger } : p)) });
	}

	/** Moves posting `key` to another financial account of the same chart (a transfer's side may not land on the other side's). */
	setAccount(id: number, key: number, account: number) {
		const e = this.entryOf(id);
		const p = this.postingOf(e, key);
		const a = this.account(account);
		if (!a) throw new Invalid(`That ${N.account} is no longer here.`);
		const chart = this.ledger(p.ledger)!.chart;
		if (a.chart !== chart) throw new Invalid(`${a.name} is in ${this.chart(a.chart)?.name}: a ${N.entry} moves to a ${N.account} of the same ${N.chart}.`);
		if (e.postings.some((x) => x.key !== key && x.ledger === a.ledger)) throw new Invalid(`A transfer moves money between two ${N.accounts}: choose another one.`);
		return this.changeEntry(id, { postings: e.postings.map((x) => (x.key === key ? { ...x, ledger: a.ledger, cleared: this.clearedAfterMove(x, a.ledger) } : x)) });
	}

	setCleared(id: number, key: number, cleared: boolean) {
		const e = this.entryOf(id);
		this.postingOf(e, key);
		return this.changeEntry(id, { postings: e.postings.map((x) => (x.key === key ? { ...x, cleared } : x)) });
	}

	/**
	 * Changes a transfer's accounts (keeping its charts' counter-postings), amount, day, notes or,
	 * across charts, what each chart books it as.
	 */
	changeTransfer(id: number, patch: { from?: number; to?: number; amount?: number; date?: string; notes?: string; fromBooked?: number; toBooked?: number }) {
		const e = this.entryOf(id);
		const byLedger = this.accountsByLedger();
		if (this.shape(e, byLedger) !== "transfer") throw new Invalid("It isn't a transfer.");
		const cash = this.cashPostings(e, byLedger);
		const out = cash.find((c) => c.posting.amount < 0)!;
		const into = cash.find((c) => c.posting.amount > 0)!;
		const from = patch.from === undefined ? out.account : this.account(patch.from);
		const to = patch.to === undefined ? into.account : this.account(patch.to);
		if (!from || !to) throw new Invalid(`Choose the ${N.accounts} it moves between.`);
		if (from.id === to.id) throw new Invalid(`A transfer moves money between two ${N.accounts}: choose another one.`);
		this.sameCurrency(from, to);
		const amount = patch.amount === undefined ? into.posting.amount : Math.abs(checkMinor(patch.amount));
		if (!amount) throw new Invalid("Give the amount: it can't be zero.");
		const counters = this.counterPostings(e, byLedger);
		const wasCross = out.account.chart !== into.account.chart;
		const isCross = from.chart !== to.chart;
		let next = e.next;
		const postings: Posting[] = [
			{ ...out.posting, ledger: from.ledger, amount: -amount, cleared: this.clearedAfterMove(out.posting, from.ledger) },
			{ ...into.posting, ledger: to.ledger, amount, cleared: this.clearedAfterMove(into.posting, to.ledger) },
		];
		if (isCross) {
			// Each chart keeps what it booked it as, while it stays that chart's; else Between charts.
			const keep = (chart: number, given: number | undefined, was: Posting | undefined) => (given !== undefined ? this.bookedLedger(chart, given) : was && this.ledger(was.ledger)?.chart === chart ? was.ledger : this.systemLedger(chart, "between").id);
			const fromWas = wasCross ? counters.get(from.chart) : undefined;
			const toWas = wasCross ? counters.get(to.chart) : undefined;
			postings.push({ key: fromWas?.key ?? next++, ledger: keep(from.chart, patch.fromBooked, fromWas), amount, memo: fromWas?.memo ?? "", cleared: false });
			postings.push({ key: toWas?.key ?? next++, ledger: keep(to.chart, patch.toBooked, toWas), amount: -amount, memo: toWas?.memo ?? "", cleared: false });
		} else if (patch.fromBooked !== undefined || patch.toBooked !== undefined) throw new Invalid(`Both ${N.accounts} are in ${this.chart(from.chart)?.name}: there's nothing to book it as.`);
		return this.changeEntry(id, { postings, next, ...(patch.date !== undefined && { date: patch.date }), ...(patch.notes !== undefined && { notes: patch.notes }) });
	}

	/** Adds a split (a category, or another financial account of the chart) to the entry seen from `from`, which absorbs its amount. */
	addSplit(id: number, from: number, f: { ledger: number; amount: number; memo?: string }) {
		const e = this.entryOf(id);
		const p = this.postingOf(e, from);
		const chart = this.checkSplitLedger(e, p, f.ledger, undefined);
		checkMinor(f.amount);
		if (!f.amount) throw new Invalid("Give the amount: it can't be zero.");
		if (chart === undefined) throw new Invalid(`That ${N.ledger} is no longer here.`);
		const postings = e.postings.map((x) => (x.key === from ? { ...x, amount: x.amount - f.amount } : x));
		if (postings.find((x) => x.key === from)!.amount === 0) throw new Invalid(`That would take ${this.accountOfLedger(p.ledger)?.name ?? `the ${N.account}`} to zero: change the amount, or the other ${N.postings}.`);
		return this.changeEntry(id, { postings: [...postings, { key: e.next, ledger: f.ledger, amount: f.amount, memo: f.memo ?? "", cleared: this.clearsItself(f.ledger) }], next: e.next + 1 });
	}

	/** Checks a split's ledger account: a category or another financial account, of the chart the entry is seen from. */
	private checkSplitLedger(e: Entry, from: Posting, ledger: number, split: number | undefined): number | undefined {
		const l = this.ledger(ledger);
		const chart = this.ledger(from.ledger)?.chart;
		if (!l) throw new Invalid(`That ${N.ledger} is no longer here.`);
		const account = this.accountOfLedger(l.id);
		if (!account && !this.isCategory(l) && !this.isUncategorized(l.id)) throw new Invalid(`A ${N.posting} is an income or expense ${N.ledger} or one of your ${N.accounts}.`);
		if (l.chart !== chart) throw new Invalid(`${l.name} is in ${this.chart(l.chart)?.name}: a ${N.posting} is in ${this.chart(chart ?? 0)?.name}. Move money between ${N.charts} with a transfer.`);
		if (ledger === from.ledger || (account && e.postings.some((x) => x.key !== split && x.ledger === ledger))) throw new Invalid(`${account?.name ?? l.name} is in it already.`);
		return l.chart;
	}

	/** Changes a split of the entry seen from `from`: its category or account, amount (absorbed by `from`) or memo. */
	changeSplit(id: number, from: number, key: number, patch: { ledger?: number; amount?: number; memo?: string }) {
		const e = this.entryOf(id);
		const p = this.postingOf(e, from);
		const s = this.postingOf(e, key);
		if (key === from) throw new Invalid(`That is the ${N.account} it's seen from.`);
		if (patch.ledger !== undefined && patch.ledger !== s.ledger) this.checkSplitLedger(e, p, patch.ledger, key);
		if (patch.amount !== undefined) {
			checkMinor(patch.amount);
			if (!patch.amount) throw new Invalid("Give the amount: it can't be zero.");
		}
		if (patch.memo !== undefined && patch.memo.length > 1000) throw new Invalid("A memo can be at most 1,000 characters.");
		const diff = (patch.amount ?? s.amount) - s.amount;
		const postings = e.postings.map((x) => (x.key === key ? { ...x, ...patch, cleared: this.clearedAfterMove(x, patch.ledger ?? x.ledger) } : x.key === from ? { ...x, amount: x.amount - diff } : x));
		if (postings.find((x) => x.key === from)!.amount === 0) throw new Invalid(`That would take ${this.accountOfLedger(p.ledger)?.name ?? `the ${N.account}`} to zero.`);
		return this.changeEntry(id, { postings });
	}

	/** Removes a split; the posting it's seen from absorbs it. The last split stays. */
	removeSplit(id: number, from: number, key: number) {
		const e = this.entryOf(id);
		this.postingOf(e, from);
		const s = this.postingOf(e, key);
		if (key === from) throw new Invalid(`That is the ${N.account} it's seen from.`);
		if (e.postings.length <= 2) throw new Invalid(`It is the only ${N.posting}: change it instead.`);
		const postings = e.postings.filter((x) => x.key !== key).map((x) => (x.key === from ? { ...x, amount: x.amount + s.amount } : x));
		if (postings.find((x) => x.key === from)!.amount === 0) throw new Invalid(`That would take the ${N.account} to zero: delete the ${N.entry} instead.`);
		return this.changeEntry(id, { postings });
	}

	/** The balance after each of an account's entries: its opening balance, then each in order of day and when it was added. */
	runningBalances(account: number): Map<number, number> {
		const a = this.account(account);
		let balance = a ? this.opening(account) : 0;
		return new Map(
			this.entriesOf(account)
				.reverse()
				.map((e) => [e.id, (balance += e.postings.filter((p) => p.ledger === a!.ledger).reduce((s, p) => s + p.amount, 0))]),
		);
	}

	// ── attribution ──

	/** Every attribution set of an entry. */
	attributionsOf(entry: number): Attribution[] {
		return this.store.all<AttributionState>(ATTRIBUTION).filter((a) => a.entry === entry);
	}

	/** A posting's attribution set as kept, if anyone has classified it. */
	attributionRecord(entry: number, posting: number): Attribution | undefined {
		return this.store.all<AttributionState>(ATTRIBUTION).find((a) => a.entry === entry && a.posting === posting);
	}

	/** A posting's portions: those kept, or one unclassified portion of the whole posting. */
	portions(entry: number, posting: number): Portion[] {
		const kept = this.attributionRecord(entry, posting);
		if (kept) return kept.portions;
		const p = this.entry(entry)?.postings.find((x) => x.key === posting);
		return p ? [unclassified(p.amount)] : [];
	}

	/** Every attribution set by "entry:posting", in one read. */
	allPortions(): Map<string, Portion[]> {
		return new Map(this.store.all<AttributionState>(ATTRIBUTION).map((a) => [`${a.entry}:${a.posting}`, a.portions]));
	}

	private checkPortions(p: Posting, portions: Portion[]): Portion[] {
		if (!portions.length) throw new Invalid(`An ${N.Attribution.toLowerCase()} has at least one ${N.portion}.`);
		if (portions.length > 50) throw new Invalid(`An ${N.Attribution.toLowerCase()} has at most 50 ${N.portions}.`);
		let sum = 0;
		const out = portions.map((x) => {
			checkMinor(x.amount);
			if (x.amount === 0) throw new Invalid(`A ${N.portion} can't be zero.`);
			if (sign(x.amount) !== sign(p.amount)) throw new Invalid(`Each ${N.portion} has the posting's sign.`);
			sum += x.amount;
			const subject = checkWorldId(x.subject ?? null, `The ${N.Subject.toLowerCase()}`);
			const context = checkWorldId(x.context ?? null, `The ${N.Context.toLowerCase()}`);
			const classified = !x.unclassified || subject !== null || context !== null;
			return { amount: x.amount, subject, subjectName: subject === null ? "" : String(x.subjectName ?? "").slice(0, 200), context, contextName: context === null ? "" : String(x.contextName ?? "").slice(0, 200), unclassified: !classified };
		});
		const chart = this.ledger(p.ledger)?.chart ?? 0;
		if (sum !== p.amount) throw new Invalid(`The ${N.portions} add up to ${this.moneyIn(chart, sum)}, not the posting's ${this.moneyIn(chart, p.amount)}.`);
		return out;
	}

	/**
	 * Replaces a posting's attribution set whole, as one revision. `expected`, when given, is the
	 * set's revision count the caller read: a set changed since is refused.
	 */
	replaceAttribution(entry: number, posting: number, portions: Portion[], expected?: number) {
		const e = this.entry(entry);
		const p = e?.postings.find((x) => x.key === posting);
		if (!e || !p) throw new Invalid("That posting is no longer here.");
		const checked = this.checkPortions(p, portions);
		const kept = this.attributionRecord(entry, posting);
		if (expected !== undefined && (kept ? this.store.revisions(kept.id).length : 0) !== expected) throw new Invalid(`Its ${N.Attribution.toLowerCase()} changed meanwhile: look again.`);
		if (kept) return this.store.change<AttributionState>(ATTRIBUTION, kept.id, { portions: checked }, this.now());
		const before = [unclassified(p.amount)];
		if (stable(checked) === stable(before)) return undefined;
		const added = this.store.add<AttributionState>(ATTRIBUTION, { entry, posting, portions: checked }, this.now());
		return { before: { ...added, portions: before }, after: added };
	}

	/** Changes one portion's subject, context or classified state. */
	setPortion(entry: number, posting: number, index: number, patch: Partial<Omit<Portion, "amount">> & { amount?: number }) {
		const portions = this.portions(entry, posting);
		if (!portions[index]) throw new Invalid(`That ${N.portion} is no longer here.`);
		const next = portions.map((x, i) => {
			if (i !== index) return x;
			const y = { ...x, ...patch };
			// Naming a subject or a context classifies it; clearing both, unless it says otherwise, unclassifies it.
			if (y.subject !== null || y.context !== null) y.unclassified = false;
			else if (patch.unclassified === undefined && (patch.subject !== undefined || patch.context !== undefined)) y.unclassified = true;
			return y;
		});
		// A portion's new amount takes from, or gives to, the first other portion.
		if (patch.amount !== undefined && portions.length > 1) {
			const other = index === 0 ? 1 : 0;
			next[other] = { ...next[other], amount: next[other].amount - (patch.amount - portions[index].amount) };
		}
		return this.replaceAttribution(entry, posting, next);
	}

	/** Splits part of a portion off into a new one, with its own subject and context. */
	splitPortion(entry: number, posting: number, index: number, part: Partial<Omit<Portion, "amount">> & { amount: number }) {
		const portions = this.portions(entry, posting);
		const from = portions[index];
		if (!from) throw new Invalid(`That ${N.portion} is no longer here.`);
		const amount = sign(from.amount) * Math.abs(part.amount);
		if (Math.abs(amount) >= Math.abs(from.amount)) throw new Invalid(`Split off less than the ${N.portion}'s whole amount.`);
		const added: Portion = { ...unclassified(amount), ...part, amount, unclassified: part.subject == null && part.context == null && part.unclassified !== false };
		const next = [...portions.slice(0, index), { ...from, amount: from.amount - amount }, ...portions.slice(index + 1), added];
		return this.replaceAttribution(entry, posting, next);
	}

	/** Removes a portion; its amount goes back to the first remaining one. */
	removePortion(entry: number, posting: number, index: number) {
		const portions = this.portions(entry, posting);
		if (!portions[index]) throw new Invalid(`That ${N.portion} is no longer here.`);
		if (portions.length === 1) throw new Invalid(`It is the only ${N.portion}: change it instead.`);
		const rest = portions.filter((_, i) => i !== index);
		rest[0] = { ...rest[0], amount: rest[0].amount + portions[index].amount };
		return this.replaceAttribution(entry, posting, rest);
	}

	/**
	 * Keeps attribution sets summing to their postings after an entry changed: a removed posting's
	 * set goes; a changed amount is taken up by the set (one portion takes it all; with several, an
	 * increase goes to the unclassified portion or a new one, a decrease comes off the unclassified
	 * portion, then the last ones); a flipped sign flips every portion first.
	 */
	private syncAttributions(id: number, before: EntryState, after: EntryState) {
		for (const a of this.attributionsOf(id)) {
			const old = before.postings.find((p) => p.key === a.posting);
			const now = after.postings.find((p) => p.key === a.posting);
			if (!now) {
				this.store.delete(ATTRIBUTION, a.id);
				continue;
			}
			if (!old || old.amount === now.amount) continue;
			this.store.change<AttributionState>(ATTRIBUTION, a.id, { portions: rescale(a.portions, now.amount) }, this.now());
		}
	}

	/** Whether any income or expense posting of an entry has an unclassified portion. */
	unclassifiedIn(e: EntryState & { id: number }, all = this.allPortions()): boolean {
		return e.postings.some((p) => {
			const l = this.ledger(p.ledger);
			if (!l || !isCategoryType(l.type)) return false;
			return (all.get(`${e.id}:${p.key}`) ?? [unclassified(p.amount)]).some((x) => x.unclassified);
		});
	}

	// ── documents ──

	/** An entry's receipts or an obligation's documents, by title. */
	documentsOf(owner: { entry: number } | { obligation: number }): Doc[] {
		return this.store
			.all<DocumentState>(DOCUMENT)
			.filter((d) => ("entry" in owner ? d.entry === owner.entry : d.obligation === owner.obligation))
			.sort((x, y) => x.title.localeCompare(y.title, undefined, { sensitivity: "base" }) || x.id - y.id);
	}

	/** How many receipts each entry has. */
	receiptCounts(): Map<number, number> {
		const out = new Map<number, number>();
		for (const d of this.store.all<DocumentState>(DOCUMENT)) if (d.entry !== null) out.set(d.entry, (out.get(d.entry) ?? 0) + 1);
		return out;
	}

	document(id: number): Doc | undefined {
		return this.store.get<DocumentState>(DOCUMENT, id);
	}

	filePath(d: Pick<DocumentState, "path">): string {
		return d.path.startsWith(IN_DATA) ? join(this.dataRoot(), d.path.slice(IN_DATA.length)) : d.path;
	}

	shownPath(d: Pick<DocumentState, "path">): string {
		return d.path.startsWith(IN_DATA) ? `Money data/${d.path.slice(IN_DATA.length)}` : shortPath(d.path);
	}

	/** Links a file to an entry or an obligation; its title is the file's name unless given. The file needn't exist. */
	addDocument(f: { entry?: number; obligation?: number; path: string; title?: string; notes?: string }, options: { inData?: boolean } = {}): Doc {
		if (f.entry !== undefined && !this.entry(f.entry)) throw new Invalid(`That ${N.entry} is no longer here.`);
		if (f.obligation !== undefined && !this.obligation(f.obligation)) throw new Invalid(`That ${N.obligation} is no longer here.`);
		if ((f.entry === undefined) === (f.obligation === undefined)) throw new Invalid(`A ${N.document} is linked to a ${N.entry} or a ${N.obligation}.`);
		const path = options.inData ? IN_DATA + f.path : checkPath(f.path);
		const title = tidyName(f.title?.trim() || fileName(path), "A title");
		return this.store.add<DocumentState>(DOCUMENT, { entry: f.entry ?? null, obligation: f.obligation ?? null, title, path, notes: checkNotes(f.notes ?? "") }, this.now());
	}

	changeDocument(id: number, patch: Partial<Pick<DocumentState, "title" | "path" | "notes">>) {
		const f: Partial<DocumentState> = { ...patch };
		if (f.path !== undefined) f.path = checkPath(f.path);
		if (f.title !== undefined) f.title = tidyName(f.title, "A title");
		if (f.notes !== undefined) checkNotes(f.notes);
		return this.store.change<DocumentState>(DOCUMENT, id, f, this.now());
	}

	deleteDocument(id: number) {
		return this.store.delete<DocumentState>(DOCUMENT, id);
	}

	// ── obligations ──

	/** Obligations, soonest due first. */
	obligations(): Obligation[] {
		return this.store.all<ObligationState>(OBLIGATION).sort((a, b) => a.due.localeCompare(b.due) || a.id - b.id);
	}

	obligation(id: number): Obligation | undefined {
		return this.store.get<ObligationState>(OBLIGATION, id);
	}

	/** Receivable when the chart's reporting entity is the creditor, payable when it is the debtor. */
	direction(o: Pick<ObligationState, "creditor">): Direction {
		return o.creditor.kind === "entity" ? "receivable" : "payable";
	}

	/** The counterparty an obligation is with. */
	counterpartyOf(o: Pick<ObligationState, "creditor" | "debtor">): number {
		const p = o.creditor.kind === "counterparty" ? o.creditor : (o.debtor as { kind: "counterparty"; id: number });
		return p.id;
	}

	/** How an obligation reads: its counterparty and reference. */
	obligationTitle(o: Obligation): string {
		const who = this.counterparty(this.counterpartyOf(o))?.name ?? "—";
		return o.reference ? `${who} · ${o.reference}` : who;
	}

	private checkObligation(f: ObligationState) {
		if (!this.chart(f.chart)) throw new Invalid(`That ${N.chart} is no longer here.`);
		const parties = [f.creditor, f.debtor];
		const entities = parties.filter((p) => p?.kind === "entity").length;
		if (entities !== 1 || parties.some((p) => p?.kind !== "entity" && p?.kind !== "counterparty")) throw new Invalid(`A ${N.obligation} is between the ${N.entity} of its ${N.chart} and a ${N.counterparty}.`);
		const c = parties.find((p) => p.kind === "counterparty") as { kind: "counterparty"; id: number };
		if (!this.counterparty(c.id)) throw new Invalid(`Choose the ${N.counterparty}.`);
		f.due = checkDate(f.due, "Due");
		checkMinor(f.amount);
		if (f.amount <= 0) throw new Invalid("Give the amount owed: more than zero.");
		f.reference = f.reference.replace(/\s+/g, " ").trim();
		if (f.reference.length > 200) throw new Invalid("A reference can be at most 200 characters.");
		checkWorldId(f.context, `The ${N.Context.toLowerCase()}`);
		checkNotes(f.notes);
		if (f.occurrence !== null && (typeof f.occurrence !== "string" || !f.occurrence || f.occurrence.length > 200)) throw new Invalid("An occurrence key is text of at most 200 characters.");
		if (f.estimate !== undefined && typeof f.estimate !== "boolean") throw new Invalid("An estimate is true or false.");
		if (f.late !== undefined) {
			f.late = checkDate(f.late, "Late");
			if (f.late <= f.due) throw new Invalid("It is late only after it's due.");
		}
		if (f.autopay !== undefined && typeof f.autopay !== "boolean") throw new Invalid("Paid automatically is true or false.");
		if (f.lateFee !== undefined && (typeof f.lateFee !== "string" || f.lateFee.length > 200)) throw new Invalid("A late fee is text of at most 200 characters.");
	}

	addObligation(f: Pick<ObligationState, "chart" | "creditor" | "debtor" | "due" | "amount"> & Partial<ObligationState>): Obligation {
		const o: ObligationState = { reference: "", context: null, contextName: "", notes: "", void: false, occurrence: null, ...f };
		this.checkObligation(o);
		return this.store.add<ObligationState>(OBLIGATION, o, this.now(), o.due);
	}

	/** Changes an obligation; its amount can't go below what's settled (with its adjustments). */
	changeObligation(id: number, patch: Partial<Omit<ObligationState, "occurrence">>) {
		const before = this.obligation(id);
		if (!before) return undefined;
		const next: ObligationState = { ...stateOf(before), ...patch };
		// The person's amount replaces a variable schedule's estimate.
		if (before.estimate && patch.amount !== undefined && patch.amount !== before.amount) next.estimate = false;
		// A new due day keeps its grace days: the day it is late moves with it.
		if (before.late !== undefined && patch.late === undefined && patch.due !== undefined) {
			const due = checkDate(patch.due, "Due");
			next.late = addDays(due, daysBetween(before.due, before.late));
		}
		this.checkObligation(next);
		const settled = this.settledOf(id);
		if (settled && (next.chart !== before.chart || this.direction(next) !== this.direction(before))) throw new Invalid(`It has ${N.settlements}: its ${N.chart} and direction stay.`);
		if (next.chart !== before.chart && this.chartCurrency(next.chart).code !== this.chartCurrency(before.chart).code)
			throw new Invalid(`Its amount is in ${this.chartCurrency(before.chart).code} and ${this.chart(next.chart)?.name} keeps ${this.chartCurrency(next.chart).code} books: ${BETWEEN_CURRENCIES}.`);
		if (next.amount + this.adjustedOf(id) < settled) throw new Invalid(`${this.moneyIn(before.chart, settled)} of it is settled: its amount can't be less.`);
		return this.store.change<ObligationState>(OBLIGATION, id, next, this.now());
	}

	/** Deletes an obligation for good with its settlements, adjustments and document links (the entries stay). */
	deleteObligation(id: number): Obligation | undefined {
		const o = this.obligation(id);
		if (!o) return undefined;
		return this.store.transaction(() => {
			for (const s of this.settlementsOf(id)) this.store.delete(SETTLEMENT, s.id);
			for (const a of this.adjustmentsOf(id)) this.store.delete(ADJUSTMENT, a.id);
			for (const d of this.documentsOf({ obligation: id })) this.store.delete(DOCUMENT, d.id);
			this.store.delete(OBLIGATION, id);
			return o;
		});
	}

	settlementsOf(obligation: number): Settlement[] {
		return this.store.all<SettlementState>(SETTLEMENT).filter((s) => s.obligation === obligation);
	}

	settlementsOfEntry(entry: number): Settlement[] {
		return this.store.all<SettlementState>(SETTLEMENT).filter((s) => s.entry === entry);
	}

	settlement(id: number): Settlement | undefined {
		return this.store.get<SettlementState>(SETTLEMENT, id);
	}

	adjustmentsOf(obligation: number): Adjustment[] {
		return this.store
			.all<AdjustmentState>(ADJUSTMENT)
			.filter((a) => a.obligation === obligation)
			.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
	}

	adjustment(id: number): Adjustment | undefined {
		return this.store.get<AdjustmentState>(ADJUSTMENT, id);
	}

	private settledOf(id: number) {
		return this.settlementsOf(id).reduce((s, x) => s + x.amount, 0);
	}
	private adjustedOf(id: number) {
		return this.adjustmentsOf(id).reduce((s, x) => s + x.amount, 0);
	}

	/** Outstanding: the original amount, plus adjustments, less settlements. Never kept. */
	outstanding(o: Obligation): number {
		return o.amount + this.adjustedOf(o.id) - this.settledOf(o.id);
	}

	/**
	 * An obligation's status, derived: void; paid when nothing is outstanding; overdue from the day
	 * it is late (the day after it's due, or after its schedule's grace days: `lateFrom`); partly paid; open.
	 */
	status(o: Obligation): ObligationStatus {
		if (o.void) return "void";
		const outstanding = this.outstanding(o);
		if (outstanding <= 0) return "paid";
		if (lateFrom(o) <= this.today()) return "overdue";
		return this.settledOf(o.id) > 0 ? "partly" : "open";
	}

	/** What of a cash posting is not yet applied to obligations. */
	capacity(entry: number, posting: number): number {
		const p = this.entry(entry)?.postings.find((x) => x.key === posting);
		if (!p) return 0;
		return Math.abs(p.amount) - this.settlementsOfEntry(entry).filter((s) => s.posting === posting).reduce((t, s) => t + s.amount, 0);
	}

	/**
	 * The cash postings that could settle an obligation, newest first: on a financial account of its
	 * chart, money in for a receivable and out for a payable, with something left to apply.
	 */
	settleCandidates(o: Obligation): { entry: Entry; posting: Posting; account: Account; capacity: number }[] {
		const byLedger = this.accountsByLedger();
		const want = this.direction(o) === "receivable" ? 1 : -1;
		return this.entries().flatMap((e) =>
			this.cashPostings(e, byLedger)
				.filter((c) => c.account.chart === o.chart && sign(c.posting.amount) === want)
				.map((c) => ({ entry: e, posting: c.posting, account: c.account, capacity: this.capacity(e.id, c.posting.key) }))
				.filter((c) => c.capacity > 0),
		);
	}

	/** Applies part of a cash posting to an obligation. */
	settle(f: { obligation: number; entry: number; posting: number; amount: number }): Settlement {
		const o = this.obligation(f.obligation);
		if (!o) throw new Invalid(`That ${N.obligation} is no longer here.`);
		if (o.void) throw new Invalid(`It is void: restore it first.`);
		const e = this.entry(f.entry);
		const p = e?.postings.find((x) => x.key === f.posting);
		if (!e || !p || e.opening !== null) throw new Invalid(`That ${N.entry} is no longer here.`);
		const account = this.accountOfLedger(p.ledger);
		if (!account) throw new Invalid(`A ${N.obligation} is settled by money in or out of one of your ${N.accounts}.`);
		if (account.chart !== o.chart) throw new Invalid(`${account.name} is in ${this.chart(account.chart)?.name}, the ${N.obligation} in ${this.chart(o.chart)?.name}.`);
		const receivable = this.direction(o) === "receivable";
		if (sign(p.amount) !== (receivable ? 1 : -1)) throw new Invalid(receivable ? `It is owed to you: settle it with money in.` : `You owe it: settle it with money out.`);
		checkMinor(f.amount);
		if (f.amount <= 0) throw new Invalid("Give the amount it settles: more than zero.");
		const capacity = this.capacity(e.id, p.key);
		if (f.amount > capacity) throw new Invalid(`Only ${this.moneyIn(o.chart, capacity)} of that ${N.entry} is left to apply.`);
		const outstanding = this.outstanding(o);
		if (f.amount > outstanding) throw new Invalid(`Only ${this.moneyIn(o.chart, outstanding)} is outstanding: record more as an ${N.adjustment}, or apply less.`);
		return this.store.add<SettlementState>(SETTLEMENT, { obligation: o.id, entry: e.id, posting: p.key, amount: f.amount }, this.now(), e.date);
	}

	unsettle(id: number) {
		return this.store.delete<SettlementState>(SETTLEMENT, id);
	}

	/** Adds a signed adjustment (positive raises the claim); outstanding can't go below zero. */
	adjust(f: { obligation: number; amount: number; date?: string; reason?: string }): Adjustment {
		const o = this.obligation(f.obligation);
		if (!o) throw new Invalid(`That ${N.obligation} is no longer here.`);
		checkMinor(f.amount);
		if (!f.amount) throw new Invalid("Give the amount: it can't be zero.");
		const date = checkDate(f.date || this.today(), "Date");
		const reason = checkNotes(f.reason ?? "");
		if (this.outstanding(o) + f.amount < 0) throw new Invalid(`That takes it below zero: only ${this.moneyIn(o.chart, this.outstanding(o))} is outstanding.`);
		return this.store.add<AdjustmentState>(ADJUSTMENT, { obligation: o.id, amount: f.amount, date, reason }, this.now(), date);
	}

	removeAdjustment(id: number) {
		const a = this.adjustment(id);
		const o = a && this.obligation(a.obligation);
		if (a && o && this.outstanding(o) - a.amount < 0) throw new Invalid(`Without it, more would be settled than owed: remove a ${N.settlement} first.`);
		return this.store.delete<AdjustmentState>(ADJUSTMENT, id);
	}

	// ── schedules: expected flows and the obligations they become ──

	/** The first day of a chart's books: its earliest financial account's opening day; undefined without accounts. */
	booksStart(chart: number): string | undefined {
		return this.accounts()
			.filter((a) => a.chart === chart)
			.map((a) => a.opened)
			.sort()[0];
	}

	/** Every expected flow kept, soonest first. */
	expectedFlows(): Expected[] {
		return this.store.all<ExpectedState>(EXPECTED).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
	}

	/** The expected flows still to come: neither void nor incurred, soonest first. */
	upcoming(): Expected[] {
		return this.expectedFlows().filter((e) => !e.void && e.obligation === null);
	}

	/** The expected flow an obligation was incurred from, if a schedule made it. */
	expectedOf(obligation: number): Expected | undefined {
		return this.store.all<ExpectedState>(EXPECTED).find((e) => e.obligation === obligation);
	}

	/**
	 * The counterparty for a World thing: the one linked to it; else one of the same name not linked
	 * to anything yet, which takes the link; else a new one, linked, its name made unique.
	 */
	counterpartyFor(thing: { id: string; name: string }): Counterparty {
		checkWorldId(thing.id, "That");
		const linked = this.counterparties().find((c) => c.subject === thing.id);
		if (linked) return linked;
		const name = thing.name.replace(/\s+/g, " ").trim().slice(0, 190) || `World ${thing.id}`;
		const named = this.counterpartyNamed(name);
		if (named && named.subject === null) return this.changeCounterparty(named.id, { subject: thing.id, subjectName: thing.name })!.after;
		let unique = name;
		for (let n = 2; this.counterpartyNamed(unique); n++) unique = `${name} (${n})`;
		return this.addCounterparty({ name: unique, subject: thing.id, subjectName: thing.name });
	}

	/**
	 * Keeps the expected flows and obligations in step with World's schedules (`occurrences`, every
	 * occurrence World's answer gives from each chart's books start to the horizon). Idempotent: run
	 * it again on the same answer and nothing changes.
	 *
	 * - An occurrence not kept yet is added; one kept and not incurred takes World's date, amount,
	 *   parties and what its schedule says about paying it (`ScheduleTerms`) now (a new revision only
	 *   when something changed).
	 * - Once its date has come (today or earlier), it is incurred: a monetary obligation is added with
	 *   its key, between the chart's entity and the counterparty linked to the first thing in the
	 *   other role (`counterpartyFor`), the arrangement as its context. A variable amount uses its
	 *   estimate, marked so; without an estimate, or with nobody in the other role, it waits.
	 * - An incurred occurrence is never changed again, whatever World says later, and its
	 *   obligation is never made twice, even after the person deletes it.
	 * - An occurrence kept, not incurred and no longer in World's answer is voided.
	 */
	syncSchedules(occurrences: Occurrence[], today = this.today()): { added: number; changed: number; voided: number; incurred: Obligation[] } {
		return this.store.transaction(() => {
			const kept = new Map(this.store.all<ExpectedState>(EXPECTED).map((e) => [`${e.chart}\n${e.occurrence}`, e]));
			const seen = new Set<string>();
			const out = { added: 0, changed: 0, voided: 0, incurred: [] as Obligation[] };
			for (const o of occurrences) {
				const k = `${o.chart}\n${o.key}`;
				if (seen.has(k) || !this.chart(o.chart)) continue;
				seen.add(k);
				const before = kept.get(k);
				if (before && before.obligation !== null) continue;
				const state: ExpectedState = {
					chart: o.chart,
					occurrence: o.key,
					term: o.term,
					termName: o.termName.slice(0, 200),
					arrangement: o.arrangement,
					arrangementName: o.arrangementName.slice(0, 200),
					reference: o.reference.slice(0, 200),
					date: o.date,
					amount: o.amount,
					estimate: o.estimate,
					direction: o.direction,
					parties: o.parties.slice(0, 50).map((p) => ({ id: p.id, name: p.name.slice(0, 200) })),
					subject: o.subject?.id ?? null,
					subjectName: o.subject?.name.slice(0, 200) ?? "",
					obligation: null,
					void: false,
					// What World no longer says goes: an undefined key leaves the state.
					late: o.late !== null && o.late > o.date ? o.late : undefined,
					autopay: o.autopay || undefined,
					lateFee: o.lateFee.slice(0, 200) || undefined,
				};
				if (o.date <= today && o.amount !== null && o.amount <= MAX_AMOUNT && state.parties.length) {
					const party: Party = { kind: "counterparty", id: this.counterpartyFor(state.parties[0]).id };
					const names = state.parties.map((p) => p.name);
					const ob = this.addObligation({
						chart: o.chart,
						creditor: o.direction === "receivable" ? { kind: "entity" } : party,
						debtor: o.direction === "receivable" ? party : { kind: "entity" },
						reference: state.reference,
						due: o.date,
						amount: o.amount,
						context: o.arrangement,
						contextName: state.arrangementName,
						notes: [L.fromSchedule(state.arrangementName, state.termName), names.length > 1 ? L.together(names, o.direction) : ""].filter(Boolean).join(" "),
						occurrence: o.key,
						...(o.estimate && { estimate: true }),
						...(state.late !== undefined && { late: state.late }),
						...(state.autopay && { autopay: true }),
						...(state.lateFee && { lateFee: state.lateFee }),
					});
					state.obligation = ob.id;
					out.incurred.push(ob);
				}
				if (before) {
					const r = this.store.change<ExpectedState>(EXPECTED, before.id, state, this.now(), o.date);
					if (r && r.before !== r.after) out.changed++;
				} else {
					this.store.add<ExpectedState>(EXPECTED, state, this.now(), o.date);
					out.added++;
				}
			}
			for (const [k, e] of kept) {
				if (seen.has(k) || e.obligation !== null || e.void) continue;
				this.store.change<ExpectedState>(EXPECTED, e.id, { void: true }, this.now());
				out.voided++;
			}
			return out;
		});
	}

	/**
	 * The open obligation a transaction most likely settles, for the person to confirm: one of its
	 * cash postings with something left to apply, in the obligation's chart and direction, its day
	 * within `MATCH_DAYS` of the due day and its amount within `MATCH_TOLERANCE` of what's
	 * outstanding (`MATCH_ESTIMATE` for an estimate), with the same counterparty (or one linked to a
	 * World thing in the schedule's other role), or, without a counterparty, on the account that
	 * settled the same counterparty's obligations before. The nearest day, then amount, wins. None
	 * for an entry that settles something already.
	 */
	suggestSettlement(e: Entry, open = this.obligations().filter((o) => !o.void && this.outstanding(o) > 0)): { obligation: Obligation; posting: Posting } | undefined {
		if (e.opening !== null || this.isValueUpdate(e) || this.settlementsOfEntry(e.id).length) return undefined;
		const byLedger = this.accountsByLedger();
		const cash = this.cashPostings(e, byLedger);
		if (!cash.length || !open.length) return undefined;
		const from = e.counterparty !== null ? this.counterparty(e.counterparty) : undefined;
		const days = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
		let best: { obligation: Obligation; posting: Posting; score: [number, number] } | undefined;
		for (const o of open) {
			const want = this.direction(o) === "receivable" ? 1 : -1;
			if (days(e.date, o.due) > MATCH_DAYS) continue;
			const counterparty = this.counterpartyOf(o);
			const expected = o.occurrence !== null ? this.expectedOf(o.id) : undefined;
			const things = new Set([this.counterparty(counterparty)?.subject, ...(expected?.parties.map((p) => p.id) ?? [])].filter((x): x is string => !!x));
			const outstanding = this.outstanding(o);
			for (const c of cash) {
				if (c.account.chart !== o.chart || sign(c.posting.amount) !== want) continue;
				const capacity = this.capacity(e.id, c.posting.key);
				const diff = Math.abs(capacity - outstanding);
				if (capacity <= 0 || diff > outstanding * (o.estimate ? MATCH_ESTIMATE : MATCH_TOLERANCE)) continue;
				const party = from ? from.id === counterparty || (from.subject !== null && things.has(from.subject)) : this.settledThrough(counterparty, c.account.ledger);
				if (!party) continue;
				const score: [number, number] = [days(e.date, o.due), diff];
				if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1])) best = { obligation: o, posting: c.posting, score };
			}
		}
		return best && { obligation: best.obligation, posting: best.posting };
	}

	/** Whether a counterparty's obligations were settled through a ledger account before. */
	private settledThrough(counterparty: number, ledger: number): boolean {
		const theirs = new Set(this.obligationsWith(counterparty).map((o) => o.id));
		return this.store.all<SettlementState>(SETTLEMENT).some((s) => theirs.has(s.obligation) && this.entry(s.entry)?.postings.find((p) => p.key === s.posting)?.ledger === ledger);
	}

	/** A financial account's balance before an entry: every posting on it of the entries before it (by day, then when added), its opening too. */
	balanceBefore(account: Account, e: Entry): number {
		let balance = 0;
		for (const x of this.store.all<EntryState>(ENTRY)) {
			if (x.id === e.id || x.date > e.date || (x.date === e.date && x.id > e.id && x.opening === null)) continue;
			for (const p of x.postings) if (p.ledger === account.ledger) balance += p.amount;
		}
		return balance;
	}

	/** A chart's expense ledger account by its own name, such as Fees & interest; undefined when the chart has none. */
	private expenseNamed(chart: number, name: string): Ledger | undefined {
		return this.categoryByName(chart, "expense", name);
	}

	private categoryByName(chart: number, type: "income" | "expense", name: string): Ledger | undefined {
		return this.categories(chart).find((l) => l.type === type && l.name.toLowerCase() === name.toLowerCase());
	}

	/**
	 * What "Settle and split" would do to entry `e`, whose cash posting `key` pays obligation `o` of a
	 * World schedule that repays a loan (`terms`: the arrangement, the yearly rate on the due day and
	 * the schedule's escrow, from loans.ts `repaymentOn`). It reads the books and changes nothing.
	 *
	 * Offered for a payable (the chart's entity is the borrower), paid by a simple entry (one
	 * financial account and one other ledger account), when a financial account of kind Loan or Mortgage in the
	 * obligation's chart is linked to that arrangement and isn't archived. The payment's parts are
	 * `splitPayment`'s, on what the loan account owed before the entry:
	 *
	 * - escrow goes to an asset financial account linked to the same arrangement (an escrow account
	 *   the person keeps), else stays on the entry's ledger account (Uncategorized expenses without one);
	 * - interest goes to the loan's own expense ledger account, named for its financial account
	 *   ("Maple Street mortgage interest", found by that name anywhere in the chart), so each loan's
	 *   interest adds up on its own (a lender's yearly interest statement); when the chart has none,
	 *   the plan adds it (`create`) under Fees & interest when that is a top-level expense one, else
	 *   at the top level;
	 * - principal, the rest, goes to the loan's financial account: a transfer that lowers what's owed.
	 *
	 * The entry's other posting keeps its key (and so its attribution) for the part that stays on its
	 * ledger account, else for interest, else for escrow. Undefined when it isn't offered, or when it
	 * would leave the entry as it is.
	 */
	planSplit(e: Entry, key: number, o: Obligation, terms: { arrangement: string; rate: string; escrow: number | null }): SplitPlan | undefined {
		const byLedger = this.accountsByLedger();
		if (o.void || this.direction(o) !== "payable" || this.shape(e, byLedger) !== "simple") return undefined;
		const cash = e.postings.find((p) => p.key === key);
		const other = e.postings.find((p) => p.key !== key);
		const from = cash && byLedger.get(cash.ledger);
		if (!cash || !other || !from || from.chart !== o.chart || cash.amount >= 0) return undefined;
		// An attribution the person divided is theirs: the entry is split by hand from there.
		if (this.portions(e.id, other.key).length > 1) return undefined;
		const tied = [...byLedger.values()].filter((a) => a.chart === o.chart && a.arrangement === terms.arrangement && !a.archived && a.id !== from.id);
		// An account takes no posting before the day it opened.
		const linked = tied.filter((a) => a.opened <= e.date);
		const loan = linked.find((a) => isLoanKind(a.kind));
		if (!loan) return undefined;
		const owed = Math.max(0, -this.balanceBefore(loan, e));
		const parts = splitPayment({ payment: -cash.amount, owed, rate: terms.rate, escrow: terms.escrow });
		if (!parts) return undefined;
		const current = this.ledger(other.ledger);
		const category = current && this.isCategory(current) ? current : undefined;
		const uncategorized = this.systemLedger(o.chart, "uncategorized-expense");
		const escrowAccount = linked.find((a) => accountKind(a.kind).type === "asset");
		const escrowTo = escrowAccount?.ledger ?? category?.id ?? uncategorized.id;
		const name = interestName(loan.name);
		const own = this.expenseNamed(o.chart, name);
		const fees = this.expenseNamed(o.chart, FEES_AND_INTEREST);
		const parent = fees && fees.parent === null ? fees : undefined;
		const create = own || parts.interest === 0 ? undefined : { name, parent: parent?.id ?? null, label: parent ? `${parent.name}: ${name}` : name };
		const interestTo = own?.id ?? NEW_LEDGER;
		const list: SplitPart[] = [
			{ kind: "interest" as const, ledger: interestTo, amount: parts.interest },
			{ kind: "principal" as const, ledger: loan.ledger, amount: parts.principal },
			{ kind: "escrow" as const, ledger: escrowTo, amount: parts.escrow },
		].filter((x) => x.amount > 0);
		// The other posting's key goes on with the part that stays on its ledger account, else with interest, else escrow.
		const keeps = list.find((x) => x.ledger === other.ledger && x.kind !== "principal") ?? list.find((x) => x.kind === "interest") ?? list.find((x) => x.kind === "escrow" && !byLedger.has(x.ledger));
		let next = e.next;
		const postings: Posting[] = [cash, ...list.map((x) => (x === keeps ? { ...other, ledger: x.ledger, amount: x.amount, memo: other.memo || L.splitMemo[x.kind] } : { key: next++, ledger: x.ledger, amount: x.amount, memo: L.splitMemo[x.kind], cleared: false }))];
		if (postings.length === 2 && postings[1].ledger === other.ledger) return undefined;
		return { entry: e.id, posting: key, loan, owed, rate: terms.rate, parts: list, ...(create && { create }), postings, next };
	}

	/**
	 * The postings of a split plan its settlement would attribute to the obligation's arrangement: its
	 * income and expense ones nobody has attributed yet (a new posting, or the kept one while wholly
	 * unclassified). None for an obligation without a context.
	 */
	splitToAttribute(e: Entry, plan: SplitPlan, o: Obligation): Posting[] {
		if (o.context === null) return [];
		return plan.postings.filter((p) => {
			// The interest ledger account a plan still has to add is an expense one.
			if (p.key === plan.posting || !(p.ledger === NEW_LEDGER || isCategoryType(this.ledger(p.ledger)?.type))) return false;
			if (p.key >= e.next) return true;
			const portions = this.portions(e.id, p.key);
			return portions.length === 1 && portions[0].unclassified;
		});
	}

	/** The posting a settlement of `o` would attribute (`attributeToObligation`), if any; changes nothing. */
	toAttribute(entry: number, o: Obligation): Posting | undefined {
		const e = this.entry(entry);
		if (!e || o.context === null) return undefined;
		const cats = e.postings.filter((p) => {
			const l = this.ledger(p.ledger);
			return !!l && isCategoryType(l.type) && l.chart === o.chart;
		});
		if (cats.length !== 1) return undefined;
		const portions = this.portions(e.id, cats[0].key);
		return portions.length === 1 && portions[0].unclassified ? cats[0] : undefined;
	}

	/**
	 * After a settlement: the settling entry's one income or expense posting in the obligation's
	 * chart, if nobody has attributed it yet, is attributed to the obligation's context (the
	 * arrangement) and the subject it is for (a schedule's subject thing). Reviewed attributions
	 * are never changed.
	 */
	attributeToObligation(entry: number, o: Obligation, subject: { id: string; name: string } | null = null) {
		const p = this.toAttribute(entry, o);
		if (!p) return undefined;
		const e = this.entry(entry)!;
		return this.replaceAttribution(e.id, p.key, [{ amount: p.amount, subject: subject?.id ?? null, subjectName: subject?.name ?? "", context: o.context, contextName: o.contextName, unclassified: false }]);
	}
}

/**
 * Portions rescaled to a posting's new amount (see `syncAttributions`): kept summing exactly to
 * it, each with its sign, in a stable order.
 */
export function rescale(portions: Portion[], amount: number): Portion[] {
	let list = portions.map((x) => ({ ...x }));
	const total = list.reduce((s, x) => s + x.amount, 0);
	if (sign(total) !== sign(amount)) list = list.map((x) => ({ ...x, amount: -x.amount }));
	if (list.length === 1) return [{ ...list[0], amount }];
	let diff = amount - list.reduce((s, x) => s + x.amount, 0);
	if (!diff) return list;
	const open = list.findIndex((x) => x.unclassified);
	if (sign(diff) === sign(amount)) {
		if (open >= 0) list[open].amount += diff;
		else list.push(unclassified(diff));
		return list;
	}
	// A decrease: off the unclassified portion first, then the last ones, dropping those it empties.
	const order = [...(open >= 0 ? [open] : []), ...list.map((_, i) => i).reverse().filter((i) => i !== open)];
	for (const i of order) {
		if (!diff) break;
		const take = sign(diff) * Math.min(Math.abs(diff), Math.abs(list[i].amount));
		list[i].amount += take;
		diff -= take;
	}
	return list.filter((x) => x.amount !== 0);
}

const stable = (v: unknown) => JSON.stringify(v);

/** A record's state without its id and times. */
export function stateOf<S extends object>(r: Current<S>): S {
	const { id: _id, created: _c, updated: _u, ...state } = r;
	return state as unknown as S;
}
