// Currencies and how their amounts and dates are written and read, by each currency's conventional
// locale: "$2,000.50", "2.000,50 €", "CHF 2'000.50", "1 234,50 Ft"; "Mar 3, 2027", "3 Mar 2027".
//
// ONE FILE, TWO COPIES. toolbelt-world and toolbelt-money each keep this file as src/currency.ts,
// byte for byte the same, so an amount reads and is typed alike in both plugins. Change both copies
// together, in one PR per repo; each repo's test/currency-copy.test.ts pins this file's SHA-256 and
// fails when the copies drift. It imports nothing, so it stays the same file in both; each plugin
// wraps its errors (`AmountError`) in its own refusals.

/** A currency (ISO 4217): its code, its name, how many digits its minor unit has, and the locale its amounts are written in. */
export type Currency = { code: string; name: string; digits: number; locale: string };

/**
 * The currencies both plugins list, with the locale each is conventionally written in. Where the
 * region's own language is written right to left, its English locale keeps amounts left to right
 * in Latin digits ("AED 1,234.50"). A currency not here is written in the Mac's locale.
 */
export const CURRENCIES: readonly Currency[] = (
	[
		["USD", "US dollar", 2, "en-US"], ["EUR", "Euro", 2, "de-DE"], ["GBP", "British pound", 2, "en-GB"], ["CAD", "Canadian dollar", 2, "en-CA"],
		["AUD", "Australian dollar", 2, "en-AU"], ["NZD", "New Zealand dollar", 2, "en-NZ"], ["CHF", "Swiss franc", 2, "de-CH"], ["JPY", "Japanese yen", 0, "ja-JP"],
		["CNY", "Chinese yuan", 2, "zh-CN"], ["HKD", "Hong Kong dollar", 2, "zh-HK"], ["SGD", "Singapore dollar", 2, "en-SG"], ["KRW", "South Korean won", 0, "ko-KR"],
		["INR", "Indian rupee", 2, "en-IN"], ["SEK", "Swedish krona", 2, "sv-SE"], ["NOK", "Norwegian krone", 2, "nb-NO"], ["DKK", "Danish krone", 2, "da-DK"],
		["ISK", "Icelandic króna", 0, "is-IS"], ["PLN", "Polish złoty", 2, "pl-PL"], ["CZK", "Czech koruna", 2, "cs-CZ"], ["HUF", "Hungarian forint", 2, "hu-HU"],
		["RON", "Romanian leu", 2, "ro-RO"], ["BGN", "Bulgarian lev", 2, "bg-BG"], ["TRY", "Turkish lira", 2, "tr-TR"], ["UAH", "Ukrainian hryvnia", 2, "uk-UA"],
		["ILS", "Israeli new shekel", 2, "en-IL"], ["AED", "UAE dirham", 2, "en-AE"], ["SAR", "Saudi riyal", 2, "en-SA"], ["KWD", "Kuwaiti dinar", 3, "en-KW"],
		["BHD", "Bahraini dinar", 3, "en-BH"], ["ZAR", "South African rand", 2, "en-ZA"], ["NGN", "Nigerian naira", 2, "en-NG"], ["KES", "Kenyan shilling", 2, "en-KE"],
		["EGP", "Egyptian pound", 2, "en-EG"], ["MXN", "Mexican peso", 2, "es-MX"], ["BRL", "Brazilian real", 2, "pt-BR"], ["ARS", "Argentine peso", 2, "es-AR"],
		["CLP", "Chilean peso", 0, "es-CL"], ["COP", "Colombian peso", 2, "es-CO"], ["THB", "Thai baht", 2, "th-TH"], ["MYR", "Malaysian ringgit", 2, "ms-MY"],
		["IDR", "Indonesian rupiah", 2, "id-ID"], ["PHP", "Philippine peso", 2, "en-PH"], ["VND", "Vietnamese dong", 0, "vi-VN"], ["TWD", "New Taiwan dollar", 2, "zh-TW"],
	] as [string, string, number, string][]
).map(([code, name, digits, locale]) => ({ code, name, digits, locale }));

/** The locale each listed currency is written in, by code. */
export const CURRENCY_LOCALES: Readonly<Record<string, string>> = Object.fromEntries(CURRENCIES.map((c) => [c.code, c.locale]));

