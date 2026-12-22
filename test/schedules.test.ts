// World's commitment schedules as Money reads them (schedules.ts) and keeps them (model.ts):
// occurrences for each chart whose entity is in a role on the day, expected flows, the obligations
// they become once due, reconciling with World's later answers, and settlement suggestions. The
// people, flats and leases are fictional.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repaymentOn } from "../src/loans";
import { graceUntil, Money, NEW_LEDGER, type SplitPlan } from "../src/model";
import { lateDay, parseArrangements, scheduleOccurrences, shareOn, type ArrangementDetail, type RoleDetail } from "../src/schedules";
import { Store } from "../src/store";

const ME = "1";
const JORDAN = "20";
const PRIYA = "21";
const FLAT = "30";
const INSURER = "40";

const role = (id: string, name: string, participation: string, things: (string | { thing: string; from?: string; to?: string; share?: number | null })[], shares = false) => ({
	id,
	name,
	participation,
	shares,
	owns: false,
	things: [],
	assignments: things.map((t, i) => (typeof t === "string" ? { id: `${id}-${i}`, thing: t, thingLabel: LABELS[t] ?? t, from: "", to: "", share: null } : { id: `${id}-${i}`, thingLabel: LABELS[t.thing] ?? t.thing, from: "", to: "", share: null, ...t })),
});
const BANK = "60";
const SERVICER = "61";
const LABELS: Record<string, string> = { [ME]: "Me", [JORDAN]: "Jordan Lee", [PRIYA]: "Priya Shah", [FLAT]: "Harbor View flat", [INSURER]: "Harbor Mutual", [BANK]: "Cedar Bank", [SERVICER]: "Cedar Home Servicing" };
const rent = (fields: Record<string, unknown> = {}, later?: Record<string, unknown>) => {
	const base = { debtor: { role: "2", roleLabel: "Tenant", things: [] }, creditor: { role: "1", roleLabel: "Landlord", things: [] }, variable: false, amount: 200_000, estimate: null, currency: "EUR", recurrence: { freq: "monthly", interval: 1 }, due: "2026-01-01", ...fields };
	return { id: "100", type: "commitment-schedule", typeLabel: "Commitment schedule", name: "Rent", notes: "", reads: "", timeline: later ? [{ from: "", until: "2027-03-01", fields: base }, { from: "2027-03-01", until: "", fields: { ...base, ...later } }] : [{ from: "", until: "", fields: base }] };
};
const lease = (terms: unknown[] = [rent()], tenants: Parameters<typeof role>[3] = [JORDAN, PRIYA], extra: Partial<{ starts: string; ends: string }> = {}) => ({
	id: "50",
	name: "Harbor View lease",
	label: "Harbor View lease",
	kind: "9",
	kindLabel: "Lease",
	starts: "2026-01-01",
	renews: "",
	ends: "",
	ended: false,
	screen: "arrangements",
	roles: [role("1", "Landlord", "participant", [ME]), role("2", "Tenant", "participant", tenants), role("3", "Property", "subject", [FLAT])],
	terms,
	...extra,
});
const parsed = (...a: unknown[]) => parseArrangements({ arrangements: a });

let dir: string;
let clock = Date.parse("2026-12-20T12:00:00");
let m: Money;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "money-schedules-"));
	clock = Date.parse("2026-12-20T12:00:00");
	m = new Money(new Store(join(dir, "money.sqlite")), () => clock, () => dir);
});
afterEach(() => {
	m.store.close();
	rmSync(dir, { recursive: true, force: true });
});

/** The person's chart linked to Me, with an account opened on Oct 6, 2026. */
function books() {
	const chart = m.charts()[0];
	m.changeChart(chart.id, { entity: ME, entityName: "Me" });
	const checking = m.addAccount({ name: "Everyday checking", opening: 500_000, opened: "2026-10-06" });
	return { chart: chart.id, checking };
}
const scope = (chart: number) => [{ id: chart, entity: ME, from: m.booksStart(chart)! }];
const sync = (arrangements: ArrangementDetail[], chart: number) => m.syncSchedules(scheduleOccurrences(arrangements, scope(chart), "2027-03-20"));

test("World's answer is read defensively: malformed arrangements, roles and segments are left out", () => {
	expect(parseArrangements(undefined)).toEqual([]);
	expect(parseArrangements({ arrangements: [{ id: "x" }, null, { id: "7", roles: [{}, { id: "1", assignments: [{ thing: "3", share: 20_000 }] }], terms: [{ id: "8", type: "t", timeline: [null, { from: "bad", until: "", fields: {} }] }] }] })).toEqual([
		{ id: "7", name: "", starts: "", ends: "", roles: [{ id: "1", name: "", participation: "", shares: false, assignments: [{ thing: "3", thingLabel: "", from: "", to: "", share: null }] }], terms: [{ id: "8", type: "t", name: "", timeline: [{ from: "", until: "", fields: {} }] }] },
	]);
});

