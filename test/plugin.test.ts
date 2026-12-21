// Money's screens on the SDK's fake host: every render is checked against the declaration (the map
// agents read), and every change goes through the events the person's screen or an agent sends.
// World is a fake `subjects` service (API 1.6); its things, arrangements and events are fictional.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PERSON, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost, type FakeService } from "@toolbelt/sdk/testing";
import { ACCOUNTS, COUNTERPARTIES, OBLIGATIONS, SETTINGS, surface, TRANSACTIONS, ui } from "../src/declared";
import { Money } from "../src/model";
import { moneyPlugin } from "../src/plugin";
import { SAMPLE_ACCOUNTS, SAMPLE_COUNTERPARTIES, SAMPLE_RECEIPTS, SAMPLE_TRANSACTIONS, SAMPLE_TRANSFERS } from "../src/sample";
import { Store } from "../src/store";

const CAPS = ["ui.core", "agent.declared-map", "ui.rich-fields", "ui.row-pane", "ui.action-key", "agent.lists", "event.unchanged", "ui.history", "ui.history-created", "navigate", "ui.list-open", "agent.required-fields", "services", "services.changes"];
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
afterEach(() => {
	// Every screen rendered in a test matched the declaration, and every message passed the host's checks.
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	host?.close();
	host = undefined;
	rmSync(dir, { recursive: true, force: true });
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

/** Opens the database the plugin uses, runs `fn` on it and closes it again. */
function withMoney<R>(fn: (m: Money) => R): R {
	const m = new Money(new Store(file), () => clock, () => dir, () => "en-US");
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

/** The books, and a company's chart with its own account. */
function company(m: Money) {
	books(m);
	const studio = m.addChart({ name: "Northwind Studio Ltd", entityName: "Northwind Studio Ltd" });
	m.addAccount({ name: "Studio current account", chart: studio.id, opening: 1_000_000, opened: "2026-11-01" });
	m.addCounterparty({ name: "Bluefin Design Co", ledger: m.categoryNamed("Sales", studio.id)!.id });
}

async function start(seed: (m: Money) => void = () => {}, options: { sandbox?: boolean; caps?: string[]; world?: boolean; api?: string } = {}) {
	withMoney(seed);
	host = fakeHost(moneyPlugin({ file, now: () => ++clock, open: (path, reveal) => void opened.push([path, reveal]), locale: () => "en-US" }), { sandbox: options.sandbox, services: options.world === false ? {} : { subjects: world(options.api) } });
	await host.hello(options.caps ?? CAPS);
	for (const s of [T, A, C, O, S]) await host.open(s);
	await host.idle();
	return host;
}

const walk = (n: any): any[] => (n ? [n, ...(n.children ?? []).flatMap(walk)] : []);
const tree = (s: string = T, instance: string = PERSON): any =>
	(host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === s && m.instance === instance).at(-1) as any)?.tree;
/** A page's table, by its id (each screen's first by default). */
const table = (s: string = T, id?: string) => walk(tree(s)).find((n) => n.type === "table" && (id === undefined || n.id === id));
const titleKey = (s: string) => (s === T ? "counterparty" : s === O ? "title" : "name");
const text = (cell: any) => (cell && typeof cell === "object" ? cell.text : cell);
/** A row's cells as their texts. */
const plain = (r: any) => Object.fromEntries(Object.entries(r.cells).map(([k, v]) => [k, text(v)]));
const titles = (s: string = T, id?: string) => table(s, id).rows.map((r: any) => text(r.cells[titleKey(s)]));
const rowsTitled = (s: string, title: string, id?: string) => table(s, id).rows.filter((r: any) => text(r.cells[titleKey(s)]) === title);
const row = (s: string, title: string, id?: string) => rowsTitled(s, title, id)[0];
const event = (s: string, name: string, payload?: unknown) => host!.event(s, name, payload);
const agentEvent = (s: string, name: string, payload?: unknown) => host!.event(s, name, payload, { instance: AGENT, origin: "agent", agent: "Claude Code" });
const card = (pane: any[], title: string): any => pane.find((n) => n.type === "card" && n.title === title);
const fields = (form: any) => Object.fromEntries(form.fields.map((f: any) => [f.id, f.value]));
const dialogForm = () => tree().dialog.children.find((n: any) => n.type === "form");
const dialogFormOf = (s: string) => tree(s).dialog.children.find((n: any) => n.type === "form");
const draft = (s: string, form: string, field: string, value: unknown) => event(s, "field", { form, field, value });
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
	expect(tree(T).children[0]).toEqual({ type: "text", text: "Add a financial account on Financial accounts first: every journal entry is on one.", tone: "muted" });
	expect(tree(T).summary).toBe("0 journal entries · In $0.00 · Out $0.00");
	expect(table(A).rows).toEqual([]);
	expect(titles(S, "charts")).toEqual(["Personal"]);
	expect(titles(S, "ledgers").slice(0, 5)).toEqual(["Uncategorized income", "Salary", "Interest", "Gifts received", "Other income"]);
	expect(tree(S).summary).toBe("USD · 1 chart of accounts · 29 ledger accounts");
});

