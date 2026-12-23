// Money's screens on the SDK's fake host: every render is checked against the declaration (the map
// agents read), and every change goes through the events the person's screen or an agent sends.
// World is a fake `subjects` service (API 1.6); its things, arrangements and events are fictional.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PERSON, type Preferences } from "@toolbelt/sdk";
import { fakeHost, type FakeService } from "@toolbelt/sdk/testing";
import { ACCOUNTS, COUNTERPARTIES, OBLIGATIONS, SETTINGS, surface, TRANSACTIONS, ui } from "../src/declared";
import { Money } from "../src/model";
import { moneyPlugin } from "../src/plugin";
import { SAMPLE_ACCOUNTS, SAMPLE_COUNTERPARTIES, SAMPLE_RECEIPTS, SAMPLE_TRANSACTIONS, SAMPLE_TRANSFERS } from "../src/sample";
import { Store } from "../src/store";

const CAPS = ["ui.core", "agent.declared-map", "ui.rich-fields", "ui.row-pane", "ui.action-key", "agent.lists", "event.unchanged", "ui.history", "ui.history-created", "navigate", "ui.list-open", "agent.required-fields", "services", "services.changes", "ui.typed-values", "preferences", "agent.preview-summary", "ui.segmented-field", "ui.date-styles", "ui.group-add", "ui.page-sidebar"];
const AGENT = "agent-1";
const T = surface(TRANSACTIONS);
const A = surface(ACCOUNTS);
const C = surface(COUNTERPARTIES);
const O = surface(OBLIGATIONS);
const S = surface(SETTINGS);

/** World's subjects as the fake service answers them. */
/** `about`: an arrangement's subject things, as `subjects.arrangements` (1.4) answers them in its roles. */
type Subject = { id: string; type: string; name: string; self?: boolean; about?: string[] };
const subject = ({ about: _, ...s }: Subject) => ({ typeLabel: s.type, label: s.name, kind: "x", kindLabel: "X", icon: "circle", archived: false, self: false, screen: "things", ...s });
const arrangement = (s: Subject) => ({ id: s.id, name: s.name, label: s.name, roles: [{ id: "r1", name: "Vehicle", participation: "subject", things: s.about ?? [] }, { id: "r2", name: "Lessor", participation: "participant", things: ["1"] }], terms: [] });
let subjects: Subject[] = [];
/** When set, `subjects.arrangements` answers these instead (arrangements with their roles and terms). */
let details: unknown[] | undefined;
const WORLD: Subject[] = [
	{ id: "1", type: "thing", name: "Me", self: true },
	{ id: "2", type: "thing", name: "Honda Civic" },
	{ id: "3", type: "arrangement", name: "Car lease", about: ["2"] },
	{ id: "4", type: "event", name: "Summer trip" },
	{ id: "5", type: "thing", name: "Northwind Studio" },
];
const world = (api = "1.6.0"): FakeService => ({
	state: { state: "available", provider: { id: "world", name: "World", version: "0.4.0", api } },
	methods: {
		arrangements: () => ({ arrangements: details ?? subjects.filter((s) => s.type === "arrangement").map(arrangement) }),
		list: () => ({ subjects: subjects.map(subject) }),
		get: (p) => ({ subjects: subjects.filter((s) => (p as { ids: string[] }).ids.includes(s.id)).map(subject) }),
	},
});

let dir: string;
let file: string;
let clock = Date.parse("2026-12-19T12:00:00");
let host: ReturnType<typeof fakeHost> | undefined;
/** What the plugin asked to open: [path, reveal]. */
let opened: [string, boolean][] = [];
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "money-"));
	file = join(dir, "money.sqlite");
	clock = Date.parse("2026-12-19T12:00:00");
	opened = [];
	subjects = [...WORLD];
	details = undefined;
});
afterEach(async () => {
	// Every screen rendered in a test matched the declaration, and every message passed the host's checks.
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	await host?.close();
	host = undefined;
	rmSync(dir, { recursive: true, force: true });
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

/** Opens the database the plugin uses, runs `fn` on it and closes it again. */
function withMoney<R>(fn: (m: Money) => R): R {
	const m = new Money(new Store(file), () => clock, () => dir);
	try {
		return fn(m);
	} finally {
		m.store.close();
	}
}

/** Two accounts, two counterparties and three transactions, the newest first. */
function books(m: Money) {
	const checking = m.addAccount({ name: "Everyday checking", opening: 100_000, opened: "2026-11-01" });
	const card = m.addAccount({ name: "Visa card", kind: "credit", opening: -20_000, opened: "2026-11-01" });
	const groceries = m.categoryNamed("Food: Groceries")!.id;
	const grocer = m.addCounterparty({ name: "Greenleaf Market", ledger: groceries });
	const employer = m.addCounterparty({ name: "Acme Robotics Ltd", ledger: m.categoryNamed("Salary")!.id });
	m.addTransaction({ account: checking.id, counterparty: employer.id, category: employer.ledger, amount: 300_000, date: "2026-11-25", cleared: true });
	m.addTransaction({ account: card.id, counterparty: grocer.id, category: groceries, amount: -4_520, date: "2026-12-03" });
	m.addTransaction({ account: checking.id, counterparty: grocer.id, category: groceries, amount: -1_299, date: "2026-12-10", notes: "Milk and bread" });
}

/** The books, and a company's chart with its own account, in `currency` (US dollars by default). */
function company(m: Money, currency?: string) {
	books(m);
	const studio = m.addChart({ name: "Northwind Studio Ltd", entityName: "Northwind Studio Ltd", currency });
	m.addAccount({ name: "Studio current account", chart: studio.id, opening: 1_000_000, opened: "2026-11-01" });
	m.addCounterparty({ name: "Bluefin Design Co", ledger: m.categoryNamed("Sales", studio.id)!.id });
}

async function start(seed: (m: Money) => void = () => {}, options: { sandbox?: boolean; caps?: string[]; world?: boolean; api?: string; preferences?: Partial<Preferences> } = {}) {
	withMoney(seed);
	host = fakeHost(moneyPlugin({ file, now: () => ++clock, open: (path, reveal) => void opened.push([path, reveal]) }), { sandbox: options.sandbox, preferences: options.preferences, services: options.world === false ? {} : { subjects: world(options.api) } });
	await host.hello(options.caps ?? CAPS);
	for (const s of [T, A, C, O, S]) await host.open(s);
	await host.idle();
	return host;
}

const walk = (n: any): any[] => (n ? [n, ...(n.children ?? []).flatMap(walk)] : []);
/** A screen's latest tree as the person reads it: amounts and dates written by their preferences. */
const tree = (s: string = T, instance: string = PERSON): any => host!.shown(s, instance);
/** A page's table, by its id (each screen's first by default). */
const table = (s: string = T, id?: string) => walk(tree(s)).find((n) => n.type === "table" && (id === undefined || n.id === id));
const titleKey = (s: string) => (s === T ? "counterparty" : s === O ? "title" : "name");
const text = (cell: any) => (cell && typeof cell === "object" ? cell.text : cell);
/** A row's cells as their texts. */
const plain = (r: any) => Object.fromEntries(Object.entries(r.cells).map(([k, v]) => [k, text(v)]));
/** A cell's second line. */
const sub = (cell: any) => (cell && typeof cell === "object" ? cell.sub : undefined);
/** A table's rows, each followed by the rows nested under it. */
const rowsOf = (rows: any[]): any[] => rows.flatMap((r) => [r, ...rowsOf(r.children ?? [])]);
const titles = (s: string = T, id?: string) => rowsOf(table(s, id).rows).map((r: any) => text(r.cells[titleKey(s)]));
const rowsTitled = (s: string, title: string, id?: string) => rowsOf(table(s, id).rows).filter((r: any) => text(r.cells[titleKey(s)]) === title);
const row = (s: string, title: string, id?: string) => rowsTitled(s, title, id)[0];
const event = (s: string, name: string, payload?: unknown) => host!.event(s, name, payload);
/** Settings' sidebar of charts of accounts, as the person's screen shows it. */
const sidebar = (instance?: string) => host!.sidebar(S, instance)!;
const chartTitles = () => sidebar().items.map((i) => i.title);
const chartItem = (title: string) => sidebar().items.find((i) => i.title === title)!;
/** The chosen chart's form above its ledger accounts. */
const chartForm = (instance?: string) => walk(tree(S, instance)).find((n) => n.type === "form" && n.id === "chart");
const agentEvent = (s: string, name: string, payload?: unknown) => host!.event(s, name, payload, { instance: AGENT, origin: "agent", agent: "Claude Code" });
const card = (pane: any[], title: string): any => pane.find((n) => n.type === "card" && n.title === title);
const fields = (form: any) => Object.fromEntries(form.fields.map((f: any) => [f.id, f.value]));
const dialogForm = () => tree().dialog.children.find((n: any) => n.type === "form");
const dialogFormOf = (s: string) => tree(s).dialog.children.find((n: any) => n.type === "form");
const draft = (s: string, form: string, field: string, value: unknown) => event(s, "field", { form, field, value });
/** A money field's value in US dollars. */
const usd = (minor: number) => ({ minor, currency: "USD" });
const ids = () =>
	withMoney((m) => ({
		checking: String(m.accountNamed("Everyday checking")!.id),
		card: String(m.accountNamed("Visa card")!.id),
		studio: String(m.accountNamed("Studio current account")?.id),
		groceries: String(m.categoryNamed("Food: Groceries")!.id),
		salary: String(m.categoryNamed("Salary")!.id),
		food: String(m.categoryNamed("Food")!.id),
		grocer: String(m.counterpartyNamed("Greenleaf Market")!.id),
		personal: String(m.charts()[0].id),
	}));

// ── Transactions ──

test("a new Money shows empty screens, says to add an account first, and has the person's chart with its categories", async () => {
	await start();
	expect(table(T).rows).toEqual([]);
	expect(table(T).empty).toMatchObject({ title: "Add a financial account first", icon: "landmark" });
	expect(tree(T).summary).toBe("0 journal entries · In $0.00 · Out $0.00");
	expect(table(A).rows).toEqual([]);
	expect(chartTitles()).toEqual(["Personal"]);
	expect(sidebar().selected).toBe(chartItem("Personal").id);
	expect(titles(S, "ledgers").slice(0, 5)).toEqual(["Uncategorized income", "Salary", "Interest", "Gifts received", "Other income"]);
	expect(tree(S).summary).toBe("1 chart of accounts in USD · 30 ledger accounts");
});

test("transactions list newest first, grouped by month, with signed amounts and their drawer", async () => {
	await start(books);
	expect(titles()).toEqual(["Greenleaf Market", "Greenleaf Market", "Acme Robotics Ltd"]);
	const [milk, cardRow, pay] = table().rows;
	// Each month says what came in and went out of it, net, in the amount column.
	expect(milk.group).toEqual([{ id: "2026-12", label: "December 2026", icon: "calendar", summary: { label: "Net", value: "-$58.19", column: "amount" } }]);
	expect(pay.group[0]).toMatchObject({ label: "November 2026", summary: { value: "+$3,000.00" } });
	// What it was for is under who it was with.
	expect(milk.cells).toMatchObject({ counterparty: { text: "Greenleaf Market", sub: "Food: Groceries" }, account: "Everyday checking", date: "Dec 10", amount: { text: "-$12.99" } });
	expect(pay.cells.amount).toEqual({ text: "+$3,000.00", tone: "success" });
	expect(pay.cells.counterparty.marks).toEqual([{ icon: "circle-check", tooltip: "Cleared" }]);
	expect(cardRow.actions).toEqual(["clear", "delete-transaction"]);
	expect(pay.actions).toEqual(["unclear", "delete-transaction"]);
	const form = milk.pane.find((n: any) => n.type === "form");
	expect(fields(form)).toMatchObject({ counterparty: "Greenleaf Market", amount: usd(1299), flow: "out", date: "2026-12-10", category: ids().groceries, account: ids().checking, subject: "", context: "", classified: false, cleared: false, notes: "Milk and bread" });
	expect(card(milk.pane, "Postings").actions.map((a: any) => a.id)).toEqual(["add-split", "split-attribution"]);
	// Add is a plus; Split attribution is named on the section's header (`ui.section-button-label`).
	expect(card(milk.pane, "Postings").actions).toMatchObject([{ icon: "plus" }, { label: "Split attribution", icon: "split", showLabel: true }]);
	expect(card(milk.pane, "Postings").actions[0].showLabel).toBeUndefined();
	// One category with one portion: its attribution is in the form, not a card.
	expect(card(milk.pane, "Attribution")).toBeUndefined();
	expect(card(milk.pane, "Documents").actions.map((a: any) => a.id)).toEqual(["add-receipt"]);
	expect(card(milk.pane, "History").children[0]).toMatchObject({ type: "history", row: milk.id });
	expect(tree().summary).toBe("3 journal entries · In $3,000.00 · Out -$58.19");
});

test("filtered to one account, each transaction shows the balance after it, and the summary its balances", async () => {
	await start(books);
	const { checking, card: visa } = ids();
	await host!.setView(T, PERSON, { filters: { account: [checking] } });
	expect(table().columns.map((c: any) => c.key)).toContain("balance");
	expect(table().rows.map((r: any) => text(r.cells.balance))).toEqual(["$3,987.01", "$4,000.00"]);
	expect(tree().summary).toBe("2 journal entries · Balance $3,987.01 · Cleared $4,000.00");
	await host!.setView(T, PERSON, { filters: { account: [checking, visa] } });
	expect(table().columns.map((c: any) => c.key)).not.toContain("balance");
});

test("filters by category (a group takes its children), counterparty, date and attribution, and search by words", async () => {
	await start(books);
	const x = ids();
	const f = (id: string) => tree().filters.find((y: any) => y.id === id);
	expect(f("counterparty").options.find((o: any) => o.value === x.grocer).count).toBe(2);
	expect(f("date").options.find((o: any) => o.value === "this-month").count).toBe(2);
	expect(f("category").options.find((o: any) => o.value === x.food).count).toBe(2);
	await host!.setView(T, PERSON, { filters: { category: [x.salary] } });
	expect(titles()).toEqual(["Acme Robotics Ltd"]);
	await host!.setView(T, PERSON, { filters: { category: [x.food] } });
	expect(titles()).toEqual(["Greenleaf Market", "Greenleaf Market"]);
	await host!.setView(T, PERSON, { filters: { category: [], counterparty: [x.grocer], date: ["this-month"] } });
	expect(table().rows).toHaveLength(2);
	await host!.setView(T, PERSON, { filters: { counterparty: [], date: ["last-month"] } });
	expect(titles()).toEqual(["Acme Robotics Ltd"]);
	// Every category posting starts unclassified.
	await host!.setView(T, PERSON, { filters: { date: [], attribution: ["unclassified"] } });
	expect(table().rows).toHaveLength(3);
	await host!.setView(T, PERSON, { search: "milk", filters: { attribution: [] } });
	expect(table().rows.map((r: any) => r.cells.amount.text)).toEqual(["-$12.99"]);
	await host!.setView(T, PERSON, { search: "45.20" });
	expect(table().rows).toHaveLength(1);
	await host!.setView(T, PERSON, { search: "nothing like this" });
	expect(table().empty.title).toBe("Nothing matches");
});

test("New transaction: a new counterparty is added by name, an unsigned amount is money out, and Save selects it", async () => {
	await start(books);
	await event(T, "new-transaction", {});
	expect(tree().dialog.id).toBe("transaction-new");
	// It starts on the account used last, today.
	expect(fields(dialogForm())).toMatchObject({ account: ids().checking, date: "2026-12-19", amount: null, flow: "out" });
	await draft(T, "transaction-draft", "counterparty", "Quill & Ink Café");
	await draft(T, "transaction-draft", "amount", "6.50");
	await draft(T, "transaction-draft", "category", "Food: Eating out");
	const result = await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(result.error).toBeUndefined();
	const cafe = row(T, "Quill & Ink Café");
	expect(cafe.cells).toMatchObject({ amount: { text: "-$6.50" }, counterparty: { sub: "Food: Eating out" }, date: "Dec 19" });
	expect(result.records).toEqual([{ row: cafe.id, kind: "add" }]);
	expect(result.navigations).toEqual([{ screen: TRANSACTIONS, select: cafe.id }]);
	expect(titles(C)).toContain("Quill & Ink Café");
	expect(tree().dialog).toBeUndefined();
});

test("New transaction: a counterparty fills its category; an income category makes an unsigned amount money in; no category is uncategorized", async () => {
	await start(books);
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "counterparty", "Acme Robotics Ltd");
	expect(fields(dialogForm())).toMatchObject({ category: ids().salary, flow: "in" });
	await draft(T, "transaction-draft", "amount", usd(300_000));
	await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(table().rows[0].cells.amount.text).toBe("+$3,000.00");
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "amount", "+2.50");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(table().rows[0].cells).toMatchObject({ counterparty: { text: "No counterparty", sub: "No ledger account" }, amount: { text: "+$2.50" } });
	expect(withMoney((m) => m.ledger(m.entries()[0].postings[1].ledger)!.name)).toBe("Uncategorized income");
});

test("New transaction: a subject and a context from World attribute it; picking a context suggests its subject", async () => {
	await start(books);
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "counterparty", "Greenleaf Market");
	await draft(T, "transaction-draft", "amount", "40");
	const contexts = dialogForm().fields.find((f: any) => f.id === "context").options.map((o: any) => o.label);
	expect(contexts).toEqual(expect.arrayContaining(["Car lease", "Summer trip"]));
	await draft(T, "transaction-draft", "context", "Car lease");
	expect(fields(dialogForm())).toMatchObject({ context: "3", subject: "2" });
	expect(dialogForm().fields.find((f: any) => f.id === "context").description).toBe("An arrangement or an event in World it was part of.");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	const r = table().rows[0];
	expect(fields(r.pane.find((n: any) => n.type === "form"))).toMatchObject({ subject: "2", context: "3", classified: true });
	// World names are remembered for when World isn't there.
	expect(withMoney((m) => m.store.seen("2")?.name)).toBe("Honda Civic");
	// An event suggests nothing: World doesn't say who was in it.
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "context", "Summer trip");
	expect(fields(dialogForm())).toMatchObject({ context: "4", subject: "" });
});