test("a share is the recorded one in a role that shares, the unrecorded rest split evenly, the whole otherwise", () => {
	const owners = role("1", "Owner", "participant", [{ thing: ME, share: 10_000, to: "2022-12-31" }, { thing: ME, share: 5_000, from: "2023-01-01" }, { thing: "2", share: 5_000, from: "2023-01-01" }], true) as RoleDetail;
	expect(shareOn(owners, ME, "2022-06-01")).toBe(10_000);
	expect(shareOn(owners, ME, "2023-01-01")).toBe(5_000);
	expect(shareOn(owners, "9", "2023-01-01")).toBe(0);
	const unrecorded = role("1", "Owner", "participant", [{ thing: ME, share: 6_000 }, { thing: "2" }, { thing: "3" }], true) as RoleDetail;
	expect(shareOn(unrecorded, "2", "2026-01-01")).toBe(2_000);
	expect(shareOn(role("2", "Tenant", "participant", [JORDAN, PRIYA]) as RoleDetail, JORDAN, "2026-01-01")).toBe(10_000);
});

test("occurrences: each from the segment that holds that day, keyed by term and date, from the chart's start to the horizon", () => {
	const list = scheduleOccurrences(parsed(lease([rent({}, { amount: 210_000 })])), [{ id: 1, entity: ME, from: "2026-10-06" }], "2027-03-20");
	expect(list.map((o) => [o.key, o.amount, o.reference])).toEqual([
		["world:100:2026-11-01", 200_000, "Rent, Nov 2026"],
		["world:100:2026-12-01", 200_000, "Rent, Dec 2026"],
		["world:100:2027-01-01", 200_000, "Rent, Jan 2027"],
		["world:100:2027-02-01", 200_000, "Rent, Feb 2027"],
		["world:100:2027-03-01", 210_000, "Rent, Mar 2027"],
	]);
	expect(list[0]).toMatchObject({ direction: "receivable", parties: [{ id: JORDAN, name: "Jordan Lee" }, { id: PRIYA, name: "Priya Shah" }], subject: { id: FLAT, name: "Harbor View flat" }, arrangement: "50", arrangementName: "Harbor View lease", estimate: false, currency: "EUR" });
	// A chart whose entity is in neither role gets none; a tenant's chart owes it.
	expect(scheduleOccurrences(parsed(lease()), [{ id: 2, entity: "77", from: "2026-12-01" }], "2026-12-31")).toEqual([]);
	expect(scheduleOccurrences(parsed(lease()), [{ id: 3, entity: JORDAN, from: "2026-12-01" }], "2026-12-31")).toMatchObject([{ chart: 3, direction: "payable", parties: [{ id: ME }], amount: 200_000 }]);
	// The arrangement's end stops it; a once-only schedule has its day only; a variable one its estimate.
	expect(scheduleOccurrences(parsed(lease([rent()], undefined, { ends: "2027-01-15" })), [{ id: 1, entity: ME, from: "2026-12-01" }], "2027-03-20").map((o) => o.date)).toEqual(["2026-12-01", "2027-01-01"]);
	const deposit = { ...rent({ recurrence: null, due: "2027-01-10", amount: 400_000 }), id: "101", name: "Deposit" };
	const utilities = { ...rent({ variable: true, amount: null, estimate: 15_000, due: "2026-01-15" }), id: "102", name: "Utilities" };
	const more = scheduleOccurrences(parsed(lease([deposit, utilities])), [{ id: 1, entity: ME, from: "2026-12-20" }], "2027-01-31");
	expect(more.map((o) => [o.reference, o.amount, o.estimate])).toEqual([
		["Deposit", 400_000, false],
		["Utilities, Jan 2027", 15_000, true],
	]);
});

test("a shared role gives the chart its share of the amount", () => {
	const owners = { ...lease(), roles: [role("1", "Landlord", "participant", [{ thing: ME, share: 5_000 }, { thing: "2", share: 5_000 }], true), role("2", "Tenant", "participant", [JORDAN])] };
	expect(scheduleOccurrences(parsed(owners), [{ id: 1, entity: ME, from: "2026-12-01" }], "2026-12-31")).toMatchObject([{ amount: 100_000 }]);
});

test("syncing keeps expected flows, incurs due ones as obligations with a counterparty by link, and is idempotent", () => {
	const { chart } = books();
	// Jordan is already a counterparty by name: the link goes to them, not to a new one.
	m.addCounterparty({ name: "Jordan Lee" });
	const first = sync(parsed(lease([rent({}, { amount: 210_000 })])), chart);
	expect(first).toMatchObject({ added: 5, changed: 0, voided: 0 });
	expect(first.incurred.map((o) => o.reference)).toEqual(["Rent, Nov 2026", "Rent, Dec 2026"]);
	const jordan = m.counterpartyNamed("Jordan Lee")!;
	expect(jordan.subject).toBe(JORDAN);
	expect(m.counterparties().filter((c) => c.subject === JORDAN)).toHaveLength(1);
	const dec = m.obligations().find((o) => o.reference === "Rent, Dec 2026")!;
	expect(dec).toMatchObject({ chart, creditor: { kind: "entity" }, debtor: { kind: "counterparty", id: jordan.id }, due: "2026-12-01", amount: 200_000, context: "50", contextName: "Harbor View lease", occurrence: "world:100:2026-12-01" });
	expect(dec.notes).toContain("Jordan Lee and Priya Shah owe it together.");
	expect(m.status(dec)).toBe("overdue");
	expect(m.upcoming().map((e) => [e.reference, e.amount])).toEqual([
		["Rent, Jan 2027", 200_000],
		["Rent, Feb 2027", 200_000],
		["Rent, Mar 2027", 210_000],
	]);
	// The same answer again changes nothing and writes nothing.
	const revisions = m.store.db.query<{ n: number }, []>("select count(*) as n from revision").get()!.n;
	expect(sync(parsed(lease([rent({}, { amount: 210_000 })])), chart)).toEqual({ added: 0, changed: 0, voided: 0, incurred: [] });
	expect(m.store.db.query<{ n: number }, []>("select count(*) as n from revision").get()!.n).toBe(revisions);
	expect(m.obligations()).toHaveLength(2);
});

