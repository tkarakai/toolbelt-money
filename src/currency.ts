// How each currency's amounts are written: its conventional locale, which gives the symbol's place,
// the grouping and the decimal mark, and the dates shown beside them. A rule shared with World:
// World keeps an identical copy of this file (toolbelt-world src/currency.ts) for its terms'
// amounts, so both plugins write and read an amount alike. Change both copies together. It imports
// nothing, so it stays the same file in both. Which currencies a plugin offers is its own list.

/**
 * The locale each currency (ISO 4217) is conventionally written in. Where the region's own
 * language is written right to left, its English locale keeps amounts left to right in Latin
 * digits ("AED 1,234.50"). A currency not here takes the Mac's locale.
 */
export const CURRENCY_LOCALES: Readonly<Record<string, string>> = {
	USD: "en-US", EUR: "de-DE", GBP: "en-GB", CAD: "en-CA", AUD: "en-AU", NZD: "en-NZ", CHF: "de-CH", JPY: "ja-JP", CNY: "zh-CN", HKD: "zh-HK",
	SGD: "en-SG", KRW: "ko-KR", INR: "en-IN", SEK: "sv-SE", NOK: "nb-NO", DKK: "da-DK", ISK: "is-IS", PLN: "pl-PL", CZK: "cs-CZ", HUF: "hu-HU",
	RON: "ro-RO", BGN: "bg-BG", TRY: "tr-TR", UAH: "uk-UA", ILS: "en-IL", AED: "en-AE", SAR: "en-SA", KWD: "en-KW", BHD: "en-BH", EGP: "en-EG",
	ZAR: "en-ZA", NGN: "en-NG", KES: "en-KE", MXN: "es-MX", BRL: "pt-BR", ARS: "es-AR", CLP: "es-CL", COP: "es-CO", THB: "th-TH", MYR: "ms-MY",
	IDR: "id-ID", PHP: "en-PH", VND: "vi-VN", TWD: "zh-TW",
};

/** The Mac's locale as the process has it, when a caller doesn't say. */
const processLocale = () => Intl.DateTimeFormat().resolvedOptions().locale;

/** A locale Intl can use, else the process's ("en_HU" reads "en-HU"). */
function usable(locale: string | undefined): string {
	const tag = (locale ?? "").split("@")[0].replace(/_/g, "-");
	try {
		return tag && Intl.NumberFormat.supportedLocalesOf([tag]).length ? tag : processLocale();
	} catch {
		return processLocale();
	}
}

/** The locale a currency's amounts are written in: the table's, else `fallback` (the Mac's locale). */
export const currencyLocale = (code: string, fallback?: string): string => CURRENCY_LOCALES[code.trim().toUpperCase()] ?? usable(fallback);

/** The order a locale writes a date's day, month and year in, from its own written dates: de-DE "dmy", hu-HU "ymd". */
export type DateOrder = "mdy" | "dmy" | "ymd";
const orders = new Map<string, DateOrder>();
export function dateOrder(locale: string): DateOrder {
	let order = orders.get(locale);
	if (order) return order;
	try {
		const parts = new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric", calendar: "gregory", numberingSystem: "latn" })
			.formatToParts(new Date(2027, 2, 3))
			.map((p) => p.type)
			.filter((t) => t === "day" || t === "month" || t === "year");
		order = parts[0] === "year" ? "ymd" : parts[0] === "month" ? "mdy" : "dmy";
	} catch {
		order = "mdy";
	}
	orders.set(locale, order);
	return order;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * A local date (`YYYY-MM-DD`) in English, the screens' language, in the order the locale writes
 * dates, on the Gregorian calendar. The words are built here, not by the platform's English data
 * for the region, so they read the same on every machine:
 * - `day`: "Mar 3, 2027" (mdy: en-US), "3 Mar 2027" (dmy: de-DE, en-GB), "2027 Mar 3" (ymd: hu-HU, ja-JP);
 * - `month`: "March 2027", "2027 March" (ymd);
 * - `period`: "Mar 2027", "2027 Mar" (ymd).
 */
export function formatDate(date: string, locale: string, kind: "day" | "month" | "period" = "day"): string {
	const [year, month, day] = date.split("-").map(Number);
	const long = MONTHS[month - 1] ?? "";
	const short = long.slice(0, 3);
	const order = dateOrder(locale);
	if (kind === "month") return order === "ymd" ? `${year} ${long}` : `${long} ${year}`;
	if (kind === "period") return order === "ymd" ? `${year} ${short}` : `${short} ${year}`;
	return order === "ymd" ? `${year} ${short} ${day}` : order === "dmy" ? `${day} ${short} ${year}` : `${short} ${day}, ${year}`;
}

/** A locale's decimal mark and grouping separator, in Latin digits: de-DE { decimal: ",", group: "." }. */
export function separators(locale: string): { decimal: string; group: string } {
	const parts = new Intl.NumberFormat(locale, { numberingSystem: "latn", useGrouping: true }).formatToParts(1234567.5);
	return { decimal: parts.find((p) => p.type === "decimal")?.value ?? ".", group: parts.find((p) => p.type === "group")?.value ?? "," };
}

const formats = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: string, code: string, digits: number, symbol: boolean, plus: boolean): Intl.NumberFormat {
	const key = `${locale}|${code}|${digits}|${symbol}|${plus}`;
	let f = formats.get(key);
	if (!f) {
		f = new Intl.NumberFormat(locale, {
			...(symbol && { style: "currency" as const, currency: code, currencyDisplay: "narrowSymbol" as const }),
			minimumFractionDigits: digits,
			maximumFractionDigits: digits,
			numberingSystem: "latn",
			...(plus && { signDisplay: "exceptZero" as const }),
		});
		formats.set(key, f);
	}
	return f;
}

