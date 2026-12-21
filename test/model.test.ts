// Money's rules over a real store: currency and amounts, accounts and balances, categories and
// their groups, payees, transactions, transfers as linked pairs, and receipts.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { checkPath, currencyOf, defaultCurrency, money, amountText, Money, parseAmount, DEFAULT_CATEGORIES } from "../src/model";
import { Invalid, Store } from "../src/store";

let dir: string;
let m: Money;
let clock = Date.parse("2026-12-19T12:00:00");
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "money-model-"));
	clock = Date.parse("2026-12-19T12:00:00");
	m = new Money(new Store(join(dir, "money.sqlite")), () => clock, () => dir, () => "en-US");
});
afterEach(() => {
	m.store.close();
	rmSync(dir, { recursive: true, force: true });
});

const USD = currencyOf("USD")!;
const cents = (v: unknown) => parseAmount(v, 2);
const checking = () => m.addAccount({ name: "Everyday checking", openingDate: "2026-11-01", opening: 100_000 });
const category = (label: string) => m.categoryNamed(label)!.id;

// ── currency and amounts ──

test("amounts are read as people write them, in minor units with the sign they were written with", () => {
	expect(cents("45.20")).toEqual({ minor: 4520, sign: 0 });
	expect(cents("-45.2")).toEqual({ minor: 4520, sign: -1 });
	expect(cents("+20")).toEqual({ minor: 2000, sign: 1 });
	expect(cents("1,234.56")).toEqual({ minor: 123456, sign: 0 });
	expect(cents("1.234,56")).toEqual({ minor: 123456, sign: 0 });
	expect(cents("1 234,56")).toEqual({ minor: 123456, sign: 0 });
	expect(cents("1'234.56")).toEqual({ minor: 123456, sign: 0 });
	expect(cents("(12.50)")).toEqual({ minor: 1250, sign: -1 });
	expect(cents("$12")).toEqual({ minor: 1200, sign: 0 });
	expect(cents("-$1,000")).toEqual({ minor: 100000, sign: -1 });
	expect(cents("€ 9,99")).toEqual({ minor: 999, sign: 0 });
	expect(cents("12.50 USD")).toEqual({ minor: 1250, sign: 0 });
	expect(cents("1,234")).toEqual({ minor: 123400, sign: 0 });
	expect(cents("1.234")).toEqual({ minor: 123400, sign: 0 });
	expect(cents("1,234,567")).toEqual({ minor: 123456700, sign: 0 });
	expect(cents(".5")).toEqual({ minor: 50, sign: 0 });
	expect(cents(-3.5)).toEqual({ minor: 350, sign: -1 });
	expect(parseAmount("1,500", 0)).toEqual({ minor: 1500, sign: 0 });
	expect(parseAmount("1.250", 3)).toEqual({ minor: 1250, sign: 0 });
	for (const bad of ["", "abc", "12.3456", "1,23,4", "--5", "(-5)", "12.3.4", "1e5"]) expect(() => cents(bad)).toThrow(Invalid);
	expect(() => parseAmount("12.5", 0)).toThrow("whole units");
	expect(() => cents("12.3456")).toThrow("at most 2 decimals");
	expect(cents("12.345")).toEqual({ minor: 1234500, sign: 0 });
	expect(() => cents("9999999999999999")).toThrow("too large");
});

test("amounts read in the currency, with a real minus sign and a plus for money in", () => {
	expect(money(-123456, USD)).toBe("−$1,234.56");
	expect(money(2000, USD, true)).toBe("+$20.00");
	expect(money(1200, currencyOf("JPY")!)).toBe("¥1,200");
	expect(amountText(-123456, USD)).toBe("-1,234.56");
	expect(amountText(5, currencyOf("KWD")!)).toBe("0.005");
});

test("the currency starts as the locale's region's, once; any ISO code can be set, but not one that changes kept amounts", () => {
	expect(defaultCurrency("en-GB")).toBe("GBP");
	expect(defaultCurrency("de-AT")).toBe("EUR");
	expect(defaultCurrency("hu")).toBe("HUF");
	expect(defaultCurrency("xx")).toBe("USD");
	expect(m.currency().code).toBe("USD");
	expect(m.setCurrency("eur").after.code).toBe("EUR");
	expect(m.setCurrency("XAU").after.code).toBe("XAU");
	expect(() => m.setCurrency("dollars")).toThrow("isn't a currency code");
	m.setCurrency("EUR");
	// No amounts yet: any currency.
	expect(m.setCurrency("JPY").after.digits).toBe(0);
	m.setCurrency("EUR");
	checking();
	expect(() => m.setCurrency("JPY")).toThrow("amounts kept in EUR would change");
	expect(m.setCurrency("CAD").after.code).toBe("CAD");
	expect(m.store.meta("currency")).toBe("CAD");
});

