// Money's screens on the SDK's fake host: every render is checked against the declaration (the map
// agents read), and every change goes through the events the person's screen or an agent sends.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PERSON, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { ACCOUNTS, PAYEES, SETTINGS, surface, TRANSACTIONS, ui } from "../src/declared";
import { Money } from "../src/model";
import { moneyPlugin } from "../src/plugin";
import { SAMPLE_ACCOUNTS, SAMPLE_PAYEES, SAMPLE_RECEIPTS, SAMPLE_TRANSACTIONS, SAMPLE_TRANSFERS } from "../src/sample";
import { Store } from "../src/store";

const CAPS = ["ui.core", "agent.declared-map", "ui.rich-fields", "ui.row-pane", "ui.action-key", "agent.lists", "event.unchanged", "ui.history", "ui.history-created", "navigate", "ui.list-open", "agent.required-fields"];
const AGENT = "agent-1";
const T = surface(TRANSACTIONS);
const A = surface(ACCOUNTS);
const P = surface(PAYEES);
const S = surface(SETTINGS);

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

/** Two accounts, two payees and three transactions, the newest first. */
function ledger(m: Money) {
	const checking = m.addAccount({ name: "Everyday checking", opening: 100_000, openingDate: "2026-11-01" });
	const card = m.addAccount({ name: "Visa card", type: "credit", opening: -20_000, openingDate: "2026-11-01" });
	const groceries = m.categoryNamed("Food: Groceries")!.id;
	const grocer = m.addPayee({ name: "Greenleaf Market", category: groceries });
	const employer = m.addPayee({ name: "Acme Robotics Ltd", category: m.categoryNamed("Salary")!.id });
	m.addTransaction({ account: checking.id, payee: employer.id, category: employer.category, amount: 300_000, date: "2026-11-25", cleared: true });
	m.addTransaction({ account: card.id, payee: grocer.id, category: groceries, amount: -4_520, date: "2026-12-03" });
	m.addTransaction({ account: checking.id, payee: grocer.id, category: groceries, amount: -1_299, date: "2026-12-10", notes: "Milk and bread" });
}

async function start(seed: (m: Money) => void = () => {}, options: { sandbox?: boolean; caps?: string[] } = {}) {
	withMoney(seed);
	host = fakeHost(moneyPlugin({ file, now: () => ++clock, open: (path, reveal) => void opened.push([path, reveal]), locale: () => "en-US" }), { sandbox: options.sandbox });
	await host.hello(options.caps ?? CAPS);
	for (const s of [T, A, P, S]) await host.open(s);
	return host;
}

const tree = (s: string = T, instance: string = PERSON): any =>
	(host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === s && m.instance === instance).at(-1) as any)?.tree;
/** A page's table: the Settings page's is in its card. */
const table = (s: string = T, instance?: string) => {
	const t = tree(s, instance);
	return s === S ? t.children[1].children[0] : t.children.find((n: any) => n.type === "table");
};
const titleKey = (s: string) => (s === T ? "payee" : "name");
const titles = (s: string = T) => table(s).rows.map((r: any) => r.cells[titleKey(s)].text);
const rowsTitled = (s: string, title: string) => table(s).rows.filter((r: any) => r.cells[titleKey(s)].text === title);
const row = (s: string, title: string) => rowsTitled(s, title)[0];
const event = (s: string, name: string, payload?: unknown) => host!.event(s, name, payload);
const agentEvent = (s: string, name: string, payload?: unknown) => host!.event(s, name, payload, { instance: AGENT, origin: "agent", agent: "Claude Code" });
const nodeIn = (nodes: any[], type: string, title?: string): any => nodes.find((n) => n.type === type && (title === undefined || n.title === title));
const fields = (form: any) => Object.fromEntries(form.fields.map((f: any) => [f.id, f.value]));

// ── Transactions ──

test("a new Money shows empty screens, says to add an account first, and has the default categories", async () => {
	await start();
	expect(table(T).rows).toEqual([]);
	expect(tree(T).children[0]).toEqual({ type: "text", text: "Add an account on Accounts first: every transaction is on one.", tone: "muted" });
	expect(tree(T).summary).toBe("0 transactions · In $0.00 · Out $0.00");
	expect(table(A).rows).toEqual([]);
	expect(tree(A).summary).toBe("0 accounts · Total $0.00 · Cleared $0.00");
	expect(titles(S).slice(0, 5)).toEqual(["Salary", "Interest", "Gifts received", "Other income", "Home"]);
	expect(tree(S).summary).toBe("USD · 25 categories");
});