test("transactions list newest first, grouped by month, with signed amounts and their drawer", async () => {
	await start(books);
	expect(titles()).toEqual(["Greenleaf Market", "Greenleaf Market", "Acme Robotics Ltd"]);
	const [milk, cardRow, pay] = table().rows;
	expect(milk.group).toEqual([{ id: "2026-12", label: "December 2026", icon: "calendar" }]);
	expect(pay.group[0].label).toBe("November 2026");
	expect(milk.cells).toMatchObject({ category: "Food: Groceries", account: "Everyday checking", date: "Dec 10, 2026", amount: { text: "−$12.99" } });
	expect(pay.cells.amount).toEqual({ text: "+$3,000.00", tone: "success" });
	expect(pay.cells.counterparty.marks).toEqual([{ icon: "circle-check", tooltip: "Cleared" }]);
	expect(cardRow.actions).toEqual(["clear", "delete-transaction"]);
	expect(pay.actions).toEqual(["unclear", "delete-transaction"]);
	const form = milk.pane.find((n: any) => n.type === "form");
	expect(fields(form)).toMatchObject({ counterparty: "Greenleaf Market", amount: "-12.99", date: "2026-12-10", category: ids().groceries, account: ids().checking, subject: "", context: "", classified: false, cleared: false, notes: "Milk and bread" });
	expect(card(milk.pane, "Postings").actions.map((a: any) => a.id)).toEqual(["add-split", "split-attribution"]);
	// One category with one portion: its attribution is in the form, not a card.
	expect(card(milk.pane, "Attribution")).toBeUndefined();
	expect(card(milk.pane, "Documents").actions.map((a: any) => a.id)).toEqual(["add-receipt"]);
	expect(card(milk.pane, "History").children[0]).toMatchObject({ type: "history", row: milk.id });
	expect(tree().summary).toBe("3 journal entries · In $3,000.00 · Out −$58.19");
});

test("filtered to one account, each transaction shows the balance after it, and the summary its balances", async () => {
	await start(books);
	const { checking, card: visa } = ids();
	await host!.setView(T, PERSON, { filters: { account: [checking] } });
	expect(table().columns.map((c: any) => c.key)).toContain("balance");
	expect(table().rows.map((r: any) => r.cells.balance)).toEqual(["$3,987.01", "$4,000.00"]);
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
	expect(table().rows.map((r: any) => r.cells.amount.text)).toEqual(["−$12.99"]);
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
	expect(fields(dialogForm())).toMatchObject({ account: ids().checking, date: "2026-12-19", amount: "" });
	await draft(T, "transaction-draft", "counterparty", "Quill & Ink Café");
	await draft(T, "transaction-draft", "amount", "6.50");
	await draft(T, "transaction-draft", "category", "Food: Eating out");
	const result = await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(result.error).toBeUndefined();
	const cafe = row(T, "Quill & Ink Café");
	expect(cafe.cells).toMatchObject({ amount: { text: "−$6.50" }, category: "Food: Eating out", date: "Dec 19, 2026" });
	expect(result.records).toEqual([{ row: cafe.id, kind: "add" }]);
	expect(result.navigations).toEqual([{ screen: TRANSACTIONS, select: cafe.id }]);
	expect(titles(C)).toContain("Quill & Ink Café");
	expect(tree().dialog).toBeUndefined();
});