// ── accounts ──

test("an account has a unique name, a type, and an opening balance on a day that isn't in the future", () => {
	const a = checking();
	expect(a).toMatchObject({ name: "Everyday checking", type: "checking", opening: 100_000, openingDate: "2026-11-01", archived: false });
	expect(() => m.addAccount({ name: " everyday  CHECKING " })).toThrow("There's an account named Everyday checking already.");
	expect(() => m.addAccount({ name: "Card", type: "bitcoin" as never })).toThrow("An account is checking, savings, credit card, cash, loan or other.");
	expect(() => m.addAccount({ name: "Card", openingDate: "2026-12-20" })).toThrow("can't be after today");
	expect(() => m.addAccount({ name: "Card", openingDate: "2026-02-30" })).toThrow("isn't a date");
	expect(m.addAccount({ name: "Wallet" }).openingDate).toBe("2026-12-19");
	expect(m.store.revisions(a.id)[0].validFrom).toBe("2026-11-01");
});

test("balances: the opening balance and every transaction; cleared counts the cleared ones; the total leaves archived accounts out", () => {
	const a = checking();
	const card = m.addAccount({ name: "Visa card", type: "credit", opening: -30_000, openingDate: "2026-11-01" });
	m.addTransaction({ account: a.id, amount: -4_520, date: "2026-12-01", cleared: true });
	m.addTransaction({ account: a.id, amount: 250_000, date: "2026-12-02" });
	m.addTransaction({ account: card.id, amount: -1_000, date: "2026-12-03" });
	expect(m.balance(a.id)).toEqual({ balance: 345_480, cleared: 95_480, count: 2 });
	expect(m.total()).toEqual({ balance: 345_480 - 31_000, cleared: 95_480 - 30_000 });
	m.changeAccount(card.id, { archived: true });
	expect(m.total().balance).toBe(345_480);
	expect(m.runningBalances(a.id)).toEqual(
		new Map([
			[m.transactionsOf(a.id)[1].id, 95_480],
			[m.transactionsOf(a.id)[0].id, 345_480],
		]),
	);
});

test("an account with transactions can't be deleted, and its opening date can't pass its first transaction", () => {
	const a = checking();
	const t = m.addTransaction({ account: a.id, amount: -100, date: "2026-11-10" });
	expect(() => m.deleteAccount(a.id)).toThrow("archive it instead");
	expect(() => m.changeAccount(a.id, { openingDate: "2026-11-11" })).toThrow("transactions from Nov 10, 2026");
	m.deleteTransaction(t.id);
	expect(m.deleteAccount(a.id)?.name).toBe("Everyday checking");
});

// ── categories ──

test("a new Money has the default categories once, income first, each group followed by its categories", () => {
	const all = m.categories();
	const labels = m.categoryLabels();
	const expected = DEFAULT_CATEGORIES.flatMap((c) => [c.name, ...(c.children ?? []).map((x) => `${c.name}: ${x}`)]);
	expect(all.map((c) => labels.get(c.id))).toEqual(expected);
	expect(all[0]).toMatchObject({ name: "Salary", type: "income", parent: null });
	expect(m.category(category("Food: Groceries"))).toMatchObject({ type: "expense", parent: category("Food") });
	// A name in one group only finds it by itself too.
	expect(m.categoryNamed("groceries")?.id).toBe(category("Food: Groceries"));
	m.store.close();
	m = new Money(new Store(join(dir, "money.sqlite")), () => clock);
	expect(m.categories()).toHaveLength(all.length);
});

test("groups are one level deep and of one type; names are unique among siblings", () => {
	const food = category("Food");
	const snacks = m.addCategory({ name: "Snacks", parent: food });
	expect(snacks).toMatchObject({ type: "expense", parent: food });
	expect(m.addCategory({ name: "Snacks" }).parent).toBeNull();
	expect(() => m.addCategory({ name: "snacks", parent: food })).toThrow("There's a category named Snacks in that group already.");
	expect(() => m.addCategory({ name: "Crisps", parent: snacks.id })).toThrow("groups are one level deep");
	expect(() => m.addCategory({ name: "Tips", type: "income", parent: food })).toThrow("Food is an expense group.");
	expect(() => m.changeCategory(food, { parent: category("Home") })).toThrow("It is a group with categories in it");
	expect(() => m.changeCategory(snacks.id, { type: "income" })).toThrow("It is in Food, an expense group");
	// A group's type is its categories' too.
	m.changeCategory(food, { type: "income" });
	expect(m.category(snacks.id)!.type).toBe("income");
	expect(m.categories().findIndex((c) => c.id === food)).toBeLessThan(m.categories().findIndex((c) => c.name === "Home"));
});