test("reconciling: an incurred occurrence keeps its obligation, future ones follow the new timeline, a deleted schedule voids future ones only", () => {
	const { chart } = books();
	sync(parsed(lease()), chart);
	// The rent rises from Feb 1 in World: incurred months stay, future ones follow.
	const raised = sync(parsed(lease([{ ...rent(), timeline: [{ from: "", until: "2027-02-01", fields: rent().timeline[0].fields }, { from: "2027-02-01", until: "", fields: { ...rent().timeline[0].fields, amount: 220_000 } }] }])), chart);
	expect(raised).toMatchObject({ added: 0, changed: 2, voided: 0, incurred: [] });
	expect(m.obligations().map((o) => o.amount)).toEqual([200_000, 200_000]);
	expect(m.upcoming().map((e) => e.amount)).toEqual([200_000, 220_000, 220_000]);
	// A day passes into January: the January rent comes due, once.
	clock = Date.parse("2027-01-02T09:00:00");
	expect(sync(parsed(lease()), chart).incurred.map((o) => o.reference)).toEqual(["Rent, Jan 2027"]);
	expect(sync(parsed(lease()), chart).incurred).toEqual([]);
	// The person deletes a generated obligation: it isn't made again.
	const jan = m.obligations().find((o) => o.reference === "Rent, Jan 2027")!;
	m.deleteObligation(jan.id);
	expect(sync(parsed(lease()), chart).incurred).toEqual([]);
	// The schedule is deleted in World: the future ones are void, the incurred ones stay.
	const gone = sync(parsed(lease([])), chart);
	expect(gone.voided).toBe(2);
	expect(m.upcoming()).toEqual([]);
	expect(m.obligations().map((o) => o.reference)).toEqual(["Rent, Nov 2026", "Rent, Dec 2026"]);
	// It comes back: the voided ones come back too.
	expect(sync(parsed(lease()), chart).changed).toBe(2);
	expect(m.upcoming().map((e) => e.reference)).toEqual(["Rent, Feb 2027", "Rent, Mar 2027"]);
});

test("a variable schedule's obligation uses its estimate, marked, until the person sets the amount", () => {
	const { chart } = books();
	sync(parsed(lease([{ ...rent({ variable: true, amount: null, estimate: 15_000, due: "2026-01-15" }), id: "102", name: "Utilities" }])), chart);
	const dec = m.obligations().find((o) => o.reference === "Utilities, Dec 2026")!;
	expect(dec).toMatchObject({ amount: 15_000, estimate: true });
	m.changeObligation(dec.id, { amount: 16_240 });
	expect(m.obligation(dec.id)).toMatchObject({ amount: 16_240, estimate: false });
	// Without an estimate there's nothing to claim: it waits as an expected flow.
	const none = sync(parsed(lease([{ ...rent({ variable: true, amount: null, estimate: null, due: "2026-01-20" }), id: "103", name: "Repairs" }])), chart);
	expect(none.incurred).toEqual([]);
	expect(m.upcoming().filter((e) => e.termName === "Repairs").map((e) => e.amount)).toContain(null);
});