test("transactions list newest first, grouped by month, with signed amounts and their drawer", async () => {
	await start(ledger);
	expect(titles()).toEqual(["Greenleaf Market", "Greenleaf Market", "Acme Robotics Ltd"]);
	const [milk, card, pay] = table().rows;
	expect(milk.group).toEqual([{ id: "2026-12", label: "December 2026", icon: "calendar" }]);
	expect(pay.group[0].label).toBe("November 2026");
	expect(milk.cells).toMatchObject({ category: "Food: Groceries", account: "Everyday checking", date: "Dec 10, 2026", amount: { text: "−$12.99" } });
	expect(pay.cells.amount).toEqual({ text: "+$3,000.00", tone: "success" });
	expect(pay.cells.payee.marks).toEqual([{ icon: "circle-check", tooltip: "Cleared" }]);
	expect(card.actions).toEqual(["clear", "delete-transaction"]);
	expect(pay.actions).toEqual(["unclear", "delete-transaction"]);
	expect(table().columns.map((c: any) => c.key)).toEqual(["payee", "category", "account", "date", "amount"]);
	expect(fields(nodeIn(milk.pane, "form"))).toEqual({ payee: "Greenleaf Market", amount: "-12.99", date: "2026-12-10", category: String(withMoney((m) => m.categoryNamed("Groceries")!.id)), account: milk.pane[0].fields[4].value, cleared: false, notes: "Milk and bread" });
	expect(nodeIn(milk.pane, "card", "Receipts").actions.map((a: any) => a.id)).toEqual(["add-receipt"]);
	expect(nodeIn(milk.pane, "card", "History").children[0]).toMatchObject({ type: "history", row: milk.id });
	expect(tree().summary).toBe("3 transactions · In $3,000.00 · Out −$58.19");
});

test("filtered to one account, each transaction shows the balance after it, and the summary its balances", async () => {
	await start(ledger);
	const checking = String(withMoney((m) => m.accountNamed("Everyday checking")!.id));
	await host!.setView(T, PERSON, { filters: { account: [checking] } });
	expect(table().columns.map((c: any) => c.key)).toContain("balance");
	expect(table().rows.map((r: any) => r.cells.balance)).toEqual(["$3,987.01", "$4,000.00"]);
	expect(tree().summary).toBe("2 transactions · Balance $3,987.01 · Cleared $4,000.00");
	// Two accounts: no running balance.
	const card = String(withMoney((m) => m.accountNamed("Visa card")!.id));
	await host!.setView(T, PERSON, { filters: { account: [checking, card] } });
	expect(table().columns.map((c: any) => c.key)).not.toContain("balance");
});

test("filters by category, payee and date, and search by words, each counted", async () => {
	await start(ledger);
	const ids = withMoney((m) => ({ salary: String(m.categoryNamed("Salary")!.id), grocer: String(m.payeeNamed("Greenleaf Market")!.id) }));
	const f = (id: string) => tree().filters.find((x: any) => x.id === id);
	expect(f("payee").options.find((o: any) => o.value === ids.grocer).count).toBe(2);
	expect(f("date").options.find((o: any) => o.value === "this-month").count).toBe(2);
	await host!.setView(T, PERSON, { filters: { category: [ids.salary] } });
	expect(titles()).toEqual(["Acme Robotics Ltd"]);
	// A group takes the categories in it, in its count too.
	const food = String(withMoney((m) => m.categoryNamed("Food")!.id));
	expect(f("category").options.find((o: any) => o.value === food).count).toBe(2);
	await host!.setView(T, PERSON, { filters: { category: [food] } });
	expect(titles()).toEqual(["Greenleaf Market", "Greenleaf Market"]);
	await host!.setView(T, PERSON, { filters: { category: [], payee: [ids.grocer], date: ["this-month"] } });
	expect(table().rows).toHaveLength(2);
	await host!.setView(T, PERSON, { filters: { payee: [], date: ["last-month"] } });
	expect(titles()).toEqual(["Acme Robotics Ltd"]);
	await host!.setView(T, PERSON, { search: "milk", filters: { date: [] } });
	expect(table().rows.map((r: any) => r.cells.amount.text)).toEqual(["−$12.99"]);
	await host!.setView(T, PERSON, { search: "45.20" });
	expect(table().rows).toHaveLength(1);
	await host!.setView(T, PERSON, { search: "nothing like this" });
	expect(table().empty.title).toBe("Nothing matches");
});