test("without World, a journal entry's dialog and drawer leave out what World would name", async () => {
	await start(books, { world: false });
	await event(T, "new-transaction", {});
	expect(dialogForm().fields.map((f: any) => f.id)).toEqual(["counterparty", "amount", "flow", "category", "date", "account", "cleared", "notes"]);
	await event(T, "dialog-close", {});
	expect(table().rows[0].pane[0].fields.map((f: any) => f.id)).toEqual(["counterparty", "amount", "flow", "category", "date", "account", "cleared", "notes"]);
});

test("a World before subjects 1.4 isn't asked for arrangements, and a context suggests nothing", async () => {
	await start(books, { api: "1.3.0" });
	expect(host!.serviceCalls.map((c) => c.method)).toEqual(["list"]);
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "context", "Car lease");
	expect(fields(dialogForm())).toMatchObject({ context: "3", subject: "" });
});

test("a refused Save says why in the dialog and adds nothing, not even the new counterparty", async () => {
	await start(books);
	await event(T, "new-transaction", {});
	expect((await event(T, "save-transaction", { dialog: "transaction-new" })).error).toBe("Give the amount.");
	await draft(T, "transaction-draft", "counterparty", "Someone new");
	await draft(T, "transaction-draft", "amount", "5");
	await draft(T, "transaction-draft", "date", "2026-12-25");
	const result = await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(result.error).toContain("can't be after today");
	expect(tree().dialog.children[0]).toEqual({ type: "text", text: result.error, tone: "danger" });
	expect(titles(C)).not.toContain("Someone new");
	expect(table().rows).toHaveLength(3);
	expect((await draft(T, "transaction-draft", "amount", "12.3.4")).error).toBe('The amount isn\'t an amount in USD: "12.3.4".');
	// A money field in another currency is refused: these books are in US dollars.
	expect((await draft(T, "transaction-draft", "amount", { minor: 500, currency: "EUR" })).error).toContain("Moving money between currencies comes later");
});

test("an agent's dialog is its own: the person's draft is untouched", async () => {
	await start(books);
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "amount", "1");
	await agentEvent(T, "new-transaction", {});
	await agentEvent(T, "field", { form: "transaction-draft", field: "counterparty", value: "Greenleaf Market" });
	await agentEvent(T, "field", { form: "transaction-draft", field: "amount", value: "20" });
	const result = await agentEvent(T, "save-transaction", { dialog: "transaction-new" });
	expect(result.error).toBeUndefined();
	expect(result.navigations).toEqual([]);
	expect(fields(dialogForm()).amount).toEqual(usd(100));
	expect(table().rows).toHaveLength(4);
});

test("the drawer saves each field as it changes: counterparty by name, amount with its sign, category, account, attribution", async () => {
	await start(books);
	const id = table().rows[0].id;
	const set = (field: string, value: unknown) => event(T, "field", { form: "transaction", field, value, rowId: id });
	expect((await set("amount", "15")).error).toBeUndefined();
	expect(table().rows[0].cells.amount.text).toBe("-$15.00");
	expect(await set("amount", "-15.00")).toMatchObject({ unchanged: true });
	await set("counterparty", "Corner Shop");
	expect(table().rows[0].cells.counterparty.text).toBe("Corner Shop");
	await set("category", "");
	expect(sub(table().rows[0].cells.counterparty)).toBe("No ledger account");
	// An uncategorized one takes the new counterparty's default.
	await set("counterparty", "Greenleaf Market");
	expect(sub(table().rows[0].cells.counterparty)).toBe("Food: Groceries");
	// In or out turns it round; a money field's value keeps the way it moved; "+" is money in.
	await set("flow", "in");
	expect(table().rows[0].cells.amount.text).toBe("+$15.00");
	await set("amount", usd(1600));
	expect(table().rows[0].cells.amount.text).toBe("+$16.00");
	await set("amount", "-16");
	expect(table().rows[0].cells.amount.text).toBe("-$16.00");
	await set("amount", "+15");
	await set("flow", "out");
	expect(table().rows[0].cells.amount.text).toBe("-$15.00");
	await set("account", ids().card);
	expect(table().rows[0].cells.account).toBe("Visa card");
	await set("subject", "Honda Civic");
	expect(fields(table().rows[0].pane[0])).toMatchObject({ subject: "2", classified: true });
	await set("classified", false);
	expect(fields(table().rows[0].pane[0])).toMatchObject({ subject: "", classified: false });
	expect((await set("subject", "Nobody")).error).toBe('World has no "Nobody" to choose.');
	expect((await set("date", "2027-01-01")).error).toContain("can't be after today");
	await set("cleared", true);
	expect(table().rows[0].facts).toMatchObject({ cleared: true });
});

test("Mark cleared and Mark not cleared are recorded and revert", async () => {
	await start(books);
	const id = table().rows[0].id;
	expect(host!.revertible("clear")).toBe(true);
	const result = await event(T, "clear", { rowId: id });
	expect(result.records).toEqual([{ row: id, field: "Cleared", from: "No", to: "Yes", revert: { cleared: false, key: 1 } }]);
	expect(table().rows[0].actions).toEqual(["unclear", "delete-transaction"]);
	expect(await event(T, "clear", { rowId: id })).toMatchObject({ unchanged: true });
	expect((await host!.revert({ row: id, name: "clear", revert: { cleared: false, key: 1 } })).error).toBeUndefined();
	expect(table().rows[0].facts.cleared).toBeUndefined();
	expect((await host!.revert({ row: id, name: "clear", revert: { cleared: false, key: 1 } })).error).toContain("not cleared already");
});

test("Delete takes a transaction for good", async () => {
	await start(books);
	const id = table().rows[0].id;
	expect((await event(T, "delete-transaction", { rowId: id })).records).toEqual([{ row: id, kind: "remove" }]);
	expect(table().rows).toHaveLength(2);
	expect((await event(T, "delete-transaction", { rowId: id })).error).toBe("That journal entry is no longer here.");
});

// ── Splits and attribution ──

test("splits: Add split divides it, the account's amount takes it up; Edit and Remove change it back", async () => {
	await start(books);
	const id = table().rows[0].id;
	await event(T, "add-split", { rowId: id });
	expect(tree().dialog.id).toBe("split-new");
	await draft(T, "split-draft", "ledger", "Shopping");
	await draft(T, "split-draft", "amount", "4");
	await draft(T, "split-draft", "memo", "A lamp");
	const added = await event(T, "save-split", { dialog: "split-new" });
	expect(added.error).toBeUndefined();
	const r = () => table().rows.find((x: any) => x.id === id);
	expect(r().cells).toMatchObject({ counterparty: { sub: "2 postings", icon: "split" }, amount: { text: "-$16.99" } });
	expect(r().facts).toMatchObject({ split: true });
	const splits = () => card(r().pane, "Postings").children[0].items;
	expect(splits().map((i: any) => [i.title, i.meta])).toEqual([
		["Food: Groceries", "-$12.99"],
		["Shopping", "-$4.00"],
	]);
	// With splits, the drawer has no Category or attribution fields: each split has its own.
	expect(r().pane[0].fields.map((f: any) => f.id)).toEqual(["counterparty", "amount", "flow", "date", "account", "cleared", "notes"]);
	await event(T, "edit-split", { rowId: id, item: splits()[1].id });
	// Positive goes the way the account's money went: out, here.
	expect(fields(dialogForm())).toMatchObject({ amount: usd(400), memo: "A lamp" });
	await draft(T, "split-draft", "amount", "6");
	await draft(T, "split-draft", "context", "Summer trip");
	await event(T, "save-split-edit", { dialog: "split-edit" });
	expect(r().cells.amount.text).toBe("-$18.99");
	expect(card(r().pane, "Attribution").children[0].items.map((i: any) => [i.title, i.meta])).toEqual([
		["Unclassified", "-$12.99"],
		["Summer trip", "-$6.00"],
	]);
	// A transfer to another account in the same chart is a split too.
	await event(T, "add-split", { rowId: id });
	await draft(T, "split-draft", "ledger", "Financial account: Visa card");
	await draft(T, "split-draft", "amount", "1");
	await event(T, "save-split", { dialog: "split-new" });
	expect(splits().map((i: any) => i.title)).toContain("Financial account: Visa card");
	expect(await event(T, "remove-split", { rowId: id, item: splits()[2].id })).toMatchObject({ records: [{ row: id, field: "Posting" }] });
	await event(T, "remove-split", { rowId: id, item: splits()[1].id });
	expect(r().cells).toMatchObject({ counterparty: { sub: "Food: Groceries" }, amount: { text: "-$12.99" } });
});

test("attribution: Split off divides a category's portions; Edit sets one; Remove merges it back; each change is kept", async () => {
	await start(books);
	const id = table().rows[0].id;
	const r = () => table().rows.find((x: any) => x.id === id);
	const portions = () => card(r().pane, "Attribution").children[0].items;
	await event(T, "split-attribution", { rowId: id });
	expect(tree().dialog.id).toBe("portion-split");
	await draft(T, "portion-draft", "amount", "5");
	await draft(T, "portion-draft", "subject", "Honda Civic");
	expect((await event(T, "save-portion-split", { dialog: "portion-split" })).records).toEqual([{ row: id, field: "Attribution", from: "Unclassified $12.99", to: "Unclassified $7.99, Honda Civic $5.00" }]);
	expect(r().facts).toMatchObject({ portions: true });
	expect(r().pane[0].fields.map((f: any) => f.id)).not.toContain("subject");
	await event(T, "edit-portion", { rowId: id, item: portions()[0].id });
	await draft(T, "portion-draft", "classified", true);
	await event(T, "save-portion", { dialog: "portion-edit" });
	expect(portions().map((i: any) => i.title)).toEqual(["Classified: nothing in particular", "Honda Civic"]);
	// An amount bigger than the posting is refused in the dialog.
	await event(T, "edit-portion", { rowId: id, item: portions()[1].id });
	await draft(T, "portion-draft", "amount", "20");
	expect((await event(T, "save-portion", { dialog: "portion-edit" })).error).toBeDefined();
	await event(T, "dialog-close", {});
	await event(T, "remove-portion", { rowId: id, item: portions()[1].id });
	// Back to one portion: the drawer's form holds it again.
	expect(card(r().pane, "Attribution")).toBeUndefined();
	expect(fields(r().pane[0])).toMatchObject({ subject: "", context: "", classified: true });
	const history = withMoney((m) => {
		const a = m.attributionRecord(Number(id), 2)!;
		return m.store.revisions(a.id).length;
	});
	expect(history).toBe(3);
});

// ── Transfers ──

test("Transfer in one chart: one entry seen from either account, edited from its drawer", async () => {
	await start(books);
	const { checking, card: visa } = ids();
	await event(T, "new-transfer", {});
	expect(fields(dialogForm())).toMatchObject({ from: checking, to: visa, date: "2026-12-19" });
	await draft(T, "transfer-draft", "amount", "200");
	const result = await event(T, "save-transfer", { dialog: "transfer-new" });
	expect(result.error).toBeUndefined();
	const out = row(T, "Transfer to Visa card");
	expect(out.cells).toMatchObject({ amount: { text: "-$200.00" }, counterparty: { sub: "Transfer", icon: "arrow-left-right" } });
	expect(out.facts).toMatchObject({ transfer: true });
	expect(out.pane[0].id).toBe("transfer");
	expect(fields(out.pane[0])).toEqual({ from: checking, to: visa, amount: usd(20_000), date: "2026-12-19", cleared: false, notes: "" });
	// Filtered to the card, the same entry reads from its side.
	await host!.setView(T, PERSON, { filters: { account: [visa] } });
	expect(row(T, "Transfer from Everyday checking").cells.amount.text).toBe("+$200.00");
	await event(T, "field", { form: "transfer", field: "amount", value: "250", rowId: out.id });
	expect(row(T, "Transfer from Everyday checking").cells.amount.text).toBe("+$250.00");
	await event(T, "field", { form: "transfer", field: "cleared", value: true, rowId: out.id });
	expect(row(T, "Transfer from Everyday checking").facts).toMatchObject({ cleared: true });
	await host!.setView(T, PERSON, { filters: { account: [checking] } });
	expect(row(T, "Transfer to Visa card").facts.cleared).toBeUndefined();
	expect((await event(T, "field", { form: "transfer", field: "to", value: checking, rowId: out.id })).error).toContain("between two financial accounts");
	expect((await event(T, "field", { form: "transaction", field: "counterparty", value: "X", rowId: out.id })).error).toContain("It is a transfer");
});

test("Transfer across charts: each chart balances with its own account, Between charts unless the salary categories are chosen", async () => {
	await start(company);
	const { checking, studio } = ids();
	await event(T, "new-transfer", {});
	await draft(T, "transfer-draft", "from", studio);
	await draft(T, "transfer-draft", "to", checking);
	await draft(T, "transfer-draft", "amount", "3200");
	await draft(T, "transfer-draft", "notes", "December salary");
	expect((await event(T, "save-transfer", { dialog: "transfer-new" })).error).toBeUndefined();
	const out = row(T, "Transfer to Everyday checking");
	expect(out.facts).toMatchObject({ transfer: true, cross: true });
	const form = () => row(T, "Transfer to Everyday checking").pane[0];
	expect(form().fields.map((f: any) => f.id)).toEqual(["from", "to", "amount", "date", "fromBooked", "toBooked", "cleared", "notes"]);
	await event(T, "field", { form: "transfer", field: "fromBooked", value: "Salaries", rowId: out.id });
	await event(T, "field", { form: "transfer", field: "toBooked", value: "Salary", rowId: out.id });
	const lines = withMoney((m) => {
		const e = m.entry(Number(out.id))!;
		return e.postings.map((p) => [m.ledger(p.ledger)!.name, m.chart(m.ledger(p.ledger)!.chart)!.name, p.amount]);
	});
	expect(lines).toEqual([
		["Studio current account", "Northwind Studio Ltd", -320_000],
		["Everyday checking", "Personal", 320_000],
		["Salaries", "Northwind Studio Ltd", 320_000],
		["Salary", "Personal", -320_000],
	]);
	await event(T, "field", { form: "transfer", field: "amount", value: "3300", rowId: out.id });
	expect(withMoney((m) => m.entry(Number(out.id))!.postings.map((p) => p.amount))).toEqual([-330_000, 330_000, 330_000, -330_000]);
	expect(fields(form())).toMatchObject({ fromBooked: withMoney((m) => String(m.categoryNamed("Salaries")!.id)), toBooked: ids().salary });
});

// ── Receipts ──

test("receipts link files where they are: Add, Open, Show in Finder, Edit and Remove; a missing file says so", async () => {
	await start(books);
	const id = table().rows[0].id;
	const path = join(dir, "Greenleaf receipt.pdf");
	writeFileSync(path, "receipt");
	await event(T, "add-receipt", { rowId: id });
	expect(tree().dialog.id).toBe("document-new");
	await draft(T, "document-draft", "path", path);
	const added = await event(T, "save-document", { dialog: "document-new" });
	expect(added.records).toEqual([{ row: id, field: "Document", to: `Greenleaf receipt.pdf (${path})` }]);
	const list = () => card(table().rows[0].pane, "Documents").children[0];
	const item = list().items[0];
	expect(item).toMatchObject({ title: "Greenleaf receipt.pdf", icon: `file:${path}` });
	expect(table().rows[0].cells.counterparty.marks).toEqual([{ icon: "paperclip", tooltip: "1 document" }]);
	await event(T, "open-document", { rowId: id, item: item.id });
	await event(T, "reveal-document", { rowId: id, item: item.id });
	expect(opened).toEqual([
		[path, false],
		[path, true],
	]);
	await event(T, "edit-document", { rowId: id, item: item.id });
	expect(fields(dialogForm())).toMatchObject({ path, title: "Greenleaf receipt.pdf" });
	await draft(T, "document-draft", "title", "Groceries");
	expect((await event(T, "save-document-edit", { dialog: "document-edit" })).records?.[0]).toMatchObject({ field: "Document", to: `Groceries (${path})` });
	rmSync(path);
	await host!.setView(T, PERSON, { search: "" });
	expect(list().items[0]).toMatchObject({ icon: "file-x", meta: "File missing" });
	expect((await event(T, "open-document", { rowId: id, item: item.id })).error).toContain("isn't at");
	expect((await event(T, "remove-document", { rowId: id, item: item.id })).records).toEqual([{ row: id, field: "Document", from: `Groceries (${path})`, to: "—" }]);
	expect(list().type).toBe("text");
});

// ── Obligations ──

test("an urgency group's total adds only one way: owed to the person and owed by them are never summed", async () => {
	await start(company);
	const add = async (direction: string, counterparty: string, reference: string, amount: string) => {
		await event(O, "new-obligation", {});
		await draft(O, "obligation-draft", "direction", direction);
		await draft(O, "obligation-draft", "chart", "Northwind Studio Ltd");
		await draft(O, "obligation-draft", "counterparty", counterparty);
		await draft(O, "obligation-draft", "reference", reference);
		await draft(O, "obligation-draft", "amount", amount);
		await draft(O, "obligation-draft", "due", "2026-12-23");
		expect((await event(O, "save-obligation", { dialog: "obligation-new" })).error).toBeUndefined();
	};
	await add("receivable", "Bluefin Design Co", "INV-1042", "4500");
	await add("receivable", "Bluefin Design Co", "INV-1043", "500");
	expect(row(O, "Bluefin Design Co · INV-1042").group[0].summary).toMatchObject({ label: "Outstanding", value: "$5,000.00" });
	await add("payable", "Pixelworks Cloud", "PX-77", "89");
	expect(row(O, "Bluefin Design Co · INV-1042").group[0].summary).toBeUndefined();
	expect(tree(O).summary).toBe("Receivable $5,000.00 · Payable $89.00");
});

