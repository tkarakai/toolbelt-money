// What Money keeps, over the store's records: accounts, transactions (with transfers as linked
// pairs, and receipts that link to the person's files), payees and categories, in one home
// currency. Amounts are integers in the currency's minor unit (cents). Checks throw `Invalid`
// with words for the person.
import { homedir } from "node:os";
import { join } from "node:path";
import { Invalid, type Current, type Store } from "./store";

// ── currency ────────────────────────────────────────────────────────────

/** A currency: its ISO 4217 code, its name and how many digits its minor unit has. */
export type Currency = { code: string; name: string; digits: number };

/** The currencies the Home currency field lists; any other ISO code can be typed. */
export const CURRENCIES: Currency[] = (
	[
		["USD", "US dollar", 2], ["EUR", "Euro", 2], ["GBP", "British pound", 2], ["CAD", "Canadian dollar", 2], ["AUD", "Australian dollar", 2], ["NZD", "New Zealand dollar", 2],
		["CHF", "Swiss franc", 2], ["JPY", "Japanese yen", 0], ["CNY", "Chinese yuan", 2], ["HKD", "Hong Kong dollar", 2], ["SGD", "Singapore dollar", 2], ["KRW", "South Korean won", 0],
		["INR", "Indian rupee", 2], ["SEK", "Swedish krona", 2], ["NOK", "Norwegian krone", 2], ["DKK", "Danish krone", 2], ["ISK", "Icelandic króna", 0], ["PLN", "Polish złoty", 2],
		["CZK", "Czech koruna", 2], ["HUF", "Hungarian forint", 2], ["RON", "Romanian leu", 2], ["BGN", "Bulgarian lev", 2], ["TRY", "Turkish lira", 2], ["UAH", "Ukrainian hryvnia", 2],
		["ILS", "Israeli new shekel", 2], ["AED", "UAE dirham", 2], ["SAR", "Saudi riyal", 2], ["KWD", "Kuwaiti dinar", 3], ["ZAR", "South African rand", 2], ["NGN", "Nigerian naira", 2],
		["KES", "Kenyan shilling", 2], ["EGP", "Egyptian pound", 2], ["MXN", "Mexican peso", 2], ["BRL", "Brazilian real", 2], ["ARS", "Argentine peso", 2], ["CLP", "Chilean peso", 0],
		["COP", "Colombian peso", 2], ["THB", "Thai baht", 2], ["MYR", "Malaysian ringgit", 2], ["IDR", "Indonesian rupiah", 2], ["PHP", "Philippine peso", 2], ["VND", "Vietnamese dong", 0], ["TWD", "New Taiwan dollar", 2],
	] as [string, string, number][]
).map(([code, name, digits]) => ({ code, name, digits }));

/** Where a new Money's currency comes from: the region of the Mac's locale. */
const REGION_CURRENCY: Record<string, string> = {
	US: "USD", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", CH: "CHF", LI: "CHF", JP: "JPY", CN: "CNY", HK: "HKD", SG: "SGD", KR: "KRW", IN: "INR", SE: "SEK", NO: "NOK", DK: "DKK",
	IS: "ISK", PL: "PLN", CZ: "CZK", HU: "HUF", RO: "RON", BG: "BGN", TR: "TRY", UA: "UAH", IL: "ILS", AE: "AED", SA: "SAR", KW: "KWD", ZA: "ZAR", NG: "NGN", KE: "KES", EG: "EGP",
	MX: "MXN", BR: "BRL", AR: "ARS", CL: "CLP", CO: "COP", TH: "THB", MY: "MYR", ID: "IDR", PH: "PHP", VN: "VND", TW: "TWD",
	AT: "EUR", BE: "EUR", CY: "EUR", DE: "EUR", EE: "EUR", ES: "EUR", FI: "EUR", FR: "EUR", GR: "EUR", HR: "EUR", IE: "EUR", IT: "EUR", LT: "EUR", LU: "EUR", LV: "EUR", MT: "EUR", NL: "EUR", PT: "EUR", SI: "EUR", SK: "EUR",
};
export const DEFAULT_CURRENCY = "USD";

/** The currency a new Money starts with: the locale's region's (en-GB: GBP), else US dollars. */
export function defaultCurrency(locale: string = Intl.DateTimeFormat().resolvedOptions().locale): string {
	try {
		const region = new Intl.Locale(locale).maximize().region ?? "";
		return REGION_CURRENCY[region] ?? DEFAULT_CURRENCY;
	} catch {
		return DEFAULT_CURRENCY;
	}
}

/** A currency by its code (any case): a listed one, or any other ISO code with the digits ICU knows for it. */
export function currencyOf(code: string): Currency | undefined {
	const c = code.trim().toUpperCase();
	const listed = CURRENCIES.find((x) => x.code === c);
	if (listed) return listed;
	if (!/^[A-Z]{3}$/.test(c)) return undefined;
	try {
		const digits = new Intl.NumberFormat("en-US", { style: "currency", currency: c }).resolvedOptions().maximumFractionDigits ?? 2;
		const name = new Intl.DisplayNames(["en"], { type: "currency", fallback: "code" }).of(c) ?? c;
		return { code: c, name, digits };
	} catch {
		return undefined;
	}
}

