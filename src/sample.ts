// Fictional charts, accounts, counterparties, transactions and obligations a sandboxed profile
// starts with (ToolBelt's sandbox mode), so a developer or a demo sees full screens. Never the
// person's own data. Amounts are in US dollars (major units); days count back from today.

import type { AccountKind } from "./model";

/** The currency every sample chart keeps its books in, whatever the person's currency: amounts below are US dollars. */
export const SAMPLE_CURRENCY = "USD";

/** Charts besides the person's own, each with a business's default categories. */
export const SAMPLE_CHARTS: { name: string }[] = [{ name: "Northwind Studio Ltd" }];

/** Financial accounts, by chart (the person's unless given), with their opening balance and how many days ago they opened. */
export const SAMPLE_ACCOUNTS: { name: string; kind: AccountKind; chart?: string; opening: number; daysAgo: number; notes?: string; archived?: boolean }[] = [
	{ name: "Everyday checking", kind: "checking", opening: 2450, daysAgo: 75, notes: "Harbor Bank, account ending 4471 (fictional)." },
	{ name: "Rainy-day savings", kind: "savings", opening: 6000, daysAgo: 75 },
	{ name: "Visa card", kind: "credit", opening: -320.4, daysAgo: 75, notes: "Statement closes on the 20th." },
	{ name: "Wallet", kind: "cash", opening: 80, daysAgo: 75 },
	{ name: "Index fund account", kind: "brokerage", opening: 14_250, daysAgo: 75, notes: "Fernway Investing (fictional)." },
	{ name: "Acme 401(k)", kind: "retirement", opening: 38_600, daysAgo: 75, notes: "From Acme Robotics; rolled over next year." },
	{ name: "Car loan", kind: "loan", opening: -8900, daysAgo: 75, notes: "Northside Credit Union, 48 months." },
	{ name: "Old student account", kind: "checking", opening: 0, daysAgo: 75, archived: true },
	{ name: "Studio current account", kind: "checking", chart: "Northwind Studio Ltd", opening: 12_400, daysAgo: 75, notes: "Harbor Bank business account (fictional)." },
];

/** Counterparties, with their default category by label in a chart (the person's unless given). */
export const SAMPLE_COUNTERPARTIES: { name: string; category?: string; chart?: string; notes?: string }[] = [
	{ name: "Greenleaf Market", category: "Food: Groceries" },
	{ name: "Lakeside Property Management", category: "Home: Rent or mortgage" },
	{ name: "Brightwater Utilities", category: "Home: Utilities" },
	{ name: "Northside Garage", category: "Transport: Car upkeep" },
	{ name: "Quill & Ink Café", category: "Food: Eating out" },
	{ name: "Streamly", category: "Subscriptions" },
	{ name: "Acme Robotics Ltd", category: "Salary", notes: "Former employer: paid on the 25th." },
	{ name: "Northside Credit Union", category: "Fees & interest" },
	{ name: "Bluefin Design Co", category: "Sales", chart: "Northwind Studio Ltd", notes: "Studio client since spring." },
	{ name: "Pixelworks Cloud", category: "Software & services", chart: "Northwind Studio Ltd" },
];

/**
 * Transactions: account and counterparty by name, category by label (else the counterparty's),
 * amount signed as the account sees it. `id` names one for splits, attribution, settlements and receipts.
 */
export const SAMPLE_TRANSACTIONS: { id?: string; account: string; counterparty?: string; category?: string; amount: number; daysAgo: number; cleared?: boolean; notes?: string }[] = [
	{ account: "Everyday checking", counterparty: "Acme Robotics Ltd", amount: 3850, daysAgo: 55, cleared: true },
	{ account: "Everyday checking", counterparty: "Lakeside Property Management", amount: -1400, daysAgo: 52, cleared: true },
	{ account: "Everyday checking", counterparty: "Brightwater Utilities", amount: -86.32, daysAgo: 48, cleared: true },
	{ id: "groceries", account: "Visa card", counterparty: "Greenleaf Market", amount: -112.65, daysAgo: 45, cleared: true },
	{ account: "Visa card", counterparty: "Quill & Ink Café", amount: -14.8, daysAgo: 41, cleared: true },
	{ account: "Visa card", counterparty: "Streamly", amount: -11.99, daysAgo: 38, cleared: true },
	{ account: "Wallet", counterparty: "Quill & Ink Café", amount: -6.5, daysAgo: 34 },
	{ account: "Car loan", counterparty: "Northside Credit Union", amount: -28.4, daysAgo: 30, cleared: true, notes: "Interest." },
	{ account: "Everyday checking", counterparty: "Lakeside Property Management", amount: -1400, daysAgo: 22, cleared: true },
	{ id: "market", account: "Visa card", counterparty: "Greenleaf Market", amount: -94.18, daysAgo: 16, cleared: true },
	{ id: "garage", account: "Visa card", counterparty: "Northside Garage", amount: -245, daysAgo: 12, notes: "Oil change and winter tyres on." },
	{ account: "Everyday checking", counterparty: "Brightwater Utilities", amount: -79.9, daysAgo: 9 },
	{ account: "Visa card", counterparty: "Greenleaf Market", amount: -61.37, daysAgo: 4 },
	{ account: "Visa card", counterparty: "Greenleaf Market", amount: 12.5, daysAgo: 3, notes: "Refund: returned the broken kettle." },
	{ account: "Wallet", counterparty: "Quill & Ink Café", amount: -4.75, daysAgo: 1 },
	{ account: "Rainy-day savings", category: "Interest", amount: 9.84, daysAgo: 2, cleared: true },
	{ id: "bluefin-1", account: "Studio current account", counterparty: "Bluefin Design Co", amount: 2000, daysAgo: 10, cleared: true, notes: "First part of INV-1042." },
	{ id: "pixelworks", account: "Studio current account", counterparty: "Pixelworks Cloud", amount: -89, daysAgo: 20, cleared: true },
];

