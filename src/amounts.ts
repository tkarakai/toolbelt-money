// Money's units: amounts in a currency's minor unit (never floats), local dates, and the text
// checks every record shares. Checks throw `Invalid` with words for the person.
//
// The person's region decides how numbers and dates look; a currency only supplies its symbol and
// decimals (ToolBelt's Language & region). Screens show amounts and dates as typed values that
// ToolBelt formats (ui.ts); text Money writes itself (messages, toasts, history, agents' choices)
// goes through `moneyText` and `dateText` here, the SDK's formatting with the person's preferences.
import { CURRENCIES, currencyOf, formatDate, formatMoney, type Preferences } from "@toolbelt/sdk";
import { Invalid } from "./store";

export { DEFAULT_PREFERENCES, type Preferences } from "@toolbelt/sdk";

// ── currencies ──────────────────────────────────────────────────────────

/** A currency as Money uses it: its ISO code, its name and how many digits its minor unit has. */
export type Currency = { code: string; name: string; decimals: number };

/** The currency Money falls back to when nothing names one. */
export const DEFAULT_CURRENCY = "USD";

/** A currency ToolBelt knows (the SDK's ISO 4217 table), by its code in any case; undefined otherwise. */
export function currency(code: string | null | undefined): Currency | undefined {
	const c = currencyOf(String(code ?? "").trim().toUpperCase());
	return c && { code: c.code, name: c.name, decimals: c.decimals };
}

/** Every currency ToolBelt knows, by code: what a chart of accounts can be kept in. */
export const currencies = (): Currency[] =>
	Object.values(CURRENCIES)
		.map((c) => ({ code: c.code, name: c.name, decimals: c.decimals }))
		.sort((a, b) => a.code.localeCompare(b.code));

/** A currency by its ISO code, its English name ("Japanese yen") or its label ("JPY · Japanese Yen"). */
export function currencyNamed(text: string): Currency | undefined {
	const t = text.replace(/\s+/g, " ").trim().toLowerCase();
	return currency(t) ?? currencies().find((c) => c.name.toLowerCase() === t || `${c.code} · ${c.name}`.toLowerCase() === t);
}

/** The most an amount can be, in minor units: just under a trillion dollars. */
export const MAX_AMOUNT = 99_999_999_999_999;

/**
 * An amount as the person reads it, by their region, with the currency's symbol and decimals:
 * "$1,234.56" (US), "1 234,56 USD" (Hungary). With `plus`, money in reads "+$20.00".
 */
export const moneyText = (minor: number, code: string, prefs: Preferences, plus = false) => `${plus && minor > 0 ? "+" : ""}${formatMoney({ minor, currency: code }, prefs)}`;

// ── dates ───────────────────────────────────────────────────────────────

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A local date for an epoch time. */
export const localDate = (at: number) => {
	const d = new Date(at);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** A local date (`YYYY-MM-DD`), as date fields send them; "" is refused. */
export function checkDate(v: string, label: string): string {
	const date = v.slice(0, 10);
	const at = new Date(`${date}T00:00:00`).getTime();
	if (!v) throw new Invalid(`Give ${label === "Date" ? "the date" : `its ${label.toLowerCase()}`}.`);
	if (!DATE.test(date) || Number.isNaN(at) || localDate(at) !== date) throw new Invalid(`${label} isn't a date: "${v}".`);
	return date;
}
/** A local date as the person reads it, by their region: "Mar 3, 2027" (US), "3 Mar 2027" elsewhere. */
export const dateText = (date: string, prefs: Preferences) => formatDate(date.slice(0, 10), prefs);
/** "December 2026": a month's name, as group headers show it. */
export const monthWords = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1] ?? ""} ${date.slice(0, 4)}`;
/** "Jan 2027": a monthly period's name, kept in a schedule occurrence's reference. */
export const periodWords = (date: string) => `${(MONTHS[Number(date.slice(5, 7)) - 1] ?? "").slice(0, 3)} ${date.slice(0, 4)}`;
/** "Jan 5, 2027": a day kept in a weekly or daily occurrence's reference (kept text, not formatted for a region). */
export const dayWords = (date: string) => `${periodWords(date).slice(0, 3)} ${Number(date.slice(8, 10))}, ${date.slice(0, 4)}`;
/** A local date `n` days later (earlier when negative), by the calendar. */
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Whole days from `a` to `b` (negative when `b` is earlier). */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export const listWords = (items: string[], and = "and") => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${and} ${items.at(-1)}`);

export const LIMITS = { name: 200, notes: 100_000 };
export const tidyName = (name: string, what = "A name") => {
	const n = name.replace(/\s+/g, " ").trim();
	if (!n) throw new Invalid(`${what} can't be empty.`);
	if (n.length > LIMITS.name) throw new Invalid(`${what} can be at most ${LIMITS.name} characters.`);
	return n;
};
export const checkNotes = (notes: string) => {
	if (notes.length > LIMITS.notes) throw new Invalid(`Notes can be at most ${LIMITS.notes} characters.`);
	return notes;
};