/** The currency of each region (a locale's region, "GB" of en-GB), for the currency a person most likely uses. */
export const REGION_CURRENCY: Readonly<Record<string, string>> = {
	US: "USD", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", CH: "CHF", LI: "CHF", JP: "JPY", CN: "CNY", HK: "HKD", SG: "SGD", KR: "KRW", IN: "INR", SE: "SEK", NO: "NOK", DK: "DKK",
	IS: "ISK", PL: "PLN", CZ: "CZK", HU: "HUF", RO: "RON", BG: "BGN", TR: "TRY", UA: "UAH", IL: "ILS", AE: "AED", SA: "SAR", KW: "KWD", BH: "BHD", ZA: "ZAR", NG: "NGN", KE: "KES",
	EG: "EGP", MX: "MXN", BR: "BRL", AR: "ARS", CL: "CLP", CO: "COP", TH: "THB", MY: "MYR", ID: "IDR", PH: "PHP", VN: "VND", TW: "TWD",
	AT: "EUR", BE: "EUR", CY: "EUR", DE: "EUR", EE: "EUR", ES: "EUR", FI: "EUR", FR: "EUR", GR: "EUR", HR: "EUR", IE: "EUR", IT: "EUR", LT: "EUR", LU: "EUR", LV: "EUR", MT: "EUR", NL: "EUR", PT: "EUR", SI: "EUR", SK: "EUR",
};
/** The currency when nothing says another. */
export const DEFAULT_CURRENCY = "USD";

/** The Mac's locale as the process has it, when a caller doesn't say. */
const processLocale = () => Intl.DateTimeFormat().resolvedOptions().locale;

/** A locale Intl can use, else the process's ("en_HU" reads "en-HU"). */
export function usableLocale(locale: string | undefined): string {
	const tag = (locale ?? "").split("@")[0].replace(/_/g, "-");
	try {
		return tag && Intl.NumberFormat.supportedLocalesOf([tag]).length ? tag : processLocale();
	} catch {
		return processLocale();
	}
}

/** The listed currency of a locale's region ("en-HU": HUF), or undefined. */
export function regionCurrency(locale: string | undefined): string | undefined {
	if (!locale) return undefined;
	try {
		const code = REGION_CURRENCY[new Intl.Locale(usableLocale(locale)).maximize().region ?? ""];
		return code && CURRENCIES.some((c) => c.code === code) ? code : undefined;
	} catch {
		return undefined;
	}
}

/** A listed currency by its code (any case), or undefined. */
export const listedCurrency = (code: string): Currency | undefined => CURRENCIES.find((c) => c.code === code.trim().toUpperCase());

/** The locale a currency's amounts are written in: its listed locale, else `fallback` (the Mac's locale). */
export const currencyLocale = (code: string, fallback?: string): string => CURRENCY_LOCALES[code.trim().toUpperCase()] ?? usableLocale(fallback);

/**
 * A currency by its code (any case): a listed one, or any other ISO code with the digits the
 * platform knows for it, written in `fallback` (the Mac's locale). Undefined for what isn't a code.
 */
export function currencyOf(code: string, fallback?: string): Currency | undefined {
	const listed = listedCurrency(code);
	if (listed) return listed;
	const c = code.trim().toUpperCase();
	if (!/^[A-Z]{3}$/.test(c)) return undefined;
	try {
		const digits = new Intl.NumberFormat("en-US", { style: "currency", currency: c }).resolvedOptions().maximumFractionDigits ?? 2;
		const name = new Intl.DisplayNames(["en"], { type: "currency", fallback: "code" }).of(c) ?? c;
		return { code: c, name, digits, locale: currencyLocale(c, fallback) };
	} catch {
		return undefined;
	}
}

// ── dates ───────────────────────────────────────────────────────────────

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

// ── amounts ─────────────────────────────────────────────────────────────

/** A locale's decimal mark and grouping separator, in Latin digits: de-DE { decimal: ",", group: "." }, de-CH { decimal: ".", group: "'" }. */
export function separators(locale: string): { decimal: string; group: string } {
	const parts = new Intl.NumberFormat(locale, { numberingSystem: "latn", useGrouping: true }).formatToParts(1234567.5);
	return { decimal: parts.find((p) => p.type === "decimal")?.value ?? ".", group: parts.find((p) => p.type === "group")?.value ?? "," };
}

const formats = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: string, code: string, digits: number, symbol: boolean, plus: boolean, grouping: boolean): Intl.NumberFormat {
	const key = `${locale}|${code}|${digits}|${symbol}|${plus}|${grouping}`;
	let f = formats.get(key);
	if (!f) {
		f = new Intl.NumberFormat(locale, {
			...(symbol && { style: "currency" as const, currency: code, currencyDisplay: "narrowSymbol" as const }),
			minimumFractionDigits: digits,
			maximumFractionDigits: digits,
			numberingSystem: "latn",
			// The locale's own grouping ("3000,00 Ft" but "123 456,78 Ft" in hu-HU), or none.
			...(!grouping && { useGrouping: false }),
			...(plus && { signDisplay: "exceptZero" as const }),
		});
		formats.set(key, f);
	}
	return f;
}

/** How an amount is written: `plus` gives money in a "+"; `symbol: false` the number alone; `whole` leaves out a fraction of zeros; `grouping: false` leaves out the thousands separators. */
export type AmountStyle = { plus?: boolean; symbol?: boolean; whole?: boolean; grouping?: boolean };