test("New transaction: a new payee is added by name, an unsigned amount is money out, and Save selects it", async () => {
	await start(ledger);
	await event(T, "new-transaction", {});
	const d = tree().dialog;
	expect(d.id).toBe("transaction-new");
	// It starts on the account used last, today.
	expect(fields(d.children[0])).toMatchObject({ account: String(withMoney((m) => m.accountNamed("Everyday checking")!.id)), date: "2026-12-19", amount: "" });
	await event(T, "field", { form: "transaction-draft", field: "payee", value: "Quill & Ink Café" });
	await event(T, "field", { form: "transaction-draft", field: "amount", value: "6.50" });
	await event(T, "field", { form: "transaction-draft", field: "category", value: "Food: Eating out" });
	const result = await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(result.error).toBeUndefined();
	const cafe = row(T, "Quill & Ink Café");
	expect(cafe.cells).toMatchObject({ amount: { text: "−$6.50" }, category: "Food: Eating out", date: "Dec 19, 2026" });
	expect(result.records).toEqual([{ row: cafe.id, kind: "add" }]);
	expect(host!.messages.some((x: any) => x.type === "navigate" && x.screen === TRANSACTIONS && x.select === cafe.id)).toBe(true);
	expect(titles(P)).toContain("Quill & Ink Café");
	expect(tree().dialog).toBeUndefined();
});

test("New transaction: picking a payee fills its default category; an income category makes an unsigned amount money in", async () => {
	await start(ledger);
	await event(T, "new-transaction", {});
	await event(T, "field", { form: "transaction-draft", field: "payee", value: "Acme Robotics Ltd" });
	expect(fields(tree().dialog.children[0]).category).toBe(String(withMoney((m) => m.categoryNamed("Salary")!.id)));
	await event(T, "field", { form: "transaction-draft", field: "amount", value: "3,000" });
	await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(table().rows[0].cells.amount.text).toBe("+$3,000.00");
	// A "+" with an expense category is money in: a refund.
	await event(T, "new-transaction", {});
	await event(T, "field", { form: "transaction-draft", field: "payee", value: "Greenleaf Market" });
	await event(T, "field", { form: "transaction-draft", field: "amount", value: "+2.50" });
	await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(table().rows[0].cells).toMatchObject({ payee: { text: "Greenleaf Market" }, amount: { text: "+$2.50" }, category: "Food: Groceries" });
});

test("a refused Save says why in the dialog and adds nothing, not even the new payee", async () => {
	await start(ledger);
	await event(T, "new-transaction", {});
	expect((await event(T, "save-transaction", { dialog: "transaction-new" })).error).toBe("Give the amount.");
	await event(T, "field", { form: "transaction-draft", field: "payee", value: "Someone new" });
	await event(T, "field", { form: "transaction-draft", field: "amount", value: "5" });
	await event(T, "field", { form: "transaction-draft", field: "date", value: "2026-12-25" });
	const result = await event(T, "save-transaction", { dialog: "transaction-new" });
	expect(result.error).toContain("can't be after today");
	expect(tree().dialog.children[0]).toEqual({ type: "text", text: result.error, tone: "danger" });
	expect(titles(P)).not.toContain("Someone new");
	expect(table().rows).toHaveLength(3);
	expect((await event(T, "field", { form: "transaction-draft", field: "amount", value: "12.3.4" })).error).toBeUndefined();
	expect((await event(T, "save-transaction", { dialog: "transaction-new" })).error).toContain("must be a number");
});

test("an agent's dialog is its own: the person's draft is untouched", async () => {
	await start(ledger);
	await event(T, "new-transaction", {});
	await event(T, "field", { form: "transaction-draft", field: "amount", value: "1" });
	await agentEvent(T, "new-transaction", {});
	await agentEvent(T, "field", { form: "transaction-draft", field: "payee", value: "Greenleaf Market" });
	await agentEvent(T, "field", { form: "transaction-draft", field: "amount", value: "20" });
	const result = await agentEvent(T, "save-transaction", { dialog: "transaction-new" });
	expect(result.error).toBeUndefined();
	expect(host!.messages.some((x: any) => x.type === "navigate" && x.select === (result.data as { id?: string } | undefined)?.id)).toBe(false);
	expect(fields(tree().dialog.children[0]).amount).toBe("1");
	expect(table().rows).toHaveLength(4);
});

