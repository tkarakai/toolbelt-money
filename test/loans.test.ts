// A loan payment's parts (loans.ts): a month's interest on what is owed at a yearly rate, the
// escrow the schedule names and the principal that is left, in exact minor units; and what a
// commitment schedule repays, read from World's answer. The loans and banks are fictional.
import { expect, test } from "bun:test";
import { monthlyInterest, rateUnits, repaymentOn, splitPayment } from "../src/loans";
import { parseArrangements } from "../src/schedules";

test("a rate is decimal text with up to four decimals; anything else isn't one", () => {
	expect(rateUnits("6")).toBe(60_000n);
	expect(rateUnits("6.25")).toBe(62_500n);
	expect(rateUnits(" 0.0001 ")).toBe(1n);
	expect(rateUnits("-0.5")).toBe(-5_000n);
	for (const bad of ["", "six", "6.12345", "1e3", "6,25", "6.", ".5", "12345"]) expect(rateUnits(bad)).toBeUndefined();
});

test("a month's interest is a twelfth of the yearly rate on what is owed, rounded half up to the minor unit", () => {
	expect(monthlyInterest(20_000_000, "6")).toBe(100_000);
	// $230,996.80 at 6.25%: $1,203.108…
	expect(monthlyInterest(23_099_680, "6.25")).toBe(120_311);
	// Exactly half a cent rounds up: $1.00 at 6% is 0.5 cents.
	expect(monthlyInterest(100, "6")).toBe(1);
	expect(monthlyInterest(99, "6")).toBe(0);
	// Nothing owed, or a zero or negative rate: no interest. A rate that isn't one: no answer.
	expect(monthlyInterest(0, "6")).toBe(0);
	expect(monthlyInterest(-5_000, "6")).toBe(0);
	expect(monthlyInterest(20_000_000, "0")).toBe(0);
	expect(monthlyInterest(20_000_000, "-1")).toBe(0);
	expect(monthlyInterest(20_000_000, "x")).toBeUndefined();
	// Amounts near the largest Money keeps stay exact.
	expect(monthlyInterest(900_000_000_000_000, "9.9999")).toBe(7_499_925_000_000);
});

test("a 25-year loan's first payments split as its amortization table says", () => {
	// $200,000.00 at 6% over 300 months: $1,288.60 a month.
	const table = [
		{ interest: 100_000, principal: 28_860, balance: 19_971_140 },
		{ interest: 99_856, principal: 29_004, balance: 19_942_136 },
		{ interest: 99_711, principal: 29_149, balance: 19_912_987 },
		{ interest: 99_565, principal: 29_295, balance: 19_883_692 },
	];
	let owed = 20_000_000;
	for (const row of table) {
		const parts = splitPayment({ payment: 128_860, owed, rate: "6" })!;
		expect(parts).toEqual({ escrow: 0, interest: row.interest, principal: row.principal });
		owed -= parts.principal;
		expect(owed).toBe(row.balance);
	}
	// With escrow in the payment, the same interest and principal, and the escrow beside them.
	expect(splitPayment({ payment: 128_860 + 45_000, owed: 20_000_000, rate: "6", escrow: 45_000 })).toEqual({ escrow: 45_000, interest: 100_000, principal: 28_860 });
});

test("the parts always add up to the payment: interest is never more than the payment less escrow, escrow never more than the payment", () => {
	// The spec's example: $2,150.00 with $450.00 escrow on $230,996.80 at 6.25%.
	expect(splitPayment({ payment: 215_000, owed: 23_099_680, rate: "6.25", escrow: 45_000 })).toEqual({ escrow: 45_000, interest: 120_311, principal: 49_689 });
	// A payment smaller than the month's interest is all interest.
	expect(splitPayment({ payment: 50_000, owed: 23_099_680, rate: "6.25" })).toEqual({ escrow: 0, interest: 50_000, principal: 0 });
	expect(splitPayment({ payment: 50_000, owed: 23_099_680, rate: "6.25", escrow: 45_000 })).toEqual({ escrow: 45_000, interest: 5_000, principal: 0 });
	expect(splitPayment({ payment: 40_000, owed: 23_099_680, rate: "6.25", escrow: 45_000 })).toEqual({ escrow: 40_000, interest: 0, principal: 0 });
	// Nothing owed: all of it is principal. A negative escrow is none.
	expect(splitPayment({ payment: 50_000, owed: 0, rate: "6.25", escrow: -5 })).toEqual({ escrow: 0, interest: 0, principal: 50_000 });
	// No payment, or no rate: no split.
	expect(splitPayment({ payment: 0, owed: 1_000, rate: "6" })).toBeUndefined();
	expect(splitPayment({ payment: 1_000, owed: 1_000, rate: "about six" })).toBeUndefined();
	for (const [payment, owed, rate, escrow] of [[215_000, 23_099_680, "6.25", 45_000], [1, 5, "99.9999", 0], [99_999, 12_345_678, "0.0001", 99_998]] as const) {
		const p = splitPayment({ payment, owed, rate, escrow })!;
		expect(p.escrow + p.interest + p.principal).toBe(payment);
		expect(Math.min(p.escrow, p.interest, p.principal)).toBeGreaterThanOrEqual(0);
	}
});

