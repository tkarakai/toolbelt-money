// Money's units: the home currency and amounts in its minor unit (never floats), local dates,
// and the text checks every record shares. Checks throw `Invalid` with words for the person.
// Amounts and dates are written the way the home currency's locale writes them (currency.ts).
import { AmountError, DEFAULT_CURRENCY, formatDate, formatMinor, readAmount, regionCurrency, type Currency } from "./currency";
import { Invalid } from "./store";

// ── currency ────────────────────────────────────────────────────────────

// The currencies (`CURRENCIES`, the Home currency field's list; any other ISO code can be typed),
// their locales and `currencyOf` are currency.ts's, shared with World.
export { CURRENCIES, currencyOf, DEFAULT_CURRENCY, type Currency } from "./currency";

/** The currency a new Money starts with: the locale's region's (en-GB: GBP), else US dollars. */
export const defaultCurrency = (locale: string = Intl.DateTimeFormat().resolvedOptions().locale): string => regionCurrency(locale) ?? DEFAULT_CURRENCY;

/** The most an amount can be, in minor units: just under a trillion dollars. */
export const MAX_AMOUNT = 99_999_999_999_999;

/**
 * An amount as people write it in the home currency's format, in minor units, with the sign it was
 * written with (currency.ts's `readAmount`, shared with World): with EUR (de-DE) "1.234,56" is
 * 1234.56 and "1,5" is 1.50, and a single mark of the other kind that can't group ("12.50") is the
 * decimal mark; with USD (en-US) "1,234.56" is 1234.56. "(12.50)", "-$12", "€ 9,99", "12 EUR" and
 * "+20" are fine. `sign` is -1 for "-" or parentheses, 1 for "+", and 0 when none was written. Empty
 * is refused, and so is more than `MAX_AMOUNT`.
 */
export function parseAmount(v: unknown, c: Currency, label = "An amount"): { minor: number; sign: -1 | 0 | 1 } {
	let read: ReturnType<typeof readAmount>;
	try {
		read = readAmount(v, c, label);
	} catch (e) {
		if (e instanceof AmountError) throw new Invalid(e.message);
		throw e;
	}
	if (!read) throw new Invalid(`${label} must be a number, written as ${c.code} amounts are ("${amountText(123_456 * 10 ** Math.max(0, c.digits - 2), c)}").`);
	if (read.minor > MAX_AMOUNT) throw new Invalid(`${label} is too large: "${String(v).trim()}".`);
	return read;
}

/** An amount in minor units as people read it in the currency's locale: "−$1,234.56", "−1.234,56 €", "¥1,200"; with `plus`, "+$20.00" for money in. */
export const money = (minor: number, c: Currency, plus = false) => formatMinor(minor, c, { plus });
/** An amount as its field shows it, for editing, in the currency's locale: "−1,234.56" (USD), "−1.234,56" (EUR). */
export const amountText = (minor: number, c: Currency) => formatMinor(minor, c, { symbol: false });

// ── dates ───────────────────────────────────────────────────────────────

/** Where a date's words come from: a currency (its locale's order), or nothing for en-US's, as kept text (a schedule's reference) uses. */
type Dated = Pick<Currency, "locale"> | undefined;
const dateIn = (c: Dated) => c?.locale ?? "en-US";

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
/** Words for a local date in the order the currency's locale writes dates: "Mar 3, 2027" (USD), "3 Mar 2027" (EUR, GBP), "2027 Mar 3" (HUF). */
export const dateWords = (date: string, c: Dated) => formatDate(date.slice(0, 10), dateIn(c), "day");
/** "December 2026" for a local date ("2026 December" with HUF). */
export const monthWords = (date: string, c: Dated) => formatDate(date.slice(0, 10), dateIn(c), "month");
/** "Jan 2027" for a local date: a monthly period's name. */
export const periodWords = (date: string, c: Dated) => formatDate(date.slice(0, 10), dateIn(c), "period");
/** A local date `n` days later (earlier when negative), by the calendar. */
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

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