test("the drawer saves each field as it changes: payee by name, amount with its sign, category, account, cleared", async () => {
	await start(ledger);
	const id = table().rows[0].id;
	const set = (field: string, value: unknown) => event(T, "field", { form: "transaction", field, value, rowId: id });
	expect((await set("amount", "15")).error).toBeUndefined();
	expect(table().rows[0].cells.amount.text).toBe("−$15.00");
	expect(await set("amount", "-15.00")).toMatchObject({ unchanged: true });
	await set("payee", "Corner Shop");
	expect(table().rows[0].cells.payee.text).toBe("Corner Shop");
	await set("category", "");
	expect(table().rows[0].cells.category).toBeNull();
	// An empty category takes the new payee's default.
	await set("payee", "Acme Robotics Ltd");
	expect(table().rows[0].cells.category).toBe("Salary");
	await set("account", String(withMoney((m) => m.accountNamed("Visa card")!.id)));
	expect(table().rows[0].cells.account).toBe("Visa card");
	await set("cleared", true);
	expect(table().rows[0].facts).toEqual({ cleared: true });
	expect((await set("date", "2027-01-01")).error).toContain("can't be after today");
	expect(withMoney((m) => m.store.revisions(Number(id)).length)).toBe(7);
});

test("Mark cleared and Mark not cleared are recorded and revert", async () => {
	await start(ledger);
	const id = table().rows[0].id;
	expect(host!.revertible("clear")).toBe(true);
	const result = await event(T, "clear", { rowId: id });
	expect(result.records).toEqual([{ row: id, field: "Cleared", from: "No", to: "Yes", revert: { cleared: false } }]);
	expect(table().rows[0].actions).toEqual(["unclear", "delete-transaction"]);
	expect(await event(T, "clear", { rowId: id })).toMatchObject({ unchanged: true });
	expect((await host!.revert({ row: id, name: "clear", revert: { cleared: false } })).error).toBeUndefined();
	expect(table().rows[0].facts).toEqual({});
	expect((await host!.revert({ row: id, name: "clear", revert: { cleared: false } })).error).toContain("not cleared already");
});

test("Delete takes a transaction for good", async () => {
	await start(ledger);
	const id = table().rows[0].id;
	const result = await event(T, "delete-transaction", { rowId: id });
	expect(result.records).toEqual([{ row: id, kind: "remove" }]);
	expect(table().rows).toHaveLength(2);
	expect((await event(T, "delete-transaction", { rowId: id })).error).toBe("That transaction is no longer here.");
});

// ── Transfers ──

test("Transfer adds both sides; each reads as a transfer, and its drawer edits both at once", async () => {
	await start(ledger);
	await event(T, "new-transfer", {});
	const draft = fields(tree().dialog.children[0]);
	const [checking, card] = withMoney((m) => [String(m.accountNamed("Everyday checking")!.id), String(m.accountNamed("Visa card")!.id)]);
	expect(draft).toMatchObject({ from: checking, to: card, date: "2026-12-19" });
	await event(T, "field", { form: "transfer-draft", field: "amount", value: "200" });
	const result = await event(T, "save-transfer", { dialog: "transfer-new" });
	expect(result.error).toBeUndefined();
	expect(result.records).toHaveLength(2);
	const out = row(T, "Transfer to Visa card");
	const into = row(T, "Transfer from Everyday checking");
	expect(out.cells).toMatchObject({ amount: { text: "−$200.00" }, category: { text: "Transfer", tone: "muted" } });
	expect(into.cells.amount.text).toBe("+$200.00");
	expect(out.facts).toEqual({ transfer: true });
	expect(out.actions).toEqual(["clear", "delete-transfer"]);
	expect(nodeIn(out.pane, "form").id).toBe("transfer");
	expect(fields(nodeIn(out.pane, "form"))).toEqual({ from: checking, to: card, amount: "200.00", date: "2026-12-19", cleared: false, notes: "" });
	expect(nodeIn(out.pane, "card", "Other side").children[0].items[0]).toMatchObject({ id: into.id, title: "Visa card", meta: "+$200.00" });
	// In and out of everything shown: a transfer between two shown sides moves nothing.
	expect(tree().summary).toBe("5 transactions · In $3,000.00 · Out −$58.19");
	await event(T, "field", { form: "transfer", field: "amount", value: "250", rowId: into.id });
	expect(row(T, "Transfer to Visa card").cells.amount.text).toBe("−$250.00");
	await event(T, "field", { form: "transfer", field: "cleared", value: true, rowId: into.id });
	expect(row(T, "Transfer to Visa card").facts).toEqual({ transfer: true });
	expect(row(T, "Transfer from Everyday checking").facts).toEqual({ transfer: true, cleared: true });
	expect((await event(T, "field", { form: "transfer", field: "to", value: checking, rowId: into.id })).error).toContain("between two accounts");
	expect((await event(T, "field", { form: "transaction", field: "payee", value: "X", rowId: into.id })).error).toContain("It is a transfer");
	await event(T, "open-transfer", { rowId: out.id, item: into.id });
	expect(host!.messages.at(-2)).toMatchObject({ type: "navigate", screen: TRANSACTIONS, select: into.id });
	// Deleting one side deletes both.
	expect((await event(T, "delete-transfer", { rowId: out.id })).records).toHaveLength(2);
	expect(table().rows).toHaveLength(3);
});