test("a payment is suggested for the open obligation it settles, and settling attributes it to the arrangement", () => {
	const { chart, checking } = books();
	sync(parsed(lease()), chart);
	const jordan = m.counterpartyNamed("Jordan Lee")!;
	const dec = m.obligations().find((o) => o.reference === "Rent, Dec 2026")!;
	const nov = m.obligations().find((o) => o.reference === "Rent, Nov 2026")!;
	// Near Dec 1, about the amount, from Jordan: December's rent.
	const pay = m.addTransaction({ account: checking.id, counterparty: jordan.id, amount: 200_000, date: "2026-12-03" });
	expect(m.suggestSettlement(m.entry(pay.id)!)?.obligation.id).toBe(dec.id);
	// Too little, too far from a due day, or from someone else: nothing.
	const small = m.addTransaction({ account: checking.id, counterparty: jordan.id, amount: 50_000, date: "2026-12-03" });
	expect(m.suggestSettlement(m.entry(small.id)!)).toBeUndefined();
	const other = m.addTransaction({ account: checking.id, counterparty: m.addCounterparty({ name: "Acme" }).id, amount: 200_000, date: "2026-12-02" });
	expect(m.suggestSettlement(m.entry(other.id)!)).toBeUndefined();
	// Priya is in the same role: her counterparty, linked to her, matches too.
	const priya = m.addCounterparty({ name: "Priya Shah", subject: PRIYA, subjectName: "Priya Shah" });
	const fromPriya = m.addTransaction({ account: checking.id, counterparty: priya.id, amount: 199_000, date: "2026-11-02" });
	expect(m.suggestSettlement(m.entry(fromPriya.id)!)?.obligation.id).toBe(nov.id);
	m.settle({ obligation: dec.id, entry: pay.id, posting: 1, amount: 200_000 });
	expect(m.attributeToObligation(pay.id, dec, { id: FLAT, name: "Harbor View flat" })).toBeDefined();
	expect(m.portions(pay.id, 2)).toEqual([{ amount: -200_000, subject: FLAT, subjectName: "Harbor View flat", context: "50", contextName: "Harbor View lease", unclassified: false }]);
	// An entry that settles something isn't suggested again; a reviewed attribution is never changed.
	expect(m.suggestSettlement(m.entry(pay.id)!)).toBeUndefined();
	expect(m.attributeToObligation(pay.id, dec, null)).toBeUndefined();
	// Without a counterparty, the account that settled their obligations before matches.
	const plain = m.addTransaction({ account: checking.id, amount: 200_000, date: "2026-11-03" });
	expect(m.suggestSettlement(m.entry(plain.id)!)?.obligation.id).toBe(nov.id);
});

// ── What a schedule says about paying it (World 1.8) ──

test("a schedule's grace days give each occurrence its late day, with autopay and the late fee; an older World says none of it", () => {
	const tenant = [{ id: 1, entity: JORDAN, from: "2026-12-01" }];
	// World 1.4 to 1.7 answers none of the fields: nothing is late before the day after it's due, nothing pays itself.
	expect(scheduleOccurrences(parsed(lease()), tenant, "2027-01-31").map((o) => [o.late, o.autopay, o.lateFee])).toEqual([
		[null, false, ""],
		[null, false, ""],
	]);
	const terms = scheduleOccurrences(parsed(lease([rent({ graceDays: 15, lateFee: " 5% of  the payment ", autopay: true })])), tenant, "2027-01-31");
	// Due Dec 1, late after Dec 16: late from Dec 17.
	expect(terms.map((o) => [o.date, o.late, o.autopay, o.lateFee])).toEqual([
		["2026-12-01", "2026-12-17", true, "5% of the payment"],
		["2027-01-01", "2027-01-17", true, "5% of the payment"],
	]);
	expect(lateDay("2026-12-01", 15)).toBe("2026-12-17");
	// No grace days at all (0) is late the day after it's due, as without them.
	expect(scheduleOccurrences(parsed(lease([rent({ graceDays: 0 })])), tenant, "2026-12-31")[0].late).toBe("2026-12-02");
	// What doesn't read as days (World allows 0 to 90) is left out; the occurrence stays.
	for (const graceDays of [-1, 91, 1.5, "15", null, {}]) expect(scheduleOccurrences(parsed(lease([rent({ graceDays, autopay: "yes", lateFee: 5 })])), tenant, "2026-12-31")).toMatchObject([{ date: "2026-12-01", late: null, autopay: false, lateFee: "" }]);
	// Each segment says its own: the terms change from March.
	const later = scheduleOccurrences(parsed(lease([rent({ graceDays: 5 }, { graceDays: 10, autopay: true })])), [{ id: 1, entity: JORDAN, from: "2027-02-01" }], "2027-03-20");
	expect(later.map((o) => [o.late, o.autopay])).toEqual([
		["2027-02-07", false],
		["2027-03-12", true],
	]);
});