/**
 * An amount in minor units as its currency's locale writes it, with the narrow symbol: "−$1,234.56"
 * (USD), "−1.234,56 €" (EUR), "−1 234,56 Ft" (HUF), "CHF−1'234.56" (CHF). `plus` gives money in a
 * "+"; `symbol: false` gives the number alone, as an amount field shows it for editing ("-1.234,56").
 * Shown amounts take a true minus sign (−); a field's takes the one a keyboard types (-).
 */
export function formatMinor(minor: number, code: string, digits: number, locale: string, opts: { plus?: boolean; symbol?: boolean } = {}): string {
	const symbol = opts.symbol ?? true;
	const text = numberFormat(locale, code, digits, symbol, !!opts.plus && symbol).format(minor / 10 ** digits);
	return symbol ? text.replace("-", "−") : text.replace("−", "-");
}

/**
 * Reads the digits and marks of a written amount (sign, symbol and spaces already taken off) by a
 * locale's marks: its decimal mark, once, starts the fraction; before it the other mark ("." or ",")
 * only groups digits ("1.234,56" in de-DE, "1,234.56" in en-US, Indian "12,34,567.89" too). Without
 * the decimal mark, the other mark groups when it groups digits ("1.234" is 1234 in de-DE), and a
 * single one that can't (the habit of another locale: "12.50" in de-DE) is read as the decimal mark.
 * Answers the whole and fraction digits, or undefined when it isn't a number in that locale.
 */
export function readDecimal(text: string, locale: string): { whole: string; fraction: string } | undefined {
	if (!/^[\d.,]*\d[\d.,]*$/.test(text)) return undefined;
	const { decimal } = separators(locale);
	const mark = decimal === "," ? "," : ".";
	const other = mark === "," ? "." : ",";
	const grouped = (s: string) => {
		const groups = s.split(other);
		if (groups.length === 1) return /^\d+$/.test(s) ? s : undefined;
		const ok = /^\d{1,3}$/.test(groups[0]) && groups.at(-1)!.length === 3 && groups.slice(1).every((g) => /^\d{2,3}$/.test(g));
		return ok ? groups.join("") : undefined;
	};
	const at = text.indexOf(mark);
	if (at >= 0) {
		if (text.indexOf(mark, at + 1) >= 0) return undefined;
		const fraction = text.slice(at + 1);
		const whole = at === 0 ? "0" : grouped(text.slice(0, at));
		if (whole === undefined || !/^\d*$/.test(fraction)) return undefined;
		return { whole, fraction };
	}
	const whole = grouped(text);
	if (whole !== undefined) return { whole, fraction: "" };
	const parts = text.split(other);
	if (parts.length === 2 && /^\d*$/.test(parts[0]) && /^\d+$/.test(parts[1])) return { whole: parts[0] || "0", fraction: parts[1] };
	return undefined;
}