test("a transfer between the same account is refused in its dialog", async () => {
	await start(ledger);
	await event(T, "new-transfer", {});
	const checking = String(withMoney((m) => m.accountNamed("Everyday checking")!.id));
	await event(T, "field", { form: "transfer-draft", field: "to", value: checking });
	await event(T, "field", { form: "transfer-draft", field: "from", value: checking });
	await event(T, "field", { form: "transfer-draft", field: "amount", value: "10" });
	expect((await event(T, "save-transfer", { dialog: "transfer-new" })).error).toContain("between two accounts");
	expect(tree().dialog.children[0].tone).toBe("danger");
});

// ── Receipts ──

test("receipts link files where they are: Add, Open, Show in Finder, Edit and Remove; a missing file says so", async () => {
	await start(ledger);
	const id = table().rows[0].id;
	const path = join(dir, "Greenleaf receipt.pdf");
	writeFileSync(path, "receipt");
	await event(T, "add-receipt", { rowId: id });
	expect(tree().dialog.id).toBe("receipt-new");
	await event(T, "field", { form: "receipt-draft", field: "path", value: path });
	const added = await event(T, "save-receipt", { dialog: "receipt-new" });
	expect(added.records).toEqual([{ row: id, field: "Receipt", to: `Greenleaf receipt.pdf (${path})` }]);
	const list = () => nodeIn(table().rows[0].pane, "card", "Receipts").children[0];
	const item = list().items[0];
	expect(item).toMatchObject({ title: "Greenleaf receipt.pdf", icon: `file:${path}`, actions: ui.itemActions("receipts") });
	expect(table().rows[0].cells.payee.marks).toEqual([{ icon: "paperclip", tooltip: "1 receipt" }]);
	await event(T, "open-receipt", { rowId: id, item: item.id });
	await event(T, "reveal-receipt", { rowId: id, item: item.id });
	expect(opened).toEqual([
		[path, false],
		[path, true],
	]);
	await event(T, "edit-receipt", { rowId: id, item: item.id });
	expect(fields(tree().dialog.children[0])).toMatchObject({ path, title: "Greenleaf receipt.pdf" });
	await event(T, "field", { form: "receipt-draft", field: "title", value: "Groceries" });
	expect((await event(T, "save-receipt-edit", { dialog: "receipt-edit" })).records?.[0]).toMatchObject({ field: "Receipt", to: `Groceries (${path})` });
	rmSync(path);
	await host!.setView(T, PERSON, { search: "" });
	expect(list().items[0]).toMatchObject({ icon: "file-x", meta: "File missing" });
	expect((await event(T, "open-receipt", { rowId: id, item: item.id })).error).toContain("isn't at");
	expect((await event(T, "remove-receipt", { rowId: id, item: item.id })).records).toEqual([{ row: id, field: "Receipt", from: `Groceries (${path})`, to: "—" }]);
	expect(list().type).toBe("text");
});

// ── Accounts ──