test("obligations: New adds an invoice; settling from a transaction or the obligation pays it in part or in full; status is derived", async () => {
	await start(company);
	await event(O, "new-obligation", {});
	expect(tree(O).dialog.id).toBe("obligation-new");
	const x = ids();
	await draft(O, "obligation-draft", "direction", "receivable");
	await draft(O, "obligation-draft", "chart", "Northwind Studio Ltd");
	await draft(O, "obligation-draft", "counterparty", "Bluefin Design Co");
	await draft(O, "obligation-draft", "reference", "INV-1042");
	await draft(O, "obligation-draft", "amount", "4500");
	await draft(O, "obligation-draft", "due", "2026-12-24");
	const made = await event(O, "save-obligation", { dialog: "obligation-new" });
	expect(made.error).toBeUndefined();
	const inv = () => row(O, "Bluefin Design Co · INV-1042");
	expect(plain(inv())).toMatchObject({ due: "Dec 24", outstanding: "$4,500.00", status: "Open" });
	// Which way it goes and its chart are under its title; the due day says how soon.
	expect(inv().cells.title.sub).toBe("Receivable · In 5 days · Northwind Studio Ltd");
	expect(inv().group[0]).toMatchObject({ id: "soon", label: "Next 7 days", summary: { label: "Outstanding", value: "$4,500.00" } });
	expect(made.navigations).toEqual([{ screen: OBLIGATIONS, select: inv().id }]);
	// A first payment, settled from the transaction's drawer.
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "account", x.studio);
	await draft(T, "transaction-draft", "counterparty", "Bluefin Design Co");
	await draft(T, "transaction-draft", "amount", "+2000");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	const pay = table(T).rows[0];
	await event(T, "settle-transaction", { rowId: pay.id });
	expect(tree().dialog.id).toBe("settle-entry");
	await draft(T, "settle-entry-draft", "obligation", inv().id);
	const settled = await event(T, "save-settle-entry", { dialog: "settle-entry" });
	expect(settled.error).toBeUndefined();
	expect(card(table(T).rows[0].pane, "Settles").children[0].items).toMatchObject([{ title: "Bluefin Design Co · INV-1042", meta: "$2,000.00" }]);
	expect(plain(inv())).toMatchObject({ outstanding: "$2,500.00", status: "Partly settled" });
	// The obligation's drawer names its sections' main actions, outlined.
	expect(card(inv().pane, "Settlements").actions).toMatchObject([{ id: "settle-obligation", label: "Settle with a journal entry", showLabel: true }]);
	expect(card(inv().pane, "Settlements").actions[0].primary).toBeUndefined();
	expect(card(inv().pane, "Adjustments").actions).toMatchObject([{ id: "add-adjustment", label: "Add adjustment", showLabel: true }]);
	// A fee raises what it claims; the rest is settled from the obligation's drawer.
	await event(O, "add-adjustment", { rowId: inv().id });
	await draft(O, "adjustment-draft", "amount", "50");
	await draft(O, "adjustment-draft", "reason", "Late fee");
	expect((await event(O, "save-adjustment", { dialog: "adjustment-new" })).error).toBeUndefined();
	expect(plain(inv()).outstanding).toBe("$2,550.00");
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "account", x.studio);
	await draft(T, "transaction-draft", "counterparty", "Bluefin Design Co");
	await draft(T, "transaction-draft", "amount", "+3000");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	await event(O, "settle-obligation", { rowId: inv().id });
	const postings = dialogFormOf(O).fields.find((f: any) => f.id === "posting").options;
	expect(postings[0].label).toContain("$3,000.00");
	await draft(O, "settle-obligation-draft", "posting", postings[0].value);
	expect((await event(O, "save-settle-obligation", { dialog: "settle-obligation" })).error).toBeUndefined();
	// Paid obligations leave the default view; the Status filter shows them.
	expect(rowsTitled(O, "Bluefin Design Co · INV-1042")).toEqual([]);
	await host!.setView(O, PERSON, { filters: { status: ["paid"] } });
	expect(plain(inv())).toMatchObject({ outstanding: "$0.00", status: "Settled" });
	expect(inv().actions).not.toContain("settle-obligation");
	// Taking a settlement off reopens it.
	const settlements = card(inv().pane, "Settlements").children[0].items;
	await event(O, "remove-settlement", { rowId: inv().id, item: settlements[1].id });
	await host!.setView(O, PERSON, { filters: { status: [] } });
	expect(plain(inv())).toMatchObject({ outstanding: "$2,550.00", status: "Partly settled" });
});

test("obligations: a payment the wrong way is refused; overdue shows; Void reverts; a counterparty in one can't be deleted", async () => {
	await start(books);
	await event(O, "new-obligation", {});
	await draft(O, "obligation-draft", "direction", "payable");
	await draft(O, "obligation-draft", "counterparty", "Northside Garage");
	await draft(O, "obligation-draft", "amount", "180");
	await draft(O, "obligation-draft", "due", "2026-12-10");
	await event(O, "save-obligation", { dialog: "obligation-new" });
	const bill = () => row(O, "Northside Garage");
	expect(plain(bill())).toMatchObject({ status: "Overdue" });
	expect(bill().cells.title.sub).toBe("Payable · 9 days overdue");
	expect(bill().group[0]).toMatchObject({ id: "overdue", label: "Overdue" });
	const salary = table(T).rows.find((r: any) => text(r.cells.counterparty) === "Acme Robotics Ltd");
	await event(T, "settle-transaction", { rowId: salary.id });
	// Money in can't pay what you owe: the dialog says nothing fits, and Save refuses it.
	expect(dialogForm().fields.find((f: any) => f.id === "obligation").placeholder).toBe("No open monetary obligation this can settle");
	await draft(T, "settle-entry-draft", "obligation", bill().id);
	expect((await event(T, "save-settle-entry", { dialog: "settle-entry" })).error).toContain("You owe it");
	await event(T, "dialog-close", {});
	expect(host!.revertible("void")).toBe(true);
	const voided = await event(O, "void", { rowId: bill().id });
	expect(voided.records).toMatchObject([{ field: "Void", from: "No", to: "Yes" }]);
	expect(rowsTitled(O, "Northside Garage")).toEqual([]);
	const id = String(withMoney((m) => m.obligations()[0].id));
	await host!.revert({ row: id, name: "void", revert: { void: false } });
	expect(plain(bill()).status).toBe("Overdue");
	const garage = row(C, "Northside Garage");
	expect((await event(C, "delete-counterparty", { rowId: garage.id })).error).toContain("obligation");
});

test("Transfer: one account on both sides is refused in words, and Save waits", async () => {
	await start(books);
	const x = ids();
	await event(T, "new-transfer", {});
	await draft(T, "transfer-draft", "from", x.checking);
	await draft(T, "transfer-draft", "to", x.checking);
	expect(tree().dialog.description).toBe("From and To are both Everyday checking: a transfer moves money between two financial accounts. Choose another one.");
	expect(tree().dialog.actions.find((a: any) => a.id === "save-transfer")).toMatchObject({ disabled: true });
	await draft(T, "transfer-draft", "amount", "50");
	expect((await event(T, "save-transfer", { dialog: "transfer-new" })).error).toContain("between two financial accounts");
	await draft(T, "transfer-draft", "to", x.card);
	expect(tree().dialog.description).toBeUndefined();
	expect((await event(T, "save-transfer", { dialog: "transfer-new" })).error).toBeUndefined();
});

test("agents' approvals say what each change does and how much: New entry, Transfer, Settle, Remove, Void, Restore and Delete", async () => {
	await start(books);
	const x = ids();
	const preview = async (s: string, name: string, payload?: unknown) => (await host!.preview(s, name, payload, { instance: AGENT })) as { summary?: any; unavailable?: string };
	// New journal entry: who, how much, on which account, when and what for; a new counterparty is named.
	await agentEvent(T, "new-transaction", {});
	for (const [field, value] of [["counterparty", "Quill & Ink Café"], ["amount", "4.75"], ["account", x.checking], ["category", "Food: Eating out"], ["date", "2026-12-18"]]) await agentEvent(T, "field", { form: "transaction-draft", field, value });
	expect((await preview(T, "save-transaction", { dialog: "transaction-new" })).summary).toEqual({
		verb: "New journal entry",
		icon: "plus",
		tone: "add",
		item: "journal entry",
		subjects: [
			{
				title: "Quill & Ink Café",
				new: true,
				context: [
					{ label: "Amount", text: "-$4.75", icon: "arrow-up-right" },
					{ label: "Financial account", text: "Everyday checking", icon: "landmark" },
					{ label: "Date", text: "Dec 18, 2026", icon: "calendar" },
					{ label: "Ledger account", text: "Food: Eating out", icon: "tag" },
				],
			},
		],
		changes: [{ field: "New counterparty", kind: "add", to: "Quill & Ink Café" }],
	});
	await agentEvent(T, "dialog-close", {});
	// Transfer: from, to, how much; one account on both sides can't be described, as it can't be saved.
	await agentEvent(T, "new-transfer", {});
	for (const [field, value] of [["from", x.checking], ["to", x.card], ["amount", "60"]]) await agentEvent(T, "field", { form: "transfer-draft", field, value });
	expect((await preview(T, "save-transfer", { dialog: "transfer-new" })).summary).toMatchObject({ verb: "Transfer", subjects: [{ title: "Everyday checking → Visa card", context: [{ label: "Amount", text: "$60.00" }, { label: "Date", text: "Dec 19, 2026" }] }] });
	await agentEvent(T, "field", { form: "transfer-draft", field: "to", value: x.checking });
	expect((await preview(T, "save-transfer", { dialog: "transfer-new" })).unavailable).toContain("From and To are both Everyday checking");
	await agentEvent(T, "dialog-close", {});
	// An invoice to settle from its drawer, with the grocer's Dec 10 payment.
	await event(O, "new-obligation", {});
	for (const [field, value] of [["direction", "payable"], ["counterparty", "Greenleaf Market"], ["reference", "INV-77"], ["amount", "20"], ["due", "2026-12-12"]]) await draft(O, "obligation-draft", field, value);
	await event(O, "save-obligation", { dialog: "obligation-new" });
	const bill = () => row(O, "Greenleaf Market · INV-77");
	await agentEvent(O, "settle-obligation", { rowId: bill().id });
	const posting = (host!.vocabularies as Record<string, { id: string; label: string }[]>)["settle-postings"].find((o) => o.label.includes("Dec 10"))!;
	await agentEvent(O, "field", { form: "settle-obligation-draft", field: "posting", value: posting.id });
	expect((await preview(O, "save-settle-obligation", { dialog: "settle-obligation" })).summary).toMatchObject({
		verb: "Settle",
		subjects: [{ title: "Greenleaf Market · INV-77", context: [{ label: "Outstanding", text: "$20.00" }, { label: "Due", text: "Dec 12, 2026" }] }],
		changes: [{ field: "Settled with", kind: "add", to: "$12.99 of the Dec 10, 2026 payment from Everyday checking" }],
		scope: "$7.01 stays outstanding.",
	});
	expect((await agentEvent(O, "save-settle-obligation", { dialog: "settle-obligation" })).error).toBeUndefined();
	// Remove: which settlement, and what is owed again; it reverts, and the revert reverts.
	const item = card(bill().pane, "Settlements").children[0].items[0];
	expect((await preview(O, "remove-settlement", { rowId: bill().id, item: item.id })).summary).toMatchObject({
		verb: "Remove settlement",
		tone: "remove",
		subjects: [{ title: "Greenleaf Market · INV-77", context: [{ label: "Outstanding", text: "$7.01" }, { label: "Amount", text: "$20.00" }, { label: "Due", text: "Dec 12, 2026" }] }],
		changes: [{ field: "Settlements", kind: "remove", to: "$12.99 of the Dec 10, 2026 payment from Everyday checking" }],
		scope: "$20.00 is owed again. The journal entry and the monetary obligation stay.",
	});
	const removed = await event(O, "remove-settlement", { rowId: bill().id, item: item.id });
	expect(removed.records).toMatchObject([{ field: "Settlements", from: "Dec 10, 2026 $12.99", to: "—" }]);
	expect(host!.revertible("remove-settlement")).toBe(true);
	const back = await host!.revert({ ...removed.records![0], name: "remove-settlement", revert: removed.records![0].revert });
	expect(back.error).toBeUndefined();
	expect(back.records).toMatchObject([{ field: "Settlements", from: "—", to: "Dec 10, 2026 $12.99" }]);
	expect(plain(bill()).outstanding).toBe("$7.01");
	expect((await host!.revert({ ...back.records![0], name: "remove-settlement", revert: back.records![0].revert })).error).toBeUndefined();
	expect(plain(bill()).outstanding).toBe("$20.00");
	// Void and Restore: the status it leaves.
	expect((await preview(O, "void", { rowId: bill().id })).summary).toMatchObject({ verb: "Void", changes: [{ field: "Status", kind: "set", from: "Overdue", to: "Void" }], scope: "It is kept, and owes nothing: an invoice cancelled." });
	await event(O, "void", { rowId: bill().id });
	expect((await preview(O, "unvoid", { rowId: withMoney((m) => String(m.obligations()[0].id)) })).summary).toMatchObject({ verb: "Restore", changes: [{ field: "Status", kind: "set", from: "Void", to: "Overdue" }], scope: "It is owed again: $20.00 outstanding." });
	// Delete: what goes with it.
	const id = withMoney((m) => String(m.obligations()[0].id));
	expect((await preview(O, "delete-obligation", { rowId: id })).summary).toMatchObject({ verb: "Delete", tone: "danger", subjects: [{ title: "Greenleaf Market · INV-77" }], scope: "For good. The journal entries stay." });
	const grocer = rowsTitled(T, "Greenleaf Market")[0];
	expect((await preview(T, "delete-transaction", { rowId: grocer.id })).summary).toMatchObject({
		verb: "Delete",
		tone: "danger",
		subjects: [{ title: "Greenleaf Market", context: [{ label: "Amount", text: "-$12.99" }, { label: "Financial account", text: "Everyday checking" }, { label: "Date", text: "Dec 10, 2026" }] }],
		scope: "For good.",
	});
	// A row that's gone can't be described.
	expect((await preview(T, "delete-transaction", { rowId: "999" })).unavailable).toBe("That journal entry is no longer here.");
});

// ── Accounts ──

test("accounts group by chart with their balances and each chart's total; New account adds one with its opening entry", async () => {
	await start(company);
	expect(titles(A)).toEqual(["Everyday checking", "Visa card", "Studio current account"]);
	// One currency in every chart: the groups don't repeat it; each chart's total is in its header.
	expect(table(A).rows.map((r: any) => r.group[0].label)).toEqual(["Personal", "Personal", "Northwind Studio Ltd"]);
	expect(table(A).rows[0].group[0].summary).toEqual({ label: "Total", value: "$3,741.81", column: "balance" });
	expect(plain(row(A, "Everyday checking"))).toMatchObject({ balance: "$3,987.01", cleared: "$4,000.00" });
	expect(sub(row(A, "Everyday checking").cells.name)).toBe("Checking");
	expect(tree(A).summary).toBe("3 financial accounts");
	await host!.setView(A, PERSON, { filters: { chart: [ids().personal] } });
	expect(tree(A).summary).toBe("2 financial accounts · Total $3,741.81");
	await host!.setView(A, PERSON, { filters: { chart: [] } });
	await event(A, "new-account", {});
	await draft(A, "account-draft", "name", "Rainy-day savings");
	await draft(A, "account-draft", "kind", "savings");
	await draft(A, "account-draft", "opening", "500");
	const made = await event(A, "save-account", { dialog: "account-new" });
	expect(made.error).toBeUndefined();
	expect(plain(row(A, "Rainy-day savings"))).toMatchObject({ balance: "$500.00" });
	// The opening balance is a balanced entry against the chart's Opening balances.
	const opening = withMoney((m) => {
		const a = m.accountNamed("Rainy-day savings")!;
		return m.openingEntry(a.id)!.postings.map((p) => [m.ledger(p.ledger)!.name, p.amount]);
	});
	expect(opening).toEqual([
		["Rainy-day savings", 50_000],
		["Opening balances", -50_000],
	]);
	const savings = row(A, "Rainy-day savings");
	await event(A, "field", { form: "account", field: "opening", value: "750", rowId: savings.id });
	expect(plain(row(A, "Rainy-day savings")).balance).toBe("$750.00");
	await event(A, "field", { form: "account", field: "arrangement", value: "Car lease", rowId: savings.id });
	expect(fields(row(A, "Rainy-day savings").pane[0]).arrangement).toBe("3");
	expect((await event(A, "delete-account", { rowId: savings.id })).error).toBeUndefined();
	expect(titles(A)).not.toContain("Rainy-day savings");
	expect((await event(A, "delete-account", { rowId: row(A, "Visa card").id })).error).toBeDefined();
});

test("New transaction from an account's drawer starts on it", async () => {
	await start(books);
	const visa = row(A, "Visa card");
	await event(A, "account-transaction", { rowId: visa.id });
	expect(fields(dialogFormOf(A))).toMatchObject({ account: visa.id });
});

test("kinds: investments and debts take their place in Accounts' order, and the Kind filter shows them in sections", async () => {
	const kinds = (m: Money) => {
		books(m);
		m.addAccount({ name: "Maple Street mortgage", kind: "mortgage", opening: -23_099_680, opened: "2026-11-01" });
		m.addAccount({ name: "Acme 401(k)", kind: "retirement", opening: 3_860_000, opened: "2026-11-01" });
		m.addAccount({ name: "PayPal", kind: "wallet", opening: 4_000, opened: "2026-11-01" });
	};
	await start(kinds, { caps: [...CAPS, "ui.filter-sections"] });
	expect(titles(A)).toEqual(["Everyday checking", "PayPal", "Acme 401(k)", "Visa card", "Maple Street mortgage"]);
	expect(sub(row(A, "Acme 401(k)").cells.name)).toBe("Retirement");
	expect(row(A, "Maple Street mortgage").cells.name.icon).toBe("house");
	const kind = tree(A).filters.find((f: any) => f.id === "kind");
	// Every kind in its section, in Accounts' order; those with none count 0.
	expect(kind.options.slice(0, 5)).toEqual([
		{ value: "checking", label: "Checking", count: 1, section: "Cash and banking" },
		{ value: "savings", label: "Savings", count: 0, section: "Cash and banking" },
		{ value: "cash", label: "Cash", count: 0, section: "Cash and banking" },
		{ value: "wallet", label: "Digital wallet", count: 1, section: "Cash and banking" },
		{ value: "brokerage", label: "Brokerage", count: 0, section: "Investments" },
	]);
	expect(kind.options.map((o: any) => o.section)).toEqual([...Array(4).fill("Cash and banking"), ...Array(5).fill("Investments"), "Other assets", ...Array(5).fill("Debt")]);
	await host!.setView(A, PERSON, { filters: { kind: ["mortgage", "line"] } });
	expect(titles(A)).toEqual(["Maple Street mortgage"]);
	await host!.close();
	host = undefined;
	// A host without sections counts the kinds in use only, as before, and gets no sections.
	await start(undefined);
	const options = tree(A).filters.find((f: any) => f.id === "kind").options;
	expect(options.some((o: any) => o.section)).toBe(false);
	expect(options.filter((o: any) => o.count !== undefined).map((o: any) => [o.value, o.count])).toEqual([
		["checking", 1],
		["wallet", 1],
		["retirement", 1],
		["credit", 1],
		["mortgage", 1],
	]);
});