test("New transaction: a counterparty fills its category; an income category makes an unsigned amount money in; no category is uncategorized", async () => {
	await start(books);
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "counterparty", "Acme Robotics Ltd");
	expect(fields(dialogForm()).category).toBe(ids().salary);
	await draft(T, "transaction-draft", "amount", "3,000");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(table().rows[0].cells.amount.text).toBe("+$3,000.00");
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "amount", "+2.50");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(table().rows[0].cells).toMatchObject({ counterparty: { text: "No counterparty" }, amount: { text: "+$2.50" }, category: { text: "No ledger account" } });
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
	await draft(T, "transaction-draft", "amount", "12.3.4");
	expect((await event(T, "save-transaction", { dialog: "transaction-new" })).error).toContain("must be a number");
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
	expect(fields(dialogForm()).amount).toBe("1");
	expect(table().rows).toHaveLength(4);
});

test("the drawer saves each field as it changes: counterparty by name, amount with its sign, category, account, attribution", async () => {
	await start(books);
	const id = table().rows[0].id;
	const set = (field: string, value: unknown) => event(T, "field", { form: "transaction", field, value, rowId: id });
	expect((await set("amount", "15")).error).toBeUndefined();
	expect(table().rows[0].cells.amount.text).toBe("−$15.00");
	expect(await set("amount", "-15.00")).toMatchObject({ unchanged: true });
	await set("counterparty", "Corner Shop");
	expect(table().rows[0].cells.counterparty.text).toBe("Corner Shop");
	await set("category", "");
	expect(table().rows[0].cells.category).toEqual({ text: "No ledger account", tone: "muted" });
	// An uncategorized one takes the new counterparty's default.
	await set("counterparty", "Greenleaf Market");
	expect(table().rows[0].cells.category).toBe("Food: Groceries");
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
	expect(r().cells).toMatchObject({ category: { text: "2 postings" }, amount: { text: "−$16.99" } });
	expect(r().facts).toMatchObject({ split: true });
	const splits = () => card(r().pane, "Postings").children[0].items;
	expect(splits().map((i: any) => [i.title, i.meta])).toEqual([
		["Food: Groceries", "−$12.99"],
		["Shopping", "−$4.00"],
	]);
	// With splits, the drawer has no Category or attribution fields: each split has its own.
	expect(r().pane[0].fields.map((f: any) => f.id)).toEqual(["counterparty", "amount", "date", "account", "cleared", "notes"]);
	await event(T, "edit-split", { rowId: id, item: splits()[1].id });
	// Amounts read as the account sees them.
	expect(fields(dialogForm())).toMatchObject({ amount: "-4.00", memo: "A lamp" });
	await draft(T, "split-draft", "amount", "6");
	await draft(T, "split-draft", "context", "Summer trip");
	await event(T, "save-split-edit", { dialog: "split-edit" });
	expect(r().cells.amount.text).toBe("−$18.99");
	expect(card(r().pane, "Attribution").children[0].items.map((i: any) => [i.title, i.meta])).toEqual([
		["Unclassified", "−$12.99"],
		["Summer trip", "−$6.00"],
	]);
	// A transfer to another account in the same chart is a split too.
	await event(T, "add-split", { rowId: id });
	await draft(T, "split-draft", "ledger", "Financial account: Visa card");
	await draft(T, "split-draft", "amount", "1");
	await event(T, "save-split", { dialog: "split-new" });
	expect(splits().map((i: any) => i.title)).toContain("Financial account: Visa card");
	expect(await event(T, "remove-split", { rowId: id, item: splits()[2].id })).toMatchObject({ records: [{ row: id, field: "Posting" }] });
	await event(T, "remove-split", { rowId: id, item: splits()[1].id });
	expect(r().cells).toMatchObject({ category: "Food: Groceries", amount: { text: "−$12.99" } });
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
	expect(out.cells).toMatchObject({ amount: { text: "−$200.00" }, category: { text: "Transfer", tone: "muted" } });
	expect(out.facts).toMatchObject({ transfer: true });
	expect(out.pane[0].id).toBe("transfer");
	expect(fields(out.pane[0])).toEqual({ from: checking, to: visa, amount: "200.00", date: "2026-12-19", cleared: false, notes: "" });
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
	expect(plain(inv())).toMatchObject({ direction: "Receivable", due: "Dec 24, 2026", outstanding: "$4,500.00", status: "Open" });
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
	expect(plain(bill())).toMatchObject({ direction: "Payable", status: "Overdue" });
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

// ── Accounts ──

test("accounts group by chart with their balances and each chart's total; New account adds one with its opening entry", async () => {
	await start(company);
	expect(titles(A)).toEqual(["Everyday checking", "Visa card", "Studio current account"]);
	expect(table(A).rows.map((r: any) => r.group[0].label)).toEqual(["Personal", "Personal", "Northwind Studio Ltd"]);
	expect(plain(row(A, "Everyday checking"))).toMatchObject({ kind: "Checking", balance: "$3,987.01", cleared: "$4,000.00" });
	expect(tree(A).summary).toBe("3 financial accounts · Personal $3,741.81 · Northwind Studio Ltd $10,000.00");
	await event(A, "new-account", {});
	await draft(A, "account-draft", "name", "Rainy-day savings");
	await draft(A, "account-draft", "kind", "savings");
	await draft(A, "account-draft", "opening", "500");
	const made = await event(A, "save-account", { dialog: "account-new" });
	expect(made.error).toBeUndefined();
	expect(plain(row(A, "Rainy-day savings"))).toMatchObject({ kind: "Savings", balance: "$500.00" });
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

test("Archive keeps an account out of the way; it reverts; New transaction refuses it", async () => {
	await start(books);
	const visa = row(A, "Visa card");
	const result = await event(A, "archive", { rowId: visa.id });
	expect(result.records).toEqual([{ row: visa.id, field: "Archived", from: "No", to: "Yes", revert: { archived: false } }]);
	expect(titles(A)).toEqual(["Everyday checking"]);
	await host!.setView(A, PERSON, { filters: { archived: ["yes"] } });
	expect(titles(A)).toEqual(["Visa card"]);
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "account", visa.id);
	await draft(T, "transaction-draft", "amount", "5");
	expect((await event(T, "save-transaction", { dialog: "transaction-new" })).error).toContain("archived");
	await event(T, "dialog-close", {});
	expect((await host!.revert({ row: visa.id, name: "archive", revert: { archived: false } })).error).toBeUndefined();
	await host!.setView(A, PERSON, { filters: { archived: [] } });
	expect(titles(A)).toEqual(["Everyday checking", "Visa card"]);
});

// ── Counterparties ──

test("counterparties list with their default category and use; New, the drawer and Delete", async () => {
	await start(books);
	expect(titles(C)).toEqual(["Acme Robotics Ltd", "Greenleaf Market"]);
	expect(plain(row(C, "Greenleaf Market"))).toMatchObject({ ledger: "Food: Groceries", count: 2, last: "Dec 10, 2026" });
	await event(C, "new-counterparty", {});
	await draft(C, "counterparty-draft", "name", "Brightwater Utilities");
	await draft(C, "counterparty-draft", "ledger", "Home: Utilities");
	await draft(C, "counterparty-draft", "subject", "Northwind Studio");
	expect((await event(C, "save-counterparty", { dialog: "counterparty-new" })).error).toBeUndefined();
	const b = row(C, "Brightwater Utilities");
	expect(plain(b)).toMatchObject({ ledger: "Home: Utilities", subject: "Northwind Studio" });
	await event(C, "field", { form: "counterparty", field: "name", value: "Brightwater Energy", rowId: b.id });
	expect(titles(C)).toContain("Brightwater Energy");
	// Deleting one used by transactions leaves them without a counterparty.
	const grocer = row(C, "Greenleaf Market");
	const gone = await event(C, "delete-counterparty", { rowId: grocer.id });
	expect(gone.records[0]).toEqual({ row: grocer.id, kind: "remove" });
	expect(titles(T)).toEqual(["No counterparty", "No counterparty", "Acme Robotics Ltd"]);
});

// ── Settings ──

test("Settings: the currency form changes the currency, and refuses one that would change kept amounts", async () => {
	await start();
	expect((await event(S, "field", { form: "currency", field: "currency", value: "EUR" })).toasts[0].text).toBe("Amounts are in Euro (EUR) now");
	await host!.close();
	withMoney(books);
	host = fakeHost(moneyPlugin({ file, now: () => ++clock, locale: () => "en-US" }), { services: { subjects: world() } });
	await host.hello(CAPS);
	await host.open(S);
	expect((await event(S, "field", { form: "currency", field: "currency", value: "JPY" })).error).toContain("decimals");
	expect(await event(S, "field", { form: "currency", field: "currency", value: "GBP" })).not.toHaveProperty("error");
});

test("changing the currency writes every amount and date on every screen its way, and typed amounts are read its way", async () => {
	await start(books);
	const milk = () => row(T, "Greenleaf Market");
	expect(plain(milk())).toMatchObject({ amount: "−$12.99", date: "Dec 10, 2026" });
	await event(S, "field", { form: "currency", field: "currency", value: "EUR" });
	await host!.idle();
	// Every screen draws again in de-DE's format: amounts, the month groups, dates, drawers and summaries.
	expect(plain(milk())).toMatchObject({ amount: "−12,99\u00a0€", date: "10 Dec 2026" });
	expect(milk().group[0].label).toBe("December 2026");
	expect(fields(milk().pane.find((n: any) => n.type === "form")).amount).toBe("-12,99");
	expect(plain(row(A, "Everyday checking"))).toMatchObject({ balance: "3.987,01\u00a0€" });
	expect(tree(A).summary).toBe("2 financial accounts · Personal 3.741,81\u00a0€");
	expect(walk(tree(S)).find((n) => n.type === "form").fields[0].description).toBe("Euro: 2 decimals, written −1.234,56\u00a0€. Once amounts are kept, only a currency with as many decimals can take its place.");
	// Typed amounts are read with "," as the decimal mark and "." grouping.
	const id = milk().id;
	await event(T, "field", { form: "transaction", field: "amount", value: "1.234,5", rowId: id });
	expect(plain(row(T, "Greenleaf Market")).amount).toBe("−1.234,50\u00a0€");
	await event(T, "field", { form: "transaction", field: "amount", value: "1,5", rowId: id });
	expect(withMoney((m) => m.entry(Number(id))!.postings[0].amount)).toBe(-150);
	expect((await event(T, "field", { form: "transaction", field: "amount", value: "1,234.56", rowId: id })).error).toContain('written as EUR amounts are ("1.234,56")');
	// HUF (hu-HU): spaces group, "," is the decimal mark, dates read year first.
	await event(S, "field", { form: "currency", field: "currency", value: "HUF" });
	await host!.idle();
	expect(plain(row(T, "Acme Robotics Ltd"))).toMatchObject({ amount: "+3000,00\u00a0Ft", date: "2026 Nov 25" });
	expect(row(T, "Acme Robotics Ltd").group[0].label).toBe("2026 November");
	await event(T, "new-transaction", {});
	expect(dialogForm().fields.find((f: any) => f.id === "amount").placeholder).toBe("45,20 (HUF)");
	await draft(T, "transaction-draft", "amount", "12 500");
	await draft(T, "transaction-draft", "counterparty", "Corner Shop");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(plain(row(T, "Corner Shop")).amount).toBe("−12\u00a0500,00\u00a0Ft");
	// And back: USD as it was.
	await event(S, "field", { form: "currency", field: "currency", value: "USD" });
	await host!.idle();
	expect(plain(row(T, "Corner Shop"))).toMatchObject({ amount: "−$12,500.00", date: "Dec 19, 2026" });
});

test("Settings: charts of accounts, with New (a business's categories), Edit, Move and Delete", async () => {
	await start(books);
	await event(S, "new-chart", {});
	expect(tree(S).dialog.id).toBe("chart");
	await draft(S, "chart-draft", "entity", "Northwind Studio");
	expect(fields(dialogFormOf(S))).toMatchObject({ entity: "5", name: "Northwind Studio", entityName: "Northwind Studio" });
	expect((await event(S, "save-chart", { dialog: "chart" })).error).toBeUndefined();
	expect(titles(S, "charts")).toEqual(["Personal", "Northwind Studio"]);
	expect(text(row(S, "Northwind Studio", "charts").cells.entity)).toBe("Northwind Studio");
	expect(table(S, "ledgers").rows.some((r: any) => text(r.cells.name) === "Salaries" && r.group[0].label === "Northwind Studio · Expenses")).toBe(true);
	const studio = row(S, "Northwind Studio", "charts");
	await event(S, "move-chart-up", { rowId: studio.id });
	expect(titles(S, "charts")).toEqual(["Northwind Studio", "Personal"]);
	await event(S, "edit-chart", { rowId: studio.id });
	await draft(S, "chart-draft", "name", "Northwind Studio Ltd");
	expect((await event(S, "save-chart", { dialog: "chart" })).records).toEqual([{ row: studio.id, field: "Name", from: "Northwind Studio", to: "Northwind Studio Ltd" }]);
	// Another chart for the same reporting entity is refused.
	await event(S, "new-chart", {});
	await draft(S, "chart-draft", "entity", "Northwind Studio");
	await draft(S, "chart-draft", "name", "Studio again");
	expect((await event(S, "save-chart", { dialog: "chart" })).error).toBeDefined();
	await event(S, "dialog-close", {});
	expect((await event(S, "delete-chart", { rowId: studio.id })).error).toBeUndefined();
	expect(titles(S, "charts")).toEqual(["Personal"]);
	expect(row(S, "Personal", "charts").actions).toEqual(["edit-chart"]);
});

test("Settings: categories, grouped by chart and type, with New, Edit, Move and Delete (moving what used it)", async () => {
	await start(books);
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
	await event(S, "edit-ledger", { rowId: pets.id });
	await draft(S, "ledger-draft", "parent", "Home");
	await event(S, "save-ledger", { dialog: "ledger" });
	expect(row(S, "Pets", "ledgers").cells.group).toBe("Home");
	expect((await event(S, "delete-ledger", { rowId: pets.id })).error).toBeUndefined();
	// A used one moves its postings to another category first.
	const groceries = row(S, "Groceries", "ledgers");
	expect(groceries.actions).toContain("delete-used-ledger");
	await event(S, "delete-used-ledger", { rowId: groceries.id });
	await draft(S, "ledger-move", "to", "Shopping");
	expect((await event(S, "confirm-delete-ledger", { dialog: "ledger-delete" })).error).toBeUndefined();
	expect(table(T).rows.filter((r: any) => r.cells.category === "Shopping")).toHaveLength(2);
	// System and account ledger accounts are only renamed.
	const uncategorized = row(S, "Uncategorized expenses", "ledgers");
	expect(uncategorized.actions).toEqual(["edit-ledger"]);
	await event(S, "edit-ledger", { rowId: row(S, "Visa card", "ledgers").id });
	expect(dialogFormOf(S).fields.map((f: any) => f.id)).toEqual(["name"]);
	await draft(S, "ledger-draft", "name", "Visa");
	await event(S, "save-ledger", { dialog: "ledger" });
	expect(titles(A)).toContain("Visa");
});

// ── World ──

test("World: the person's chart takes Me once; without World the screens keep the names last seen; a change asks again", async () => {
	await start(books);
	await host!.idle();
	expect(withMoney((m) => m.charts()[0].entity)).toBe("1");
	const id = table().rows[0].id;
	await event(T, "field", { form: "transaction", field: "subject", value: "Honda Civic", rowId: id });
	host!.close();
	// World is gone: the name stays.
	host = fakeHost(moneyPlugin({ file, now: () => ++clock, locale: () => "en-US" }), {});
	await host.hello(CAPS.filter((c) => c !== "services" && c !== "services.changes"));
	await host.open(T);
	const subjectField = () => table().rows[0].pane[0].fields.find((f: any) => f.id === "subject");
	expect(subjectField().value).toBe("2");
	expect(subjectField().options.find((o: any) => o.value === "2").label).toBe("Honda Civic");
	expect((await event(T, "field", { form: "transaction", field: "subject", value: "Summer trip", rowId: id })).error).toContain("World isn't connected");
	host.close();
	// World renames it and says so: Money asks again and remembers the new name.
	host = fakeHost(moneyPlugin({ file, now: () => ++clock, locale: () => "en-US" }), { services: { subjects: world() } });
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
const upcoming = () => walk(tree(O)).find((n) => n.type === "table" && n.id === "expected");

test("World's schedules: expected flows on Obligations, obligations once due, a payment suggested and settled with its attribution", async () => {
	subjects = [...WORLD, ...LEASE_THINGS];
	details = [leaseDetail()];
	await start(books);
	await host!.idle();
	// The books start on Nov 1: November's and December's rent are obligations, due and unpaid.
	expect(table(O, "obligations").rows.map(plain)).toEqual([
		{ title: "Jordan Lee · Rent, Nov 2026", context: "Harbor View lease", direction: "Receivable", due: "Nov 1, 2026", amount: "$2,000.00", outstanding: "$2,000.00", status: "Overdue" },
		{ title: "Jordan Lee · Rent, Dec 2026", context: "Harbor View lease", direction: "Receivable", due: "Dec 1, 2026", amount: "$2,000.00", outstanding: "$2,000.00", status: "Overdue" },
	]);
	expect(upcoming().rows.map(plain)).toEqual([
		{ title: "Rent, Jan 2027: $2,000.00 from Jordan Lee & Priya Shah", context: "Harbor View lease", due: "Jan 1, 2027", amount: "+$2,000.00" },
		{ title: "Rent, Feb 2027: $2,000.00 from Jordan Lee & Priya Shah", context: "Harbor View lease", due: "Feb 1, 2027", amount: "+$2,000.00" },
		{ title: "Rent, Mar 2027: $2,000.00 from Jordan Lee & Priya Shah", context: "Harbor View lease", due: "Mar 1, 2027", amount: "+$2,000.00" },
	]);
	expect(withMoney((m) => m.counterpartyNamed("Jordan Lee")?.subject)).toBe("20");
	// Jordan pays December's rent: the drawer suggests it, and Settle it settles it and attributes the payment.
	await event(T, "new-transaction", {});
	await draft(T, "transaction-draft", "counterparty", "Jordan Lee");
	await draft(T, "transaction-draft", "amount", "+2000");
	await draft(T, "transaction-draft", "date", "2026-12-02");
	await event(T, "save-transaction", { dialog: "transaction-new" });
	const pay = () => row(T, "Jordan Lee");
	expect(card(pay().pane, "Settles").actions.map((a: any) => a.id)).toEqual(["settle-suggested", "settle-transaction"]);
	expect(card(pay().pane, "Settles").children[0].text).toBe("Looks like it pays Jordan Lee · Rent, Dec 2026 (Harbor View lease): $2,000.00 due Dec 1, 2026.");
	const settled = await event(T, "settle-suggested", { rowId: pay().id });
	expect(settled.error).toBeUndefined();
	expect(settled.records).toMatchObject([{ field: "Settles", to: "Jordan Lee · Rent, Dec 2026 $2,000.00" }, { field: "Attribution", to: "Harbor View flat · Harbor View lease" }]);
	expect(card(pay().pane, "Settles").actions.map((a: any) => a.id)).toEqual(["settle-transaction"]);
	expect(withMoney((m) => m.portions(Number(pay().id), 2))).toMatchObject([{ subject: "30", context: "50", unclassified: false }]);
	expect(table(O, "obligations").rows.map((r: any) => text(r.cells.title))).toEqual(["Jordan Lee · Rent, Nov 2026"]);
	// World raises the rent from Feb 1: the incurred months stay, the future ones follow.
	details = [leaseDetail([{ from: "", until: "2027-02-01", fields: rentFields(200_000) }, { from: "2027-02-01", until: "", fields: rentFields(210_000) }])];
	await host!.serviceChange("subjects", { ids: ["50"] });
	await host!.idle();
	expect(upcoming().rows.map((r: any) => text(r.cells.amount))).toEqual(["+$2,000.00", "+$2,100.00", "+$2,100.00"]);
	expect(withMoney((m) => m.obligations().map((o) => o.amount))).toEqual([200_000, 200_000]);
	// Without World, what was generated stays, as last seen.
	host!.close();
	host = fakeHost(moneyPlugin({ file, now: () => ++clock, locale: () => "en-US" }), {});
	await host.hello(CAPS.filter((c) => c !== "services" && c !== "services.changes"));
	await host.open(O);
	expect(upcoming().rows).toHaveLength(3);
	expect(walk(tree(O)).find((n) => n.type === "card" && n.id === "upcoming").description).toContain("World isn't connected");
	host.close();
	// A new day with World: January's rent comes due, once; then World deletes the schedule, and the rest is void.
	clock = Date.parse("2027-01-02T09:00:00");
	host = fakeHost(moneyPlugin({ file, now: () => ++clock, locale: () => "en-US" }), { services: { subjects: world() } });
	await host.hello(CAPS);
	await host.open(O);
	await host.idle();
	expect(table(O, "obligations").rows.map((r: any) => text(r.cells.title))).toEqual(["Jordan Lee · Rent, Nov 2026", "Jordan Lee · Rent, Jan 2027"]);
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
	expect(walk(tree(O)).some((n) => n.type === "text" && n.text === "Not shown: Rent (Harbor View lease) is in another currency than USD.")).toBe(true);
	details = [leaseDetail()];
	await host!.serviceChange("subjects", { all: true });
	await host!.idle();
	await host!.setView(O, PERSON, { filters: { status: ["upcoming"] } });
	expect(upcoming().rows).toHaveLength(3);
	expect(table(O, "obligations").rows).toEqual([]);
	// The day changes while Money runs: the next render asks World again, and January's rent comes due.
	clock = Date.parse("2027-01-02T09:00:00");
	await host!.setView(O, PERSON, { filters: { status: [] } });
	await host!.idle();
	expect(table(O, "obligations").rows.map((r: any) => text(r.cells.title))).toContain("Jordan Lee · Rent, Jan 2027");
	expect(upcoming().rows.map((r: any) => text(r.cells.due))).toEqual(["Feb 1, 2027", "Mar 1, 2027", "Apr 1, 2027"]);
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
		lines: [
			{ entry: Number(dec10), date: "2026-12-10", amount: -1_299, counterparty: "Greenleaf Market", account: "Food: Groceries", chart: "Personal", screen: "transactions", select: dec10 },
			{ entry: Number(dec3), date: "2026-12-03", amount: -2_000, counterparty: "Greenleaf Market", account: "Food: Groceries", chart: "Personal", screen: "transactions", select: dec3 },
		],
	});
	// The Summer trip is a context, not what anything was for.
	expect(trip).toMatchObject({ spent: 0, earned: 0, portions: 0, lines: [] });
	expect(studio).toMatchObject({ spent: 0, earned: 300_000, portions: 1, lines: [{ amount: 300_000, account: "Salary" }] });
	expect(none).toEqual({ id: "99", currency: "USD", decimals: 2, spent: 0, earned: 0, portions: 0, lines: [] });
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
	host!.close();
	host = fakeHost(moneyPlugin({ file, now: () => ++clock, locale: () => "en-US" }), { services: { subjects: world() } });
	await host.hello(CAPS.filter((c) => c !== "services.changes"));
	await host.open(T);
	await event(T, "delete-transaction", { rowId: dec3 });
	await settle();
	expect(host.serviceNotifies).toEqual([]);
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
		{ key: "world:100:2026-12-01", status: { state: "open", reason: "Not paid yet" }, amount: 200_000, outstanding: 200_000, currency: "USD", decimals: 2, due: "2026-12-01", estimate: false, screen: "obligations", select: dec },
		{ key: "world:100:2027-01-01", status: { state: "open", reason: "Expected, not due yet" }, amount: 200_000, outstanding: 200_000, currency: "USD", decimals: 2, due: "2027-01-01", estimate: false, screen: "obligations", select: jan },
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

// ── Sandbox, hosts and the map ──

test("a sandboxed profile starts with the fictional sample once; receipts only say what they'd open", async () => {
	await start(undefined, { sandbox: true });
	expect(table(A).rows).toHaveLength(SAMPLE_ACCOUNTS.filter((a) => !a.archived).length);
	expect(table(C).rows).toHaveLength(SAMPLE_COUNTERPARTIES.length);
	expect(table(T).rows).toHaveLength(SAMPLE_TRANSACTIONS.length + SAMPLE_TRANSFERS.length);
	expect(titles(S, "charts")).toEqual(["Personal", "Northwind Studio Ltd"]);
	expect(table(O).rows.map((r: any) => text(r.cells.status))).toEqual(["Overdue", "Partly settled"]);
	const garage = row(T, "Northside Garage");
	const receipts = card(garage.pane, "Documents").children[0].items;
	expect(receipts[0]).toMatchObject({ title: SAMPLE_RECEIPTS[0].title, subtitle: `Money data/Sample receipts/${SAMPLE_RECEIPTS[0].file}` });
	await event(T, "open-document", { rowId: garage.id, item: receipts[0].id });
	expect(opened).toEqual([]);
	expect(host!.messages.some((x: any) => x.type === "toast" && x.text.startsWith("Sandbox: Money would open"))).toBe(true);
	host!.close();
	host = fakeHost(moneyPlugin({ file, now: () => ++clock, locale: () => "en-US" }), { sandbox: true });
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
		if (id.startsWith("save-") || id.startsWith("move-") || ["clear", "unclear", "archive", "unarchive", "void", "unvoid", "settle-suggested"].includes(id)) expect([id, a.effect]).toEqual([id, "write"]);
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
	for (const id of ["transaction", "transfer", "account", "counterparty", "obligation", "currency"]) expect(forms[id].effect).toBe("write");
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
	expect(v.currencies[0]).toEqual({ id: "USD", label: "USD · US dollar" });
});