test("accounts group by type with their balances and the total; New account adds one with its opening balance", async () => {
	await start(ledger);
	expect(titles(A)).toEqual(["Everyday checking", "Visa card"]);
	const checking = row(A, "Everyday checking");
	expect(checking.group).toEqual([{ id: "checking", label: "Checking", icon: "landmark" }]);
	expect(checking.cells).toMatchObject({ type: "Checking", balance: { text: "$3,987.01" }, cleared: { text: "$4,000.00" } });
	expect(row(A, "Visa card").cells.balance).toEqual({ text: "−$245.20", tone: "danger" });
	expect(checking.actions).toEqual(["archive"]);
	expect(tree(A).summary).toBe("2 accounts · Total $3,741.81 · Cleared $3,800.00");
	expect(nodeIn(checking.pane, "stats").items.map((s: any) => [s.label, s.value])).toEqual([
		["Balance", "$3,987.01"],
		["Cleared", "$4,000.00"],
	]);
	expect(nodeIn(checking.pane, "card", "Transactions").description).toBe("2 transactions");
	expect(nodeIn(checking.pane, "card", "Transactions").children[0].items.map((i: any) => i.title)).toEqual(["Greenleaf Market", "Acme Robotics Ltd"]);
	await event(A, "new-account", {});
	await event(A, "field", { form: "account-draft", field: "name", value: "Wallet" });
	await event(A, "field", { form: "account-draft", field: "type", value: "cash" });
	await event(A, "field", { form: "account-draft", field: "opening", value: "80" });
	const result = await event(A, "save-account", { dialog: "account-new" });
	expect(result.error).toBeUndefined();
	const wallet = row(A, "Wallet");
	expect(wallet.cells.balance.text).toBe("$80.00");
	expect(wallet.actions).toEqual(["archive", "delete-account"]);
	expect(host!.messages.some((x: any) => x.type === "navigate" && x.screen === ACCOUNTS && x.select === wallet.id)).toBe(true);
	await event(A, "field", { form: "account", field: "opening", value: "-1,000.50", rowId: wallet.id });
	expect(row(A, "Wallet").cells.balance.text).toBe("−$1,000.50");
	expect((await event(A, "delete-account", { rowId: wallet.id })).records).toEqual([{ row: wallet.id, kind: "remove" }]);
	expect((await event(A, "delete-account", { rowId: checking.id })).error).toContain("archive it instead");
});

test("New transaction from an account's drawer starts on it and keeps the person there", async () => {
	await start(ledger);
	const card = row(A, "Visa card");
	await event(A, "account-transaction", { rowId: card.id });
	expect(fields(tree(A).dialog.children[0]).account).toBe(card.id);
	await event(A, "field", { form: "transaction-draft", field: "amount", value: "9.99" });
	await event(A, "save-transaction", { dialog: "transaction-new" });
	expect(host!.messages.some((x: any) => x.type === "navigate" && x.screen === TRANSACTIONS)).toBe(false);
	expect(row(A, "Visa card").cells.balance.text).toBe("−$255.19");
	await event(A, "open-transaction", { rowId: card.id, item: table(T).rows[0].id });
	expect(host!.messages.at(-2)).toMatchObject({ type: "navigate", screen: TRANSACTIONS, select: table(T).rows[0].id });
});

test("Archive keeps an account out of the way and out of the total; it reverts; New transaction refuses it", async () => {
	await start(ledger);
	const card = row(A, "Visa card");
	expect((await event(A, "archive", { rowId: card.id })).records).toEqual([{ row: card.id, field: "Archived", from: "No", to: "Yes", revert: { archived: false } }]);
	expect(titles(A)).toEqual(["Everyday checking"]);
	expect(tree(A).summary).toBe("1 account · Total $3,987.01 · Cleared $4,000.00");
	await host!.setView(A, PERSON, { filters: { archived: ["yes"] } });
	expect(titles(A)).toEqual(["Visa card"]);
	expect(row(A, "Visa card").actions).toEqual(["unarchive"]);
	expect(nodeIn(row(A, "Visa card").pane, "card", "Transactions").actions).toBeUndefined();
	await event(T, "new-transaction", {});
	await event(T, "field", { form: "transaction-draft", field: "account", value: card.id });
	await event(T, "field", { form: "transaction-draft", field: "amount", value: "1" });
	expect((await event(T, "save-transaction", { dialog: "transaction-new" })).error).toContain("archived: unarchive it first");
	await host!.revert({ row: card.id, name: "archive", revert: { archived: false } });
	await host!.setView(A, PERSON, { filters: { archived: [] } });
	expect(titles(A)).toEqual(["Everyday checking", "Visa card"]);
});

// ── Payees ──