test("within its grace days a payment is due, not overdue; the late day stays on the obligation and follows World until then", () => {
	const { chart } = books();
	clock = Date.parse("2026-12-10T12:00:00");
	const first = sync(parsed(lease([rent({ graceDays: 15, lateFee: "$50.00", autopay: true })])), chart);
	expect(first.incurred.map((o) => [o.reference, o.late, o.autopay, o.lateFee])).toEqual([
		["Rent, Nov 2026", "2026-11-17", true, "$50.00"],
		["Rent, Dec 2026", "2026-12-17", true, "$50.00"],
	]);
	const [nov, dec] = m.obligations();
	// Dec 10: November's is late since Nov 17; December's is due and has until Dec 16.
	expect(m.status(nov)).toBe("overdue");
	expect(graceUntil(nov, m.today())).toBeUndefined();
	expect(m.status(dec)).toBe("open");
	expect(graceUntil(dec, m.today())).toBe("2026-12-16");
	expect(m.upcoming().map((e) => [e.date, e.late, e.autopay, e.lateFee])).toEqual([
		["2027-01-01", "2027-01-17", true, "$50.00"],
		["2027-02-01", "2027-02-17", true, "$50.00"],
		["2027-03-01", "2027-03-17", true, "$50.00"],
	]);
	// The same answer again writes nothing.
	const revisions = () => m.store.db.query<{ n: number }, []>("select count(*) as n from revision").get()!.n;
	const kept = revisions();
	expect(sync(parsed(lease([rent({ graceDays: 15, lateFee: "$50.00", autopay: true })])), chart)).toEqual({ added: 0, changed: 0, voided: 0, incurred: [] });
	expect(revisions()).toBe(kept);
	// Its last day of grace, then the late day.
	clock = Date.parse("2026-12-16T12:00:00");
	expect(m.status(dec)).toBe("open");
	clock = Date.parse("2026-12-17T12:00:00");
	expect(m.status(dec)).toBe("overdue");
	expect(graceUntil(dec, m.today())).toBeUndefined();
	// World takes the grace days and autopay away: what isn't incurred follows, what is stays as it was agreed then.
	expect(sync(parsed(lease()), chart)).toMatchObject({ changed: 3, incurred: [] });
	expect(m.upcoming().map((e) => [e.late, e.autopay, e.lateFee])).toEqual([
		[undefined, undefined, undefined],
		[undefined, undefined, undefined],
		[undefined, undefined, undefined],
	]);
	expect(m.obligation(dec.id)).toMatchObject({ late: "2026-12-17", autopay: true, lateFee: "$50.00" });
	// The person moves its due day: its days of grace move with it.
	m.changeObligation(dec.id, { due: "2026-12-05" });
	expect(m.obligation(dec.id)).toMatchObject({ due: "2026-12-05", late: "2026-12-21" });
	expect(m.status(m.obligation(dec.id)!)).toBe("open");
	// An obligation entered by hand has none: late the day after it's due, as ever.
	const byHand = m.addObligation({ chart, creditor: { kind: "entity" }, debtor: { kind: "counterparty", id: m.counterpartyNamed("Jordan Lee")!.id }, reference: "INV-1", amount: 5_000, due: "2026-12-16" });
	expect(byHand.late).toBeUndefined();
	expect(m.status(byHand)).toBe("overdue");
});

// ── Deposits (World 1.8) ──

const to = (role: string) => ({ role, roleLabel: role === "1" ? "Landlord" : "Tenant", things: [] });
const deposit = (flows?: unknown[], fields: Record<string, unknown> = {}) => ({
	id: "110",
	type: "deposit",
	typeLabel: "Deposit",
	name: "Security deposit",
	notes: "",
	reads: "",
	timeline: [{ from: "", until: "", fields: { payer: to("2"), holder: to("1"), amount: 400_000, currency: "EUR", due: "2026-12-05", returnDays: 14, ...fields } }],
	...(flows && { flows }),
});
const FLOWS = [
	{ date: "2026-12-05", from: to("2"), to: to("1"), amount: 400_000, currency: "EUR", name: "Security deposit" },
	{ date: "2027-02-14", from: to("1"), to: to("2"), amount: 400_000, currency: "EUR", name: "Security deposit returned" },
];

test("a deposit's payment and its return are occurrences like a schedule's: who is in `from` pays, who is in `to` receives", () => {
	const ending = { ends: "2027-01-31" };
	const landlord = scheduleOccurrences(parsed(lease([deposit(FLOWS)], undefined, ending)), [{ id: 1, entity: ME, from: "2026-10-06" }], "2027-03-20");
	expect(landlord).toEqual([
		{ chart: 1, key: "world:110:2026-12-05", term: "110", termName: "Security deposit", arrangement: "50", arrangementName: "Harbor View lease", date: "2026-12-05", reference: "Security deposit", amount: 400_000, estimate: false, currency: "EUR", direction: "receivable", parties: [{ id: JORDAN, name: "Jordan Lee" }, { id: PRIYA, name: "Priya Shah" }], subject: { id: FLAT, name: "Harbor View flat" }, late: null, autopay: false, lateFee: "" },
		// It comes back two weeks after the lease ends, to whoever was the tenant on its last day.
		{ chart: 1, key: "world:110:2027-02-14", term: "110", termName: "Security deposit", arrangement: "50", arrangementName: "Harbor View lease", date: "2027-02-14", reference: "Security deposit returned", amount: 400_000, estimate: false, currency: "EUR", direction: "payable", parties: [{ id: JORDAN, name: "Jordan Lee" }, { id: PRIYA, name: "Priya Shah" }], subject: { id: FLAT, name: "Harbor View flat" }, late: null, autopay: false, lateFee: "" },
	]);
	// A tenant's chart sees the same two the other way round.
	expect(scheduleOccurrences(parsed(lease([deposit(FLOWS)], undefined, ending)), [{ id: 2, entity: JORDAN, from: "2026-10-06" }], "2027-03-20").map((o) => [o.date, o.direction, o.parties.map((p) => p.name)])).toEqual([
		["2026-12-05", "payable", ["Me"]],
		["2027-02-14", "receivable", ["Me"]],
	]);
	// Only from the books' start to the horizon; a chart in neither role gets none.
	expect(scheduleOccurrences(parsed(lease([deposit(FLOWS)])), [{ id: 1, entity: ME, from: "2026-12-06" }], "2027-02-13")).toEqual([]);
	expect(scheduleOccurrences(parsed(lease([deposit(FLOWS)])), [{ id: 3, entity: "77", from: "2026-10-06" }], "2027-03-20")).toEqual([]);
	// A World before 1.8 answers a deposit without flows: nothing, as before.
	expect(scheduleOccurrences(parsed(lease([deposit()])), [{ id: 1, entity: ME, from: "2026-10-06" }], "2027-03-20")).toEqual([]);
	expect(parsed(lease([deposit()]))[0].terms[0]).not.toHaveProperty("flows");
	// Flows that don't read as one are left out: no day, no amount, the same role both ways, a role the arrangement hasn't.
	const odd = [{ ...FLOWS[0], date: "soon" }, { ...FLOWS[0], date: "2026-12-06", amount: 0 }, { ...FLOWS[0], date: "2026-12-07", to: to("2") }, { ...FLOWS[0], date: "2026-12-08", from: to("9") }, null, "x", { ...FLOWS[0], date: "2026-12-09", name: "" }];
	expect(scheduleOccurrences(parsed(lease([deposit(odd)])), [{ id: 1, entity: ME, from: "2026-10-06" }], "2027-03-20").map((o) => [o.date, o.reference])).toEqual([["2026-12-09", "Security deposit"]]);
	// Only a deposit's flows count: another type's are not read.
	expect(scheduleOccurrences(parsed(lease([{ ...deposit(FLOWS), type: "loan" }])), [{ id: 1, entity: ME, from: "2026-10-06" }], "2027-03-20")).toEqual([]);
});