/** The most an amount can be, in minor units: just under a trillion dollars. */
export const MAX_AMOUNT = 99_999_999_999_999;

/**
 * An amount as people write it, in minor units, with the sign it was written with: "-45.20",
 * "1,234.56", "1.234,56", "1 234,56", "(12.50)", "$12", "€ 9,99", "+20". The last "." or ","
 * followed by up to the currency's digits is the decimal mark; a single one followed by exactly
 * three digits groups thousands (unless the currency has three). `sign` is -1 for "-" or
 * parentheses, 1 for "+", and 0 when none was written.
 */
export function parseAmount(v: unknown, digits: number, label = "An amount"): { minor: number; sign: -1 | 0 | 1 } {
	if (typeof v === "number") {
		if (!Number.isFinite(v)) throw new Invalid(`${label} must be a number.`);
		const minor = Math.round(Math.abs(v) * 10 ** digits);
		if (Math.abs(Math.abs(v) * 10 ** digits - minor) > 1e-6) throw new Invalid(`${label} has more decimals than ${digits === 0 ? "whole units" : `${digits}`}: ${v}.`);
		if (minor > MAX_AMOUNT) throw new Invalid(`${label} is too large.`);
		return { minor, sign: v < 0 ? -1 : 1 };
	}
	const written = String(v ?? "").trim();
	let text = written.replace(/[\s\u00a0\u202f'’_]/g, "");
	let sign: -1 | 0 | 1 = 0;
	if (/^\(.*\)$/.test(text)) {
		sign = -1;
		text = text.slice(1, -1);
	}
	// Currency symbols and codes, on either side.
	text = text.replace(/^[^\d.,+\-−]+/, "").replace(/[^\d.,+\-−]+$/, "");
	const lead = text.match(/^[+\-−]/)?.[0] ?? text.match(/[+\-−]$/)?.[0];
	if (lead) {
		if (sign) throw new Invalid(`${label} must be a number: "${written}".`);
		sign = lead === "+" ? 1 : -1;
		text = text.replace(/^[+\-−]|[+\-−]$/, "").replace(/^[^\d.,+\-−]+/, "").replace(/[^\d.,+\-−]+$/, "");
	}
	if (!text || !/^[\d.,]+$/.test(text) || !/\d/.test(text)) throw new Invalid(`${label} must be a number: "${written}".`);
	const marks = [...text.matchAll(/[.,]/g)];
	let whole = text;
	let fraction = "";
	if (marks.length) {
		const last = marks.at(-1)!;
		const after = text.slice(last.index! + 1);
		const kinds = new Set(marks.map((m) => m[0]));
		const sameKind = marks.filter((m) => m[0] === last[0]).length;
		// A decimal mark: the last one, once, unless it groups three digits (and the currency doesn't take three).
		const decimal = kinds.size > 1 ? sameKind === 1 : sameKind === 1 && !(after.length === 3 && digits !== 3) && after.length > 0;
		if (decimal) {
			whole = text.slice(0, last.index);
			fraction = after;
		}
		// Grouping marks: groups of three digits after the first.
		const groups = whole.split(/[.,]/);
		if (groups.length > 1 && (groups.slice(1).some((g) => g.length !== 3) || !groups[0] || groups[0].length > 3)) throw new Invalid(`${label} must be a number: "${written}".`);
		whole = groups.join("");
	}
	if (!/^\d*$/.test(fraction) || !/^\d*$/.test(whole)) throw new Invalid(`${label} must be a number: "${written}".`);
	if (fraction.length > digits) throw new Invalid(digits === 0 ? `${label} is in whole units: "${written}".` : `${label} has at most ${digits} decimals: "${written}".`);
	const minor = Number((whole || "0") + fraction.padEnd(digits, "0"));
	if (!Number.isSafeInteger(minor) || minor > MAX_AMOUNT) throw new Invalid(`${label} is too large: "${written}".`);
	return { minor, sign };
}

const formats = new Map<string, Intl.NumberFormat>();
function format(c: Currency, symbol: boolean): Intl.NumberFormat {
	const k = `${c.code}:${symbol}`;
	let f = formats.get(k);
	if (!f) {
		f = symbol
			? new Intl.NumberFormat("en-US", { style: "currency", currency: c.code, currencyDisplay: "narrowSymbol", minimumFractionDigits: c.digits, maximumFractionDigits: c.digits })
			: new Intl.NumberFormat("en-US", { minimumFractionDigits: c.digits, maximumFractionDigits: c.digits });
		formats.set(k, f);
	}
	return f;
}
/** An amount in minor units as people read it: "-$1,234.56", "¥1,200"; with `plus`, "+$20.00" for money in. */
export const money = (minor: number, c: Currency, plus = false) => `${plus && minor > 0 ? "+" : ""}${format(c, true).format(minor / 10 ** c.digits)}`.replace(/^-/, "−");
/** An amount as its field shows it, for editing: "-1,234.56". */
export const amountText = (minor: number, c: Currency) => format(c, false).format(minor / 10 ** c.digits);

// ── dates ───────────────────────────────────────────────────────────────

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A local date for an epoch time. */
export const localDate = (at: number) => {
	const d = new Date(at);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** A local date (`YYYY-MM-DD`), as date fields send them; "" is refused unless `empty`. */
export function checkDate(v: string, label: string): string {
	const date = v.slice(0, 10);
	const at = new Date(`${date}T00:00:00`).getTime();
	if (!v) throw new Invalid(`Give ${label === "Date" ? "the date" : `its ${label.toLowerCase()}`}.`);
	if (!DATE.test(date) || Number.isNaN(at) || localDate(at) !== date) throw new Invalid(`${label} isn't a date: "${v}".`);
	return date;
}
/** Words for a local date: "Mar 3, 2027". */
export const dateWords = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
/** "December 2026" for a local date. */
export const monthWords = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });

export const listWords = (items: string[], and = "and") => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${and} ${items.at(-1)}`);

export const LIMITS = { name: 200, notes: 100_000 };
const tidyName = (name: string, what = "A name") => {
	const n = name.replace(/\s+/g, " ").trim();
	if (!n) throw new Invalid(`${what} can't be empty.`);
	if (n.length > LIMITS.name) throw new Invalid(`${what} can be at most ${LIMITS.name} characters.`);
	return n;
};
const checkNotes = (notes: string) => {
	if (notes.length > LIMITS.notes) throw new Invalid(`Notes can be at most ${LIMITS.notes} characters.`);
	return notes;
};

