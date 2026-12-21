// World's commitment schedules as Money reads them (schedules.ts) and keeps them (model.ts):
// occurrences for each chart whose entity is in a role on the day, expected flows, the obligations
// they become once due, reconciling with World's later answers, and settlement suggestions. The
// people, flats and leases are fictional.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Money } from "../src/model";
import { parseArrangements, scheduleOccurrences, shareOn, type ArrangementDetail, type RoleDetail } from "../src/schedules";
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
const LABELS: Record<string, string> = { [ME]: "Me", [JORDAN]: "Jordan Lee", [PRIYA]: "Priya Shah", [FLAT]: "Harbor View flat", [INSURER]: "Harbor Mutual" };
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
	m = new Money(new Store(join(dir, "money.sqlite")), () => clock, () => dir, () => "de-DE");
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