test("New journal entry starts on what the account's kind suggests; what the person sets stays", async () => {
	await start((m) => {
		books(m);
		m.addAccount({ name: "Harbor HSA", kind: "hsa", opening: 90_000, opened: "2026-11-01" });
		m.addAccount({ name: "PayPal", kind: "wallet", opened: "2026-11-01" });
		m.addCounterparty({ name: "Fernway Consulting", ledger: m.categoryNamed("Salary")!.id });
	});
	const id = (name: string) => withMoney((m) => String(m.categoryNamed(name)!.id));
	const [health, employer, salary] = ["Health", "Employer contributions", "Salary"].map(id);
	const shown = () => fields(dialogFormOf(A));
	const pick = (field: string, value: unknown) => draft(A, "transaction-draft", field, value);
	await event(A, "account-transaction", { rowId: row(A, "Harbor HSA").id });
	expect(shown()).toMatchObject({ category: health, flow: "out", cleared: false });
	await pick("flow", "in");
	expect(shown().category).toBe(employer);
	// The kind goes before the counterparty's default, which returns on another account.
	await pick("counterparty", "Fernway Consulting");
	expect(shown().category).toBe(employer);
	await pick("account", row(A, "PayPal").id);
	expect(shown()).toMatchObject({ category: salary, flow: "in", cleared: true });
	// Set by hand, none of it moves with the account.
	await pick("category", "");
	await pick("cleared", false);
	await pick("account", row(A, "Harbor HSA").id);
	await pick("account", row(A, "PayPal").id);
	expect(shown()).toMatchObject({ category: "", flow: "in", cleared: false });
	await event(A, "dialog-close", {});
	await event(A, "account-transaction", { rowId: row(A, "PayPal").id });
	await pick("amount", "12.50");
	expect((await event(A, "save-transaction", { dialog: "transaction-new" })).error).toBeUndefined();
	expect(plain(row(A, "PayPal"))).toMatchObject({ balance: "-$12.50", cleared: "-$12.50" });
	// Accounts groups them by section under their chart, each with its total.
	expect(row(A, "Harbor HSA").group.map((g: any) => g.label)).toEqual(["Personal", "Investments"]);
	expect(row(A, "Harbor HSA").group[1].summary).toEqual({ label: "Total", value: "$900.00", column: "balance" });
});

test("Update value: on investment accounts, says what it will book as the value is typed, and records the gain", async () => {
	await start((m) => {
		books(m);
		m.addAccount({ name: "Index fund", kind: "brokerage", opening: 1_000_000, opened: "2026-11-01" });
	});
	const fund = row(A, "Index fund");
	expect(fund.facts).toMatchObject({ valued: true });
	expect(row(A, "Visa card").facts.valued).toBeUndefined();
	await event(A, "update-value", { rowId: fund.id });
	const pick = (field: string, value: unknown) => draft(A, "value-draft", field, value);
	expect(tree(A).dialog.description).toContain("Index fund is at $10,000.00 on");
	await pick("amount", "10,450.00");
	expect(tree(A).dialog.description).toBe("From $10,000.00: a gain of $450.00, booked to Investment gains & losses.");
	await pick("amount", "0");
	expect(tree(A).dialog.description).toBe("From $10,000.00: a loss of $10,000.00, booked to Investment gains & losses.");
	await pick("amount", "10000");
	expect((await event(A, "save-value", { dialog: "account-value" })).error).toContain("there's nothing to record");
	await pick("amount", "9,800.50");
	const made = await event(A, "save-value", { dialog: "account-value" });
	expect(made.error).toBeUndefined();
	expect(plain(row(A, "Index fund"))).toMatchObject({ balance: "$9,800.50", cleared: "$9,800.50" });
	// The register titles it, and it isn't waiting to be classified.
	expect(titles(T)).toContain("Value update");
	await host!.setView(T, PERSON, { filters: { attribution: ["unclassified"] } });
	expect(titles(T)).not.toContain("Value update");
	// An agent's approval says from what to what.
	await host!.open(A, AGENT);
	const agent = { instance: AGENT, origin: "agent", agent: "Claude Code" } as const;
	await host!.event(A, "update-value", { rowId: fund.id }, agent);
	await host!.event(A, "field", { form: "value-draft", field: "amount", value: "10000.50 USD" }, agent);
	expect(await host!.preview(A, "save-value", { dialog: "account-value" }, { instance: AGENT })).toMatchObject({
		summary: { verb: "Update value", subjects: [{ title: "Index fund" }], changes: [{ field: "Value", from: "$9,800.50", to: "$10,000.50" }, { field: "Change", to: "+$200.00" }] },
	});
});

test("Archive keeps an account out of the way; it reverts; New transaction refuses it", async () => {
	await start(books);
	const visa = row(A, "Visa card");
	const result = await event(A, "archive", { rowId: visa.id });
	expect(result.records).toEqual([{ row: visa.id, field: "Archived", from: "No", to: "Yes", revert: { archived: false } }]);
	expect(titles(A)).toEqual(["Everyday checking"]);
	await host!.setView(A, PERSON, { filters: { archived: ["yes"] } });
	expect(titles(A)).toEqual(["Visa card"]);
	// New journal entry and Transfer offer only open accounts, and refuse an archived one in words.
	expect((host!.vocabularies as Record<string, { label: string }[]>)["open-accounts"].map((e) => e.label)).toEqual(["Everyday checking"]);
	expect((host!.vocabularies as Record<string, { label: string }[]>).accounts.map((e) => e.label)).toEqual(["Everyday checking", "Visa card"]);
	await event(T, "new-transaction", {});
	expect((await draft(T, "transaction-draft", "account", visa.id)).error).toBe("Visa card is archived: choose an open financial account, or unarchive it first.");
	await event(T, "dialog-close", {});
	await event(T, "new-transfer", {});
	expect((await draft(T, "transfer-draft", "to", visa.id)).error).toContain("archived");
	await event(T, "dialog-close", {});
	// An entry already on it still names it in its drawer.
	await host!.setView(T, PERSON, { filters: { account: [visa.id] } });
	expect(fields(row(T, "Greenleaf Market").pane.find((n: any) => n.type === "form"))).toMatchObject({ account: visa.id });
	await host!.setView(T, PERSON, { filters: { account: [] } });
	expect((await host!.revert({ row: visa.id, name: "archive", revert: { archived: false } })).error).toBeUndefined();
	await host!.setView(A, PERSON, { filters: { archived: [] } });
	expect(titles(A)).toEqual(["Everyday checking", "Visa card"]);
});

// ── Counterparties ──

test("counterparties list with their default category and use; New, the drawer and Delete", async () => {
	await start(books);
	expect(titles(C)).toEqual(["Acme Robotics Ltd", "Greenleaf Market"]);
	expect(plain(row(C, "Greenleaf Market"))).toMatchObject({ count: 2, last: "Dec 10" });
	expect(sub(row(C, "Greenleaf Market").cells.name)).toBe("Food: Groceries");
	// No one is linked to World yet: no column for it.
	expect(table(C).columns.map((c: any) => c.key)).toEqual(["name", "count", "last"]);
	await event(C, "new-counterparty", {});
	await draft(C, "counterparty-draft", "name", "Brightwater Utilities");
	await draft(C, "counterparty-draft", "ledger", "Home: Utilities");
	await draft(C, "counterparty-draft", "subject", "Northwind Studio");
	expect((await event(C, "save-counterparty", { dialog: "counterparty-new" })).error).toBeUndefined();
	const b = row(C, "Brightwater Utilities");
	expect(plain(b)).toMatchObject({ subject: "Northwind Studio" });
	expect(sub(b.cells.name)).toBe("Home: Utilities");
	expect(table(C).columns.map((c: any) => c.key)).toEqual(["name", "subject", "count", "last"]);
	await event(C, "field", { form: "counterparty", field: "name", value: "Brightwater Energy", rowId: b.id });
	expect(titles(C)).toContain("Brightwater Energy");
	// Deleting one used by transactions leaves them without a counterparty.
	const grocer = row(C, "Greenleaf Market");
	const gone = await event(C, "delete-counterparty", { rowId: grocer.id });
	expect(gone.records[0]).toEqual({ row: grocer.id, kind: "remove" });
	expect(titles(T)).toEqual(["No counterparty", "No counterparty", "Acme Robotics Ltd"]);
});

// ── Settings ──

test("Settings: each chart of accounts has its currency, the person's for a new one, fixed once it has journal entries", async () => {
	await start(books, { preferences: { region: "DE", currency: "EUR" } });
	// The person's chart has entries: its currency stays, and the page says so.
	expect(tree(S).facts).toEqual({ locked: true, worldEntity: true });
	expect(fields(chartForm())).not.toHaveProperty("currency");
	expect(walk(tree(S)).some((n) => n.type === "text" && String(n.text).startsWith("Its books are in USD (US Dollar): the currency is fixed"))).toBe(true);
	expect((await agentEvent(S, "field", { form: "chart", field: "currency", value: "EUR" })).error).toBeDefined();
	// A new chart (the sidebar's "+") starts in the person's currency, and takes another until it is used.
	expect(sidebar().add?.id).toBe("new-chart");
	await host!.itemAction(S, "new-chart", null);
	expect(fields(dialogFormOf(S))).toMatchObject({ currency: "EUR" });
	await draft(S, "chart-draft", "name", "Harbor rentals");
	await draft(S, "chart-draft", "currency", "gbp");
	expect((await event(S, "save-chart", { dialog: "chart" })).error).toBeUndefined();
	// Settings shows the new one.
	const rentals = chartItem("Harbor rentals");
	expect(sidebar().selected).toBe(rentals.id);
	expect(fields(chartForm())).toMatchObject({ name: "Harbor rentals", currency: "GBP" });
	expect(tree(S).facts).toEqual({});
	expect((await event(S, "field", { form: "chart", field: "currency", value: "yen" })).records).toEqual([{ row: rentals.id, field: "Currency", from: "GBP", to: "JPY" }]);
	expect((await event(S, "field", { form: "chart", field: "currency", value: "dollars" })).error).toContain("isn't a currency ToolBelt knows");
	expect(tree(S).summary).toBe("2 charts of accounts in USD and JPY · 45 ledger accounts");
});

test("the person's region writes every amount and date on every screen; the currency gives its symbol; typed amounts are read their way", async () => {
	await start(company);
	const milk = () => row(T, "Greenleaf Market");
	expect(plain(milk())).toMatchObject({ amount: "-$12.99", date: "Dec 10" });
	await host!.preferences({ region: "DE" });
	// Every screen reads again in Germany's format: amounts, the month's net, dates and summaries.
	expect(plain(milk())).toMatchObject({ amount: "-12,99\u00a0US$", date: "10 Dec" });
	expect(milk().group[0]).toMatchObject({ label: "December 2026", summary: { value: "-58,19\u00a0US$" } });
	expect(plain(row(A, "Everyday checking"))).toMatchObject({ balance: "3.987,01\u00a0US$" });
	expect(row(A, "Everyday checking").group[0].summary).toMatchObject({ value: "3.741,81\u00a0US$" });
	// Typed amounts are read with "," as the decimal mark and "." grouping.
	const id = milk().id;
	await event(T, "field", { form: "transaction", field: "amount", value: "1.234,5", rowId: id });
	expect(plain(row(T, "Greenleaf Market")).amount).toBe("-1.234,50\u00a0US$");
	await event(T, "field", { form: "transaction", field: "amount", value: "1,5", rowId: id });
	expect(withMoney((m) => m.entry(Number(id))!.postings[0].amount)).toBe(-150);
	// What Money writes itself (a record of a change) follows too.
	await event(T, "add-split", { rowId: id });
	await draft(T, "split-draft", "ledger", "Shopping");
	await draft(T, "split-draft", "amount", "4");
	expect((await event(T, "save-split", { dialog: "split-new" })).records).toEqual([{ row: id, field: "Posting", from: "—", to: "Shopping -4,00\u00a0US$" }]);
	// And back.
	await host!.preferences({ region: "US" });
	expect(plain(row(T, "Greenleaf Market"))).toMatchObject({ amount: "-$5.50", date: "Dec 10" });
});

test("a chart in another currency: its amounts carry its symbol; money doesn't move between currencies yet", async () => {
	await start((m) => company(m, "EUR"));
	const { checking, studio } = ids();
	expect(table(A).rows.map((r: any) => r.group[0].label)).toEqual(["Personal · USD", "Personal · USD", "Northwind Studio Ltd · EUR"]);
	expect(plain(row(A, "Studio current account")).balance).toBe("€10,000.00");
	expect(table(A).rows.map((r: any) => r.group[0].summary.value)).toEqual(["$3,741.81", "$3,741.81", "€10,000.00"]);
	// A transfer between them says so before Save, and Save refuses it.
	await event(T, "new-transfer", {});
	await draft(T, "transfer-draft", "from", studio);
	await draft(T, "transfer-draft", "to", checking);
	expect(tree().dialog.description).toBe("Studio current account is in EUR, Everyday checking in USD: moving money between currencies comes later.");
	await draft(T, "transfer-draft", "amount", "100");
	expect(fields(dialogForm()).amount).toEqual({ minor: 10_000, currency: "EUR" });
	// Save waits for a pair it can move; an agent's Save is still refused, and the dialog says why once.
	expect(tree().dialog.actions.find((a: any) => a.id === "save-transfer")).toMatchObject({ disabled: true });
	expect((await event(T, "save-transfer", { dialog: "transfer-new" })).error).toBe("Moving money between currencies comes later: Studio current account is in EUR, Everyday checking in USD.");
	expect(tree().dialog.children.filter((n: any) => n.type === "text" && n.tone === "danger")).toEqual([]);
	await event(T, "dialog-close", {});
	// A transaction on the studio's account is in euros; a money field in dollars is refused.
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "account", studio);
	expect(dialogForm().fields.find((f: any) => f.id === "amount").currency).toBe("EUR");
	expect((await draft(T, "transaction-draft", "amount", usd(500))).error).toContain("Moving money between currencies comes later");
	await draft(T, "transaction-draft", "amount", { minor: 4_200, currency: "EUR" });
	await draft(T, "transaction-draft", "counterparty", "Bluefin Design Co");
	expect((await event(T, "save-transaction", { dialog: "transaction-new" })).error).toBeUndefined();
	expect(plain(row(T, "Bluefin Design Co")).amount).toBe("+€42.00");
	// Across currencies the register's summary keeps each currency apart.
	expect(tree().summary).toBe("4 journal entries · In $3,000.00 and €42.00 · Out -$58.19");
});

test("a currency picked beside an empty amount moves a New dialog to an account or chart in it; where the chart fixes it, it's refused in words", async () => {
	await start((m) => company(m, "EUR"));
	const { checking, studio } = ids();
	const amountField = () => dialogForm().fields.find((f: any) => f.id === "amount");
	const pick = (form: string, currency: string, field = "amount") => event(T, "field", { form, field, value: null, currency });
	// New transaction: the other currencies with an open account are offered; picking euros moves it to the studio's account.
	await event(T, "new-transaction", {});
	expect(fields(dialogForm()).account).toBe(checking);
	expect(amountField()).toMatchObject({ currency: "USD", currencies: ["EUR"] });
	expect((await pick("transaction-draft", "EUR")).error).toBeUndefined();
	expect(fields(dialogForm()).account).toBe(studio);
	expect(amountField()).toMatchObject({ currency: "EUR", currencies: ["USD"] });
	// A currency no account is in is said in words.
	expect((await pick("transaction-draft", "JPY")).error).toBe("No open financial account is in JPY: the amount stays in EUR.");
	await event(T, "dialog-close", {});
	// New transfer: From moves the same way.
	await event(T, "new-transfer", {});
	await pick("transfer-draft", "EUR");
	expect(fields(dialogForm()).from).toBe(studio);
	await event(T, "dialog-close", {});
	// A transaction's drawer: its chart fixes the currency.
	const milk = row(T, "Greenleaf Market").id;
	expect((await event(T, "field", { form: "transaction", field: "amount", value: null, currency: "EUR", rowId: milk })).error).toBe(
		"The amount stays in USD, the currency of its chart of accounts: moving money between currencies comes later.",
	);
	// New obligation: the chart in that currency.
	await event(O, "new-obligation", {});
	const studioChart = withMoney((m) => String(m.charts().find((c) => c.currency === "EUR")!.id));
	expect((await event(O, "field", { form: "obligation-draft", field: "amount", value: null, currency: "EUR" })).error).toBeUndefined();
	expect(fields(dialogFormOf(O)).chart).toBe(studioChart);
	expect(dialogFormOf(O).fields.find((f: any) => f.id === "amount").currency).toBe("EUR");
});