// ── records ─────────────────────────────────────────────────────────────

export type AccountType = "checking" | "savings" | "credit" | "cash" | "loan" | "other";
/** The types of account, in the order Accounts groups them, each with its icon. */
export const ACCOUNT_TYPES: { value: AccountType; label: string; plural: string; icon: string }[] = [
	{ value: "checking", label: "Checking", plural: "Checking", icon: "landmark" },
	{ value: "savings", label: "Savings", plural: "Savings", icon: "piggy-bank" },
	{ value: "credit", label: "Credit card", plural: "Credit cards", icon: "credit-card" },
	{ value: "cash", label: "Cash", plural: "Cash", icon: "wallet" },
	{ value: "loan", label: "Loan", plural: "Loans", icon: "hand-coins" },
	{ value: "other", label: "Other", plural: "Other", icon: "coins" },
];
export const isAccountType = (v: unknown): v is AccountType => ACCOUNT_TYPES.some((t) => t.value === v);
export const accountType = (t: AccountType) => ACCOUNT_TYPES.find((x) => x.value === t) ?? ACCOUNT_TYPES.at(-1)!;

/** An account: its opening balance (minor units, negative for what is owed) on its opening date. */
export type AccountState = { name: string; type: AccountType; opening: number; openingDate: string; notes: string; archived: boolean };
export type Account = Current<AccountState>;
export const ACCOUNT = "account";

export type CategoryType = "income" | "expense";
export const CATEGORY_TYPES: { value: CategoryType; label: string }[] = [
	{ value: "income", label: "Income" },
	{ value: "expense", label: "Expense" },
];
export const isCategoryType = (v: unknown): v is CategoryType => v === "income" || v === "expense";
/** A category: income or expense, top-level or in a group (`parent`, a top-level category of the same type), in the person's order. */
export type CategoryState = { name: string; type: CategoryType; parent: number | null; order: number };
export type Category = Current<CategoryState>;
export const CATEGORY = "category";

