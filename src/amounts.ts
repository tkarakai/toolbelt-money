// Money's units: amounts in a currency's minor unit (never floats), local dates, and the text
// checks every record shares. Checks throw `Invalid` with words for the person.
//
// The person's region decides how numbers and dates look; a currency only supplies its symbol and
// decimals (ToolBelt's Language & region). Screens show amounts and dates as typed values that
// ToolBelt formats (ui.ts); text Money writes itself (messages, toasts, history, agents' choices)
// goes through `moneyText` and `dateText` here, the SDK's formatting with the person's preferences.
import { CURRENCIES, currencyOf, DEFAULT_PREFERENCES, formatDate, formatMoney, formatMonth, localDateParts, localToday, type Preferences } from "@toolbelt/sdk";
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

/**
 * Today's local date (`YYYY-MM-DD`) in the person's time zone (Language & region), not the Mac's:
 * the day `ctx.today()` gives, at the moment `at` (Money's clock, which tests set).
 */
export const todayIn = (prefs: Preferences, at: number) => localToday(prefs, at);
/** A local date (`YYYY-MM-DD`), as date fields send them; "" is refused. */
export function checkDate(v: string, label: string): string {
	const date = v.slice(0, 10);
	if (!v) throw new Invalid(`Give ${label === "Date" ? "the date" : `its ${label.toLowerCase()}`}.`);
	if (!localDateParts(date)) throw new Invalid(`${label} isn't a date: "${v}".`);
	return date;
}
/** A local date as the person reads it, by their region: "Mar 3, 2027" (US), "3 Mar 2027" elsewhere. */
export const dateText = (date: string, prefs: Preferences) => formatDate(date.slice(0, 10), prefs);
/** A local date's month and year ("Jan 2027"; with `long`, "January 2027"), the same in every region. */
export const monthText = (date: string, long = false) => {
	const p = localDateParts(date.slice(0, 10));
	return p ? formatMonth(p, long) : date;
};
/**
 * A day kept in text Money stores, such as a weekly occurrence's reference: "Jan 5, 2027", in one
 * form whatever the person's region (the person may edit it, and it must not change with Settings).
 */
export const keptDay = (date: string) => formatDate(date.slice(0, 10), DEFAULT_PREFERENCES);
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