test("two to four exclusive options are segmented; columns kept on a phone fold under the title", async () => {
	await start(books);
	await event(T, "new-transaction", {});
	const form = dialogForm();
	expect(form.fields.find((f: any) => f.id === "flow")).toMatchObject({ appearance: "segmented", options: [{ value: "out" }, { value: "in" }] });
	// The keyboard order: Counterparty, Amount, In or out, then the ledger account.
	expect(form.fields.map((f: any) => f.id).slice(0, 4)).toEqual(["counterparty", "amount", "flow", "category"]);
	await event(T, "dialog-close", {});
	await event(O, "new-obligation", {});
	expect(dialogFormOf(O).fields.find((f: any) => f.id === "direction")).toMatchObject({ appearance: "segmented" });
	await event(O, "dialog-close", {});
	const folded = (s: string, id?: string) => table(s, id).columns.filter((c: any) => c.fold).map((c: any) => c.key);
	expect(folded(T)).toEqual(["date"]);
	expect(folded(O)).toEqual([]); // the line under the title already says how soon
	expect(folded(C)).toEqual(["last"]);
});

test("without ui.segmented-field, In or out is a dropdown with the same options", async () => {
	await start(books, { caps: CAPS.filter((c) => c !== "ui.segmented-field") });
	await event(T, "new-transaction", {});
	expect(dialogForm().fields.find((f: any) => f.id === "flow")).toMatchObject({ options: [{ value: "out" }, { value: "in" }] });
	expect(dialogForm().fields.find((f: any) => f.id === "flow")).not.toHaveProperty("appearance");
});

test("Settings: a sidebar of charts of accounts, with New (a business's categories), their details in place, Move, drag and Delete", async () => {
	await start(books);
	const personal = chartItem("Personal");
	expect(personal.actions).toEqual([]);
	await host!.itemAction(S, "new-chart", null);
	expect(tree(S).dialog.id).toBe("chart");
	await draft(S, "chart-draft", "entity", "Northwind Studio");
	// The entity comes from World with its name: the field for a name without World goes.
	expect(fields(dialogFormOf(S))).toMatchObject({ entity: "5", name: "Northwind Studio" });
	expect(fields(dialogFormOf(S))).not.toHaveProperty("entityName");
	expect(tree(S).dialog.facts).toEqual({ worldEntity: true });
	expect((await event(S, "save-chart", { dialog: "chart" })).error).toBeUndefined();
	expect(chartTitles()).toEqual(["Personal", "Northwind Studio"]);
	const studio = chartItem("Northwind Studio");
	// The new one is shown: its details, and its own ledger accounts grouped by type alone.
	expect(sidebar().selected).toBe(studio.id);
	expect(studio.count).toBe(13);
	expect(fields(chartForm())).toMatchObject({ name: "Northwind Studio", entity: "5" });
	expect(fields(chartForm())).not.toHaveProperty("entityName");
	expect(row(S, "Salaries", "ledgers").group[0].label).toBe("Expenses");
	expect(titles(S, "ledgers")).not.toContain("Groceries");
	// Its menu: Delete while unused, Move up as it is last.
	expect(studio.actions).toEqual(["delete-chart", "move-chart-up"]);
	await host!.itemAction(S, "move-chart-up", studio.id);
	expect(chartTitles()).toEqual(["Northwind Studio", "Personal"]);
	// A drag puts it before another, or at the end.
	expect((await host!.reorderItem(S, studio.id, null)).records).toEqual([{ row: studio.id, field: "Order", from: "1", to: "2" }]);
	expect(chartTitles()).toEqual(["Personal", "Northwind Studio"]);
	expect((await host!.reorderItem(S, studio.id, null)).unchanged).toBe(true);
	expect(withMoney((m) => m.charts().map((c) => c.name))).toEqual(["Personal", "Northwind Studio"]);
	// Its details save as they change.
	expect((await event(S, "field", { form: "chart", field: "name", value: "Northwind Studio Ltd" })).records).toEqual([{ row: studio.id, field: "Name", from: "Northwind Studio", to: "Northwind Studio Ltd" }]);
	expect(chartTitles()).toEqual(["Personal", "Northwind Studio Ltd"]);
	// Without World's entity, its last name stays and can be changed.
	expect((await event(S, "field", { form: "chart", field: "entity", value: "" })).error).toBeUndefined();
	expect(fields(chartForm())).toMatchObject({ entity: "", entityName: "Northwind Studio" });
	expect((await event(S, "field", { form: "chart", field: "entityName", value: "Northwind Studio Ltd" })).records).toEqual([{ row: studio.id, field: "Reporting entity", from: "Northwind Studio", to: "Northwind Studio Ltd" }]);
	// Choosing another shows it; an agent's choice is its own.
	await host!.selectItem(S, personal.id);
	expect(fields(chartForm())).toMatchObject({ name: "Personal" });
	expect(titles(S, "ledgers")).toContain("Groceries");
	// An agent moves one from its own screen, with its own choice of chart.
	const asAgent = { instance: AGENT, origin: "agent" as const, agent: "Claude Code" };
	await host!.open(S, AGENT);
	expect(sidebar(AGENT).selected).toBe(personal.id);
	expect((await host!.itemAction(S, "move-chart-up", studio.id, asAgent)).error).toBeUndefined();
	expect(chartTitles()).toEqual(["Northwind Studio Ltd", "Personal"]);
	expect((await host!.reorderItem(S, studio.id, null, asAgent)).error).toBeUndefined();
	expect(chartTitles()).toEqual(["Personal", "Northwind Studio Ltd"]);
	expect(sidebar().selected).toBe(personal.id);
	// Another chart for the same reporting entity is refused.
	await host!.itemAction(S, "new-chart", null);
	await draft(S, "chart-draft", "entity", "Me");
	await draft(S, "chart-draft", "name", "Me again");
	expect((await event(S, "save-chart", { dialog: "chart" })).error).toBeDefined();
	await event(S, "dialog-close", {});
	// Deleting the chart shown shows the one before it.
	await host!.selectItem(S, studio.id);
	expect((await host!.itemAction(S, "delete-chart", studio.id)).error).toBeUndefined();
	expect(chartTitles()).toEqual(["Personal"]);
	expect(sidebar().selected).toBe(personal.id);
	expect(chartItem("Personal").actions).toEqual([]);
});

test("Settings: categories, grouped by chart and type, with New, a drawer, Move and Delete (moving what used it)", async () => {
	await start(books);
	// An income or expense group's header adds one there: the dialog opens with its chart and type.
	const income = row(S, "Salary", "ledgers").group[0];
	expect(table(S, "ledgers").groupAdd.id).toBe("new-ledger");
	expect(row(S, "Opening balances", "ledgers").group[0].add).toBe(false);
	expect(income.add).toBeUndefined();
	expect((await event(S, "new-ledger", { table: "ledgers", groups: [income.id] })).error).toBeUndefined();
	expect(dialogFormOf(S).fields.find((f: any) => f.id === "type").value).toBe("income");
	await event(S, "dialog-close", {});
	await event(S, "new-ledger", {});
	await draft(S, "ledger-draft", "name", "Pets");
	await draft(S, "ledger-draft", "type", "expense");
	expect((await event(S, "save-ledger", { dialog: "ledger" })).error).toBeUndefined();
	const pets = row(S, "Pets", "ledgers");
	// With one chart, groups are by type alone.
	expect(pets.group[0].label).toBe("Expenses");
	const before = titles(S, "ledgers");
	const at = before.indexOf("Pets");
	await event(S, "move-up", { rowId: pets.id });
	expect(titles(S, "ledgers").slice(at - 1, at + 1)).toEqual(["Pets", before[at - 1]]);
	// Its drawer changes it, each field as it changes.
	const paneFields = (title: string) => row(S, title, "ledgers").pane[0].fields.map((f: any) => f.id);
	expect(paneFields("Pets")).toEqual(["name", "type", "parent"]);
	// A parent account with others under it stays at the top level.
	expect(paneFields("Home")).toEqual(["name", "type"]);
	expect((await event(S, "field", { form: "ledger", field: "type", value: "income", rowId: pets.id })).error).toBeUndefined();
	expect(row(S, "Pets", "ledgers").group[0].label).toBe("Income");
	expect((await event(S, "field", { form: "ledger", field: "parent", value: "Home", rowId: pets.id })).error).toBeUndefined();
	// Under Home, it takes its type, and its type is no longer its own to change.
	expect(row(S, "Pets", "ledgers").cells.group).toBe("Home");
	// Nested in Home's row, so it is indented under it, in Home's group (Expenses).
	expect(row(S, "Home", "ledgers").children.map((r: any) => r.cells.name.text)).toContain("Pets");
	expect(row(S, "Home", "ledgers").group[0].label).toBe("Expenses");
	expect(paneFields("Pets")).toEqual(["name", "parent"]);
	expect((await event(S, "field", { form: "ledger", field: "type", value: "income", rowId: pets.id })).error).toBeDefined();
	expect((await event(S, "field", { form: "ledger", field: "name", value: "Pet care", rowId: pets.id })).error).toBeUndefined();
	expect(titles(S, "ledgers")).toContain("Pet care");
	expect((await event(S, "delete-ledger", { rowId: pets.id })).error).toBeUndefined();
	// A used one moves its postings to another category first.
	const groceries = row(S, "Groceries", "ledgers");
	expect(groceries.actions).toContain("delete-used-ledger");
	await event(S, "delete-used-ledger", { rowId: groceries.id });
	await draft(S, "ledger-move", "to", "Shopping");
	expect((await event(S, "confirm-delete-ledger", { dialog: "ledger-delete" })).error).toBeUndefined();
	expect(table(T).rows.filter((r: any) => sub(r.cells.counterparty) === "Shopping")).toHaveLength(2);
	// System and account ledger accounts are only renamed.
	const uncategorized = row(S, "Uncategorized expenses", "ledgers");
	expect(uncategorized.actions).toEqual([]);
	expect(paneFields("Uncategorized expenses")).toEqual(["name"]);
	expect(paneFields("Visa card")).toEqual(["name"]);
	expect((await event(S, "field", { form: "ledger", field: "parent", value: "Home", rowId: row(S, "Visa card", "ledgers").id })).error).toBeDefined();
	// Renaming a financial account's ledger account renames the account.
	expect((await event(S, "field", { form: "ledger", field: "name", value: "Visa", rowId: row(S, "Visa card", "ledgers").id })).error).toBeUndefined();
	expect(titles(A)).toContain("Visa");
});

// ── World ──

test("World: the person's chart takes Me once; without World the screens keep the names last seen; a change asks again", async () => {
	await start(books);
	await host!.idle();
	expect(withMoney((m) => m.charts()[0].entity)).toBe("1");
	const id = table().rows[0].id;
	await event(T, "field", { form: "transaction", field: "subject", value: "Honda Civic", rowId: id });
	await host!.close();
	// World is gone: the name stays.
	host = fakeHost(moneyPlugin({ file, now: () => ++clock }), {});
	await host.hello(CAPS.filter((c) => c !== "services" && c !== "services.changes"));
	await host.open(T);
	const subjectField = () => table().rows[0].pane[0].fields.find((f: any) => f.id === "subject");
	expect(subjectField().value).toBe("2");
	expect(subjectField().options.find((o: any) => o.value === "2").label).toBe("Honda Civic");
	expect((await event(T, "field", { form: "transaction", field: "subject", value: "Summer trip", rowId: id })).error).toContain("World isn't connected");
	await host.close();
	// World renames it and says so: Money asks again and remembers the new name.
	host = fakeHost(moneyPlugin({ file, now: () => ++clock }), { services: { subjects: world() } });
	await host.hello(CAPS);
	await host.open(T);
	await host.idle();
	subjects = subjects.map((s) => (s.id === "2" ? { ...s, name: "Honda Civic 2019" } : s));
	await host.serviceChange("subjects", { ids: ["2"] });
	await host.idle();
	expect(table().rows[0].pane[0].fields.find((f: any) => f.id === "subject").options.find((o: any) => o.value === "2").label).toBe("Honda Civic 2019");
	expect(withMoney((m) => m.store.seen("2")?.name)).toBe("Honda Civic 2019");
});

// ── World's schedules ──

/** The Harbor View lease as World answers it in detail: Me the landlord, two tenants, the flat, and its rent. */
const LEASE_THINGS: Subject[] = [
	{ id: "20", type: "thing", name: "Jordan Lee" },
	{ id: "21", type: "thing", name: "Priya Shah" },
	{ id: "30", type: "thing", name: "Harbor View flat" },
	{ id: "50", type: "arrangement", name: "Harbor View lease", about: ["30"] },
];
const assigned = (role: string, things: string[]) => things.map((thing, i) => ({ id: `${role}${i}`, thing, thingLabel: LEASE_THINGS.find((t) => t.id === thing)?.name ?? "Me", from: "", to: "", share: null }));
const rentFields = (amount: number) => ({ debtor: { role: "2", roleLabel: "Tenant", things: ["20", "21"] }, creditor: { role: "1", roleLabel: "Landlord", things: ["1"] }, variable: false, amount, estimate: null, currency: "USD", recurrence: { freq: "monthly", interval: 1 }, due: "2026-01-01" });
const leaseDetail = (timeline: unknown[] | null = [{ from: "", until: "", fields: rentFields(200_000) }]) => ({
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
	roles: [
		{ id: "1", name: "Landlord", participation: "participant", shares: false, owns: false, things: ["1"], assignments: assigned("1", ["1"]) },
		{ id: "2", name: "Tenant", participation: "participant", shares: false, owns: false, things: ["20", "21"], assignments: assigned("2", ["20", "21"]) },
		{ id: "3", name: "Property", participation: "subject", shares: false, owns: false, things: ["30"], assignments: assigned("3", ["30"]) },
	],
	terms: timeline ? [{ id: "100", type: "commitment-schedule", typeLabel: "Commitment schedule", name: "Rent", notes: "", reads: "", timeline }] : [],
});
/** Monetary obligations' rows in its last group, Expected flows (undefined without any). */
const upcoming = (): { rows: any[] } | undefined => {
	const rows = table(O, "obligations").rows.filter((r: any) => r.group?.[0]?.id === "expected");
	return rows.length ? { rows } : undefined;
};
/** Monetary obligations' rows that are owed (not expected flows). */
const owed = () => table(O, "obligations").rows.filter((r: any) => r.group?.[0]?.id !== "expected");