/** The categories a new Money starts with, once: groups with the categories in them. */
export const DEFAULT_CATEGORIES: { type: CategoryType; name: string; children?: string[] }[] = [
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

/** Someone money goes to or comes from, with the category a transaction with them starts with. */
export type PayeeState = { name: string; category: number | null; notes: string };
export type Payee = Current<PayeeState>;
export const PAYEE = "payee";

/**
 * A transaction on an account: its day (never after today), its amount (minor units, negative for
 * money out), payee, category, notes and whether the bank has cleared it. A transfer is a pair of
 * transactions, one out of an account and one into another, each naming the other (`transfer`):
 * same day, amounts equal and opposite, no payee or category.
 */
export type TransactionState = { account: number; date: string; amount: number; payee: number | null; category: number | null; notes: string; cleared: boolean; transfer: number | null };
export type Transaction = Current<TransactionState>;
export const TRANSACTION = "transaction";

/** A link to one of the person's files (a receipt, an invoice): Money never copies, moves or changes it. */
export type ReceiptState = { transaction: number; title: string; path: string; notes: string };
export type Receipt = Current<ReceiptState>;
export const RECEIPT = "receipt";
export const PATH_LIMIT = 1024;

/** A path as written ("~/Documents/receipt.pdf", "file:///…") made absolute; refused unless it is. */
export function checkPath(v: string): string {
	const p = v.trim().replace(/^file:\/\//, "");
	const full = p === "~" || p.startsWith("~/") ? homedir() + p.slice(1) : p;
	if (!full) throw new Invalid("Give the file's path.");
	if (!full.startsWith("/")) throw new Invalid(`Give the file's full path (as Finder's Copy as Pathname gives it): "${v}".`);
	if (full.length > PATH_LIMIT) throw new Invalid(`A path can be at most ${PATH_LIMIT} characters.`);
	return full;
}
/**
 * A path inside Money's own data folder (the sandbox's sample receipts), kept relative to it: the
 * folder moves (ToolBelt prepares data in a transaction folder). The person's files are always absolute.
 */
export const IN_DATA = "money-data:";
/** A path shown with ~ for the home folder. */
export const shortPath = (p: string) => (p === homedir() || p.startsWith(`${homedir()}/`) ? `~${p.slice(homedir().length)}` : p);
/** A file's name from its path. */
export const fileName = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p;

/** An account's balances: everything, what the bank has cleared, and how many transactions. */
export type Balance = { balance: number; cleared: number; count: number };

// ── money ───────────────────────────────────────────────────────────────

/** Money's data and its rules, over a store. */
export class Money {
	constructor(
		readonly store: Store,
		readonly now: () => number = Date.now,
		/** Money's data folder now, for paths kept relative to it (`IN_DATA`). */
		readonly dataRoot: () => string = () => "",
		/** The locale a new Money takes its currency from ("en-GB"), asked only once, when it starts. */
		readonly locale: () => string | undefined = () => undefined,
	) {}

	today(): string {
		return localDate(this.now());
	}

	/** The currency and the default categories a new Money starts with, once (`meta.seeded`). */
	seed() {
		if (this.store.meta("seeded")) return;
		this.store.transaction(() => {
			if (!this.store.meta("currency")) this.store.setMeta("currency", defaultCurrency(this.locale()));
			let order = 0;
			for (const c of DEFAULT_CATEGORIES) {
				const parent = this.store.add<CategoryState>(CATEGORY, { name: c.name, type: c.type, parent: null, order: ++order }, this.now());
				for (const name of c.children ?? []) this.store.add<CategoryState>(CATEGORY, { name, type: c.type, parent: parent.id, order: ++order }, this.now());
			}
			this.store.setMeta("seeded", "1");
		});
	}

	// ── settings ──

	/** The home currency every amount is in. */
	currency(): Currency {
		this.seed();
		return currencyOf(this.store.meta("currency") ?? DEFAULT_CURRENCY) ?? currencyOf(DEFAULT_CURRENCY)!;
	}

	/**
	 * Sets the home currency. Amounts are kept in minor units, so once any amount is kept, only a
	 * currency with as many decimals is taken (a typo, USD for CAD), never one that would change them.
	 */
	setCurrency(code: string): { before: Currency; after: Currency } {
		const after = currencyOf(code);
		if (!after) throw new Invalid(`"${code}" isn't a currency code: give three letters, like USD or EUR.`);
		const before = this.currency();
		if (after.code === before.code) return { before, after: before };
		const used = this.accounts().some((a) => a.opening !== 0) || this.transactions().length > 0;
		if (used && after.digits !== before.digits)
			throw new Invalid(`${after.code} has ${after.digits === 0 ? "no decimals" : `${after.digits} decimals`} and ${before.code} ${before.digits === 0 ? "none" : before.digits}: amounts kept in ${before.code} would change. Choose a currency with ${before.digits === 0 ? "no decimals" : `${before.digits} decimals`}.`);
		this.store.setMeta("currency", after.code);
		return { before, after };
	}

	// ── accounts ──

	/** Accounts in Accounts' order: by type, then by name. */
	accounts(): Account[] {
		const order = new Map(ACCOUNT_TYPES.map((t, i) => [t.value, i]));
		return this.store.all<AccountState>(ACCOUNT).sort((a, b) => order.get(a.type)! - order.get(b.type)! || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id);
	}

	account(id: number): Account | undefined {
		return this.store.get<AccountState>(ACCOUNT, id);
	}

	accountNamed(name: string): Account | undefined {
		const n = name.replace(/\s+/g, " ").trim().toLowerCase();
		return this.accounts().find((a) => a.name.toLowerCase() === n);
	}

	private checkAccount(id: number | null, fields: Partial<AccountState>): Partial<AccountState> {
		const out = { ...fields };
		if (out.name !== undefined) {
			out.name = tidyName(out.name, "An account's name");
			const clash = this.accounts().find((a) => a.id !== id && a.name.toLowerCase() === out.name!.toLowerCase());
			if (clash) throw new Invalid(`There's an account named ${clash.name} already.`);
		}
		if (out.type !== undefined && !isAccountType(out.type)) throw new Invalid(`An account is ${listWords(ACCOUNT_TYPES.map((t) => t.label.toLowerCase()), "or")}.`);
		if (out.opening !== undefined && (!Number.isSafeInteger(out.opening) || Math.abs(out.opening) > MAX_AMOUNT)) throw new Invalid("An opening balance must be an amount.");
		if (out.openingDate !== undefined) {
			out.openingDate = checkDate(out.openingDate, "Opened");
			if (out.openingDate > this.today()) throw new Invalid("An account's opening date can't be after today.");
			const first = id === null ? undefined : this.transactionsOf(id).at(-1);
			if (first && first.date < out.openingDate) throw new Invalid(`It has transactions from ${dateWords(first.date)}: its opening date can't be after that.`);
		}
		if (out.notes !== undefined) checkNotes(out.notes);
		return out;
	}

	addAccount(fields: Pick<AccountState, "name"> & Partial<AccountState>): Account {
		const f = this.checkAccount(null, { type: "checking", opening: 0, openingDate: this.today(), notes: "", archived: false, ...fields }) as AccountState;
		return this.store.add<AccountState>(ACCOUNT, f, this.now(), f.openingDate);
	}

	changeAccount(id: number, patch: Partial<AccountState>) {
		return this.store.change<AccountState>(ACCOUNT, id, this.checkAccount(id, patch), this.now());
	}

	/** Deletes an account nothing is on: one with transactions is archived instead, or they go first. */
	deleteAccount(id: number): Account | undefined {
		const n = this.transactionsOf(id).length;
		if (n) throw new Invalid(`It has ${n === 1 ? "a transaction" : `${n} transactions`}: archive it instead, or delete ${n === 1 ? "it" : "them"} first.`);
		return this.store.delete<AccountState>(ACCOUNT, id);
	}

	/** Every account's balances, from one pass over the transactions. */
	balances(): Map<number, Balance> {
		const out = new Map(this.store.all<AccountState>(ACCOUNT).map((a) => [a.id, { balance: a.opening, cleared: a.opening, count: 0 }]));
		for (const t of this.transactions()) {
			const b = out.get(t.account);
			if (!b) continue;
			b.balance += t.amount;
			if (t.cleared) b.cleared += t.amount;
			b.count++;
		}
		return out;
	}

	balance(id: number): Balance {
		return this.balances().get(id) ?? { balance: 0, cleared: 0, count: 0 };
	}

	/** The total of the accounts that aren't archived: now, and cleared. */
	total(): { balance: number; cleared: number } {
		const b = this.balances();
		return this.accounts()
			.filter((a) => !a.archived)
			.reduce((sum, a) => ({ balance: sum.balance + b.get(a.id)!.balance, cleared: sum.cleared + b.get(a.id)!.cleared }), { balance: 0, cleared: 0 });
	}

	// ── categories ──

	/** Categories in the person's order: income, then expense; each group followed by the categories in it. */
	categories(): Category[] {
		this.seed();
		const all = this.store.all<CategoryState>(CATEGORY);
		const byOrder = (a: Category, b: Category) => a.order - b.order || a.id - b.id;
		return CATEGORY_TYPES.flatMap(({ value }) =>
			all
				.filter((c) => c.type === value && c.parent === null)
				.sort(byOrder)
				.flatMap((top) => [top, ...all.filter((c) => c.parent === top.id).sort(byOrder)]),
		);
	}

	category(id: number): Category | undefined {
		return this.store.get<CategoryState>(CATEGORY, id);
	}

	/** Each category's name as choices show it: "Food: Groceries" in a group, else its name. */
	categoryLabels(all = this.categories()): Map<number, string> {
		const names = new Map(all.map((c) => [c.id, c.name]));
		return new Map(all.map((c) => [c.id, c.parent !== null && names.has(c.parent) ? `${names.get(c.parent)}: ${c.name}` : c.name]));
	}

	/** A category by its label ("Food: Groceries"), or its own name when only one has it, ignoring case. */
	categoryNamed(name: string): Category | undefined {
		const n = name.replace(/\s+/g, " ").trim().toLowerCase();
		if (!n) return undefined;
		const all = this.categories();
		const labels = this.categoryLabels(all);
		const byLabel = all.find((c) => labels.get(c.id)!.toLowerCase() === n);
		if (byLabel) return byLabel;
		const byName = all.filter((c) => c.name.toLowerCase() === n);
		return byName.length === 1 ? byName[0] : undefined;
	}

	/** The categories in a group. */
	childrenOf(id: number): Category[] {
		return this.categories().filter((c) => c.parent === id);
	}

	private checkCategory(id: number | null, f: Partial<CategoryState>, current?: CategoryState): Partial<CategoryState> {
		const out = { ...f };
		const next = { ...current, ...out } as CategoryState;
		if (out.name !== undefined) out.name = next.name = tidyName(out.name, "A category's name");
		if (out.type !== undefined && !isCategoryType(out.type)) throw new Invalid("A category is income or expense.");
		if (out.parent !== undefined && out.parent !== null) {
			const parent = this.category(out.parent);
			if (!parent) throw new Invalid("That group is no longer here.");
			if (parent.id === id) throw new Invalid("A category can't be in its own group.");
			if (parent.parent !== null) throw new Invalid(`${parent.name} is in a group itself: groups are one level deep.`);
			if (id !== null && this.childrenOf(id).length) throw new Invalid("It is a group with categories in it: it can't go in another group.");
			if (out.type === undefined) out.type = next.type = parent.type;
			else if (parent.type !== next.type) throw new Invalid(`${parent.name} is ${parent.type === "income" ? "an income" : "an expense"} group.`);
		}
		// A group's type is its categories' too: they change with it.
		if (next.parent !== null && next.parent !== undefined && out.type !== undefined && out.parent === undefined) {
			const parent = this.category(next.parent);
			if (parent && parent.type !== out.type) throw new Invalid(`It is in ${parent.name}, ${parent.type === "income" ? "an income" : "an expense"} group: change the group's type, or take it out of the group.`);
		}
		const siblings = this.store.all<CategoryState>(CATEGORY).filter((c) => c.id !== id && c.parent === (next.parent ?? null));
		const clash = next.name !== undefined && siblings.find((c) => c.name.toLowerCase() === next.name.toLowerCase());
		if (clash) throw new Invalid(`There's a category named ${clash.name}${next.parent ? " in that group" : ""} already.`);
		return out;
	}

	addCategory(fields: Pick<CategoryState, "name"> & Partial<CategoryState>): Category {
		const f = this.checkCategory(null, { type: "expense", parent: null, ...fields });
		const order = Math.max(0, ...this.store.all<CategoryState>(CATEGORY).map((c) => c.order)) + 1;
		return this.store.add<CategoryState>(CATEGORY, { ...(f as CategoryState), order }, this.now());
	}

	/** Changes a category; a group's new type is its categories' too (a revision each). */
	changeCategory(id: number, patch: Partial<Omit<CategoryState, "order">>) {
		const current = this.category(id);
		if (!current) return undefined;
		const f = this.checkCategory(id, patch, current);
		return this.store.transaction(() => {
			const changed = this.store.change<CategoryState>(CATEGORY, id, f, this.now());
			if (f.type !== undefined && f.type !== current.type) for (const c of this.childrenOf(id)) this.store.change<CategoryState>(CATEGORY, c.id, { type: f.type }, this.now());
			return changed;
		});
	}

	/** Transactions and payees that use a category. */
	categoryUses(id: number): { transactions: Transaction[]; payees: Payee[] } {
		return { transactions: this.transactions().filter((t) => t.category === id), payees: this.payees().filter((p) => p.category === id) };
	}

	/**
	 * Deletes a category. Its transactions and payees move to `moveTo` (null: no category), a
	 * revision each; the categories in it, a group, come out of it.
	 */
	deleteCategory(id: number, moveTo: number | null = null): { category: Category; moved: Transaction[]; payees: Payee[]; ungrouped: Category[] } | undefined {
		const category = this.category(id);
		if (!category) return undefined;
		if (moveTo !== null && (moveTo === id || !this.category(moveTo))) throw new Invalid("Choose another category for its transactions: this one is going.");
		if (moveTo !== null && this.category(moveTo)!.parent === id) throw new Invalid(`${this.category(moveTo)!.name} is in this group: choose a category outside it, or none.`);
		const uses = this.categoryUses(id);
		return this.store.transaction(() => {
			const moved = uses.transactions.map((t) => this.store.change<TransactionState>(TRANSACTION, t.id, { category: moveTo }, this.now())!.after);
			const payees = uses.payees.map((p) => this.store.change<PayeeState>(PAYEE, p.id, { category: moveTo }, this.now())!.after);
			const ungrouped = this.childrenOf(id).map((c) => this.store.change<CategoryState>(CATEGORY, c.id, { parent: null }, this.now())!.after);
			this.store.delete(CATEGORY, id);
			return { category, moved, payees, ungrouped };
		});
	}

	/** The categories a category moves among: those of its type in its group (or the top level). */
	siblings(c: Pick<CategoryState, "type" | "parent">): Category[] {
		return this.categories().filter((x) => x.type === c.type && x.parent === c.parent);
	}

	/** Moves a category up or down among its siblings. Returns its place before and after (1-based), or undefined when it can't move. */
	moveCategory(id: number, up: boolean): { from: number; to: number } | undefined {
		const c = this.category(id);
		if (!c) throw new Invalid("That category is no longer here.");
		const list = this.siblings(c);
		const at = list.findIndex((x) => x.id === id);
		const to = up ? at - 1 : at + 1;
		if (to < 0 || to >= list.length) return undefined;
		const [moving] = list.splice(at, 1);
		list.splice(to, 0, moving);
		const orders = list.map((x) => x.order).sort((a, b) => a - b);
		this.store.transaction(() => list.forEach((x, i) => x.order !== orders[i] && this.store.change<CategoryState>(CATEGORY, x.id, { order: orders[i] }, this.now())));
		return { from: at + 1, to: to + 1 };
	}

	// ── payees ──

	/** Payees by name. */
	payees(): Payee[] {
		return this.store.all<PayeeState>(PAYEE).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id);
	}

	payee(id: number): Payee | undefined {
		return this.store.get<PayeeState>(PAYEE, id);
	}

	payeeNamed(name: string): Payee | undefined {
		const n = name.replace(/\s+/g, " ").trim().toLowerCase();
		return n ? this.payees().find((p) => p.name.toLowerCase() === n) : undefined;
	}

	private checkPayee(id: number | null, fields: Partial<PayeeState>): Partial<PayeeState> {
		const out = { ...fields };
		if (out.name !== undefined) {
			out.name = tidyName(out.name, "A payee's name");
			const clash = this.payees().find((p) => p.id !== id && p.name.toLowerCase() === out.name!.toLowerCase());
			if (clash) throw new Invalid(`There's a payee named ${clash.name} already.`);
		}
		if (out.category !== undefined && out.category !== null && !this.category(out.category)) throw new Invalid("That category is no longer here.");
		if (out.notes !== undefined) checkNotes(out.notes);
		return out;
	}

	addPayee(fields: Pick<PayeeState, "name"> & Partial<PayeeState>): Payee {
		return this.store.add<PayeeState>(PAYEE, this.checkPayee(null, { category: null, notes: "", ...fields }) as PayeeState, this.now());
	}

	changePayee(id: number, patch: Partial<PayeeState>) {
		return this.store.change<PayeeState>(PAYEE, id, this.checkPayee(id, patch), this.now());
	}

	/** Deletes a payee; its transactions keep everything but the payee (a revision each). */
	deletePayee(id: number): { payee: Payee; transactions: Transaction[] } | undefined {
		return this.store.transaction(() => {
			const payee = this.store.delete<PayeeState>(PAYEE, id);
			if (!payee) return undefined;
			const transactions = this.transactions()
				.filter((t) => t.payee === id)
				.map((t) => this.store.change<TransactionState>(TRANSACTION, t.id, { payee: null }, this.now())!.after);
			return { payee, transactions };
		});
	}

	// ── transactions ──

	/** Every transaction, newest first: by date, then the later added first. */
	transactions(): Transaction[] {
		return this.store.all<TransactionState>(TRANSACTION).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
	}

	transaction(id: number): Transaction | undefined {
		return this.store.get<TransactionState>(TRANSACTION, id);
	}

	/** An account's transactions, newest first. */
	transactionsOf(account: number): Transaction[] {
		return this.transactions().filter((t) => t.account === account);
	}

	/** The balance after each of an account's transactions: its opening balance, then each in order of day and when it was added. */
	runningBalances(account: number): Map<number, number> {
		const a = this.account(account);
		let balance = a?.opening ?? 0;
		return new Map(
			this.transactionsOf(account)
				.reverse()
				.map((t) => [t.id, (balance += t.amount)]),
		);
	}

	private checkTransaction(t: TransactionState, before?: Transaction) {
		const account = this.account(t.account);
		if (!account) throw new Invalid("That account is no longer here.");
		if (account.archived && (!before || before.account !== t.account)) throw new Invalid(`${account.name} is archived: unarchive it first.`);
		t.date = checkDate(t.date, "Date");
		if (t.date > this.today()) throw new Invalid("A transaction is money that moved: its date can't be after today.");
		if (t.date < account.openingDate) throw new Invalid(`${account.name} opened on ${dateWords(account.openingDate)}: a transaction can't be before that.`);
		if (!Number.isSafeInteger(t.amount) || Math.abs(t.amount) > MAX_AMOUNT) throw new Invalid("An amount must be a number.");
		if (t.amount === 0) throw new Invalid("Give the amount: it can't be zero.");
		if (t.payee !== null && !this.payee(t.payee)) throw new Invalid("That payee is no longer here.");
		if (t.category !== null && !this.category(t.category)) throw new Invalid("That category is no longer here.");
		checkNotes(t.notes);
		if (t.transfer !== null && (t.payee !== null || t.category !== null)) throw new Invalid("A transfer has no payee or category.");
	}

	addTransaction(fields: Pick<TransactionState, "account" | "amount"> & Partial<TransactionState>): Transaction {
		const t: TransactionState = { date: this.today(), payee: null, category: null, notes: "", cleared: false, ...fields, transfer: null };
		this.checkTransaction(t);
		return this.store.add<TransactionState>(TRANSACTION, t, this.now(), t.date);
	}

	/**
	 * Moves money between two accounts: a pair of transactions, out of `from` and into `to`, each
	 * naming the other. Returns both.
	 */
	addTransfer(fields: { from: number; to: number; amount: number; date?: string; notes?: string; cleared?: boolean }): { out: Transaction; in: Transaction } {
		if (fields.from === fields.to) throw new Invalid("A transfer moves money between two accounts: choose another one.");
		const amount = Math.abs(fields.amount);
		const base = { date: fields.date || this.today(), payee: null, category: null, notes: fields.notes ?? "", cleared: fields.cleared ?? false };
		const out: TransactionState = { ...base, account: fields.from, amount: -amount, transfer: -1 };
		const into: TransactionState = { ...base, account: fields.to, amount, transfer: -1 };
		if (!this.account(fields.from) || !this.account(fields.to)) throw new Invalid("Choose the accounts it moves between.");
		this.checkTransaction(out);
		this.checkTransaction(into);
		return this.store.transaction(() => {
			const a = this.store.add<TransactionState>(TRANSACTION, { ...out, transfer: null }, this.now(), out.date);
			const b = this.store.add<TransactionState>(TRANSACTION, { ...into, transfer: a.id }, this.now(), into.date);
			const linked = this.store.change<TransactionState>(TRANSACTION, a.id, { transfer: b.id }, this.now())!.after;
			return { out: linked, in: b };
		});
	}

	/** A transfer's two sides: the one out of an account and the one into the other. */
	transferOf(t: Transaction): { out: Transaction; in: Transaction } | undefined {
		const other = t.transfer === null ? undefined : this.transaction(t.transfer);
		if (!other) return undefined;
		return t.amount < 0 ? { out: t, in: other } : { out: other, in: t };
	}

	/**
	 * Changes a transaction. A transfer's day, amount and notes are its pair's too, kept equal and
	 * opposite, in one transaction; each side keeps its own account and cleared flag.
	 */
	changeTransaction(id: number, patch: Partial<Omit<TransactionState, "transfer">>): { before: Transaction; after: Transaction } | undefined {
		const before = this.transaction(id);
		if (!before) return undefined;
		const next: TransactionState = { ...stateOf(before), ...patch };
		this.checkTransaction(next, before);
		return this.store.transaction(() => {
			const changed = this.store.change<TransactionState>(TRANSACTION, id, next, this.now())!;
			const other = before.transfer === null ? undefined : this.transaction(before.transfer);
			if (other && changed.after !== changed.before) {
				if (other.account === next.account) throw new Invalid("A transfer moves money between two accounts: choose another one.");
				const mirror: TransactionState = { ...stateOf(other), date: next.date, amount: -next.amount, notes: next.notes };
				this.checkTransaction(mirror, other);
				this.store.change<TransactionState>(TRANSACTION, other.id, mirror, this.now());
			}
			return changed;
		});
	}

	/** Changes a transfer's accounts, amount (moved from `from` to `to`, positive), day or notes, on both sides. */
	changeTransfer(id: number, patch: { from?: number; to?: number; amount?: number; date?: string; notes?: string }) {
		const t = this.transaction(id);
		const pair = t && this.transferOf(t);
		if (!pair) throw new Invalid("That transfer is no longer here.");
		const from = patch.from ?? pair.out.account;
		const to = patch.to ?? pair.in.account;
		if (from === to) throw new Invalid("A transfer moves money between two accounts: choose another one.");
		const amount = patch.amount === undefined ? pair.in.amount : Math.abs(patch.amount);
		const shared = { ...(patch.date !== undefined && { date: patch.date }), ...(patch.notes !== undefined && { notes: patch.notes }) };
		const out: TransactionState = { ...stateOf(pair.out), ...shared, account: from, amount: -amount };
		const into: TransactionState = { ...stateOf(pair.in), ...shared, account: to, amount };
		this.checkTransaction(out, pair.out);
		this.checkTransaction(into, pair.in);
		return this.store.transaction(() => {
			const a = this.store.change<TransactionState>(TRANSACTION, pair.out.id, out, this.now())!;
			const b = this.store.change<TransactionState>(TRANSACTION, pair.in.id, into, this.now())!;
			const mine = id === pair.out.id ? a : b;
			return { before: mine.before, after: mine.after, changed: a.before !== a.after || b.before !== b.after };
		});
	}

	/** Deletes a transaction for good with its receipt links (never the files); a transfer goes with its pair. */
	deleteTransaction(id: number): Transaction[] {
		return this.store.transaction(() => {
			const t = this.transaction(id);
			if (!t) return [];
			const both = [t, ...(t.transfer !== null && this.transaction(t.transfer) ? [this.transaction(t.transfer)!] : [])];
			for (const x of both) {
				for (const r of this.receiptsOf(x.id)) this.store.delete(RECEIPT, r.id);
				this.store.delete(TRANSACTION, x.id);
			}
			return both;
		});
	}

	// ── receipts ──

	/** A transaction's receipts, by title. */
	receiptsOf(transaction: number): Receipt[] {
		return this.store
			.all<ReceiptState>(RECEIPT)
			.filter((r) => r.transaction === transaction)
			.sort((x, y) => x.title.localeCompare(y.title, undefined, { sensitivity: "base" }) || x.id - y.id);
	}

	/** How many receipts each transaction has. */
	receiptCounts(): Map<number, number> {
		const out = new Map<number, number>();
		for (const r of this.store.all<ReceiptState>(RECEIPT)) out.set(r.transaction, (out.get(r.transaction) ?? 0) + 1);
		return out;
	}

	receipt(id: number): Receipt | undefined {
		return this.store.get<ReceiptState>(RECEIPT, id);
	}

	/** Where a receipt's file is now. */
	filePath(r: Pick<ReceiptState, "path">): string {
		return r.path.startsWith(IN_DATA) ? join(this.dataRoot(), r.path.slice(IN_DATA.length)) : r.path;
	}

	/** A receipt's path as the person reads it: with ~, or "Money data/…" for Money's own files. */
	shownPath(r: Pick<ReceiptState, "path">): string {
		return r.path.startsWith(IN_DATA) ? `Money data/${r.path.slice(IN_DATA.length)}` : shortPath(r.path);
	}

	/** Links a file to a transaction; its title is the file's name unless given. The file needn't exist. */
	addReceipt(fields: { transaction: number; path: string; title?: string; notes?: string }, options: { inData?: boolean } = {}): Receipt {
		if (!this.transaction(fields.transaction)) throw new Invalid("That transaction is no longer here.");
		// Only Money itself adds a file of its own data folder (the sandbox's samples), by its relative path.
		const path = options.inData ? IN_DATA + fields.path : checkPath(fields.path);
		const title = tidyName(fields.title?.trim() || fileName(path), "A title");
		return this.store.add<ReceiptState>(RECEIPT, { transaction: fields.transaction, title, path, notes: checkNotes(fields.notes ?? "") }, this.now());
	}

	changeReceipt(id: number, patch: Partial<Omit<ReceiptState, "transaction">>) {
		const f: Partial<ReceiptState> = { ...patch };
		if (f.path !== undefined) f.path = checkPath(f.path);
		if (f.title !== undefined) f.title = tidyName(f.title, "A title");
		if (f.notes !== undefined) checkNotes(f.notes);
		return this.store.change<ReceiptState>(RECEIPT, id, f, this.now());
	}

	deleteReceipt(id: number) {
		return this.store.delete<ReceiptState>(RECEIPT, id);
	}
}

/** A record's state without its id and times. */
export function stateOf<S extends object>(r: Current<S>): S {
	const { id: _id, created: _c, updated: _u, ...state } = r;
	return state as unknown as S;
}