test("a deposit paid is an obligation once its day has come; its return waits as an expected flow", () => {
	const { chart } = books();
	const first = sync(parsed(lease([rent(), deposit(FLOWS)])), chart);
	expect(first.incurred.map((o) => [o.reference, o.due, o.amount, o.occurrence])).toEqual([
		["Rent, Nov 2026", "2026-11-01", 200_000, "world:100:2026-11-01"],
		["Rent, Dec 2026", "2026-12-01", 200_000, "world:100:2026-12-01"],
		["Security deposit", "2026-12-05", 400_000, "world:110:2026-12-05"],
	]);
	const paid = m.obligations().find((o) => o.reference === "Security deposit")!;
	expect(m.direction(paid)).toBe("receivable");
	expect(paid.notes).toContain("Harbor View lease");
	expect(m.upcoming().filter((e) => e.term === "110").map((e) => [e.reference, e.date, e.amount, e.direction])).toEqual([["Security deposit returned", "2027-02-14", 400_000, "payable"]]);
	// World moves the return (the lease ends later): the expected flow of the old day is void, the new one is kept.
	const moved = [FLOWS[0], { ...FLOWS[1], date: "2027-03-14" }];
	expect(sync(parsed(lease([rent(), deposit(moved)])), chart)).toMatchObject({ added: 1, voided: 1, incurred: [] });
	expect(m.upcoming().filter((e) => e.term === "110").map((e) => e.date)).toEqual(["2027-03-14"]);
	expect(m.obligations().filter((o) => o.reference === "Security deposit")).toHaveLength(1);
});

// ── Loan payments (Settle and split) ──

const party = (role: string, roleLabel: string) => ({ role, roleLabel, things: [] });
const paymentFields = (fields: Record<string, unknown> = {}) => ({ debtor: party("2", "Borrower"), creditor: party("3", "Servicer"), variable: false, amount: 215_000, estimate: null, currency: "EUR", recurrence: { freq: "monthly", interval: 1 }, due: "2018-10-01", repays: { term: "201", name: "Loan" }, escrow: 45_000, autopay: true, graceDays: 15, lateFee: "", ...fields });
const mortgage = (fields: Record<string, unknown> = {}, rate: string | null = "6.25") =>
	parsed({
		id: "70",
		name: "Maple Street mortgage",
		label: "Maple Street mortgage",
		starts: "2018-09-01",
		ends: "",
		roles: [role("1", "Lender", "participant", [BANK]), role("2", "Borrower", "participant", [ME]), role("3", "Servicer", "participant", [SERVICER])],
		terms: [
			{ id: "200", type: "commitment-schedule", name: "Payment", timeline: [{ from: "", until: "", fields: paymentFields(fields) }] },
			{ id: "201", type: "loan", name: "Loan", timeline: [{ from: "", until: "", fields: { lender: party("1", "Lender"), borrower: party("2", "Borrower"), principal: 32_000_000, currency: "EUR", disbursed: "2018-09-01", months: 300, repayment: "amortizing", balloon: null } }] },
			...(rate === null ? [] : [{ id: "202", type: "interest-rate", name: "Interest", timeline: [{ from: "", until: "", fields: { debtor: party("2", "Borrower"), creditor: party("1", "Lender"), on: "borrowing", rate, rateType: "fixed", currency: "EUR" } }] }]),
		],
	});