/** Splits added to a transaction: category by label, amount as booked to it (positive is an expense), taken from the account's side. */
export const SAMPLE_SPLITS: { transaction: string; category: string; amount: number; memo?: string }[] = [
	{ transaction: "market", category: "Shopping", amount: 24.5, memo: "Kitchen towels and a lamp" },
	{ transaction: "garage", category: "Transport: Fuel", amount: 45, memo: "Topped up while there" },
];

/**
 * Transfers between accounts, by name. Across charts, `fromBooked`/`toBooked` name the category
 * each chart records it as (else each chart's Between charts): paying yourself a salary.
 */
export const SAMPLE_TRANSFERS: { from: string; to: string; amount: number; daysAgo: number; cleared?: boolean; notes?: string; fromBooked?: string; toBooked?: string }[] = [
	{ from: "Everyday checking", to: "Car loan", amount: 310, daysAgo: 30, cleared: true, notes: "Monthly car loan payment." },
	{ from: "Everyday checking", to: "Rainy-day savings", amount: 500, daysAgo: 24, cleared: true },
	{ from: "Studio current account", to: "Everyday checking", amount: 3200, daysAgo: 25, cleared: true, notes: "Monthly salary.", fromBooked: "Salaries", toBooked: "Salary" },
	{ from: "Everyday checking", to: "Visa card", amount: 432.53, daysAgo: 20, cleared: true, notes: "Paid last month's statement." },
	{ from: "Everyday checking", to: "Wallet", amount: 60, daysAgo: 14 },
];

/** Attribution: a transaction's category posting split into a classified part and an unclassified rest (major units). */
export const SAMPLE_ATTRIBUTIONS: { transaction: string; classified: number }[] = [{ transaction: "groceries", classified: 80 }];

/** Obligations entered by hand: who owes whom, settled by transactions (by `id`) in part or in full. */
export const SAMPLE_OBLIGATIONS: { direction: "receivable" | "payable"; counterparty: string; chart?: string; reference: string; amount: number; dueDaysAgo: number; notes?: string; settledBy?: { transaction: string; amount: number }[] }[] = [
	{ direction: "receivable", counterparty: "Bluefin Design Co", chart: "Northwind Studio Ltd", reference: "INV-1042", amount: 4500, dueDaysAgo: -5, notes: "Brand refresh, phase one.", settledBy: [{ transaction: "bluefin-1", amount: 2000 }] },
	{ direction: "payable", counterparty: "Pixelworks Cloud", chart: "Northwind Studio Ltd", reference: "PW-88310", amount: 89, dueDaysAgo: 18, settledBy: [{ transaction: "pixelworks", amount: 89 }] },
	{ direction: "payable", counterparty: "Northside Garage", reference: "NG-5521", amount: 180, dueDaysAgo: 3, notes: "Brake pads, ordered for next week's visit." },
];

/**
 * Receipt links: the transaction by its `id`. With `text`, the file is written into Money's own
 * data folder so the link works; without it, the link shows its file as missing.
 */
export const SAMPLE_RECEIPTS: { transaction: string; title: string; file: string; text?: string }[] = [
	{ transaction: "garage", title: "Garage invoice", file: "Northside Garage invoice.txt", text: "Northside Garage (fictional)\nOil change 89.00\nTyre change 156.00\nTotal 245.00\n" },
	{ transaction: "market", title: "Grocery receipt", file: "Greenleaf receipt.pdf" },
];

/**
 * World's sample mortgage in Money's books, made when World first answers with it (its payment
 * schedule repays its loan): a loan account linked to the arrangement, opened with what was owed
 * then, and each payment that has come due since, paid from `from` and booked to `category`. The
 * latest payment is left to settle, so Settle and split can be tried on it.
 */
export const SAMPLE_MORTGAGE = {
	arrangement: "Maple Street mortgage",
	account: "Maple Street mortgage",
	from: "Everyday checking",
	category: "Home: Rent or mortgage",
	owed: 256_412.6,
	notes: "Linked to its arrangement in World: a payment's principal is a transfer here.",
};