test("payees list with their default category and use; New payee, the drawer and Delete", async () => {
	await start(ledger);
	expect(titles(P)).toEqual(["Acme Robotics Ltd", "Greenleaf Market"]);
	const grocer = row(P, "Greenleaf Market");
	expect(grocer.cells).toMatchObject({ category: "Food: Groceries", count: 2, last: "Dec 10, 2026" });
	expect(fields(nodeIn(grocer.pane, "form"))).toMatchObject({ name: "Greenleaf Market" });
	await event(P, "new-payee", {});
	await event(P, "field", { form: "payee-draft", field: "name", value: "Brightwater Utilities" });
	await event(P, "field", { form: "payee-draft", field: "category", value: "Home: Utilities" });
	expect((await event(P, "save-payee", { dialog: "payee-new" })).error).toBeUndefined();
	expect(row(P, "Brightwater Utilities").cells.category).toBe("Home: Utilities");
	expect((await event(P, "field", { form: "payee", field: "name", value: "acme robotics ltd", rowId: grocer.id })).error).toContain("already");
	await event(P, "field", { form: "payee", field: "name", value: "Greenleaf Grocers", rowId: grocer.id });
	expect(titles()).toContain("Greenleaf Grocers");
	const result = await event(P, "delete-payee", { rowId: grocer.id });
	expect(result.records?.[0]).toEqual({ row: grocer.id, kind: "remove" });
	expect(result.records?.slice(1).map((r: any) => r.field)).toEqual(["Payee", "Payee"]);
	expect(titles()).toEqual(["No payee", "No payee", "Acme Robotics Ltd"]);
});

// ── Settings ──

test("Settings: the currency form changes the currency, and refuses one that would change kept amounts", async () => {
	await start(ledger);
	const form = tree(S).children[0];
	expect(form).toMatchObject({ type: "form", id: "currency", title: "Currency" });
	expect(fields(form)).toEqual({ currency: "USD" });
	expect(form.fields[0].options[0]).toEqual({ value: "USD", label: "USD · US dollar" });
	expect((await event(S, "field", { form: "currency", field: "currency", value: "EUR" })).error).toBeUndefined();
	expect(table(T).rows[0].cells.amount.text).toBe("−€12.99");
	expect((await event(S, "field", { form: "currency", field: "currency", value: "JPY" })).error).toContain("amounts kept in EUR would change");
	expect(await event(S, "field", { form: "currency", field: "currency", value: "eur" })).toMatchObject({ unchanged: true });
});

test("Settings: categories, grouped by type, with New, Edit, Move and Delete", async () => {
	await start(ledger);
	const food = row(S, "Food");
	const groceries = row(S, "Groceries");
	expect(food.cells).toMatchObject({ name: { icon: "folder" }, group: { text: "2 categories" } });
	expect(groceries.cells).toMatchObject({ group: "Food", count: 3 });
	expect(groceries.actions).toEqual(["edit-category", "delete-used-category", "move-down"]);
	expect(row(S, "Salary").group[0].label).toBe("Income");
	await event(S, "new-category", {});
	expect(tree(S).dialog.title).toBe("New category");
	await event(S, "field", { form: "category-draft", field: "name", value: "Snacks" });
	await event(S, "field", { form: "category-draft", field: "parent", value: food.id });
	expect((await event(S, "save-category", { dialog: "category" })).error).toBeUndefined();
	expect(row(S, "Snacks").cells.group).toBe("Food");
	await event(S, "edit-category", { rowId: row(S, "Snacks").id });
	expect(tree(S).dialog.title).toBe("Edit Snacks");
	await event(S, "field", { form: "category-draft", field: "name", value: "Treats" });
	const edited = await event(S, "save-category", { dialog: "category" });
	expect(edited.records).toEqual([{ row: row(S, "Treats").id, field: "Name", from: "Snacks", to: "Treats" }]);
	expect((await event(S, "move-up", { rowId: row(S, "Treats").id })).records?.[0]).toMatchObject({ field: "Order", from: "3", to: "2" });
	expect(titles(S).slice(titles(S).indexOf("Food"), titles(S).indexOf("Food") + 4)).toEqual(["Food", "Groceries", "Treats", "Eating out"]);
	// Deleting a used category asks where its transactions and payees go.
	await event(S, "delete-used-category", { rowId: groceries.id });
	expect(tree(S).dialog.title).toBe("Delete Groceries");
	expect(tree(S).dialog.children[0].text).toContain("2 transactions and 1 payee use Groceries");
	await event(S, "field", { form: "category-move", field: "to", value: "Shopping" });
	expect((await event(S, "confirm-delete-category", { dialog: "category-delete" })).records).toEqual([{ row: groceries.id, kind: "remove" }]);
	expect(table(T).rows[0].cells.category).toBe("Shopping");
	expect(row(P, "Greenleaf Market").cells.category).toBe("Shopping");
	// An unused group goes at once; its categories come out of it.
	const transport = row(S, "Transport");
	expect(transport.actions).toContain("delete-category");
	expect((await event(S, "delete-category", { rowId: transport.id })).records?.map((r: any) => r.field ?? r.kind)).toEqual(["remove", "Group", "Group", "Group"]);
	expect(row(S, "Fuel").cells.group).toBeNull();
});