/** The books with the mortgage's loan account (what is owed on Oct 6), its obligations synced, and December's payment made from checking. */
function borrowing(options: { category?: string | null; fields?: Record<string, unknown> } = {}) {
	const { chart, checking } = books();
	const loan = m.addAccount({ name: "Maple Street mortgage", kind: "loan", opening: -23_099_680, opened: "2026-10-06", arrangement: "70", arrangementName: "Maple Street mortgage" });
	const world = mortgage(options.fields);
	sync(world, chart);
	const servicer = m.counterpartyNamed("Cedar Home Servicing")!;
	const [nov, dec] = m.obligations();
	const category = options.category === null ? null : m.categoryNamed(options.category ?? "Home: Rent or mortgage")!.id;
	const pay = m.addTransaction({ account: checking.id, counterparty: servicer.id, category, amount: -215_000, date: "2026-12-01" });
	const plan = (entry = pay.id, o = dec) => {
		const e = m.entry(entry)!;
		const terms = repaymentOn(world, "70", "200", o.due)!;
		return m.planSplit(e, 1, o, { arrangement: "70", rate: terms.rate!, escrow: terms.escrow });
	};
	const label = (ledger: number, p?: SplitPlan) => (ledger === NEW_LEDGER && p?.create ? `${p.create.label} (new)` : (m.accounts().find((a) => a.ledger === ledger)?.name ?? m.ledgerLabel(ledger)));
	const parts = (p = plan()) => p?.parts.map((x) => [x.kind, label(x.ledger, p), x.amount]);
	return { chart, checking, loan, servicer, nov, dec, pay, plan, parts, label };
}

test("a loan payment's plan: interest on what the loan account owed, the schedule's escrow, the rest a transfer to the loan", () => {
	const b = borrowing();
	expect(b.dec).toMatchObject({ due: "2026-12-01", amount: 215_000, late: "2026-12-17", autopay: true });
	expect(m.suggestSettlement(m.entry(b.pay.id)!)?.obligation.id).toBe(b.dec.id);
	const plan = b.plan()!;
	// $230,996.80 owed at 6.25%: $1,203.11 interest. Escrow stays on the entry's ledger account; interest
	// goes to the loan's own interest ledger account, which the chart doesn't have yet: the plan adds it under Fees & interest.
	expect(plan).toMatchObject({ entry: b.pay.id, posting: 1, owed: 23_099_680, rate: "6.25", create: { name: "Maple Street mortgage interest", parent: m.categoryNamed("Fees & interest")!.id, label: "Fees & interest: Maple Street mortgage interest" } });
	expect(b.parts(plan)).toEqual([
		["interest", "Fees & interest: Maple Street mortgage interest (new)", 120_311],
		["principal", "Maple Street mortgage", 49_689],
		["escrow", "Home: Rent or mortgage", 45_000],
	]);
	// The cash posting stays as it is; the other one stays with the part on its ledger account; the entry balances.
	expect(plan.postings.map((p) => [p.key, b.label(p.ledger, plan), p.amount, p.memo])).toEqual([
		[1, "Everyday checking", -215_000, ""],
		[3, "Fees & interest: Maple Street mortgage interest (new)", 120_311, "Interest"],
		[4, "Maple Street mortgage", 49_689, "Principal"],
		[2, "Home: Rent or mortgage", 45_000, "Escrow"],
	]);
	expect(plan.postings.reduce((t, p) => t + p.amount, 0)).toBe(0);
	expect(plan.next).toBe(5);
	// Nothing changed by planning; applying it (with the ledger account it adds) leaves a split the loan account takes the principal of.
	expect(m.entry(b.pay.id)!.postings).toHaveLength(2);
	const interest = m.addLedger({ chart: b.chart, name: plan.create!.name, type: "expense", parent: plan.create!.parent });
	m.changeEntry(b.pay.id, { postings: plan.postings.map((p) => (p.ledger === NEW_LEDGER ? { ...p, ledger: interest.id } : p)), next: plan.next });
	expect(m.shape(m.entry(b.pay.id)!)).toBe("split");
	expect(m.balance(b.loan.id).balance).toBe(-23_099_680 + 49_689);
	// Once split, there is nothing left to divide.
	expect(b.plan()).toBeUndefined();
	// January's payment: its interest is on what is owed after December's principal.
	clock = Date.parse("2027-01-02T09:00:00");
	sync(mortgage(), b.chart);
	const jan = m.obligations().find((o) => o.due === "2027-01-01")!;
	const next = m.addTransaction({ account: b.checking.id, counterparty: b.servicer.id, category: m.categoryNamed("Home: Rent or mortgage")!.id, amount: -215_000, date: "2027-01-01" });
	// The loan's interest ledger account is there now: it is used, found by its name, and nothing is added.
	expect(b.plan(next.id, jan)!.create).toBeUndefined();
	expect(b.parts(b.plan(next.id, jan))).toEqual([
		["interest", "Fees & interest: Maple Street mortgage interest", 120_052],
		["principal", "Maple Street mortgage", 49_948],
		["escrow", "Home: Rent or mortgage", 45_000],
	]);
});