test("World's schedules: expected flows on Obligations, obligations once due, a payment suggested and settled with its attribution", async () => {
	subjects = [...WORLD, ...LEASE_THINGS];
	details = [leaseDetail()];
	await start(books);
	await host!.idle();
	// The books start on Nov 1: November's and December's rent are obligations, due and unpaid.
	expect(owed().map(plain)).toEqual([
		{ title: "Jordan Lee · Rent, Nov 2026", due: "Nov 1", amount: "$2,000.00", outstanding: "$2,000.00", status: "Overdue" },
		{ title: "Jordan Lee · Rent, Dec 2026", due: "Dec 1", amount: "$2,000.00", outstanding: "$2,000.00", status: "Overdue" },
	]);
	expect(owed().map((r: any) => sub(r.cells.title))).toEqual(["Receivable · 48 days overdue · Harbor View lease", "Receivable · 18 days overdue · Harbor View lease"]);
	// The period in a title is a typed month; the Due column the day, this year's year left out.
	const raw = walk(host!.tree(O)).find((n) => n.type === "table").rows[0].cells;
	expect(raw.title.text).toEqual({ typed: "text", parts: ["Jordan Lee · Rent, ", { typed: "date", date: "2026-11-01", style: "month" }] });
	expect(raw.due.text).toEqual({ typed: "date", date: "2026-11-01", style: "day" });
	expect(tree(O).summary).toBe("Receivable $4,000.00 · Expected in +$6,000.00");
	expect(upcoming()!.rows.map(plain)).toEqual([
		{ title: "Jordan Lee · Rent, Jan 2027", due: "Jan 1, 2027", amount: "$2,000.00", outstanding: "$2,000.00", status: "Expected" },
		{ title: "Jordan Lee · Rent, Feb 2027", due: "Feb 1, 2027", amount: "$2,000.00", outstanding: "$2,000.00", status: "Expected" },
		{ title: "Jordan Lee · Rent, Mar 2027", due: "Mar 1, 2027", amount: "$2,000.00", outstanding: "$2,000.00", status: "Expected" },
	]);
	expect(upcoming()!.rows.map((r: any) => sub(r.cells.title))).toEqual(["Receivable · In 13 days · Harbor View lease", "Receivable · In 44 days · Harbor View lease", "Receivable · In 72 days · Harbor View lease"]);
	// One table, so a phone (or a short window) still shows what's owed: the expected flows follow as its last group.
	expect(walk(tree(O)).filter((n) => n.type === "table").map((n) => n.id)).toEqual(["obligations"]);
	expect(table(O, "obligations").rows.map((r: any) => r.group[0].label)).toEqual(["Overdue", "Overdue", "Expected flows · next 90 days", "Expected flows · next 90 days", "Expected flows · next 90 days"]);
	// Read only: an expected flow offers none of an obligation's actions, and its fields can't be set.
	expect(upcoming()!.rows.map((r: any) => r.actions ?? [])).toEqual([[], [], []]);
	expect(withMoney((m) => m.counterpartyNamed("Jordan Lee")?.subject)).toBe("20");
	// Jordan pays December's rent: the drawer suggests it, and Settle it settles it and attributes the payment.
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "counterparty", "Jordan Lee");
	await draft(T, "transaction-draft", "amount", "+2000");
	await draft(T, "transaction-draft", "date", "2026-12-02");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	const pay = () => row(T, "Jordan Lee");
	expect(card(pay().pane, "Settles").actions.map((a: any) => a.id)).toEqual(["settle-suggested", "settle-transaction"]);
	// The suggestion is the drawer's main move: a labelled, filled button, not a quiet icon.
	expect(card(pay().pane, "Settles").actions[0]).toMatchObject({ label: "Settle it", primary: true, showLabel: true });
	// Beside it, the plain Settle stays an icon.
	expect(card(pay().pane, "Settles").actions[1].showLabel).toBeUndefined();
	expect(card(pay().pane, "Settles").children[0].text).toBe("Looks like it pays Jordan Lee · Rent, Dec 2026 (Harbor View lease): $2,000.00 due Dec 1.");
	// An agent's Settle it says what it settles, how much and with which payment, before the person allows it.
	const before = withMoney((m) => m.store.all("settlement").length);
	expect((await host!.preview(T, "settle-suggested", { rowId: pay().id }, { instance: AGENT })).summary).toEqual({
		verb: "Settle",
		icon: "badge-check",
		tone: "change",
		item: "monetary obligation",
		subjects: [{ title: "Jordan Lee · Rent, Dec 2026", context: [{ label: "Outstanding", text: "$2,000.00", icon: "banknote" }, { label: "Due", text: "Dec 1, 2026", icon: "calendar" }] }],
		changes: [{ field: "Settled with", kind: "add", to: "$2,000.00 of the Dec 2, 2026 payment into Everyday checking" }],
		scope: "Then nothing is outstanding: it is settled. The journal entry is attributed to Harbor View flat · Harbor View lease.",
	});
	expect(withMoney((m) => m.store.all("settlement").length)).toBe(before);
	const settled = await event(T, "settle-suggested", { rowId: pay().id });
	expect(settled.error).toBeUndefined();
	expect(settled.records).toMatchObject([{ field: "Settles", to: "Jordan Lee · Rent, Dec 2026 $2,000.00" }, { field: "Attribution", to: "Harbor View flat · Harbor View lease" }]);
	// Its History line reverts, as a whole (newest record first): the attribution goes back, then the settlement goes.
	expect(host!.revertible("settle-suggested")).toBe(true);
	const [settles, attribution] = settled.records!;
	const undoAttribution = await host!.revert({ ...attribution, name: "settle-suggested", revert: attribution.revert });
	expect(undoAttribution.error).toBeUndefined();
	expect(withMoney((m) => m.portions(Number(pay().id), 2))).toMatchObject([{ unclassified: true }]);
	const undoSettles = await host!.revert({ ...settles, name: "settle-suggested", revert: settles.revert });
	expect(undoSettles.error).toBeUndefined();
	expect(undoSettles.records).toMatchObject([{ field: "Settles", from: "Jordan Lee · Rent, Dec 2026 $2,000.00", to: "—" }]);
	expect(owed().map((r: any) => text(r.cells.title))).toEqual(["Jordan Lee · Rent, Nov 2026", "Jordan Lee · Rent, Dec 2026"]);
	expect((await host!.revert({ ...settles, name: "settle-suggested", revert: settles.revert })).error).toBe("That settlement was removed since.");
	// …and the reverts revert: the settlement and the attribution come back.
	for (const r of [...undoSettles.records!, ...undoAttribution.records!]) expect((await host!.revert({ ...r, name: "settle-suggested", revert: r.revert })).error).toBeUndefined();
	expect(card(pay().pane, "Settles").actions.map((a: any) => a.id)).toEqual(["settle-transaction"]);
	// Alone, Settle is named, outlined: its check mark alone would read as a status.
	expect(card(pay().pane, "Settles").actions[0]).toMatchObject({ label: "Settle", showLabel: true });
	expect(card(pay().pane, "Settles").actions[0].primary).toBeUndefined();
	expect(withMoney((m) => m.portions(Number(pay().id), 2))).toMatchObject([{ subject: "30", context: "50", unclassified: false }]);
	expect(owed().map((r: any) => text(r.cells.title))).toEqual(["Jordan Lee · Rent, Nov 2026"]);
	// World raises the rent from Feb 1: the incurred months stay, the future ones follow.
	details = [leaseDetail([{ from: "", until: "2027-02-01", fields: rentFields(200_000) }, { from: "2027-02-01", until: "", fields: rentFields(210_000) }])];
	await host!.serviceChange("subjects", { ids: ["50"] });
	await host!.idle();
	expect(upcoming()!.rows.map((r: any) => text(r.cells.amount))).toEqual(["$2,000.00", "$2,100.00", "$2,100.00"]);
	expect(withMoney((m) => m.obligations().map((o) => o.amount))).toEqual([200_000, 200_000]);
	// Without World, what was generated stays, as last seen.
	await host!.close();
	host = fakeHost(moneyPlugin({ file, now: () => ++clock }), {});
	await host.hello(CAPS.filter((c) => c !== "services" && c !== "services.changes"));
	await host.open(O);
	expect(upcoming()!.rows).toHaveLength(3);
	expect(walk(tree(O)).filter((n) => n.type === "text").map((n) => n.text)).toContain("Expected flows as last seen: World isn't connected.");
	await host.close();
	// A new day with World: January's rent comes due, once; then World deletes the schedule, and the rest is void.
	clock = Date.parse("2027-01-02T09:00:00");
	host = fakeHost(moneyPlugin({ file, now: () => ++clock }), { services: { subjects: world() } });
	await host.hello(CAPS);
	await host.open(O);
	await host.idle();
	expect(owed().map((r: any) => text(r.cells.title))).toEqual(["Jordan Lee · Rent, Nov 2026", "Jordan Lee · Rent, Jan 2027"]);
	details = [leaseDetail(null)];
	await host.serviceChange("subjects", { ids: ["50"] });
	await host.idle();
	expect(upcoming()).toBeUndefined();
	expect(withMoney((m) => m.obligations().map((o) => o.reference))).toEqual(["Rent, Nov 2026", "Rent, Dec 2026", "Rent, Jan 2027"]);
});

test("a schedule in another currency is named, not used; the Status filter's Upcoming shows only expected flows", async () => {
	subjects = [...WORLD, ...LEASE_THINGS];
	details = [{ ...leaseDetail(), terms: [{ ...leaseDetail().terms[0], timeline: [{ from: "", until: "", fields: { ...rentFields(200_000), currency: "EUR" } }] }] }];
	await start(books);
	await host!.idle();
	expect(upcoming()).toBeUndefined();
	expect(walk(tree(O)).filter((n) => n.type === "text" && n.text?.startsWith("Not shown")).map((n) => n.text)).toEqual(["Not shown: Rent (Harbor View lease) is in EUR, and Personal's books are in USD. Moving money between currencies comes later."]);
	details = [leaseDetail()];
	await host!.serviceChange("subjects", { all: true });
	await host!.idle();
	await host!.setView(O, PERSON, { filters: { status: ["upcoming"] } });
	expect(upcoming()!.rows).toHaveLength(3);
	expect(owed()).toEqual([]);
	// The day changes while Money runs: the next render asks World again, and January's rent comes due.
	clock = Date.parse("2027-01-02T09:00:00");
	await host!.setView(O, PERSON, { filters: { status: [] } });
	await host!.idle();
	expect(table(O, "obligations").rows.map((r: any) => text(r.cells.title))).toContain("Jordan Lee · Rent, Jan 2027");
	expect(upcoming()!.rows.map((r: any) => text(r.cells.due))).toEqual(["Feb 1", "Mar 1", "Apr 1"]);
});

// ── The attributions service ──

/** The books with attributions: the Dec 10 groceries for the Honda Civic, part of Dec 3's for it on the Summer trip, the salary for Northwind Studio. */
function attributed(m: Money) {
	books(m);
	const [dec10, dec3, nov25] = m.entries();
	m.replaceAttribution(dec10.id, 2, [{ amount: 1_299, subject: "2", subjectName: "Honda Civic", context: null, contextName: "", unclassified: false }]);
	m.replaceAttribution(dec3.id, 2, [
		{ amount: 2_520, subject: null, subjectName: "", context: null, contextName: "", unclassified: true },
		{ amount: 2_000, subject: "2", subjectName: "Honda Civic", context: "4", contextName: "Summer trip", unclassified: false },
	]);
	m.replaceAttribution(nov25.id, 2, [{ amount: -300_000, subject: "5", subjectName: "Northwind Studio", context: null, contextName: "", unclassified: false }]);
}
const WORLD_CALLER = { caller: { plugin: "world", name: "World", repo: "tkarakai/toolbelt-world" } };
const about = async (params: unknown) => {
	const answer = await host!.call("attributions", "about", params, WORLD_CALLER);
	if (!answer.ok) throw new Error(answer.error.code);
	return (answer.data as { items: any[] }).items;
};
const settle = () => new Promise((r) => setTimeout(r, 10));

test("attributions: spent and earned per subject or context, in a period, with the latest lines and where they open", async () => {
	await start(attributed);
	const [dec10, dec3] = withMoney((m) => m.entries().map((e) => String(e.id)));
	const [civic, trip, studio, none] = await about({ ids: ["2", "4", "5", "99"] });
	expect(civic).toEqual({
		id: "2",
		currency: "USD",
		decimals: 2,
		spent: 3_299,
		earned: 0,
		portions: 2,
		totals: [{ currency: "USD", decimals: 2, spent: 3_299, earned: 0, portions: 2 }],
		lines: [
			{ entry: Number(dec10), date: "2026-12-10", amount: -1_299, currency: "USD", decimals: 2, counterparty: "Greenleaf Market", account: "Food: Groceries", chart: "Personal", screen: "transactions", select: dec10 },
			{ entry: Number(dec3), date: "2026-12-03", amount: -2_000, currency: "USD", decimals: 2, counterparty: "Greenleaf Market", account: "Food: Groceries", chart: "Personal", screen: "transactions", select: dec3 },
		],
	});
	// The Summer trip is a context, not what anything was for.
	expect(trip).toMatchObject({ spent: 0, earned: 0, portions: 0, lines: [] });
	expect(studio).toMatchObject({ spent: 0, earned: 300_000, portions: 1, lines: [{ amount: 300_000, account: "Salary" }] });
	expect(none).toEqual({ id: "99", currency: "USD", decimals: 2, spent: 0, earned: 0, portions: 0, totals: [], lines: [] });
	expect((await about({ ids: ["4"], as: "context" }))[0]).toMatchObject({ spent: 2_000, portions: 1, lines: [{ select: dec3 }] });
	expect((await about({ ids: ["2"], from: "2026-12-05", to: "2026-12-31" }))[0]).toMatchObject({ spent: 1_299, portions: 1 });
	expect((await about({ ids: ["2"], lines: 1 }))[0].lines).toHaveLength(1);
	expect((await about({ ids: ["2"], lines: 0 }))[0]).toMatchObject({ spent: 3_299, lines: [] });
	for (const bad of [{}, { ids: [] }, { ids: [2] }, { ids: ["2"], as: "beneficiary" }, { ids: ["2"], from: "Dec 1" }, { ids: ["2"], from: "2026-12-31", to: "2026-12-01" }, { ids: ["2"], lines: 21 }, null])
		expect(await host!.call("attributions", "about", bad, WORLD_CALLER)).toMatchObject({ ok: false, error: { code: "invalid" } });
	expect(await host!.forget("attributions", WORLD_CALLER.caller)).toMatchObject({ ok: true });
});

test("attributions: a committed change tells consumers which subjects and contexts it touched, once", async () => {
	await start(attributed);
	await settle();
	expect(host!.serviceNotifies).toEqual([]);
	const dec3 = withMoney((m) => String(m.entries()[1].id));
	// Splitting off part of the Dec 3 groceries for the Honda Civic on the Summer trip changes both.
	await event(T, "split-attribution", { rowId: dec3 });
	await draft(T, "portion-draft", "amount", "5");
	await draft(T, "portion-draft", "subject", "Honda Civic");
	await draft(T, "portion-draft", "context", "Summer trip");
	await event(T, "save-portion-split", { dialog: "portion-split" });
	await settle();
	expect(host!.serviceNotifies).toEqual([{ service: "attributions", ids: ["2", "4"] }]);
	expect((await about({ ids: ["2"] }))[0]).toMatchObject({ spent: 3_799, portions: 3 });
	// A change that touches no attributed portion (marking a posting cleared) says nothing.
	await event(T, "clear", { rowId: withMoney((m) => String(m.entries()[0].id)) });
	await settle();
	expect(host!.serviceNotifies).toHaveLength(1);
	// Deleting the salary takes Northwind Studio's earnings away.
	const nov25 = withMoney((m) => String(m.entries().at(-1)!.id));
	await event(T, "delete-transaction", { rowId: nov25 });
	await settle();
	expect(host!.serviceNotifies.at(-1)).toEqual({ service: "attributions", ids: ["5"] });
	// Without services.changes, nothing is sent.
	await host!.close();
	host = fakeHost(moneyPlugin({ file, now: () => ++clock }), { services: { subjects: world() } });
	await host.hello(CAPS.filter((c) => c !== "services.changes"));
	await host.open(T);
	await event(T, "delete-transaction", { rowId: dec3 });
	await settle();
	expect(host.serviceNotifies).toEqual([]);
});

// ── What a schedule says about paying it, deposits and loan payments (World 1.8) ──

/** The Maple Street mortgage as World 1.8 answers it: Me the borrower, paying the servicer; the payment repays the loan, with escrow, automatically, late after 20 days. */
const MORTGAGE_THINGS: Subject[] = [
	{ id: "60", type: "thing", name: "Cedar Bank" },
	{ id: "61", type: "thing", name: "Cedar Home Servicing" },
	{ id: "62", type: "thing", name: "12 Maple Street" },
	{ id: "70", type: "arrangement", name: "Maple Street mortgage", about: ["62"] },
];
const inRole = (role: string, roleLabel: string, things: string[]) => ({ role, roleLabel, things });
const mortgageRole = (id: string, name: string, participation: string, things: string[]) => ({ id, name, participation, shares: false, owns: false, things, assignments: things.map((thing, i) => ({ id: `${id}${i}`, thing, thingLabel: [...WORLD, ...MORTGAGE_THINGS].find((t) => t.id === thing)!.name, from: "", to: "", share: null })) });
const paymentFields = (more: Record<string, unknown> = {}) => ({ debtor: inRole("2", "Borrower", ["1"]), creditor: inRole("3", "Servicer", ["61"]), variable: false, amount: 215_000, estimate: null, currency: "USD", recurrence: { freq: "monthly", interval: 1 }, due: "2018-10-01", autopay: true, graceDays: 20, lateFee: "5% of the payment", repays: { term: "201", name: "Loan" }, escrow: 45_000, ...more });
const mortgageDetail = (more: Record<string, unknown> = {}, extra: unknown[] = []) => ({
	id: "70",
	name: "Maple Street mortgage",
	label: "Maple Street mortgage",
	kind: "8",
	kindLabel: "Loan",
	starts: "2018-09-01",
	renews: "",
	ends: "",
	ended: false,
	screen: "arrangements",
	roles: [mortgageRole("1", "Lender", "participant", ["60"]), mortgageRole("2", "Borrower", "participant", ["1"]), mortgageRole("3", "Servicer", "participant", ["61"]), mortgageRole("4", "Secured by", "subject", ["62"])],
	terms: [
		{ id: "200", type: "commitment-schedule", typeLabel: "Commitment schedule", name: "Payment", notes: "", reads: "", timeline: [{ from: "", until: "", fields: paymentFields(more) }] },
		{ id: "201", type: "loan", typeLabel: "Loan", name: "Loan", notes: "", reads: "", timeline: [{ from: "", until: "", fields: { lender: inRole("1", "Lender", ["60"]), borrower: inRole("2", "Borrower", ["1"]), principal: 32_000_000, currency: "USD", disbursed: "2018-09-01", months: 300, repayment: "amortizing", balloon: null } }] },
		{ id: "202", type: "interest-rate", typeLabel: "Interest rate", name: "Interest", notes: "", reads: "", timeline: [{ from: "", until: "", fields: { debtor: inRole("2", "Borrower", ["1"]), creditor: inRole("1", "Lender", ["60"]), on: "borrowing", rate: "6.25", rateType: "fixed", index: "", quoted: "apr", compounding: "monthly", currency: "USD", balanceFrom: null, balanceTo: null } }] },
		...extra,
	],
});

/** The books with the mortgage's loan account, linked to its arrangement in World. */
const borrower = (m: Money) => {
	books(m);
	m.addAccount({ name: "Maple Street mortgage", kind: "mortgage", opening: -23_099_680, opened: "2026-11-01", arrangement: "70", arrangementName: "Maple Street mortgage" });
};
/** December's mortgage payment, from checking to the servicer, booked to Home: Rent or mortgage. */
async function payMortgage(amount = "-2150") {
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "counterparty", "Cedar Home Servicing");
	await draft(T, "transaction-draft", "amount", amount);
	await draft(T, "transaction-draft", "date", "2026-12-01");
	await draft(T, "transaction-draft", "category", withMoney((m) => String(m.categoryNamed("Home: Rent or mortgage")!.id)));
	expect((await event(T, "save-transaction", { dialog: "transaction-new" })).error).toBeUndefined();
}
const mortgagePayment = () => row(T, "Cedar Home Servicing");
const listOf = (pane: any[], title: string) => card(pane, title).children.find((n: any) => n.type === "list").items;

