// Money's rules over a real store: currency and amounts; charts and their ledger accounts;
// financial accounts with opening entries and balances; journal entries that balance in every
// chart, seen on the register as transactions with splits and transfers (across charts too);
// attribution; counterparties; documents; obligations with settlements and adjustments.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { CURRENCY_LOCALES } from "../src/currency";
import { amountText, checkPath, CURRENCIES, currencyOf, DEFAULT_CATEGORIES, dateWords, defaultCurrency, money, Money, monthWords, parseAmount, periodWords, rescale, unclassified, type Entry } from "../src/model";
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
const cents = (v: unknown) => parseAmount(v, USD);
const personal = () => m.charts()[0].id;
const checking = () => m.addAccount({ name: "Everyday checking", opened: "2026-11-01", opening: 100_000 });
const category = (label: string) => m.categoryNamed(label)!.id;
/** An entry's postings as [ledger name, amount]. */
const lines = (e: Entry | undefined) => m.entry(e!.id)!.postings.map((p) => [m.ledger(p.ledger)!.name, p.amount]);

// ── currency and amounts ──

test("amounts are read as people write them in the currency's format, in minor units with the sign they were written with", () => {
	// en-US (USD): "." is the decimal mark, "," groups.
	expect(cents("45.20")).toEqual({ minor: 4520, sign: 0 });
	expect(cents("-45.2")).toEqual({ minor: 4520, sign: -1 });
	expect(cents("+20")).toEqual({ minor: 2000, sign: 1 });
	expect(cents("1,234.56")).toEqual({ minor: 123456, sign: 0 });
	expect(cents("1 234.56")).toEqual({ minor: 123456, sign: 0 });
	expect(cents("1'234.56")).toEqual({ minor: 123456, sign: 0 });
	expect(cents("(12.50)")).toEqual({ minor: 1250, sign: -1 });
	expect(cents("$12")).toEqual({ minor: 1200, sign: 0 });
	expect(cents("-$1,000")).toEqual({ minor: 100000, sign: -1 });
	expect(cents("−$1,000")).toEqual({ minor: 100000, sign: -1 });
	expect(cents("12.50 USD")).toEqual({ minor: 1250, sign: 0 });
	expect(cents("1,234")).toEqual({ minor: 123400, sign: 0 });
	expect(cents("1,234,567")).toEqual({ minor: 123456700, sign: 0 });
	expect(cents(".5")).toEqual({ minor: 50, sign: 0 });
	expect(cents(-3.5)).toEqual({ minor: 350, sign: -1 });
	// A single comma that can't group is another locale's decimal mark.
	expect(cents("1,5")).toEqual({ minor: 150, sign: 0 });
	for (const bad of ["", "abc", "12.3456", "1,23,4", "--5", "(-5)", "12.3.4", "1e5", "1.234,56"]) expect(() => cents(bad)).toThrow(Invalid);
	expect(() => cents("1.234,56")).toThrow('written as USD amounts are ("1,234.56")');
	expect(() => cents("12.3456")).toThrow("at most 2 decimals");
	expect(() => cents("12.345")).toThrow("at most 2 decimals");
	expect(() => cents("9999999999999999")).toThrow("too large");
	// Whole units and three decimals keep "." and "," as their locales do.
	expect(parseAmount("1,500", currencyOf("JPY")!)).toEqual({ minor: 1500, sign: 0 });
	expect(() => parseAmount("12.5", currencyOf("JPY")!)).toThrow("whole number in JPY");
	expect(parseAmount("1.250", currencyOf("KWD")!)).toEqual({ minor: 1250, sign: 0 });
	expect(parseAmount("1,250", currencyOf("KWD")!)).toEqual({ minor: 1250000, sign: 0 });
});

test("with EUR (de-DE) and BRL (pt-BR) \",\" is the decimal mark and \".\" groups", () => {
	const EUR = currencyOf("EUR")!;
	const eur = (v: string) => parseAmount(v, EUR);
	expect(eur("1.234,56")).toEqual({ minor: 123456, sign: 0 });
	expect(eur("1,5")).toEqual({ minor: 150, sign: 0 });
	expect(eur("-12,30 €")).toEqual({ minor: 1230, sign: -1 });
	expect(eur("€ 9,99")).toEqual({ minor: 999, sign: 0 });
	expect(eur("1.234")).toEqual({ minor: 123400, sign: 0 });
	expect(eur("1.234.567")).toEqual({ minor: 123456700, sign: 0 });
	expect(eur("1 234,56")).toEqual({ minor: 123456, sign: 0 });
	// A single "." that can't group is read as the decimal mark: a plain number works too.
	expect(eur("12.50")).toEqual({ minor: 1250, sign: 0 });
	expect(eur("1234.5")).toEqual({ minor: 123450, sign: 0 });
	expect(() => eur("1,234.56")).toThrow('written as EUR amounts are ("1.234,56")');
	expect(() => eur("1,234")).toThrow("at most 2 decimals");
	expect(() => eur("1,2,3")).toThrow(Invalid);
	expect(parseAmount("R$ 1.234,56", currencyOf("BRL")!)).toEqual({ minor: 123456, sign: 0 });
});