test("deleting a category moves its transactions and payees, and takes the categories in it out of the group", () => {
	const a = checking();
	const food = category("Food");
	const groceries = category("Food: Groceries");
	const p = m.addPayee({ name: "Greenleaf Market", category: groceries });
	const t = m.addTransaction({ account: a.id, amount: -100, category: groceries, payee: p.id, date: "2026-12-01" });
	const gone = m.deleteCategory(groceries, category("Shopping"))!;
	expect(gone.moved.map((x) => x.id)).toEqual([t.id]);
	expect(m.transaction(t.id)!.category).toBe(category("Shopping"));
	expect(m.payee(p.id)!.category).toBe(category("Shopping"));
	const eating = category("Food: Eating out");
	expect(() => m.deleteCategory(food, eating)).toThrow("is in this group");
	expect(m.deleteCategory(food)!.ungrouped.map((c) => c.id)).toEqual([eating]);
	expect(m.category(eating)!.parent).toBeNull();
	expect(m.categoryLabels().get(eating)).toBe("Eating out");
});

test("a category moves among its siblings", () => {
	const fuel = category("Transport: Fuel");
	expect(m.moveCategory(fuel, true)).toBeUndefined();
	expect(m.moveCategory(fuel, false)).toEqual({ from: 1, to: 2 });
	expect(m.childrenOf(category("Transport")).map((c) => c.name)).toEqual(["Public transport", "Fuel", "Car upkeep"]);
	const tops = () => m.siblings({ type: "income", parent: null }).map((c) => c.name);
	m.moveCategory(category("Other income"), true);
	expect(tops()).toEqual(["Salary", "Interest", "Other income", "Gifts received"]);
});

// ── payees ──

test("payees have unique names; deleting one leaves its transactions without a payee", () => {
	const a = checking();
	const p = m.addPayee({ name: "Greenleaf Market" });
	expect(() => m.addPayee({ name: "greenleaf market" })).toThrow("There's a payee named Greenleaf Market already.");
	expect(m.payeeNamed(" GREENLEAF   market ")?.id).toBe(p.id);
	const t = m.addTransaction({ account: a.id, amount: -100, payee: p.id, date: "2026-12-01" });
	expect(m.deletePayee(p.id)!.transactions.map((x) => x.id)).toEqual([t.id]);
	expect(m.transaction(t.id)!.payee).toBeNull();
});

// ── transactions ──

test("a transaction is money that moved: a day from the account's opening to today, a non-zero amount", () => {
	const a = checking();
	expect(() => m.addTransaction({ account: a.id, amount: -100, date: "2026-12-20" })).toThrow("can't be after today");
	expect(() => m.addTransaction({ account: a.id, amount: -100, date: "2026-10-31" })).toThrow("opened on Nov 1, 2026");
	expect(() => m.addTransaction({ account: a.id, amount: 0 })).toThrow("can't be zero");
	expect(() => m.addTransaction({ account: 999, amount: 5 })).toThrow("That account is no longer here.");
	expect(() => m.addTransaction({ account: a.id, amount: 5, category: 999 })).toThrow("That category is no longer here.");
	const t = m.addTransaction({ account: a.id, amount: -100, date: "2026-12-01" });
	expect(m.store.revisions(t.id)[0].validFrom).toBe("2026-12-01");
	m.changeAccount(a.id, { archived: true });
	expect(() => m.addTransaction({ account: a.id, amount: -100 })).toThrow("is archived: unarchive it first");
	// One already on it can still be changed.
	expect(m.changeTransaction(t.id, { notes: "Fixed" })!.after.notes).toBe("Fixed");
});

test("transactions list newest first, by day and then the later added", () => {
	const a = checking();
	const first = m.addTransaction({ account: a.id, amount: -1, date: "2026-12-01" });
	const later = m.addTransaction({ account: a.id, amount: -2, date: "2026-12-05" });
	const sameDay = m.addTransaction({ account: a.id, amount: -3, date: "2026-12-01" });
	expect(m.transactions().map((t) => t.id)).toEqual([later.id, sameDay.id, first.id]);
});