// ── Sandbox, hosts and the map ──

test("a sandboxed profile starts with the fictional sample once; receipts only say what they'd open", async () => {
	await start(undefined, { sandbox: true });
	expect(table(A).rows).toHaveLength(SAMPLE_ACCOUNTS.filter((a) => !a.archived).length);
	expect(table(P).rows).toHaveLength(SAMPLE_PAYEES.length);
	expect(table(T).rows).toHaveLength(SAMPLE_TRANSACTIONS.length + 2 * SAMPLE_TRANSFERS.length);
	const garage = row(T, "Northside Garage");
	const receipts = nodeIn(garage.pane, "card", "Receipts").children[0].items;
	expect(receipts[0]).toMatchObject({ title: SAMPLE_RECEIPTS[0].title, subtitle: `Money data/Sample receipts/${SAMPLE_RECEIPTS[0].file}` });
	await event(T, "open-receipt", { rowId: garage.id, item: receipts[0].id });
	expect(opened).toEqual([]);
	expect(host!.messages.some((x: any) => x.type === "toast" && x.text.startsWith("Sandbox: Money would open"))).toBe(true);
	const missing = nodeIn(rowsTitled(T, "Greenleaf Market").find((r: any) => nodeIn(r.pane, "card", "Receipts").children[0].type === "list").pane, "card", "Receipts").children[0].items[0];
	expect(missing.meta).toBe("File missing");
	host!.close();
	host = fakeHost(moneyPlugin({ file, now: () => ++clock, locale: () => "en-US" }), { sandbox: true });
	await host.hello(CAPS);
	await host.open(T);
	expect(table(T).rows).toHaveLength(SAMPLE_TRANSACTIONS.length + 2 * SAMPLE_TRANSFERS.length);
});

test("hosts without history or list links get drawers without them", async () => {
	await start(ledger, { caps: CAPS.filter((c) => c !== "ui.history" && c !== "ui.list-open") });
	expect(nodeIn(table().rows[0].pane, "card", "History")).toBeUndefined();
	expect(nodeIn(row(A, "Everyday checking").pane, "card", "Transactions").children[0].open).toBeUndefined();
});

test("the map: openers are view, Saves write, deletes are destructive, receipts open outside, links are the person's", () => {
	const actions = ui.declarations.actions as Record<string, { effect: string; agent?: boolean; confirm?: string }>;
	for (const id of ["new-transaction", "new-transfer", "new-account", "new-payee", "new-category", "edit-category", "add-receipt", "edit-receipt", "account-transaction", "delete-used-category"]) expect(actions[id].effect).toBe("view");
	for (const id of ["save-transaction", "save-transfer", "save-account", "save-payee", "save-category", "save-receipt", "save-receipt-edit", "clear", "unclear", "archive", "unarchive", "move-up", "move-down"]) expect(actions[id].effect).toBe("write");
	for (const id of ["delete-transaction", "delete-transfer", "delete-account", "delete-payee", "delete-category", "remove-receipt", "confirm-delete-category"]) expect(actions[id].effect).toBe("destructive");
	for (const id of ["open-receipt", "reveal-receipt"]) expect(actions[id].effect).toBe("external");
	for (const id of ["open-transfer", "open-transaction"]) expect(actions[id].agent).toBe(false);
	const forms = ui.declarations.forms as Record<string, { effect: string }>;
	for (const id of ["transaction", "transfer", "account", "payee", "currency"]) expect(forms[id].effect).toBe("write");
	for (const id of Object.keys(forms).filter((f) => f.endsWith("-draft") || f === "category-move")) expect(forms[id].effect).toBe("view");
});

test("the vocabularies name accounts, categories (with their groups), payees and currencies", async () => {
	await start(ledger);
	const v = host!.vocabularies as Record<string, { id: string; label: string }[]>;
	expect(v.accounts.map((e) => e.label)).toEqual(["Everyday checking", "Visa card"]);
	expect(v.categories.map((e) => e.label)).toContain("Food: Groceries");
	expect(v["category-groups"].map((e) => e.label)).toContain("Food");
	expect(v["category-groups"].map((e) => e.label)).not.toContain("Groceries");
	expect(v["payee-names"]).toContainEqual({ id: "Greenleaf Market", label: "Greenleaf Market" });
	expect(v.currencies[0]).toEqual({ id: "USD", label: "USD · US dollar" });
});
