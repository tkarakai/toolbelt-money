// Money's units: the home currency and amounts in its minor unit (never floats), local dates,
// and the text checks every record shares. Checks throw `Invalid` with words for the person.
import { Invalid } from "./store";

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
/** "Jan 2027" for a local date: a monthly period's name. */
export const periodWords = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" });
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