// ── transfers ──

test("a transfer is one linked pair: out of one account, into another, equal and opposite", () => {
	const a = checking();
	const s = m.addAccount({ name: "Savings", type: "savings", openingDate: "2026-11-01" });
	const { out, in: into } = m.addTransfer({ from: a.id, to: s.id, amount: 50_000, date: "2026-12-10", notes: "Rainy day" });
	expect(out).toMatchObject({ account: a.id, amount: -50_000, transfer: into.id, payee: null, category: null, notes: "Rainy day" });
	expect(into).toMatchObject({ account: s.id, amount: 50_000, transfer: out.id });
	expect(m.transferOf(into)).toEqual({ out, in: into });
	expect(() => m.addTransfer({ from: a.id, to: a.id, amount: 1 })).toThrow("between two accounts");
	expect(m.balance(a.id).balance + m.balance(s.id).balance).toBe(100_000);
});

test("changing one side of a transfer changes the other; each side keeps its own cleared flag", () => {
	const a = checking();
	const s = m.addAccount({ name: "Savings", type: "savings", openingDate: "2026-11-01" });
	const card = m.addAccount({ name: "Card", type: "credit", openingDate: "2026-11-01" });
	const { out, in: into } = m.addTransfer({ from: a.id, to: s.id, amount: 50_000, date: "2026-12-10" });
	m.changeTransfer(into.id, { amount: 70_000, date: "2026-12-11", notes: "More" });
	expect(m.transaction(out.id)).toMatchObject({ amount: -70_000, date: "2026-12-11", notes: "More" });
	expect(m.transaction(into.id)).toMatchObject({ amount: 70_000, date: "2026-12-11", notes: "More" });
	m.changeTransfer(out.id, { to: card.id });
	expect(m.transaction(into.id)!.account).toBe(card.id);
	expect(() => m.changeTransfer(out.id, { from: card.id })).toThrow("between two accounts");
	m.changeTransaction(out.id, { cleared: true });
	expect(m.transaction(into.id)!.cleared).toBe(false);
	expect(() => m.changeTransaction(out.id, { payee: m.addPayee({ name: "X" }).id })).toThrow("A transfer has no payee or category.");
	// Nothing changed when one side was refused.
	expect(m.transaction(out.id)!.payee).toBeNull();
});

test("deleting either side of a transfer deletes both, with their receipt links", () => {
	const a = checking();
	const s = m.addAccount({ name: "Savings", type: "savings", openingDate: "2026-11-01" });
	const { out, in: into } = m.addTransfer({ from: a.id, to: s.id, amount: 1_000, date: "2026-12-10" });
	const r = m.addReceipt({ transaction: into.id, path: "/tmp/slip.pdf" });
	expect(m.deleteTransaction(into.id).map((t) => t.id).sort()).toEqual([out.id, into.id].sort());
	expect(m.transactions()).toEqual([]);
	expect(m.receipt(r.id)).toBeUndefined();
});

// ── receipts ──

test("receipts link to the person's files where they are; paths are made absolute", () => {
	const a = checking();
	const t = m.addTransaction({ account: a.id, amount: -100, date: "2026-12-01" });
	expect(checkPath("~/Documents/r.pdf")).toBe(join(homedir(), "Documents/r.pdf"));
	expect(checkPath("file:///tmp/r.pdf")).toBe("/tmp/r.pdf");
	expect(() => checkPath("Documents/r.pdf")).toThrow("full path");
	const r = m.addReceipt({ transaction: t.id, path: "~/Receipts/Greenleaf.pdf" });
	expect(r).toMatchObject({ title: "Greenleaf.pdf", path: join(homedir(), "Receipts/Greenleaf.pdf") });
	expect(m.shownPath(r)).toBe("~/Receipts/Greenleaf.pdf");
	const own = m.addReceipt({ transaction: t.id, path: "Sample receipts/x.txt", title: "Sample" }, { inData: true });
	expect(m.filePath(own)).toBe(join(dir, "Sample receipts/x.txt"));
	expect(m.shownPath(own)).toBe("Money data/Sample receipts/x.txt");
	expect(m.receiptsOf(t.id).map((x) => x.title)).toEqual(["Greenleaf.pdf", "Sample"]);
	expect(m.receiptCounts().get(t.id)).toBe(2);
});