test("where a loan payment's parts go: an escrow account linked to the arrangement, the entry's ledger account, else the chart's defaults", () => {
	// Without escrow in the schedule, interest still goes to the loan's own ledger account: the entry's only keeps escrow.
	const plain = borrowing({ fields: { escrow: null, amount: 170_000 } });
	const less = m.addTransaction({ account: plain.checking.id, counterparty: plain.servicer.id, category: m.categoryNamed("Home: Rent or mortgage")!.id, amount: -170_000, date: "2026-12-01" });
	const p = plain.plan(less.id)!;
	expect(plain.parts(p)).toEqual([
		["interest", "Fees & interest: Maple Street mortgage interest (new)", 120_311],
		["principal", "Maple Street mortgage", 49_689],
	]);
	expect(p.postings.map((x) => x.key)).toEqual([1, 2, 3]);
	// An asset account linked to the same arrangement is the escrow account: escrow is a transfer to it.
	m.addAccount({ name: "Mortgage escrow", kind: "savings", opening: 0, opened: "2026-10-06", arrangement: "70", arrangementName: "Maple Street mortgage" });
	m.changeObligation(plain.dec.id, { amount: 215_000 });
	const withEscrow = m.planSplit(m.entry(plain.pay.id)!, 1, m.obligation(plain.dec.id)!, { arrangement: "70", rate: "6.25", escrow: 45_000 })!;
	expect(plain.parts(withEscrow)).toEqual([
		["interest", "Fees & interest: Maple Street mortgage interest (new)", 120_311],
		["principal", "Maple Street mortgage", 49_689],
		["escrow", "Mortgage escrow", 45_000],
	]);
	// A liability linked to it (a second loan, a card) is no escrow account.
	expect(m.accounts().filter((a) => a.arrangement === "70").map((a) => a.kind)).toEqual(["savings", "loan"]);
});

test("a loan payment nobody categorized: escrow to Uncategorized expenses, interest to the loan's own ledger account", () => {
	const b = borrowing({ category: null });
	expect(b.parts()).toEqual([
		["interest", "Fees & interest: Maple Street mortgage interest (new)", 120_311],
		["principal", "Maple Street mortgage", 49_689],
		["escrow", "Uncategorized expenses", 45_000],
	]);
	// Without a ledger account named Fees & interest, the loan's interest ledger account is added at the top level.
	const fees = m.categoryNamed("Fees & interest")!;
	m.changeLedger(fees.id, { name: "Bank charges" });
	expect(b.plan()!.create).toEqual({ name: "Maple Street mortgage interest", parent: null, label: "Maple Street mortgage interest" });
	// One the person made, by that name, anywhere in the chart, is the one used.
	const own = m.addLedger({ chart: b.chart, name: "maple street mortgage interest", type: "expense", parent: m.categoryNamed("Home")!.id });
	expect(b.plan()!.create).toBeUndefined();
	expect(b.plan()!.parts[0].ledger).toBe(own.id);
	// Deleted again: the plan adds it once more, at the top level.
	m.deleteLedger(own.id);
	expect(b.parts()).toEqual([
		["interest", "Maple Street mortgage interest (new)", 120_311],
		["principal", "Maple Street mortgage", 49_689],
		["escrow", "Uncategorized expenses", 45_000],
	]);
});

test("no plan without a loan account linked to the arrangement, for a transfer, money in, or an attribution the person divided", () => {
	const b = borrowing();
	expect(b.plan()).toBeDefined();
	// The rate doesn't read as one.
	expect(m.planSplit(m.entry(b.pay.id)!, 1, b.dec, { arrangement: "70", rate: "?", escrow: null })).toBeUndefined();
	// Another arrangement's loan account is not this loan's.
	expect(m.planSplit(m.entry(b.pay.id)!, 1, b.dec, { arrangement: "71", rate: "6.25", escrow: null })).toBeUndefined();
	// A void obligation.
	m.changeObligation(b.dec.id, { void: true });
	expect(b.plan(b.pay.id, m.obligation(b.dec.id)!)).toBeUndefined();
	m.changeObligation(b.dec.id, { void: false });
	// The person divided its attribution: it is theirs to split.
	const half = { subject: null, subjectName: "", context: null, contextName: "" };
	m.replaceAttribution(b.pay.id, 2, [{ ...half, amount: 100_000, unclassified: false }, { ...half, amount: 115_000, unclassified: true }]);
	expect(b.plan()).toBeUndefined();
	m.replaceAttribution(b.pay.id, 2, [{ ...half, amount: 215_000, unclassified: true }]);
	expect(b.plan()).toBeDefined();
	// A transfer to the loan account is principal already.
	const transfer = m.addTransfer({ from: b.checking.id, to: b.loan.id, amount: 215_000, date: "2026-12-01" });
	expect(b.plan(transfer.id)).toBeUndefined();
	m.deleteEntry(transfer.id);
	// Money in from the servicer (a refund) pays nothing.
	const refund = m.addTransaction({ account: b.checking.id, counterparty: b.servicer.id, amount: 215_000, date: "2026-12-01" });
	expect(b.plan(refund.id)).toBeUndefined();
	// The loan account opened after the payment: it takes no posting before that day.
	m.changeAccount(b.loan.id, { opened: "2026-12-02" });
	expect(b.plan()).toBeUndefined();
	m.changeAccount(b.loan.id, { opened: "2026-10-06" });
	// Archived, or no longer a loan: no loan account.
	m.changeAccount(b.loan.id, { archived: true });
	expect(b.plan()).toBeUndefined();
	m.changeAccount(b.loan.id, { archived: false, arrangement: null, arrangementName: "" });
	expect(b.plan()).toBeUndefined();
});