test("with HUF (hu-HU) and SEK (sv-SE) spaces group and \",\" is the decimal mark; CHF (de-CH) groups with apostrophes; INR groups the Indian way", () => {
	const HUF = currencyOf("HUF")!;
	expect(parseAmount("1 234,56 Ft", HUF)).toEqual({ minor: 123456, sign: 0 });
	expect(parseAmount("1\u00a0234,5", HUF)).toEqual({ minor: 123450, sign: 0 });
	expect(parseAmount("12 500", HUF)).toEqual({ minor: 1250000, sign: 0 });
	expect(parseAmount("1.234,56", HUF)).toEqual({ minor: 123456, sign: 0 });
	expect(parseAmount("−1 234,56 kr", currencyOf("SEK")!)).toEqual({ minor: 123456, sign: -1 });
	expect(parseAmount("CHF 1'234.50", currencyOf("CHF")!)).toEqual({ minor: 123450, sign: 0 });
	expect(parseAmount("1’234.50", currencyOf("CHF")!)).toEqual({ minor: 123450, sign: 0 });
	expect(parseAmount("₹12,34,567.89", currencyOf("INR")!)).toEqual({ minor: 123456789, sign: 0 });
});

test("amounts show in the currency's locale, with a real minus sign and a plus for money in; fields show them for editing, and read back", () => {
	expect(money(-123456, USD)).toBe("−$1,234.56");
	expect(money(2000, USD, true)).toBe("+$20.00");
	expect(money(0, USD, true)).toBe("$0.00");
	expect(amountText(-123456, USD)).toBe("-1,234.56");
	const EUR = currencyOf("EUR")!;
	expect(money(-123456, EUR)).toBe("−1.234,56\u00a0€");
	expect(money(2000, EUR, true)).toBe("+20,00\u00a0€");
	expect(amountText(123456, EUR)).toBe("1.234,56");
	const HUF = currencyOf("HUF")!;
	expect(money(123456, HUF)).toBe("1234,56\u00a0Ft");
	expect(money(12_345_678, HUF)).toBe("123\u00a0456,78\u00a0Ft");
	expect(amountText(-12_345_678, HUF)).toBe("-123\u00a0456,78");
	expect(money(-123456, currencyOf("GBP")!)).toBe("−£1,234.56");
	expect(money(123450, currencyOf("CHF")!)).toBe("CHF\u00a01'234.50");
	expect(money(1200, currencyOf("JPY")!)).toBe("￥1,200");
	expect(money(123456789, currencyOf("INR")!)).toBe("₹12,34,567.89");
	expect(money(-123450, currencyOf("AED")!)).toBe("−AED\u00a01,234.50");
	expect(amountText(5, currencyOf("KWD")!)).toBe("0.005");
	// What a field shows reads back as the same amount, in every listed currency.
	for (const c of CURRENCIES) for (const minor of [0, 5, 123_456, -98_765_432]) expect(parseAmount(amountText(minor, c), c)).toEqual({ minor: Math.abs(minor), sign: minor < 0 ? -1 : 0 });
});

test("every listed currency has its locale; one currency.ts doesn't know takes the Mac's", () => {
	for (const c of CURRENCIES) expect(CURRENCY_LOCALES[c.code]).toBe(c.locale);
	expect(currencyOf("XAU", "hu-HU")!.locale).toBe("hu-HU");
	expect(currencyOf("XAU", "en_GB")!.locale).toBe("en-GB");
	expect(currencyOf("usd", "hu-HU")!.locale).toBe("en-US");
});