test("a schedule's grace days and autopay: due and not late on the row, Paid automatically, the drawer's From World, the service's late day", async () => {
	subjects = [...WORLD, ...MORTGAGE_THINGS];
	details = [mortgageDetail()];
	await start(books);
	await host!.idle();
	// Dec 19, late after 20 days: November's is late since Nov 22 (its days overdue count from then), December's is due and has until Dec 21.
	expect(owed().map(plain)).toEqual([
		{ title: "Cedar Home Servicing · Payment, Nov 2026", due: "Nov 1", amount: "$2,150.00", outstanding: "$2,150.00", status: "Overdue" },
		{ title: "Cedar Home Servicing · Payment, Dec 2026", due: "Dec 1", amount: "$2,150.00", outstanding: "$2,150.00", status: "Open" },
	]);
	expect(owed().map((r: any) => sub(r.cells.title))).toEqual(["Payable · 28 days overdue · Paid automatically · Maple Street mortgage", "Late after Dec 21 · due Dec 1 · Payable · Paid automatically · Maple Street mortgage"]);
	// A bolt beside the title says it too: a phone cuts the line under it short.
	expect(owed().map((r: any) => r.cells.title.marks)).toEqual([[{ icon: "zap", tooltip: "Paid automatically" }], [{ icon: "zap", tooltip: "Paid automatically" }]]);
	const [nov, dec] = owed();
	// Not red: neither its due day nor what is outstanding.
	expect([nov.cells.due.tone, nov.cells.outstanding.tone]).toEqual(["danger", "danger"]);
	expect([dec.cells.due.tone, dec.cells.outstanding.tone]).toEqual([undefined, undefined]);
	expect(dec.group[0]).toMatchObject({ id: "soon" });
	expect(nov.facts).toEqual({ scheduled: true, autopay: true });
	expect(dec.facts).toEqual({ scheduled: true, autopay: true, grace: true });
	// Its dates are typed: the person's date format writes them.
	expect(walk(host!.tree(O)).find((n) => n.type === "table").rows[1].cells.title.sub).toEqual({ typed: "text", parts: ["Late after ", { typed: "date", date: "2026-12-21", style: "day" }, " · due ", { typed: "date", date: "2026-12-01", style: "day" }, " · Payable · Paid automatically · Maple Street mortgage"] });
	// The drawer says what is outstanding until when, and what World's schedule says about paying it.
	expect(dec.pane.find((n: any) => n.type === "stats").items[0]).toEqual({ label: "Outstanding", value: "$2,150.00", hint: "Late after Dec 21, 2026" });
	expect(nov.pane.find((n: any) => n.type === "stats").items[0]).toMatchObject({ hint: "28 days overdue", tone: "danger" });
	expect(listOf(dec.pane, "From World")).toEqual([
		{ id: "term", title: "Payment · Maple Street mortgage", subtitle: "Commitment schedule", icon: "repeat" },
		{ id: "autopay", title: "Paid automatically", subtitle: "You still confirm the payment here.", icon: "zap" },
		{ id: "late", title: "Late after Dec 21, 2026", subtitle: "Late fee: 5% of the payment", icon: "alarm-clock" },
	]);
	// An expected flow says the same, under its title and in its drawer.
	const jan = upcoming()!.rows[0];
	expect(sub(jan.cells.title)).toBe("Payable · In 13 days · Paid automatically · Maple Street mortgage");
	expect(jan.cells.title.marks).toEqual([{ icon: "zap", tooltip: "Paid automatically" }]);
	expect(jan.facts).toEqual({ expected: true, autopay: true });
	expect(listOf(jan.pane, "From World").map((i: any) => [i.title, i.subtitle])).toEqual([
		["Payment · Maple Street mortgage", "Commitment schedule"],
		["Cedar Home Servicing", "Receives"],
		["12 Maple Street", "Subject"],
		["Paid automatically", "You still confirm the payment here."],
		["Late after Jan 21, 2027", "Late fee: 5% of the payment"],
	]);
	// Nothing settled itself.
	expect(withMoney((m) => m.store.all("settlement"))).toEqual([]);
	// The service (1.1.0) answers the day each is late from.
	expect((await status(["world:200:2026-11-01", "world:200:2026-12-01", "world:200:2027-01-01"])).map((i) => [i.due, i.late, i.status.state])).toEqual([
		["2026-11-01", "2026-11-22", "open"],
		["2026-12-01", "2026-12-22", "open"],
		["2027-01-01", "2027-01-22", "open"],
	]);
	// The late day comes: December's is overdue, red, without the grace words.
	await host!.close();
	clock = Date.parse("2026-12-22T09:00:00");
	host = fakeHost(moneyPlugin({ file, now: () => ++clock }), { services: { subjects: world() } });
	await host.hello(CAPS);
	await host.open(O);
	await host.idle();
	expect(plain(owed()[1])).toMatchObject({ due: "Dec 1", status: "Overdue" });
	// Its days overdue count from the last of its days of grace, Dec 21.
	expect(sub(owed()[1].cells.title)).toBe("Payable · 1 day overdue · Paid automatically · Maple Street mortgage");
	expect(owed()[1].facts).toEqual({ scheduled: true, autopay: true });
});

test("a schedule without grace days, autopay or a late fee (World before 1.8) reads as before: no From World card on its obligation", async () => {
	subjects = [...WORLD, ...MORTGAGE_THINGS];
	details = [mortgageDetail({ autopay: undefined, graceDays: undefined, lateFee: undefined, repays: undefined, escrow: undefined })];
	await start(borrower);
	await host!.idle();
	expect(owed().map((r: any) => [plain(r).status, sub(r.cells.title), r.facts])).toEqual([
		["Overdue", "Payable · 48 days overdue · Maple Street mortgage", { scheduled: true }],
		["Overdue", "Payable · 18 days overdue · Maple Street mortgage", { scheduled: true }],
	]);
	expect(card(owed()[1].pane, "From World")).toBeUndefined();
	expect(owed()[1].cells.title.marks).toBeUndefined();
	expect(listOf(upcoming()!.rows[0].pane, "From World").map((i: any) => i.id)).toEqual(["term", "party-61", "subject"]);
	// A payment is suggested as ever, and never offered to split: World doesn't say what it repays.
	await payMortgage();
	expect(card(mortgagePayment().pane, "Settles").actions.map((a: any) => a.id)).toEqual(["settle-suggested", "settle-transaction"]);
	expect(card(mortgagePayment().pane, "Settles").children).toHaveLength(1);
	expect(mortgagePayment().facts.splittable).toBeUndefined();
	expect((await event(T, "settle-and-split", { rowId: mortgagePayment().id })).error).toBe("It can't be split by itself: it needs a loan's payment (World's schedule says which loan), its interest rate in World, and a financial account of kind Loan or Mortgage linked to that arrangement. Settle it, and add its postings in its drawer.");
	expect((await host!.preview(T, "settle-and-split", { rowId: mortgagePayment().id }, { instance: AGENT })).unavailable).toContain("It can't be split by itself");
	expect(withMoney((m) => m.store.all("settlement"))).toEqual([]);
});

test("Settle and split: a loan payment settles its obligation and divides into interest, principal and escrow, as one change that reverts", async () => {
	subjects = [...WORLD, ...MORTGAGE_THINGS];
	details = [mortgageDetail()];
	await start(borrower);
	await host!.idle();
	await payMortgage();
	const pay = mortgagePayment;
	const id = pay().id;
	// The drawer offers both, named: Settle it first, Settle and split beside it, the plain Settle an icon.
	const settles = () => card(pay().pane, "Settles");
	expect(settles().actions.map((a: any) => [a.id, a.label, a.primary, a.showLabel])).toEqual([
		["settle-suggested", "Settle it", true, true],
		["settle-and-split", "Settle and split", undefined, true],
		["settle-transaction", "Settle", undefined, undefined],
	]);
	// …and says what the split would book, in figures: a month of 6.25% on the $230,996.80 the loan account owes.
	expect(settles().children.map((n: any) => n.text)).toEqual([
		"Looks like it pays Cedar Home Servicing · Payment, Dec 2026 (Maple Street mortgage): $2,150.00 due Dec 1.",
		"Settle and split also divides it: interest $1,203.11 to Fees & interest: Maple Street mortgage interest (new), principal $496.89 to Maple Street mortgage, escrow $450.00 to Home: Rent or mortgage.",
	]);
	expect(pay().facts).toMatchObject({ suggested: true, splittable: true });
	// An agent's Settle and split says all of it before the person allows it, and changes nothing.
	expect((await host!.preview(T, "settle-and-split", { rowId: id }, { instance: AGENT })).summary).toEqual({
		verb: "Settle and split",
		icon: "split",
		tone: "change",
		item: "monetary obligation",
		subjects: [{ title: "Cedar Home Servicing · Payment, Dec 2026", context: [{ label: "Outstanding", text: "$2,150.00", icon: "banknote" }, { label: "Due", text: "Dec 1, 2026", icon: "calendar" }] }],
		changes: [
			{ field: "Settled with", kind: "add", to: "$2,150.00 of the Dec 1, 2026 payment from Everyday checking" },
			{ field: "Interest", kind: "add", to: "$1,203.11 to Fees & interest: Maple Street mortgage interest (new)" },
			{ field: "Principal", kind: "add", to: "$496.89 to Maple Street mortgage" },
			{ field: "Escrow", kind: "add", to: "$450.00 to Home: Rent or mortgage" },
		],
		scope: "Then nothing is outstanding: it is settled. The journal entry becomes a split you can edit. Its interest and escrow are attributed to 12 Maple Street · Maple Street mortgage.",
	});
	const state = () =>
		withMoney((m) => {
			const e = m.entry(Number(id))!;
			const label = (ledger: number) => m.accounts().find((a) => a.ledger === ledger)?.name ?? m.ledgerLabel(ledger);
			return { postings: e.postings.map((p) => [p.key, label(p.ledger), p.amount]), settled: m.settlementsOfEntry(e.id).map((x) => x.amount), loan: m.balance(m.accountNamed("Maple Street mortgage")!.id).balance, attributed: e.postings.filter((p) => m.isCategory(m.ledger(p.ledger))).map((p) => [p.key, m.portions(e.id, p.key).map((x) => [x.amount, x.subject, x.context, x.unclassified])]) };
		});
	const before = state();
	expect(before).toEqual({ postings: [[1, "Everyday checking", -215_000], [2, "Home: Rent or mortgage", 215_000]], settled: [], loan: -23_099_680, attributed: [[2, [[215_000, null, null, true]]]] });
	// The person presses it: one change with two records, the settlement and the postings.
	const done = await event(T, "settle-and-split", { rowId: id });
	expect(done.error).toBeUndefined();
	expect(done.toasts.map((t: any) => t.text)).toEqual(["Settled $2,150.00 of Cedar Home Servicing · Payment, Dec 2026 and split the payment"]);
	expect(done.records!.map((r) => [r.field, r.from, r.to])).toEqual([
		["Settles", "—", "Cedar Home Servicing · Payment, Dec 2026 $2,150.00"],
		["Postings", "Home: Rent or mortgage $2,150.00", "Fees & interest: Maple Street mortgage interest $1,203.11, Maple Street mortgage $496.89, Home: Rent or mortgage $450.00"],
	]);
	const after = state();
	expect(after).toEqual({
		// Balanced: the cash posting as it was, interest and escrow as expenses, principal a transfer that takes the loan down.
		postings: [[1, "Everyday checking", -215_000], [3, "Fees & interest: Maple Street mortgage interest", 120_311], [4, "Maple Street mortgage", 49_689], [2, "Home: Rent or mortgage", 45_000]],
		settled: [215_000],
		loan: -23_099_680 + 49_689,
		// Its expenses are for the house, under the mortgage.
		attributed: [[3, [[120_311, "62", "70", false]]], [2, [[45_000, "62", "70", false]]]],
	});
	expect(after.postings.reduce((t, p) => t + (p[2] as number), 0)).toBe(0);
	// The drawer shows an ordinary split the person can edit, and the settlement; nothing is left to suggest.
	expect(listOf(pay().pane, "Postings").map((i: any) => [i.title, i.subtitle, i.meta])).toEqual([
		["Fees & interest: Maple Street mortgage interest", "Interest · 12 Maple Street · Maple Street mortgage", "-$1,203.11"],
		["Financial account: Maple Street mortgage", "Principal", "-$496.89"],
		["Home: Rent or mortgage", "Escrow · 12 Maple Street · Maple Street mortgage", "-$450.00"],
	]);
	expect(listOf(pay().pane, "Postings")[0].actions.map((a: any) => a.id)).toEqual(["edit-split", "remove-split"]);
	expect(settles().actions.map((a: any) => a.id)).toEqual(["settle-transaction"]);
	expect(pay().facts.splittable).toBeUndefined();
	expect(owed().map((r: any) => text(r.cells.title))).toEqual(["Cedar Home Servicing · Payment, Nov 2026"]);
	// Its History line reverts as a whole, newest record first: the postings go back, then the settlement goes.
	expect(host!.revertible("settle-and-split")).toBe(true);
	const [settlesRecord, postingsRecord] = done.records!;
	const undoPostings = await host!.revert({ ...postingsRecord, name: "settle-and-split", revert: postingsRecord.revert });
	expect(undoPostings.error).toBeUndefined();
	expect(undoPostings.records!.map((r) => [r.field, r.from, r.to])).toEqual([["Postings", "Fees & interest: Maple Street mortgage interest $1,203.11, Maple Street mortgage $496.89, Home: Rent or mortgage $450.00", "Home: Rent or mortgage $2,150.00"]]);
	const undoSettles = await host!.revert({ ...settlesRecord, name: "settle-and-split", revert: settlesRecord.revert });
	expect(undoSettles.error).toBeUndefined();
	expect(state()).toEqual(before);
	// The interest ledger account it added stays, unused, for the next payment.
	expect(withMoney((m) => m.categoryNamed("Maple Street mortgage interest")?.parent)).toBe(withMoney((m) => m.categoryNamed("Fees & interest")!.id));
	expect(settles().actions.map((a: any) => a.id)).toEqual(["settle-suggested", "settle-and-split", "settle-transaction"]);
	// …and the revert reverts: the split and the settlement come back, attributed as they were.
	for (const r of [...undoSettles.records!, ...undoPostings.records!]) expect((await host!.revert({ ...r, name: "settle-and-split", revert: r.revert })).error).toBeUndefined();
	expect(state()).toEqual(after);
	// The person edits a posting after: the old record no longer says what is there, so it is refused, and nothing changes.
	await event(T, "edit-split", { rowId: id, item: "3" });
	await draft(T, "split-draft", "ledger", "Home: Utilities");
	expect((await event(T, "save-split-edit", { dialog: "split-edit" })).error).toBeUndefined();
	const edited = state();
	expect(edited.postings).not.toEqual(after.postings);
	expect((await host!.revert({ ...postingsRecord, name: "settle-and-split", revert: postingsRecord.revert })).error).toBe("Its postings or their attribution changed since: change them in its drawer.");
	expect(state()).toEqual(edited);
});

test("Settle and split follows every settlement rule: nothing to split without a loan account or a rate, a part payment splits what was paid", async () => {
	subjects = [...WORLD, ...MORTGAGE_THINGS];
	// No interest rate in World: the payment is suggested, and not offered to split.
	const noRate = mortgageDetail();
	details = [{ ...noRate, terms: noRate.terms.filter((t: any) => t.type !== "interest-rate") }];
	await start(borrower);
	await host!.idle();
	await payMortgage("-2100");
	const settles = () => card(mortgagePayment().pane, "Settles");
	expect(settles().actions.map((a: any) => a.id)).toEqual(["settle-suggested", "settle-transaction"]);
	// World gains the rate: the offer appears, for what was paid ($2,100.00 of $2,150.00).
	details = [mortgageDetail()];
	await host!.serviceChange("subjects", { ids: ["70"] });
	await host!.idle();
	expect(settles().actions.map((a: any) => a.id)).toEqual(["settle-suggested", "settle-and-split", "settle-transaction"]);
	expect(settles().children[1].text).toBe("Settle and split also divides it: interest $1,203.11 to Fees & interest: Maple Street mortgage interest (new), principal $446.89 to Maple Street mortgage, escrow $450.00 to Home: Rent or mortgage.");
	expect((await host!.preview(T, "settle-and-split", { rowId: mortgagePayment().id }, { instance: AGENT })).summary!.scope).toStartWith("$50.00 stays outstanding.");
	// The loan account is archived: nothing to transfer the principal to.
	const loan = withMoney((m) => String(m.accountNamed("Maple Street mortgage")!.id));
	await event(A, "archive", { rowId: loan });
	expect(settles().actions.map((a: any) => a.id)).toEqual(["settle-suggested", "settle-transaction"]);
	await host!.setView(A, PERSON, { filters: { state: ["archived"] } });
	await event(A, "unarchive", { rowId: loan });
	const done = await event(T, "settle-and-split", { rowId: mortgagePayment().id });
	expect(done.error).toBeUndefined();
	// What was paid is settled; the rest stays outstanding.
	expect(withMoney((m) => m.obligations().map((o) => [o.due, m.outstanding(o), m.status(o)]))).toEqual([
		["2026-11-01", 215_000, "overdue"],
		["2026-12-01", 5_000, "partly"],
	]);
	expect(withMoney((m) => m.entry(Number(mortgagePayment().id))!.postings.map((p) => p.amount))).toEqual([-210_000, 120_311, 44_689, 45_000]);
	// It settles something now: asking again is refused, and changes nothing.
	expect((await event(T, "settle-and-split", { rowId: mortgagePayment().id })).error).toBe("Nothing open looks like what it pays: choose the monetary obligation with Settle.");
});

const depositTerm = () => ({
	id: "110",
	type: "deposit",
	typeLabel: "Deposit",
	name: "Security deposit",
	notes: "",
	reads: "",
	timeline: [{ from: "", until: "", fields: { payer: inRole("2", "Tenant", ["20", "21"]), holder: inRole("1", "Landlord", ["1"]), amount: 400_000, currency: "USD", due: "2026-12-05", returnDays: 14 } }],
	flows: [
		{ date: "2026-12-05", from: inRole("2", "Tenant", ["20", "21"]), to: inRole("1", "Landlord", ["1"]), amount: 400_000, currency: "USD", name: "Security deposit" },
		{ date: "2027-02-14", from: inRole("1", "Landlord", ["1"]), to: inRole("2", "Tenant", ["20", "21"]), amount: 400_000, currency: "USD", name: "Security deposit returned" },
	],
});