const role = (role: string, roleLabel: string) => ({ role, roleLabel, things: [] });
const payment = (fields: Record<string, unknown> = {}) => ({ debtor: role("2", "Borrower"), creditor: role("3", "Servicer"), variable: false, amount: 215_000, estimate: null, currency: "USD", recurrence: { freq: "monthly", interval: 1 }, due: "2018-10-01", ...fields });
const loanFields = { lender: role("1", "Lender"), borrower: role("2", "Borrower"), principal: 32_000_000, currency: "USD", disbursed: "2018-09-01", months: 300, repayment: "amortizing" };
const rate = (rate: string, more: Record<string, unknown> = {}) => ({ debtor: role("2", "Borrower"), creditor: role("1", "Lender"), rate, rateType: "fixed", currency: "USD", ...more });
const mortgage = (terms: unknown[]) =>
	parseArrangements({ arrangements: [{ id: "60", name: "Maple Street mortgage", starts: "2018-09-01", ends: "", roles: [], terms }] });
const term = (id: string, type: string, name: string, timeline: unknown[]) => ({ id, type, name, timeline });
const whole = (fields: unknown) => [{ from: "", until: "", fields }];

test("what a schedule repays: its loan, its escrow, and the borrowing rate on the due day", () => {
	const repays = { term: "201", name: "Loan" };
	const terms = [
		term("200", "commitment-schedule", "Payment", [{ from: "", until: "2026-01-01", fields: payment({ amount: 165_000 }) }, { from: "2026-01-01", until: "", fields: payment({ repays, escrow: 45_000, autopay: true }) }]),
		term("201", "loan", "Loan", whole(loanFields)),
		term("202", "interest-rate", "Interest", [{ from: "", until: "2023-09-01", fields: rate("3.85") }, { from: "2023-09-01", until: "", fields: rate("4.6", { rateType: "variable" }) }]),
	];
	const a = mortgage(terms);
	expect(repaymentOn(a, "60", "200", "2026-12-01")).toEqual({ loan: { term: "201", name: "Loan" }, escrow: 45_000, rate: "4.6" });
	// Before the schedule said what it repays (a World before 1.8 never says): nothing.
	expect(repaymentOn(a, "60", "200", "2025-12-01")).toBeUndefined();
	// The rate is the one on the day asked for.
	expect(repaymentOn(a, "60", "200", "2026-12-01", "2023-08-31")?.rate).toBe("3.85");
	// Another arrangement, another term, a term that isn't a schedule, a loan that is gone: nothing.
	expect(repaymentOn(a, "61", "200", "2026-12-01")).toBeUndefined();
	expect(repaymentOn(a, "60", "201", "2026-12-01")).toBeUndefined();
	expect(repaymentOn(mortgage([terms[0], terms[2]]), "60", "200", "2026-12-01")).toBeUndefined();
	// Without an interest rate, the loan is known and the rate isn't.
	expect(repaymentOn(mortgage([terms[0], terms[1]]), "60", "200", "2026-12-01")).toEqual({ loan: { term: "201", name: "Loan" }, escrow: 45_000, rate: null });
	// A savings rate isn't what a loan costs; with two borrowing rates, the borrower's comes first.
	const savings = term("203", "interest-rate", "Offset account", whole(rate("1.5", { on: "savings", debtor: role("1", "Lender"), creditor: role("2", "Borrower") })));
	expect(repaymentOn(mortgage([terms[0], terms[1], savings]), "60", "200", "2026-12-01")?.rate).toBeNull();
	const other = term("204", "interest-rate", "Penalty", whole(rate("9", { on: "borrowing", debtor: role("3", "Servicer") })));
	expect(repaymentOn(mortgage([terms[0], terms[1], other, terms[2]]), "60", "200", "2026-12-01")?.rate).toBe("4.6");
	// A rate that doesn't read as one is left out.
	expect(repaymentOn(mortgage([terms[0], terms[1], term("205", "interest-rate", "Interest", whole(rate("prime + 1")))]), "60", "200", "2026-12-01")?.rate).toBeNull();
});