test("dates are written in English in the order the currency's region writes them, on the Gregorian calendar", () => {
	expect(dateWords("2027-03-03", USD)).toBe("Mar 3, 2027");
	expect(dateWords("2027-03-03", currencyOf("GBP")!)).toBe("3 Mar 2027");
	expect(dateWords("2027-03-03", currencyOf("EUR")!)).toBe("3 Mar 2027");
	expect(dateWords("2027-03-03", currencyOf("HUF")!)).toBe("2027 Mar 3");
	expect(dateWords("2027-03-03", currencyOf("JPY")!)).toBe("2027 Mar 3");
	expect(dateWords("2027-09-30", currencyOf("CAD")!)).toBe("Sep 30, 2027");
	expect(dateWords("2027-03-03", currencyOf("THB")!)).toBe("3 Mar 2027");
	expect(dateWords("2027-03-03", currencyOf("SAR")!)).toMatch(/^(3 Mar 2027|Mar 3, 2027|2027 Mar 3)$/);
	expect(monthWords("2026-12-01", USD)).toBe("December 2026");
	expect(monthWords("2026-12-01", currencyOf("HUF")!)).toBe("2026 December");
	expect(periodWords("2027-01-01", currencyOf("EUR")!)).toBe("Jan 2027");
	// Kept text (a schedule's reference) has one form.
	expect(periodWords("2027-01-01", undefined)).toBe("Jan 2027");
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


// ── charts and ledger accounts ──

test("a new Money has the person's chart with its system accounts and default categories, once", () => {
	const charts = m.charts();
	expect(charts.map((c) => [c.name, c.entity, c.entityName])).toEqual([["Personal", null, "Me"]]);
	m.seed();
	expect(m.charts()).toHaveLength(1);
	const all = m.ledgers();
	expect(all.filter((l) => l.system).map((l) => [l.name, l.type])).toEqual([
		["Uncategorized income", "income"],
		["Uncategorized expenses", "expense"],
		["Opening balances", "equity"],
		["Between charts", "equity"],
	]);
	const cats = m.categories();
	expect(cats.length).toBe(DEFAULT_CATEGORIES.reduce((n, c) => n + 1 + (c.children?.length ?? 0), 0));
	expect(cats.slice(0, 5).map((c) => c.name)).toEqual(["Salary", "Interest", "Gifts received", "Other income", "Home"]);
	expect([...m.ledgerLabels(cats).values()].slice(4, 6)).toEqual(["Home", "Home: Rent or mortgage"]);
});

test("charts: one per reporting entity, each with its own ledger accounts; labels name the chart once there are several", () => {
	const acme = m.addChart({ name: "Acme Ltd", entity: "42", entityName: "Acme Ltd" });
	expect(m.charts().map((c) => c.name)).toEqual(["Personal", "Acme Ltd"]);
	expect(() => m.addChart({ name: "acme ltd" })).toThrow("There's a chart of accounts named Acme Ltd already.");
	expect(() => m.addChart({ name: "Other", entity: "42" })).toThrow("Acme Ltd keeps that reporting entity's books already: one chart of accounts per reporting entity.");
	expect(() => m.addChart({ name: "Bad", entity: "not-an-id" })).toThrow("isn't one of World's");
	expect(m.categories(acme.id).map((l) => l.name)).toContain("Salaries");
	const labels = m.ledgerLabels();
	expect(labels.get(category("Groceries"))).toBe("Food: Groceries · Personal");
	// A label with or without its chart, or a name the chart has once.
	expect(m.categoryNamed("Food: Groceries")!.id).toBe(category("Food: Groceries · Personal"));
	expect(m.categoryNamed("Taxes")).toBeUndefined();
	expect(m.categoryNamed("Taxes", acme.id)!.chart).toBe(acme.id);
	expect(m.moveChart(acme.id, true)).toEqual({ from: 2, to: 1 });
	expect(m.charts()[0].name).toBe("Acme Ltd");
	// An unused chart can be deleted; the last one can't.
	expect(m.deleteChart(acme.id)!.name).toBe("Acme Ltd");
	expect(m.ledgers().every((l) => l.chart === personal())).toBe(true);
	expect(() => m.deleteChart(personal())).toThrow("only chart");
	const used = m.addChart({ name: "Used Ltd" });
	m.addAccount({ name: "Used checking", chart: used.id });
	expect(() => m.deleteChart(used.id)).toThrow("It has 1 financial account: delete them first.");
});

test("categories: groups one level deep and of one type, unique among siblings; system and account ledgers can only be renamed", () => {
	const home = category("Home");
	const pets = m.addLedger({ chart: personal(), name: "Pets", parent: home });
	expect(pets.type).toBe("expense");
	expect(() => m.addLedger({ chart: personal(), name: "Vet", parent: pets.id })).toThrow("Pets is under a parent account itself: ledger accounts are one level deep.");
	expect(() => m.addLedger({ chart: personal(), name: "utilities", parent: home })).toThrow("There's a ledger account named Utilities under Home already.");
	expect(() => m.addLedger({ chart: personal(), name: "Bonus", type: "income", parent: home })).toThrow("Home is an expense ledger account.");
	expect(() => m.addLedger({ chart: personal(), name: "House", type: "asset" })).toThrow("income or expense");
	m.changeLedger(category("Food"), { type: "income" });
	expect(m.ledger(category("Groceries"))!.type).toBe("income");
	const opening = m.systemLedger(personal(), "opening");
	expect(() => m.changeLedger(opening.id, { type: "income" })).toThrow("can be renamed");
	expect(m.changeLedger(opening.id, { name: "Starting balances" })!.after.name).toBe("Starting balances");
	expect(m.moveLedger(category("Interest"), true)).toEqual({ from: 2, to: 1 });
	expect(m.moveLedger(category("Interest"), true)).toBeUndefined();
});

test("deleting a category moves its postings to another, or to uncategorized by their sign, and its counterparties' default", () => {
	const a = checking();
	const groceries = category("Groceries");
	const grocer = m.addCounterparty({ name: "Greenleaf Market", ledger: groceries });
	const spend = m.addTransaction({ account: a.id, amount: -4_520, date: "2026-12-03", category: groceries, counterparty: grocer.id });
	const refund = m.addTransaction({ account: a.id, amount: 500, date: "2026-12-04", category: groceries });
	m.deleteLedger(groceries, category("Food"));
	expect(lines(spend)[1]).toEqual(["Food", 4_520]);
	expect(m.counterparty(grocer.id)!.ledger).toBe(category("Food"));
	const gone = m.deleteLedger(category("Food"))!;
	expect(gone.entries).toHaveLength(2);
	expect(lines(spend)[1]).toEqual(["Uncategorized expenses", 4_520]);
	expect(lines(refund)[1]).toEqual(["Uncategorized income", -500]);
	expect(m.counterparty(grocer.id)!.ledger).toBeNull();
	expect(() => m.deleteLedger(m.systemLedger(personal(), "between").id)).toThrow("can't be deleted");
});

// ── financial accounts ──

test("a financial account is metadata on its asset or liability ledger account, with a balanced opening entry", () => {
	const a = checking();
	expect(a).toMatchObject({ name: "Everyday checking", kind: "checking", opened: "2026-11-01", chart: personal(), archived: false });
	expect(m.ledger(a.ledger)).toMatchObject({ name: "Everyday checking", type: "asset", chart: personal() });
	expect(lines(m.openingEntry(a.id))).toEqual([["Everyday checking", 100_000], ["Opening balances", -100_000]]);
	expect(m.opening(a.id)).toBe(100_000);
	const card = m.addAccount({ name: "Visa card", kind: "credit", opening: -30_000, opened: "2026-11-01" });
	expect(m.ledger(card.ledger)!.type).toBe("liability");
	expect(() => m.addAccount({ name: " everyday  CHECKING " })).toThrow("There's a financial account named Everyday checking already.");
	expect(() => m.addAccount({ name: "Card", kind: "bitcoin" as never })).toThrow("A financial account is checking, savings, credit card, cash, loan or other.");
	expect(() => m.addAccount({ name: "Card", opened: "2026-12-20" })).toThrow("can't be after today");
	expect(m.addAccount({ name: "Wallet" }).opened).toBe("2026-12-19");
	expect(m.openingEntry(m.accountNamed("wallet")!.id)).toBeUndefined();
	// The opening balance and date change the opening entry; zero removes it.
	m.changeAccount(a.id, { opening: 120_000, opened: "2026-10-15" });
	expect(m.openingEntry(a.id)).toMatchObject({ date: "2026-10-15" });
	expect(m.opening(a.id)).toBe(120_000);
	m.changeAccount(a.id, { opening: 0 });
	expect(m.openingEntry(a.id)).toBeUndefined();
	// Its kind retypes its ledger account; its name renames it.
	m.changeAccount(card.id, { kind: "loan", name: "Car loan" });
	expect(m.ledger(card.ledger)).toMatchObject({ name: "Car loan", type: "liability" });
	const same = m.changeAccount(card.id, { notes: "" })!;
	expect(same.after).toBe(same.before);
});

test("an account moves to another chart only before it has transactions; then it is archived, not deleted", () => {
	const acme = m.addChart({ name: "Acme Ltd" });
	const a = checking();
	m.changeAccount(a.id, { chart: acme.id });
	expect(m.account(a.id)!.chart).toBe(acme.id);
	expect(lines(m.openingEntry(a.id))).toEqual([["Everyday checking", 100_000], ["Opening balances", -100_000]]);
	expect(m.ledger(m.openingEntry(a.id)!.postings[1].ledger)!.chart).toBe(acme.id);
	m.addTransaction({ account: a.id, amount: -1_000, date: "2026-12-01" });
	expect(() => m.changeAccount(a.id, { chart: personal() })).toThrow("it stays in that chart");
	expect(() => m.deleteAccount(a.id)).toThrow("archive it instead");
	expect(() => m.changeAccount(a.id, { opened: "2026-12-05" })).toThrow("its opening date can't be after that");
	const wallet = m.addAccount({ name: "Wallet", opening: 5_000 });
	expect(m.deleteAccount(wallet.id)!.name).toBe("Wallet");
	expect(m.ledger(wallet.ledger)).toBeUndefined();
	expect(m.openingEntry(wallet.id)).toBeUndefined();
});

test("balances: the opening entry and every posting; cleared counts the cleared ones; each chart totals its open accounts", () => {
	const a = checking();
	const card = m.addAccount({ name: "Visa card", kind: "credit", opening: -30_000, opened: "2026-11-01" });
	m.addTransaction({ account: a.id, amount: -4_520, date: "2026-12-01", cleared: true });
	m.addTransaction({ account: a.id, amount: 250_000, date: "2026-12-02" });
	m.addTransaction({ account: card.id, amount: -1_000, date: "2026-12-03" });
	expect(m.balance(a.id)).toEqual({ balance: 345_480, cleared: 95_480, count: 2 });
	expect(m.chartTotals().get(personal())).toEqual({ balance: 345_480 - 31_000, cleared: 95_480 - 30_000 });
	m.changeAccount(card.id, { archived: true });
	expect(m.chartTotals().get(personal())!.balance).toBe(345_480);
	const [later, earlier] = m.entriesOf(a.id);
	expect(m.runningBalances(a.id)).toEqual(new Map([[earlier.id, 95_480], [later.id, 345_480]]));
	expect(() => m.addTransaction({ account: card.id, amount: -100 })).toThrow("Visa card is archived");
});

// ── journal entries ──

test("an entry is money that moved: today or earlier, not before an account opened, postings balancing in each chart", () => {
	const a = checking();
	const groceries = category("Groceries");
	expect(() => m.addTransaction({ account: a.id, amount: -100, date: "2026-12-20" })).toThrow("can't be after today");
	expect(() => m.addTransaction({ account: a.id, amount: -100, date: "2026-10-01" })).toThrow("opened on Nov 1, 2026");
	expect(() => m.addTransaction({ account: a.id, amount: 0 })).toThrow("can't be zero");
	expect(() => m.addEntry({ postings: [{ ledger: a.ledger, amount: -100 }, { ledger: groceries, amount: 90 }] })).toThrow("don't balance");
	expect(() => m.addEntry({ postings: [{ ledger: groceries, amount: 100 }, { ledger: category("Salary"), amount: -100 }] })).toThrow("A journal entry moves money in or out of one of your financial accounts.");
	const e = m.addTransaction({ account: a.id, amount: -4_520, date: "2026-12-03", category: groceries });
	expect(lines(e)).toEqual([["Everyday checking", -4_520], ["Groceries", 4_520]]);
	expect(m.shape(e)).toBe("simple");
	expect(m.store.revisions(e.id)[0].validFrom).toBe("2026-12-03");
	// Without a category: uncategorized expenses for money out, income for money in.
	expect(lines(m.addTransaction({ account: a.id, amount: -100 }))[1]).toEqual(["Uncategorized expenses", 100]);
	expect(lines(m.addTransaction({ account: a.id, amount: 100 }))[1]).toEqual(["Uncategorized income", -100]);
	const acme = m.addChart({ name: "Acme" });
	expect(() => m.addTransaction({ account: a.id, amount: -100, category: m.categoryNamed("Salaries", acme.id)!.id })).toThrow("is in Acme");
});

test("the register: amount, category, account and cleared change the entry and keep it balanced", () => {
	const a = checking();
	const savings = m.addAccount({ name: "Savings", kind: "savings", opened: "2026-11-01" });
	const e = m.addTransaction({ account: a.id, amount: -1_000, date: "2026-12-03" });
	m.setAmount(e.id, 1, 2_500);
	expect(lines(e)).toEqual([["Everyday checking", 2_500], ["Uncategorized income", -2_500]]);
	m.setCategory(e.id, category("Salary"));
	m.setAmount(e.id, 1, -300);
	expect(lines(e)).toEqual([["Everyday checking", -300], ["Salary", 300]]);
	m.setAccount(e.id, 1, savings.id);
	m.setCleared(e.id, 1, true);
	expect(m.entry(e.id)!.postings[0]).toMatchObject({ ledger: savings.ledger, cleared: true });
	expect(m.store.revisions(e.id).length).toBe(6);
	const same = m.changeEntry(e.id, { notes: "" })!;
	expect(same.after).toBe(same.before);
});

test("splits: added, changed and removed on the entry seen from an account, which takes up their amounts", () => {
	const a = checking();
	const savings = m.addAccount({ name: "Savings", kind: "savings", opened: "2026-11-01" });
	const e = m.addTransaction({ account: a.id, amount: -12_000, date: "2026-12-03", category: category("Groceries") });
	m.addSplit(e.id, 1, { ledger: category("Home: Repairs"), amount: 3_000, memo: "Paint" });
	expect(lines(e)).toEqual([["Everyday checking", -15_000], ["Groceries", 12_000], ["Repairs", 3_000]]);
	expect(m.shape(m.entry(e.id)!)).toBe("split");
	m.changeSplit(e.id, 1, 2, { amount: 9_000 });
	expect(lines(e)).toEqual([["Everyday checking", -12_000], ["Groceries", 9_000], ["Repairs", 3_000]]);
	// A split to another account is part of a transfer.
	m.addSplit(e.id, 1, { ledger: savings.ledger, amount: 1_000 });
	expect(m.balance(savings.id).balance).toBe(1_000);
	expect(() => m.addSplit(e.id, 1, { ledger: savings.ledger, amount: 5 })).toThrow("Savings is in it already");
	expect(() => m.addSplit(e.id, 1, { ledger: m.systemLedger(personal(), "opening").id, amount: 5 })).toThrow("A posting is an income or expense ledger account or one of your financial accounts.");
	// Changing the total puts the difference on an uncategorized split.
	m.setAmount(e.id, 1, -14_000);
	expect(lines(e).at(-1)).toEqual(["Uncategorized expenses", 1_000]);
	m.setAmount(e.id, 1, -13_000);
	expect(lines(e).map((l) => l[0])).not.toContain("Uncategorized expenses");
	m.removeSplit(e.id, 1, 3);
	expect(lines(e)).toEqual([["Everyday checking", -10_000], ["Groceries", 9_000], ["Savings", 1_000]]);
	m.removeSplit(e.id, 1, 4);
	expect(() => m.removeSplit(e.id, 1, 2)).toThrow("It is the only posting: change it instead.");
});

test("a transfer in one chart is two postings; changing it keeps them equal and opposite", () => {
	const a = checking();
	const savings = m.addAccount({ name: "Savings", kind: "savings", opened: "2026-11-01" });
	const wallet = m.addAccount({ name: "Wallet", kind: "cash", opened: "2026-11-01" });
	const t = m.addTransfer({ from: a.id, to: savings.id, amount: 50_000, date: "2026-12-01", cleared: true });
	expect(lines(t)).toEqual([["Everyday checking", -50_000], ["Savings", 50_000]]);
	expect(m.shape(t)).toBe("transfer");
	expect(m.perspective(t).ledger).toBe(a.ledger);
	expect(m.perspective(t, [savings.id]).ledger).toBe(savings.ledger);
	m.changeTransfer(t.id, { to: wallet.id, amount: 6_000, notes: "Cash" });
	expect(lines(t)).toEqual([["Everyday checking", -6_000], ["Wallet", 6_000]]);
	expect(() => m.changeTransfer(t.id, { to: a.id })).toThrow("A transfer moves money between two financial accounts: choose another one.");
	expect(() => m.addTransfer({ from: a.id, to: a.id, amount: 1 })).toThrow("A transfer moves money between two financial accounts: choose another one.");
});

test("a transfer across charts posts in both, each balanced by its own counter-account (Between charts unless chosen)", () => {
	const a = checking();
	const acme = m.addChart({ name: "Acme Ltd", entityName: "Acme Ltd" });
	const business = m.addAccount({ name: "Acme checking", chart: acme.id, opening: 900_000, opened: "2026-11-01" });
	// Paying yourself a salary from the company: an expense in its books, income in yours.
	const t = m.addTransfer({ from: business.id, to: a.id, amount: 400_000, date: "2026-12-01", fromBooked: m.categoryNamed("Salaries", acme.id)!.id, toBooked: category("Salary") });
	expect(lines(t)).toEqual([["Acme checking", -400_000], ["Everyday checking", 400_000], ["Salaries", 400_000], ["Salary", -400_000]]);
	expect(m.shape(t)).toBe("transfer");
	expect(m.crossChart(t)).toBe(true);
	const plain = m.addTransfer({ from: a.id, to: business.id, amount: 10_000, date: "2026-12-02" });
	expect(lines(plain)).toEqual([["Everyday checking", -10_000], ["Acme checking", 10_000], ["Between charts", 10_000], ["Between charts", -10_000]]);
	expect(m.ledger(m.entry(plain.id)!.postings[2].ledger)!.chart).toBe(personal());
	// Its amount moves all four; each chart keeps what it booked it as.
	m.setAmount(t.id, 2, 350_000);
	expect(lines(t)).toEqual([["Acme checking", -350_000], ["Everyday checking", 350_000], ["Salaries", 350_000], ["Salary", -350_000]]);
	m.changeTransfer(t.id, { amount: 300_000, toBooked: category("Other income") });
	expect(lines(t)).toEqual([["Acme checking", -300_000], ["Everyday checking", 300_000], ["Salaries", 300_000], ["Other income", -300_000]]);
	expect(() => m.changeTransfer(t.id, { fromBooked: category("Groceries") })).toThrow("Choose a ledger account of Acme Ltd");
	// Into one chart, its counter-postings go.
	const savings = m.addAccount({ name: "Savings", opened: "2026-11-01" });
	m.changeTransfer(t.id, { from: savings.id });
	expect(lines(t)).toEqual([["Savings", -300_000], ["Everyday checking", 300_000]]);
	expect(m.balance(business.id).balance).toBe(900_000 + 10_000);
	expect(() => m.setAccount(plain.id, 1, business.id)).toThrow("is in Acme Ltd");
});

test("entries list newest first; deleting one takes its attribution, settlements and receipt links", () => {
	const a = checking();
	const first = m.addTransaction({ account: a.id, amount: -100, date: "2026-12-01" });
	const second = m.addTransaction({ account: a.id, amount: -200, date: "2026-12-01" });
	const older = m.addTransaction({ account: a.id, amount: -300, date: "2026-11-20" });
	expect(m.entries().map((e) => e.id)).toEqual([second.id, first.id, older.id]);
	m.replaceAttribution(first.id, 2, [{ ...unclassified(100), unclassified: false }]);
	m.addDocument({ entry: first.id, path: "/tmp/r.pdf" });
	m.deleteEntry(first.id);
	expect(m.attributionsOf(first.id)).toEqual([]);
	expect(m.documentsOf({ entry: first.id })).toEqual([]);
	expect(() => m.deleteEntry(m.openingEntry(a.id)!.id)).toThrow("An opening balance is changed on its financial account.");
});

// ── attribution ──

test("attribution: portions sum to the posting with its sign; replacing a set is one revision; unclassified is explicit", () => {
	const a = checking();
	const e = m.addTransaction({ account: a.id, amount: -12_000, date: "2026-12-03", category: category("Car upkeep") });
	expect(m.portions(e.id, 2)).toEqual([unclassified(12_000)]);
	expect(m.unclassifiedIn(m.entry(e.id)!)).toBe(true);
	const car = { subject: "7", subjectName: "Blue hatchback", context: "9", contextName: "Car insurance", unclassified: false };
	m.replaceAttribution(e.id, 2, [{ ...car, amount: 9_000 }, unclassified(3_000)]);
	expect(() => m.replaceAttribution(e.id, 2, [{ ...car, amount: 9_000 }])).toThrow("The portions add up to $90.00, not the posting's $120.00.");
	expect(() => m.replaceAttribution(e.id, 2, [{ ...car, amount: 13_000 }, unclassified(-1_000)])).toThrow("the posting's sign");
	expect(() => m.replaceAttribution(e.id, 2, [{ ...car, subject: "x", amount: 12_000 }])).toThrow("isn't one of World's");
	const record = m.attributionRecord(e.id, 2)!;
	expect(m.store.revisions(record.id)).toHaveLength(1);
	// A stale revision is refused; a fresh one replaces the set whole.
	expect(() => m.replaceAttribution(e.id, 2, [{ ...car, amount: 12_000 }], 0)).toThrow("changed meanwhile");
	m.replaceAttribution(e.id, 2, [{ ...car, amount: 12_000 }], 1);
	expect(m.store.revisions(record.id)).toHaveLength(2);
	expect(m.unclassifiedIn(m.entry(e.id)!)).toBe(false);
	// Classified about nothing in particular is not unclassified.
	m.setPortion(e.id, 2, 0, { subject: null, context: null, unclassified: false });
	expect(m.portions(e.id, 2)[0]).toMatchObject({ subject: null, context: null, unclassified: false, subjectName: "" });
	m.setPortion(e.id, 2, 0, { subject: "7", subjectName: "Blue hatchback" });
	expect(m.portions(e.id, 2)[0].unclassified).toBe(false);
	m.setPortion(e.id, 2, 0, { subject: null });
	expect(m.portions(e.id, 2)[0].unclassified).toBe(true);
});

test("portions split off and merge back; a posting's new amount is taken up by its set", () => {
	const a = checking();
	const e = m.addTransaction({ account: a.id, amount: -12_000, date: "2026-12-03", category: category("Car upkeep"), attribution: { subject: "7", subjectName: "Blue hatchback", context: null, contextName: "", unclassified: false } });
	m.splitPortion(e.id, 2, 0, { amount: 2_000, subject: "8", subjectName: "Pepper" });
	expect(m.portions(e.id, 2).map((p) => [p.subjectName, p.amount])).toEqual([["Blue hatchback", 10_000], ["Pepper", 2_000]]);
	expect(() => m.splitPortion(e.id, 2, 1, { amount: 2_000 })).toThrow("less than");
	m.setAmount(e.id, 1, -15_000);
	expect(m.portions(e.id, 2).map((p) => [p.subjectName || "?", p.amount, p.unclassified])).toEqual([["Blue hatchback", 10_000, false], ["Pepper", 2_000, false], ["?", 3_000, true]]);
	m.setAmount(e.id, 1, -11_000);
	expect(m.portions(e.id, 2).map((p) => p.amount)).toEqual([10_000, 1_000]);
	m.removePortion(e.id, 2, 1);
	expect(m.portions(e.id, 2).map((p) => p.amount)).toEqual([11_000]);
	expect(() => m.removePortion(e.id, 2, 0)).toThrow("only portion");
	// A flipped sign flips the set; a posting that goes takes its set.
	expect(rescale([{ ...unclassified(-60), unclassified: false }, unclassified(-40)], 80)).toEqual([{ ...unclassified(60), unclassified: false }, unclassified(20)]);
	m.addSplit(e.id, 1, { ledger: category("Fuel"), amount: 500 });
	m.replaceAttribution(e.id, 3, [{ ...unclassified(500), unclassified: false }]);
	m.removeSplit(e.id, 1, 3);
	expect(m.attributionRecord(e.id, 3)).toBeUndefined();
});

// ── counterparties and documents ──

test("counterparties have unique names, a default category and an optional World thing; deleting one keeps its entries", () => {
	const a = checking();
	const c = m.addCounterparty({ name: "Northside Garage", ledger: category("Car upkeep"), subject: "5", subjectName: "Northside Garage" });
	expect(() => m.addCounterparty({ name: "northside  garage" })).toThrow("There's a counterparty named Northside Garage already.");
	expect(() => m.addCounterparty({ name: "X", ledger: m.systemLedger(personal(), "opening").id })).toThrow("That ledger account is no longer here.");
	const e = m.addTransaction({ account: a.id, amount: -100, counterparty: c.id });
	expect(m.deleteCounterparty(c.id)!.entries.map((x) => x.id)).toEqual([e.id]);
	expect(m.entry(e.id)!.counterparty).toBeNull();
	const d = m.addCounterparty({ name: "Client" });
	m.addObligation({ chart: personal(), creditor: { kind: "entity" }, debtor: { kind: "counterparty", id: d.id }, due: "2027-01-01", amount: 100 });
	expect(() => m.deleteCounterparty(d.id)).toThrow("It is a party to a monetary obligation: delete it first.");
});

test("documents link to the person's files where they are, on an entry or an obligation; paths are made absolute", () => {
	const a = checking();
	const e = m.addTransaction({ account: a.id, amount: -100 });
	expect(checkPath("~/Documents/r.pdf")).toBe(join(homedir(), "Documents/r.pdf"));
	expect(checkPath("file:///tmp/r.pdf")).toBe("/tmp/r.pdf");
	expect(() => checkPath("Documents/r.pdf")).toThrow("full path");
	const d = m.addDocument({ entry: e.id, path: "~/Receipts/Groceries.pdf" });
	expect(d).toMatchObject({ title: "Groceries.pdf", path: join(homedir(), "Receipts/Groceries.pdf"), obligation: null });
	expect(m.shownPath(d)).toBe("~/Receipts/Groceries.pdf");
	const sample = m.addDocument({ entry: e.id, path: "Sample receipts/x.txt" }, { inData: true });
	expect(m.filePath(sample)).toBe(join(dir, "Sample receipts/x.txt"));
	expect(m.shownPath(sample)).toBe("Money data/Sample receipts/x.txt");
	expect(m.receiptCounts().get(e.id)).toBe(2);
	expect(() => m.addDocument({ path: "/tmp/x" })).toThrow("A document is linked to a journal entry or a monetary obligation.");
});

// ── obligations ──

function invoices() {
	const a = checking();
	const client = m.addCounterparty({ name: "Harbor Clinic" });
	const landlord = m.addCounterparty({ name: "Lakeside Property" });
	const issued = m.addObligation({ chart: personal(), creditor: { kind: "entity" }, debtor: { kind: "counterparty", id: client.id }, reference: "INV-001", due: "2026-12-31", amount: 200_000 });
	const received = m.addObligation({ chart: personal(), creditor: { kind: "counterparty", id: landlord.id }, debtor: { kind: "entity" }, reference: "Rent December", due: "2026-12-01", amount: 140_000 });
	return { a, client, landlord, issued, received };
}

test("an obligation is between the chart's reporting entity and a counterparty; outstanding and status are derived", () => {
	const { client, issued, received } = invoices();
	expect(m.direction(issued)).toBe("receivable");
	expect(m.direction(received)).toBe("payable");
	expect(m.obligationTitle(issued)).toBe("Harbor Clinic · INV-001");
	expect(m.status(issued)).toBe("open");
	expect(m.status(received)).toBe("overdue");
	expect(m.outstanding(issued)).toBe(200_000);
	expect(() => m.addObligation({ chart: personal(), creditor: { kind: "entity" }, debtor: { kind: "entity" }, due: "2027-01-01", amount: 1 })).toThrow("A monetary obligation is between the reporting entity of its chart of accounts and a counterparty.");
	expect(() => m.addObligation({ chart: personal(), creditor: { kind: "entity" }, debtor: { kind: "counterparty", id: client.id }, due: "2027-01-01", amount: 0 })).toThrow("more than zero");
	m.changeObligation(issued.id, { void: true });
	expect(m.status(m.obligation(issued.id)!)).toBe("void");
	expect(m.store.revisions(issued.id)).toHaveLength(2);
});

test("settlements apply cash postings partly and many-to-many, within what's left of each and what's outstanding", () => {
	const { a, client, issued, received } = invoices();
	const second = m.addObligation({ chart: personal(), creditor: { kind: "entity" }, debtor: { kind: "counterparty", id: client.id }, reference: "INV-002", due: "2027-01-31", amount: 50_000 });
	const receipt = m.addTransaction({ account: a.id, amount: 180_000, date: "2026-12-10", counterparty: client.id, category: category("Other income") });
	const rent = m.addTransaction({ account: a.id, amount: -140_000, date: "2026-12-02" });
	expect(m.settleCandidates(m.obligation(issued.id)!).map((c) => c.entry.id)).toEqual([receipt.id]);
	m.settle({ obligation: issued.id, entry: receipt.id, posting: 1, amount: 150_000 });
	expect(m.status(m.obligation(issued.id)!)).toBe("partly");
	expect(m.outstanding(m.obligation(issued.id)!)).toBe(50_000);
	expect(m.capacity(receipt.id, 1)).toBe(30_000);
	expect(() => m.settle({ obligation: second.id, entry: receipt.id, posting: 1, amount: 40_000 })).toThrow("Only $300.00 of that journal entry is left to apply.");
	m.settle({ obligation: second.id, entry: receipt.id, posting: 1, amount: 30_000 });
	expect(() => m.settle({ obligation: issued.id, entry: receipt.id, posting: 2, amount: 1 })).toThrow("A monetary obligation is settled by money in or out of one of your financial accounts.");
	expect(() => m.settle({ obligation: received.id, entry: receipt.id, posting: 1, amount: 1 })).toThrow("settle it with money out");
	const later = m.addTransaction({ account: a.id, amount: 60_000, date: "2026-12-12" });
	expect(() => m.settle({ obligation: issued.id, entry: later.id, posting: 1, amount: 60_000 })).toThrow("Only $500.00 is outstanding: record more as an adjustment, or apply less.");
	m.settle({ obligation: issued.id, entry: later.id, posting: 1, amount: 50_000 });
	expect(m.status(m.obligation(issued.id)!)).toBe("paid");
	m.settle({ obligation: received.id, entry: rent.id, posting: 1, amount: 140_000 });
	expect(m.status(m.obligation(received.id)!)).toBe("paid");
	// A settled posting can't go below what it settles; deleting its entry takes its settlements.
	expect(() => m.setAmount(receipt.id, 1, 100_000)).toThrow("It settles Harbor Clinic · INV-001");
	m.deleteEntry(later.id);
	expect(m.status(m.obligation(issued.id)!)).toBe("partly");
	expect(() => m.changeObligation(issued.id, { amount: 100_000 })).toThrow("$1,500.00 of it is settled: its amount can't be less.");
});

test("adjustments are signed changes to the claim; outstanding can't go below zero", () => {
	const { a, issued } = invoices();
	m.adjust({ obligation: issued.id, amount: -20_000, date: "2026-12-05", reason: "Agreed repair credit" });
	expect(m.outstanding(m.obligation(issued.id)!)).toBe(180_000);
	const receipt = m.addTransaction({ account: a.id, amount: 180_000, date: "2026-12-10" });
	m.settle({ obligation: issued.id, entry: receipt.id, posting: 1, amount: 180_000 });
	expect(m.status(m.obligation(issued.id)!)).toBe("paid");
	expect(() => m.adjust({ obligation: issued.id, amount: -1 })).toThrow("below zero");
	const [credit] = m.adjustmentsOf(issued.id);
	m.removeAdjustment(credit.id);
	expect(m.outstanding(m.obligation(issued.id)!)).toBe(20_000);
	const fee = m.adjust({ obligation: issued.id, amount: 1_500, reason: "Late fee" });
	expect(m.outstanding(m.obligation(issued.id)!)).toBe(21_500);
	const rest = m.addTransaction({ account: a.id, amount: 21_500, date: "2026-12-11" });
	m.settle({ obligation: issued.id, entry: rest.id, posting: 1, amount: 21_500 });
	expect(() => m.removeAdjustment(fee.id)).toThrow("more would be settled than owed");
	m.deleteObligation(issued.id);
	expect(m.settlementsOfEntry(receipt.id)).toEqual([]);
});