test("a deposit's payment is an obligation once due and its return an expected flow, each read as a schedule's", async () => {
	subjects = [...WORLD, ...LEASE_THINGS];
	details = [{ ...leaseDetail(null), ends: "2027-01-31", terms: [depositTerm()] }];
	await start(books);
	await host!.idle();
	expect(owed().map(plain)).toEqual([{ title: "Jordan Lee · Security deposit", due: "Dec 5", amount: "$4,000.00", outstanding: "$4,000.00", status: "Overdue" }]);
	expect(sub(owed()[0].cells.title)).toBe("Receivable · 14 days overdue · Harbor View lease");
	expect(owed()[0].facts).toEqual({ scheduled: true });
	expect(upcoming()!.rows.map(plain)).toEqual([{ title: "Jordan Lee · Security deposit returned", due: "Feb 14, 2027", amount: "$4,000.00", outstanding: "$4,000.00", status: "Expected" }]);
	expect(sub(upcoming()!.rows[0].cells.title)).toBe("Payable · In 57 days · Harbor View lease");
	expect(listOf(upcoming()!.rows[0].pane, "From World").map((i: any) => [i.title, i.subtitle])).toEqual([
		["Security deposit · Harbor View lease", "Commitment schedule"],
		["Jordan Lee", "Receives"],
		["Priya Shah", "Receives"],
		["Harbor View flat", "Subject"],
	]);
	// World's own key for each: it asks the service by it.
	expect((await status(["world:110:2026-12-05", "world:110:2027-02-14"])).map((i) => [i.key, i.status.reason, i.amount, i.late])).toEqual([
		["world:110:2026-12-05", "Not paid yet", 400_000, null],
		["world:110:2027-02-14", "Expected, not due yet", 400_000, null],
	]);
	// Jordan pays it: suggested and settled like any payment.
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "counterparty", "Jordan Lee");
	await draft(T, "transaction-draft", "amount", "+4000");
	await draft(T, "transaction-draft", "date", "2026-12-05");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(card(row(T, "Jordan Lee").pane, "Settles").children[0].text).toBe("Looks like it pays Jordan Lee · Security deposit (Harbor View lease): $4,000.00 due Dec 5.");
	expect((await event(T, "settle-suggested", { rowId: row(T, "Jordan Lee").id })).error).toBeUndefined();
	expect(owed()).toEqual([]);
	// A World before 1.8 answers the deposit without flows: nothing comes of it.
	const { flows: _, ...old } = depositTerm();
	details = [{ ...leaseDetail(null), ends: "2027-01-31", terms: [old] }];
	await host!.serviceChange("subjects", { ids: ["50"] });
	await host!.idle();
	expect(upcoming()).toBeUndefined();
	expect(withMoney((m) => m.obligations().map((o) => o.reference))).toEqual(["Security deposit"]);
});

test("the sandbox: World's sample mortgage gets its loan account and payments, the latest left to settle and split, once", async () => {
	subjects = [...WORLD, ...MORTGAGE_THINGS];
	details = [mortgageDetail()];
	await start(undefined, { sandbox: true });
	await host!.idle();
	const loan = withMoney((m) => m.accountNamed("Maple Street mortgage")!);
	expect(loan).toMatchObject({ kind: "mortgage", arrangement: "70", arrangementName: "Maple Street mortgage" });
	// The books start 75 days back (Oct 5): November's payment is settled and split, December's waits for the person.
	const rows = () => rowsTitled(T, "Cedar Home Servicing");
	expect(rows().map((r: any) => [r.cells.date, text(r.cells.amount), sub(r.cells.counterparty)])).toEqual([
		["Dec 1", "-$2,150.00", "Home: Rent or mortgage"],
		["Nov 1", "-$2,150.00", "3 postings"],
	]);
	expect(card(rows()[0].pane, "Settles").actions.map((a: any) => a.id)).toEqual(["settle-suggested", "settle-and-split", "settle-transaction"]);
	expect(card(rows()[0].pane, "Settles").children[1].text).toStartWith("Settle and split also divides it: interest $1,333.58 to Fees & interest: Maple Street mortgage interest, principal $366.42 to Maple Street mortgage, escrow $450.00 to Home: Rent or mortgage.");
	expect(listOf(rows()[1].pane, "Postings").map((i: any) => [i.title, i.meta])).toEqual([
		["Fees & interest: Maple Street mortgage interest", "-$1,335.48"],
		["Financial account: Maple Street mortgage", "-$364.52"],
		["Home: Rent or mortgage", "-$450.00"],
	]);
	expect(owed().filter((r: any) => text(r.cells.title).startsWith("Cedar")).map((r: any) => [text(r.cells.title), sub(r.cells.title)])).toEqual([["Cedar Home Servicing · Payment, Dec 2026", "Late after Dec 21 · due Dec 1 · Payable · Paid automatically · Maple Street mortgage · Personal"]]);
	const count = () => withMoney((m) => [m.accounts().filter((a) => a.name.startsWith("Maple")).length, m.entries().filter((e) => e.counterparty === m.counterpartyNamed("Cedar Home Servicing")!.id).length]);
	expect(count()).toEqual([1, 2]);
	// World answers again, and Money starts again: nothing is made twice.
	await host!.serviceChange("subjects", { all: true });
	await host!.idle();
	await host!.close();
	host = fakeHost(moneyPlugin({ file, now: () => ++clock }), { sandbox: true, services: { subjects: world() } });
	await host.hello(CAPS);
	await host.open(T);
	await host.idle();
	expect(count()).toEqual([1, 2]);
});

test("the sandbox with a World that doesn't say what the mortgage's payment repays: Money's sample alone", async () => {
	subjects = [...WORLD, ...MORTGAGE_THINGS];
	details = [mortgageDetail({ repays: undefined, escrow: undefined, autopay: undefined, graceDays: undefined, lateFee: undefined })];
	await start(undefined, { sandbox: true });
	await host!.idle();
	expect(withMoney((m) => [m.accountNamed("Maple Street mortgage"), m.accounts().length])).toEqual([undefined, SAMPLE_ACCOUNTS.length]);
	expect(rowsTitled(T, "Cedar Home Servicing")).toEqual([]);
});

// ── The obligations service ──

const status = async (keys: string[]) => {
	const answer = await host!.call("obligations", "status", { keys }, WORLD_CALLER);
	if (!answer.ok) throw new Error(answer.error.code);
	return (answer.data as { items: any[] }).items;
};

test("obligations: an occurrence's status by its key, settled succeeded, void canceled, an expected flow open with its predicted amount, unknown keys left out", async () => {
	subjects = [...WORLD, ...LEASE_THINGS];
	details = [leaseDetail()];
	await start(books);
	await host!.idle();
	const [nov, dec] = withMoney((m) => m.obligations().map((o) => String(o.id)));
	const jan = withMoney((m) => String(m.upcoming()[0].id));
	expect(await status(["world:100:2026-12-01", "world:100:2027-01-01", "world:100:2026-10-01", "world:999:2027-01-01"])).toEqual([
		// `late` (1.1.0) is null: the schedule gives no days before a payment is late.
		{ key: "world:100:2026-12-01", status: { state: "open", reason: "Not paid yet" }, amount: 200_000, outstanding: 200_000, currency: "USD", decimals: 2, due: "2026-12-01", late: null, estimate: false, screen: "obligations", select: dec },
		{ key: "world:100:2027-01-01", status: { state: "open", reason: "Expected, not due yet" }, amount: 200_000, outstanding: 200_000, currency: "USD", decimals: 2, due: "2027-01-01", late: null, estimate: false, screen: "obligations", select: jan },
	]);
	await settle();
	host!.serviceNotifies.length = 0;
	// Part of December's rent is paid: still open, with what's outstanding; the signal names its key.
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "counterparty", "Jordan Lee");
	await draft(T, "transaction-draft", "amount", "+500");
	await draft(T, "transaction-draft", "date", "2026-12-02");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	await event(O, "settle-obligation", { rowId: dec });
	await draft(O, "settle-obligation-draft", "posting", dialogFormOf(O).fields.find((f: any) => f.id === "posting").options.find((o: any) => o.label.includes("$500.00")).value);
	expect((await event(O, "save-settle-obligation", { dialog: "settle-obligation" })).error).toBeUndefined();
	await settle();
	expect(host!.serviceNotifies.filter((n) => n.service === "obligations")).toEqual([{ service: "obligations", ids: ["world:100:2026-12-01"] }]);
	expect((await status(["world:100:2026-12-01"]))[0]).toMatchObject({ status: { state: "open", reason: "$500.00 paid, $1,500.00 outstanding" }, outstanding: 150_000 });
	// The rest is paid on Dec 5: succeeded since then.
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "counterparty", "Priya Shah");
	await draft(T, "transaction-draft", "amount", "+1500");
	await draft(T, "transaction-draft", "date", "2026-12-05");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	await event(O, "settle-obligation", { rowId: dec });
	const postings = dialogFormOf(O).fields.find((f: any) => f.id === "posting").options;
	await draft(O, "settle-obligation-draft", "posting", postings.find((o: any) => o.label.includes("$1,500.00")).value);
	expect((await event(O, "save-settle-obligation", { dialog: "settle-obligation" })).error).toBeUndefined();
	await settle();
	expect((await status(["world:100:2026-12-01"]))[0]).toMatchObject({ status: { state: "succeeded", reason: "Paid on Dec 5, 2026", since: "2026-12-05" }, outstanding: 0, settledOn: "2026-12-05" });
	expect(host!.serviceNotifies.at(-1)).toEqual({ service: "obligations", ids: ["world:100:2026-12-01"] });
	// November's is voided: canceled.
	await event(O, "void", { rowId: nov });
	await settle();
	expect((await status(["world:100:2026-11-01"]))[0]).toMatchObject({ status: { state: "canceled", reason: "Voided in Money" }, outstanding: 0 });
	expect(host!.serviceNotifies.at(-1)).toEqual({ service: "obligations", ids: ["world:100:2026-11-01"] });
	// World stops scheduling the rent: the expected flows still to come are canceled.
	details = [leaseDetail(null)];
	await host!.serviceChange("subjects", { ids: ["50"] });
	await host!.idle();
	await settle();
	expect((await status(["world:100:2027-01-01"]))[0].status).toEqual({ state: "canceled", reason: "No longer scheduled" });
	expect(host!.serviceNotifies.at(-1)).toEqual({ service: "obligations", ids: ["world:100:2027-01-01", "world:100:2027-02-01", "world:100:2027-03-01"] });
	for (const bad of [{}, { keys: [] }, { keys: [1] }, { keys: Array.from({ length: 201 }, (_, i) => `k${i}`) }, null])
		expect(await host!.call("obligations", "status", bad, WORLD_CALLER)).toMatchObject({ ok: false, error: { code: "invalid" } });
	expect(await host!.forget("obligations", WORLD_CALLER.caller)).toMatchObject({ ok: true });
});

// ── The accounts service ──

const linkedTo = async (arrangements: string[]) => {
	const answer = await host!.call("accounts", "linked", { arrangements }, WORLD_CALLER);
	if (!answer.ok) throw new Error(answer.error.code);
	return (answer.data as { items: any[] }).items;
};

test("accounts: each arrangement's linked financial accounts with their balances; linking, a new entry and unlinking signal the arrangement", async () => {
	await start((m) => {
		books(m);
		const card = m.accountNamed("Visa card")!;
		m.changeAccount(card.id, { arrangement: "3", arrangementName: "Car lease" });
	});
	const [checking, visa] = withMoney((m) => [m.accountNamed("Everyday checking")!.id, m.accountNamed("Visa card")!.id]);
	// The card owes: below zero, as Money shows it; nothing on it is cleared but the opening.
	expect(await linkedTo(["3", "99", "3"])).toEqual([
		{ arrangement: "3", accounts: [{ id: visa, name: "Visa card", kind: "credit", type: "liability", chart: "Personal", currency: "USD", decimals: 2, balance: -24_520, cleared: -20_000, opened: "2026-11-01", archived: false, screen: "accounts", select: String(visa) }] },
		{ arrangement: "99", accounts: [] },
	]);
	await settle();
	host!.serviceNotifies.length = 0;
	// Linking the checking account too: the arrangement's answer changed.
	await event(A, "field", { form: "account", field: "arrangement", value: "Car lease", rowId: String(checking) });
	await settle();
	expect(host!.serviceNotifies.filter((n) => n.service === "accounts")).toEqual([{ service: "accounts", ids: ["3"] }]);
	expect((await linkedTo(["3"]))[0].accounts.map((a: any) => [a.name, a.balance])).toEqual([
		["Everyday checking", 398_701],
		["Visa card", -24_520],
	]);
	// A new journal entry on a linked account changes its balance: signalled.
	host!.serviceNotifies.length = 0;
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "account", String(checking));
	await draft(T, "transaction-draft", "counterparty", "Greenleaf Market");
	await draft(T, "transaction-draft", "amount", "-20");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	await settle();
	expect(host!.serviceNotifies.filter((n) => n.service === "accounts")).toEqual([{ service: "accounts", ids: ["3"] }]);
	expect((await linkedTo(["3"]))[0].accounts[0].balance).toBe(396_701);
	// Unlinking both: the arrangement answers no accounts, and was signalled.
	host!.serviceNotifies.length = 0;
	await event(A, "field", { form: "account", field: "arrangement", value: "", rowId: String(checking) });
	await event(A, "field", { form: "account", field: "arrangement", value: "", rowId: String(visa) });
	await settle();
	expect(host!.serviceNotifies.filter((n) => n.service === "accounts").flatMap((n) => n.ids)).toContain("3");
	expect(await linkedTo(["3"])).toEqual([{ arrangement: "3", accounts: [] }]);
	for (const bad of [{}, { arrangements: [] }, { arrangements: [3] }, { arrangements: Array.from({ length: 101 }, (_, i) => `${i}`) }, null])
		expect(await host!.call("accounts", "linked", bad, WORLD_CALLER)).toMatchObject({ ok: false, error: { code: "invalid" } });
	expect(await host!.forget("accounts", WORLD_CALLER.caller)).toMatchObject({ ok: true });
});

// ── Sandbox, hosts and the map ──

test("a sandboxed profile starts with the fictional sample once; receipts only say what they'd open", async () => {
	// The sample is in US dollars, whatever the person's currency.
	await start(undefined, { sandbox: true, preferences: { region: "DE", currency: "EUR" } });
	expect(withMoney((m) => m.charts().map((c) => c.currency))).toEqual(["USD", "USD"]);
	expect(table(A).rows).toHaveLength(SAMPLE_ACCOUNTS.filter((a) => !a.archived).length);
	expect(table(C).rows).toHaveLength(SAMPLE_COUNTERPARTIES.length);
	expect(table(T).rows).toHaveLength(SAMPLE_TRANSACTIONS.length + SAMPLE_TRANSFERS.length);
	expect(chartTitles()).toEqual(["Personal", "Northwind Studio Ltd"]);
	expect(table(O).rows.map((r: any) => text(r.cells.status))).toEqual(["Overdue", "Partly settled"]);
	const garage = row(T, "Northside Garage");
	const receipts = card(garage.pane, "Documents").children[0].items;
	expect(receipts[0]).toMatchObject({ title: SAMPLE_RECEIPTS[0].title, subtitle: `Money data/Sample receipts/${SAMPLE_RECEIPTS[0].file}` });
	await event(T, "open-document", { rowId: garage.id, item: receipts[0].id });
	expect(opened).toEqual([]);
	expect(host!.messages.some((x: any) => x.type === "toast" && x.text.startsWith("Sandbox: Money would open"))).toBe(true);
	await host!.close();
	host = fakeHost(moneyPlugin({ file, now: () => ++clock }), { sandbox: true });
	await host.hello(CAPS);
	await host.open(T);
	expect(table(T).rows).toHaveLength(SAMPLE_TRANSACTIONS.length + SAMPLE_TRANSFERS.length);
});

test("hosts without history or list links get drawers without them", async () => {
	await start(books, { caps: CAPS.filter((c) => c !== "ui.history" && c !== "ui.list-open") });
	expect(card(table().rows[0].pane, "History")).toBeUndefined();
	expect(card(row(A, "Everyday checking").pane, "Journal entries").children[0].open).toBeUndefined();
});

test("the map: openers are view, Saves write, deletes are destructive, documents open outside", () => {
	const actions = ui.declarations.actions as Record<string, { effect: string; agent?: boolean }>;
	for (const [id, a] of Object.entries(actions)) {
		if (id.startsWith("save-") || id.startsWith("move-") || ["clear", "unclear", "archive", "unarchive", "void", "unvoid", "settle-suggested", "settle-and-split"].includes(id)) expect([id, a.effect]).toEqual([id, "write"]);
		// Removing a portion merges it into another: nothing is lost.
		else if (id === "remove-portion") expect(a.effect).toBe("write");
		// It opens the dialog that asks where its postings go.
		else if (id === "delete-used-ledger") expect(a.effect).toBe("view");
		else if (id.startsWith("delete-") || id.startsWith("remove-") || id === "confirm-delete-ledger") expect([id, a.effect]).toEqual([id, "destructive"]);
		else if (id === "open-document" || id === "reveal-document") expect(a.effect).toBe("external");
		else expect([id, a.effect]).toEqual([id, "view"]);
	}
	for (const id of ["open-transaction", "open-obligation"]) expect(actions[id].agent).toBe(false);
	const forms = ui.declarations.forms as Record<string, { effect: string }>;
	for (const id of ["transaction", "transfer", "account", "counterparty", "obligation"]) expect(forms[id].effect).toBe("write");
	for (const id of Object.keys(forms).filter((f) => f.endsWith("-draft") || f === "ledger-move")) expect(forms[id].effect).toBe("view");
});

test("the vocabularies name accounts, charts, categories (with their groups), split targets, World's subjects and currencies", async () => {
	await start(company);
	const v = host!.vocabularies as Record<string, { id: string; label: string }[]>;
	expect(v.accounts.map((e) => e.label)).toEqual(["Everyday checking", "Visa card", "Studio current account"]);
	expect(v.charts.map((e) => e.label)).toEqual(["Personal", "Northwind Studio Ltd"]);
	expect(v.categories.map((e) => e.label)).toContain("Food: Groceries · Personal");
	expect(v.categories.map((e) => e.label)).toContain("Sales · Northwind Studio Ltd");
	expect(v["category-groups"].map((e) => e.label)).not.toContain("Food: Groceries · Personal");
	expect(v["split-targets"].map((e) => e.label)).toContain("Financial account: Visa card");
	expect(v.booked.map((e) => e.label)).toContain("Between charts · Personal");
	expect(v["counterparty-names"]).toContainEqual({ id: "Greenleaf Market", label: "Greenleaf Market" });
	expect(v["world-things"].map((e) => e.label)).toEqual(expect.arrayContaining(["Me", "Honda Civic"]));
	expect(v["world-contexts"].map((e) => e.label)).toEqual(expect.arrayContaining(["Car lease", "Summer trip"]));
	expect(v["world-arrangements"].map((e) => e.label)).toEqual(["Car lease"]);
	expect(v.currencies).toContainEqual({ id: "USD", label: "USD · US Dollar" });
});