/**
 * An amount in minor units as its currency's locale writes it, with the narrow symbol: "−$1,234.56"
 * (USD), "−1.234,56 €" (EUR), "−1 234,56 Ft" (HUF), "CHF−1'234.56" (CHF); with `whole`, "$2,000"
 * rather than "$2,000.00". With `symbol: false` it is the number as an amount field shows it for
 * editing ("-1.234,56"; "-1234,56" without grouping). Shown amounts take a true minus sign (−); a
 * field's takes the one a keyboard types (-).
 */
export function formatMinor(minor: number, c: Pick<Currency, "code" | "digits" | "locale">, style: AmountStyle = {}): string {
	const symbol = style.symbol ?? true;
	const digits = style.whole && minor % 10 ** c.digits === 0 ? 0 : c.digits;
	const value = minor / 10 ** c.digits;
	let text: string;
	try {
		text = numberFormat(c.locale, c.code, digits, symbol, !!style.plus && symbol, style.grouping ?? true).format(value);
	} catch {
		text = `${value.toFixed(digits)}${symbol ? ` ${c.code}` : ""}`;
	}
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

/** Why an amount couldn't be read, in words for the person; each plugin turns it into its own refusal. */
export class AmountError extends Error {}

/**
 * An amount as people write it in a currency, in its minor units, exactly (never floating point),
 * with the sign it was written with: -1 for "-" or parentheses, 1 for "+", 0 for none. Read by the
 * currency's locale (`readDecimal`): in EUR "1.234,56" and "1,5" are 1,234.56 and 1.50, and "84.50",
 * a single mark of the other kind that can't group, is 84.50; in USD "1,234.56". Spaces and
 * apostrophes group digits anywhere ("1 234,56 Ft", "CHF 1'234.50"); a currency's sign or code on
 * either side is fine ("€ 9,99", "12 EUR", "(12.50)", "-$12", "+20"). A number (an agent's) is read
 * as it is, with "." as its decimal mark. Empty is null. Throws `AmountError` for what isn't a number,
 * has more decimals than the currency or is too large.
 */
export function readAmount(v: unknown, c: Pick<Currency, "code" | "digits" | "locale">, label = "An amount"): { minor: number; sign: -1 | 0 | 1 } | null {
	const written = typeof v === "number" ? String(v) : String(v ?? "").trim();
	const tooMany = () => new AmountError(c.digits === 0 ? `${label} is a whole number in ${c.code}: "${written}".` : `${label} has at most ${c.digits} decimals in ${c.code}: "${written}".`);
	const exact = (whole: string, fraction: string) => {
		if (fraction.length > c.digits) throw tooMany();
		const minor = Number((whole || "0") + fraction.padEnd(c.digits, "0"));
		if (!Number.isSafeInteger(minor)) throw new AmountError(`${label} is too large: "${written}".`);
		return minor;
	};
	if (typeof v === "number") {
		if (!Number.isFinite(v)) throw new AmountError(`${label} must be a number.`);
		const text = String(Math.abs(v));
		if (/e/i.test(text)) throw Math.abs(v) < 1 ? tooMany() : new AmountError(`${label} is too large: "${written}".`);
		const [whole, fraction = ""] = text.split(".");
		return { minor: exact(whole, fraction), sign: v < 0 ? -1 : 1 };
	}
	if (!written) return null;
	const example = formatMinor(123_456 * 10 ** Math.max(0, c.digits - 2), c, { symbol: false });
	const notNumber = () => new AmountError(`${label} must be a number, written as ${c.code} amounts are ("${example}"): "${written}".`);
	// Arabic decimal and thousands marks read as the Latin ones.
	let text = written.replace(/[\s\u00a0\u202f'’_]/g, "").replace(/٫/g, separators(c.locale).decimal === "," ? "," : ".").replace(/٬/g, separators(c.locale).decimal === "," ? "." : ",");
	let sign: -1 | 0 | 1 = 0;
	if (/^\(.*\)$/.test(text)) {
		sign = -1;
		text = text.slice(1, -1);
	}
	// Currency symbols and codes, on either side.
	text = text.replace(/^[^\d.,+\-−]+/, "").replace(/[^\d.,+\-−]+$/, "");
	const lead = text.match(/^[+\-−]/)?.[0] ?? text.match(/[+\-−]$/)?.[0];
	if (lead) {
		if (sign) throw notNumber();
		sign = lead === "+" ? 1 : -1;
		text = text.replace(/^[+\-−]|[+\-−]$/, "").replace(/^[^\d.,+\-−]+/, "").replace(/[^\d.,+\-−]+$/, "");
	}
	const read = readDecimal(text, c.locale);
	if (!read) throw notNumber();
	return { minor: exact(read.whole, read.fraction), sign };
}
