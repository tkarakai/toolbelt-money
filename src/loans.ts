// A loan payment divided into escrow, interest and principal ("Settle and split", model.ts and
// plugin.ts). World says what the payment repays: a commitment schedule's `repays` names the
// arrangement's `loan` term and `escrow` the part of each payment that goes to escrow, and the
// arrangement's `interest-rate` term gives the yearly rate on a day (`subjects.arrangements`, 1.8).
// Money's books say what is owed. Pure functions, in exact integer arithmetic: amounts are minor
// units, a rate is World's decimal text.
import { roleOf, SCHEDULE, scheduleFields, type ArrangementDetail, type Segment } from "./schedules";

export const LOAN = "loan";
export const RATE = "interest-rate";

/** A payment's parts, in minor units: they add up to the payment. */
export type PaymentParts = { escrow: number; interest: number; principal: number };

/**
 * A yearly rate in percent as World writes it ("6.25": decimal text with at most four decimals),
 * in ten-thousandths of a percent; undefined when it isn't one.
 */
export function rateUnits(rate: unknown): bigint | undefined {
	const m = typeof rate === "string" ? /^(-?)(\d{1,4})(?:\.(\d{1,4}))?$/.exec(rate.trim()) : null;
	if (!m) return undefined;
	const units = BigInt(m[2]) * 10_000n + BigInt((m[3] ?? "").padEnd(4, "0"));
	return m[1] ? -units : units;
}

/**
 * One month's interest on what's owed at a yearly rate: `owed × rate / 12`, rounded to the minor
 * unit (half up). Nothing for nothing owed or a rate of zero or less; undefined when the rate isn't one.
 */
export function monthlyInterest(owed: number, rate: string): number | undefined {
	const units = rateUnits(rate);
	if (units === undefined || !Number.isSafeInteger(owed)) return undefined;
	if (owed <= 0 || units <= 0n) return 0;
	// A rate unit is a millionth of the whole (1/10,000 of a percent), and a year has twelve months.
	const per = 12_000_000n;
	return Number((BigInt(owed) * units + per / 2n) / per);
}

/**
 * A loan payment's parts. Escrow first: the schedule's, never more than the payment. Then interest:
 * a month's on what was owed before the payment, never more than what escrow left. The rest is
 * principal, which lowers what is owed. Undefined when the payment or the rate isn't one.
 */
export function splitPayment(f: { payment: number; owed: number; rate: string; escrow?: number | null }): PaymentParts | undefined {
	if (!Number.isSafeInteger(f.payment) || f.payment <= 0) return undefined;
	const month = monthlyInterest(f.owed, f.rate);
	if (month === undefined) return undefined;
	const escrow = Math.min(f.payment, Math.max(0, f.escrow ?? 0));
	const interest = Math.min(f.payment - escrow, month);
	return { escrow, interest, principal: f.payment - escrow - interest };
}

/** What World says a schedule's payment on a day repays. */
export type Repayment = {
	/** The arrangement's loan term. */
	loan: { term: string; name: string };
	/** The part of the payment that goes to escrow, or null. */
	escrow: number | null;
	/** The yearly rate in effect that day, in percent as World writes it; null when the arrangement has none. */
	rate: string | null;
};

/** The segment of a timeline that holds a day: `from` inclusive, `until` exclusive, "" open. */
const segmentOn = (timeline: Segment[], day: string) => timeline.find((s) => (s.from === "" || s.from <= day) && (s.until === "" || day < s.until));

/**
 * What the payment of commitment schedule `term`, due on `due`, repays: the loan its segment that
 * day names (`repays`), its escrow part, and the rate the arrangement's borrowing interest rate
 * gives on `on` (the day it was due). An interest rate is one for borrowing unless World says
 * `on: "savings"` (a World before 1.8 says nothing: borrowing); with several, the one the loan's
 * borrower pays comes first. The loan's repayment kind (amortizing, interest-only, balloon) changes
 * nothing here: a month's interest is on what is owed, whatever the kind. Undefined when the
 * schedule repays no loan the arrangement has.
 */
export function repaymentOn(arrangements: ArrangementDetail[], arrangement: string, term: string, due: string, on = due): Repayment | undefined {
	const a = arrangements.find((x) => x.id === arrangement);
	const schedule = a?.terms.find((t) => t.id === term && t.type === SCHEDULE);
	const segment = schedule && segmentOn(schedule.timeline, due);
	const fields = segment && scheduleFields(segment.fields);
	if (!a || !fields?.repays) return undefined;
	const loan = a.terms.find((t) => t.id === fields.repays!.term && t.type === LOAN);
	if (!loan) return undefined;
	const borrower = roleOf((segmentOn(loan.timeline, on) ?? loan.timeline.at(-1))?.fields.borrower);
	const rates = a.terms.flatMap((t) => {
		const f = t.type === RATE ? segmentOn(t.timeline, on)?.fields : undefined;
		return f && f.on !== "savings" && typeof f.rate === "string" && rateUnits(f.rate) !== undefined ? [{ rate: f.rate.trim(), debtor: roleOf(f.debtor) }] : [];
	});
	const rate = (borrower ? rates.find((r) => r.debtor === borrower) : undefined) ?? rates[0];
	return { loan: { term: loan.id, name: fields.repays.name || loan.name }, escrow: fields.escrow, rate: rate?.rate ?? null };
}
