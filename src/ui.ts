// How Money's screens look, all drawn from the declaration (declared.ts) so they can't drift from
// what agents are told: Transactions (a running balance when one account is filtered), Accounts
// (balances and the total), Payees and Settings (the home currency and the categories), each with
// its dialogs.
import type { Context, Node, Row, View } from "@toolbelt/sdk";
import { existsSync } from "node:fs";
import { accountFacts, ACCOUNTS, ARCHIVED, categoryFacts, DATE_RANGES, PAYEES, TRANSACTIONS, transactionFacts, ui } from "./declared";
import { accountType, amountText, dateWords, fileName, localDate, money, monthWords, type Account, type AccountType, type Category, type CategoryType, type Currency, type Money, type Payee, type Transaction } from "./model";

/** New transaction's draft: the account's id, the payee's name, the category's id ("" none), until Save. */
export type TransactionDraft = { dialog: "transaction-new"; account: string; payee: string; amount: string; date: string; category: string; cleared: boolean; notes: string; error?: string };
export type TransferDraft = { dialog: "transfer-new"; from: string; to: string; amount: string; date: string; notes: string; error?: string };
/** Add receipt's draft, or Edit receipt's (with the receipt's id). */
export type ReceiptDraft = { dialog: "receipt-new" | "receipt-edit"; transaction: number; receipt?: number; path: string; title: string; notes: string; error?: string };
export type AccountDraft = { dialog: "account-new"; name: string; type: AccountType; opening: string; openingDate: string; notes: string; error?: string };
export type PayeeDraft = { dialog: "payee-new"; name: string; category: string; notes: string; error?: string };
/** The category dialog's draft: a new category, or the category `id` being edited, until Save. */
export type CategoryDraft = { dialog: "category"; id?: number; name: string; type: CategoryType; parent: string; error?: string };
/** Deleting a used category: where its transactions and payees go ("" none). */
export type CategoryMoveDraft = { dialog: "category-delete"; id: number; to: string; error?: string };
export type Draft = TransactionDraft | TransferDraft | ReceiptDraft | AccountDraft | PayeeDraft | CategoryDraft | CategoryMoveDraft;

export const transactionDraft = (today: string, account = ""): TransactionDraft => ({ dialog: "transaction-new", account, payee: "", amount: "", date: today, category: "", cleared: false, notes: "" });
export const transferDraft = (today: string, from = "", to = ""): TransferDraft => ({ dialog: "transfer-new", from, to, amount: "", date: today, notes: "" });
export const accountDraft = (today: string): AccountDraft => ({ dialog: "account-new", name: "", type: "checking", opening: "", openingDate: today, notes: "" });
export const payeeDraft = (): PayeeDraft => ({ dialog: "payee-new", name: "", category: "", notes: "" });

/** How many transactions an account's or a payee's drawer lists; the rest are on Transactions. */
export const RECENT_SHOWN = 10;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const words = (search: string) => search.toLowerCase().split(/\s+/).filter(Boolean);
const history = (ctx: Context, row: number, created: number): Node[] =>
	ctx.capabilities.has("ui.history") ? [{ type: "card", title: "History", children: [{ type: "history", row: String(row), created }] }] : [];
const errorText = (error?: string): Node[] => (error ? [{ type: "text", text: error, tone: "danger" }] : []);
const idText = (id: number | null) => (id === null ? "" : String(id));

/** The first and last day of a Date filter option, as local dates, today being `today`. */
export function dateRange(option: string, today: string): [string, string] | undefined {
	const [y, m] = today.split("-").map(Number);
	const day = (at: Date) => localDate(at.getTime());
	const daysAgo = (n: number) => {
		const d = new Date(`${today}T00:00:00`);
		d.setDate(d.getDate() - n);
		return day(d);
	};
	switch (option) {
		case "this-month":
			return [day(new Date(y, m - 1, 1)), today];
		case "last-month":
			return [day(new Date(y, m - 2, 1)), day(new Date(y, m - 1, 0))];
		case "30d":
			return [daysAgo(29), today];
		case "90d":
			return [daysAgo(89), today];
		case "this-year":
			return [`${y}-01-01`, today];
		case "last-year":
			return [`${y - 1}-01-01`, `${y - 1}-12-31`];
	}
	return undefined;
}

/** How a transaction reads: its payee, or "Transfer to/from" the other account, else "No payee". */
export function transactionTitle(m: Money, t: Transaction, accounts = new Map(m.accounts().map((a) => [a.id, a]))): string {
	if (t.transfer !== null) {
		const other = m.transaction(t.transfer);
		const name = other ? (accounts.get(other.account)?.name ?? "—") : "—";
		return t.amount < 0 ? `Transfer to ${name}` : `Transfer from ${name}`;
	}
	return t.payee !== null ? (m.payee(t.payee)?.name ?? "No payee") : "No payee";
}

/** What a page needs to draw transactions: names by id, computed once. */
type Names = { accounts: Map<number, Account>; categories: Map<number, string>; payees: Map<number, Payee>; currency: Currency };
const namesOf = (m: Money): Names => ({ accounts: new Map(m.accounts().map((a) => [a.id, a])), categories: m.categoryLabels(), payees: new Map(m.payees().map((p) => [p.id, p])), currency: m.currency() });

/** Whether a transaction matches the search: every word in its payee, category, account, notes or amount. */
function transactionMatches(m: Money, t: Transaction, n: Names, search: string): boolean {
	if (!search.trim()) return true;
	const text = [transactionTitle(m, t, n.accounts), t.category !== null ? n.categories.get(t.category) : "", n.accounts.get(t.account)?.name, t.notes, amountText(t.amount, n.currency), money(t.amount, n.currency)].join("\n").toLowerCase();
	return words(search).every((w) => text.includes(w));
}

/** The transactions a view shows: its search and filters applied, newest first. */
export function visibleTransactions(m: Money, view: Pick<View, "search" | "filters">, n = namesOf(m)): Transaction[] {
	const f = view.filters;
	const ranges = (f.date ?? []).map((o) => dateRange(o, m.today())).filter((r) => r !== undefined);
	const has = (list: string[] | undefined, id: number | null) => !list?.length || (id !== null && list.includes(String(id)));
	// A group in the Category filter takes the categories in it.
	const categories = f.category?.length ? [...f.category, ...f.category.flatMap((id) => m.childrenOf(Number(id)).map((c) => String(c.id)))] : undefined;
	return m
		.transactions()
		.filter((t) => has(f.account, t.account) && has(categories, t.category) && has(f.payee, t.payee) && (!ranges.length || ranges.some(([a, b]) => t.date >= a && t.date <= b)) && transactionMatches(m, t, n, view.search));
}

/** A transaction's receipts: links to files where they are, each with whether it's there. */
function receiptsCard(m: Money, t: Transaction): Node {
	const receipts = m.receiptsOf(t.id);
	return {
		type: "card",
		title: "Receipts",
		actions: [ui.action("add-receipt")],
		children: !receipts.length
			? [{ type: "text", text: "Link a receipt or an invoice where it is: Money never copies it.", tone: "muted" }]
			: [
					{
						type: "list",
						id: "receipts",
						of: "receipts",
						items: receipts.map((r) => {
							const file = m.filePath(r);
							const there = existsSync(file);
							return { id: String(r.id), title: r.title, subtitle: m.shownPath(r), icon: there ? `file:${file}` : "file-x", ...(!there && { meta: "File missing" }), actions: ui.itemActions("receipts") };
						}),
					},
				],
	};
}

function transactionRow(m: Money, t: Transaction, n: Names, ctx: Context, running?: Map<number, number>, receipts = 0): Row {
	const facts = transactionFacts(t);
	const c = n.currency;
	const account = n.accounts.get(t.account);
	const category = t.category !== null ? n.categories.get(t.category) : undefined;
	const pair = m.transferOf(t);
	const form =
		t.transfer === null
			? ui.form("transaction", {
					appearance: "inline",
					facts,
					values: { payee: t.payee !== null ? (n.payees.get(t.payee)?.name ?? "") : "", amount: amountText(t.amount, c), date: t.date, category: idText(t.category), account: String(t.account), cleared: t.cleared, notes: t.notes },
					fields: { payee: { placeholder: "No payee" }, category: { placeholder: "No category" }, amount: { description: "Negative: money out" }, notes: { markdown: true, placeholder: "What it was, who it was with" } },
				})
			: ui.form("transfer", {
					appearance: "inline",
					facts,
					values: { from: String(pair?.out.account ?? ""), to: String(pair?.in.account ?? ""), amount: amountText(Math.abs(t.amount), c), date: t.date, cleared: t.cleared, notes: t.notes },
					fields: { cleared: { description: `Cleared in ${account?.name ?? "this account"}` }, notes: { markdown: true } },
				});
	const other = pair && (pair.out.id === t.id ? pair.in : pair.out);
	return ui.row("transactions", {
		id: String(t.id),
		group: [{ id: t.date.slice(0, 7), label: monthWords(t.date), icon: "calendar" }],
		facts,
		cells: {
			payee: { text: transactionTitle(m, t, n.accounts), icon: t.transfer !== null ? "arrow-left-right" : "receipt", ...(t.payee === null && t.transfer === null && { tone: "muted" as const }), ...((receipts || t.cleared) && { marks: [...(t.cleared ? [{ icon: "circle-check", tooltip: "Cleared" }] : []), ...(receipts ? [{ icon: "paperclip", tooltip: plural(receipts, "receipt") }] : [])] }) },
			category: category ?? (t.transfer !== null ? { text: "Transfer", tone: "muted" as const } : null),
			account: account?.name ?? "—",
			date: dateWords(t.date),
			amount: { text: money(t.amount, c, true), ...(t.amount > 0 && { tone: "success" as const }) },
			...(running && { balance: money(running.get(t.id) ?? 0, c) }),
		},
		pane: [
			form,
			...(other
				? [
						{
							type: "card",
							title: "Other side",
							children: [
								{ type: "list", id: "transfer", items: [{ id: String(other.id), title: n.accounts.get(other.account)?.name ?? "—", subtitle: other.cleared ? "Cleared" : "Not cleared", meta: money(other.amount, c, true), icon: accountType(n.accounts.get(other.account)?.type ?? "other").icon }], ...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-transfer") }) },
							],
						} satisfies Node,
					]
				: []),
			receiptsCard(m, t),
			...history(ctx, t.id, t.created),
		],
	});
}

function transactionDialog(d: TransactionDraft, n: Names) {
	return ui.dialog("transaction-new", {
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("transaction-draft", {
				values: { account: d.account, payee: d.payee, amount: d.amount, date: d.date, category: d.category, cleared: d.cleared, notes: d.notes },
				fields: { payee: { placeholder: "Choose or type a payee…", autofocus: true }, amount: { placeholder: `45.20 (${n.currency.code})`, description: 'Money out unless the category is income; "+" for money in, "-" for out.' }, category: { placeholder: "No category" }, notes: { markdown: true } },
			}),
		],
	});
}

function transferDialog(d: TransferDraft, n: Names) {
	return ui.dialog("transfer-new", {
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("transfer-draft", {
				values: { from: d.from, to: d.to, amount: d.amount, date: d.date, notes: d.notes },
				fields: { amount: { placeholder: `500.00 (${n.currency.code})`, autofocus: true }, notes: { markdown: true } },
			}),
		],
	});
}

function receiptDialog(d: ReceiptDraft) {
	return ui.dialog(d.dialog, {
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("receipt-draft", {
				values: { path: d.path, title: d.title, notes: d.notes },
				fields: { path: { placeholder: "~/Documents/Receipts/Groceries.pdf", autofocus: d.dialog === "receipt-new" }, title: { placeholder: d.path.trim() ? fileName(d.path.trim()) : "The file's name" } },
			}),
		],
	});
}

export function transactionsPage(m: Money, view: View, ctx: Context, draft: Draft | undefined): Node {
	const n = namesOf(m);
	const c = n.currency;
	const all = m.transactions();
	const shown = visibleTransactions(m, view, n);
	const only = (view.filters.account ?? []).length === 1 ? n.accounts.get(Number(view.filters.account![0])) : undefined;
	const running = only ? m.runningBalances(only.id) : undefined;
	const receipts = m.receiptCounts();
	const ids = new Set(shown.map((t) => t.id));
	// Money in and out of what's shown: a transfer between two shown transactions moves nothing.
	const counted = shown.filter((t) => t.transfer === null || !ids.has(t.transfer));
	const into = counted.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
	const out = counted.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
	const balance = only ? m.balance(only.id) : undefined;
	const summary = [plural(shown.length, "transaction"), ...(balance ? [`Balance ${money(balance.balance, c)}`, `Cleared ${money(balance.cleared, c)}`] : [`In ${money(into, c)}`, `Out ${money(out, c)}`])].join(" · ");
	const count = (key: (t: Transaction) => number | null, also: (k: number) => number | null = () => null) => {
		const counts = new Map<string, number>();
		for (const t of all) {
			const k = key(t);
			if (k === null) continue;
			counts.set(String(k), (counts.get(String(k)) ?? 0) + 1);
			const up = also(k);
			if (up !== null) counts.set(String(up), (counts.get(String(up)) ?? 0) + 1);
		}
		return Object.fromEntries([...counts].map(([k, v]) => [k, { count: v }]));
	};
	const today = m.today();
	const dateCounts = Object.fromEntries(DATE_RANGES.map((r) => [r.value, { count: all.filter((t) => { const [a, b] = dateRange(r.value, today)!; return t.date >= a && t.date <= b; }).length }]));
	const filtered = !!view.search.trim() || Object.values(view.filters).some((v) => v.length);
	return {
		type: "page",
		search: { placeholder: "Search transactions" },
		actions: ui.toolbar(TRANSACTIONS),
		filters: [ui.filter(TRANSACTIONS, "account", { options: count((t) => t.account) }), ui.filter(TRANSACTIONS, "category", { options: count((t) => t.category, (k) => m.category(k)?.parent ?? null) }), ui.filter(TRANSACTIONS, "payee", { options: count((t) => t.payee) }), ui.filter(TRANSACTIONS, "date", { options: dateCounts })],
		summary,
		children: [
			...(!n.accounts.size ? [{ type: "text", text: "Add an account on Accounts first: every transaction is on one.", tone: "muted" } satisfies Node] : []),
			{
				type: "table",
				id: "transactions",
				columns: [
					{ key: "payee", title: "Payee", grow: true, minWidth: 200 },
					{ key: "category", title: "Category", width: 160, optional: true, priority: 9 },
					{ key: "account", title: "Account", width: 140, optional: true, priority: 10 },
					{ key: "date", title: "Date", width: 110 },
					{ key: "amount", title: "Amount", align: "right", width: 120 },
					...(running ? [{ key: "balance", title: "Balance", align: "right" as const, width: 120, optional: true }] : []),
				],
				actions: ui.rowActions("transactions"),
				rows: shown.map((t) => transactionRow(m, t, n, ctx, running, receipts.get(t.id) ?? 0)),
				empty: filtered ? { title: "Nothing matches", description: "Try other words, or clear the filters.", icon: "search" } : { title: "No transactions yet", description: "Press N to add what you spent or received, T to move money between accounts.", icon: "receipt" },
			},
		],
		...(draft?.dialog === "transaction-new" && { dialog: transactionDialog(draft, n) }),
		...(draft?.dialog === "transfer-new" && { dialog: transferDialog(draft, n) }),
		...((draft?.dialog === "receipt-new" || draft?.dialog === "receipt-edit") && { dialog: receiptDialog(draft) }),
	};
}

// ── Accounts ────────────────────────────────────────────────────────────

/** A list of transactions, newest first, for an account's or a payee's drawer. */
function recentCard(m: Money, list: Transaction[], n: Names, ctx: Context, title: string, empty: string, actions: ReturnType<typeof ui.action>[] = [], description?: string): Node {
	const shown = list.slice(0, RECENT_SHOWN);
	return {
		type: "card",
		title,
		...(description && { description }),
		...(actions.length && { actions }),
		children: !list.length
			? [{ type: "text", text: empty, tone: "muted" }]
			: [
					{
						type: "list",
						id: "recent",
						items: shown.map((t) => ({ id: String(t.id), title: transactionTitle(m, t, n.accounts), subtitle: [dateWords(t.date), t.category !== null ? n.categories.get(t.category) : ""].filter(Boolean).join(" · "), meta: money(t.amount, n.currency, true), icon: t.transfer !== null ? "arrow-left-right" : "receipt" })),
						...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-transaction") }),
					},
					...(list.length > shown.length ? [{ type: "text" as const, text: `${plural(list.length - shown.length, "earlier one")} on Transactions.`, tone: "muted" as const }] : []),
				],
	};
}

function accountRow(m: Money, a: Account, n: Names, ctx: Context, balances: ReturnType<Money["balances"]>): Row {
	const b = balances.get(a.id) ?? { balance: a.opening, cleared: a.opening, count: 0 };
	const type = accountType(a.type);
	const facts = accountFacts(a, b.count > 0);
	const c = n.currency;
	return ui.row("accounts", {
		id: String(a.id),
		group: [{ id: a.type, label: type.plural, icon: type.icon }],
		facts,
		cells: {
			name: { text: a.name, icon: type.icon, ...(a.archived && { tone: "muted" as const }) },
			type: type.label,
			cleared: { text: money(b.cleared, c), ...(b.cleared < 0 && { tone: "danger" as const }) },
			balance: { text: money(b.balance, c), ...(b.balance < 0 && { tone: "danger" as const }) },
		},
		pane: [
			ui.form("account", {
				appearance: "inline",
				facts,
				values: { name: a.name, type: a.type, opening: amountText(a.opening, c), openingDate: a.openingDate, notes: a.notes },
				fields: { name: { heading: true, placeholder: "Name" }, opening: { description: "Negative for what is owed" }, notes: { markdown: true, placeholder: "Account number, branch, what it's for" } },
			}),
			{
				type: "stats",
				items: [
					{ label: "Balance", value: money(b.balance, c), ...(b.balance < 0 && { tone: "danger" as const }) },
					{ label: "Cleared", value: money(b.cleared, c), hint: b.balance === b.cleared ? "Everything cleared" : `${money(b.balance - b.cleared, c, true)} not cleared` },
				],
			},
			recentCard(m, m.transactionsOf(a.id), n, ctx, "Transactions", "No transactions yet. Filter Transactions by this account to see its running balance.", a.archived ? [] : [ui.action("account-transaction")], plural(b.count, "transaction")),
			...history(ctx, a.id, a.created),
		],
	});
}

function accountDialog(d: AccountDraft, n: Names) {
	return ui.dialog("account-new", {
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("account-draft", {
				values: { name: d.name, type: d.type, opening: d.opening, openingDate: d.openingDate, notes: d.notes },
				fields: { name: { placeholder: "Everyday checking, Visa card, Wallet…", autofocus: true }, opening: { placeholder: `0.00 (${n.currency.code})`, description: "What was in it on the day it opened; negative for what is owed." }, notes: { markdown: true } },
			}),
		],
	});
}

export function accountsPage(m: Money, view: View, ctx: Context, draft: Draft | undefined): Node {
	const n = namesOf(m);
	const all = m.accounts();
	const balances = m.balances();
	const archived = (view.filters.archived ?? []).includes(ARCHIVED);
	const types = view.filters.type ?? [];
	const shown = all.filter((a) => a.archived === archived && (!types.length || types.includes(a.type)) && words(view.search).every((w) => `${a.name}\n${accountType(a.type).label}\n${a.notes}`.toLowerCase().includes(w)));
	const total = m.total();
	const counts = Object.fromEntries([...new Set(all.filter((a) => a.archived === archived).map((a) => a.type))].map((t) => [t, { count: all.filter((a) => a.archived === archived && a.type === t).length }]));
	const filtered = !!view.search.trim() || types.length > 0;
	return {
		type: "page",
		search: { placeholder: "Search accounts" },
		actions: ui.toolbar(ACCOUNTS),
		filters: [ui.filter(ACCOUNTS, "type", { options: counts }), ui.filter(ACCOUNTS, "archived")],
		summary: archived ? plural(shown.length, "archived account") : `${plural(shown.length, "account")} · Total ${money(total.balance, n.currency)} · Cleared ${money(total.cleared, n.currency)}`,
		children: [
			{
				type: "table",
				id: "accounts",
				columns: [
					{ key: "name", title: "Account", grow: true, minWidth: 160 },
					{ key: "type", title: "Type", width: 120, optional: true },
					{ key: "cleared", title: "Cleared", align: "right", width: 130, optional: true },
					{ key: "balance", title: "Balance", align: "right", width: 130 },
				],
				actions: ui.rowActions("accounts"),
				rows: shown.map((a) => accountRow(m, a, n, ctx, balances)),
				empty: filtered
					? { title: "Nothing matches", description: "Try other words, or clear the filters.", icon: "search" }
					: archived
						? { title: "Nothing archived", icon: "archive" }
						: { title: "No accounts yet", description: "Your checking and savings accounts, credit cards, cash and loans, each with what was in it when you start.", icon: "landmark" },
			},
		],
		...(draft?.dialog === "account-new" && { dialog: accountDialog(draft, n) }),
		...(draft?.dialog === "transaction-new" && { dialog: transactionDialog(draft, n) }),
	};
}

// ── Payees ──────────────────────────────────────────────────────────────

function payeeRow(m: Money, p: Payee, n: Names, ctx: Context, transactions: Transaction[]): Row {
	return ui.row("payees", {
		id: String(p.id),
		cells: {
			name: { text: p.name, icon: "store" },
			category: p.category !== null ? (n.categories.get(p.category) ?? null) : null,
			count: transactions.length,
			last: transactions[0] ? dateWords(transactions[0].date) : null,
		},
		pane: [
			ui.form("payee", {
				appearance: "inline",
				values: { name: p.name, category: idText(p.category), notes: p.notes },
				fields: { name: { heading: true, placeholder: "Name" }, category: { placeholder: "None" }, notes: { markdown: true, placeholder: "Who they are, account numbers" } },
			}),
			recentCard(m, transactions, n, ctx, "Transactions", "No transactions with them yet."),
			...history(ctx, p.id, p.created),
		],
	});
}

function payeeDialog(d: PayeeDraft) {
	return ui.dialog("payee-new", {
		submit: { label: "Save" },
		children: [...errorText(d.error), ui.form("payee-draft", { values: { name: d.name, category: d.category, notes: d.notes }, fields: { name: { placeholder: "Greenleaf Market, Employer Ltd…", autofocus: true }, category: { placeholder: "None" }, notes: { markdown: true } } })],
	});
}

export function payeesPage(m: Money, view: View, ctx: Context, draft: Draft | undefined): Node {
	const n = namesOf(m);
	const byPayee = new Map<number, Transaction[]>();
	for (const t of m.transactions()) if (t.payee !== null) byPayee.set(t.payee, [...(byPayee.get(t.payee) ?? []), t]);
	const shown = m.payees().filter((p) => words(view.search).every((w) => `${p.name}\n${p.category !== null ? n.categories.get(p.category) : ""}\n${p.notes}`.toLowerCase().includes(w)));
	return {
		type: "page",
		search: { placeholder: "Search payees" },
		actions: ui.toolbar(PAYEES),
		summary: plural(shown.length, "payee"),
		children: [
			{
				type: "table",
				id: "payees",
				columns: [
					{ key: "name", title: "Payee", grow: true, minWidth: 160 },
					{ key: "category", title: "Default category", width: 180, optional: true },
					{ key: "count", title: "Transactions", align: "right", width: 110, optional: true },
					{ key: "last", title: "Last", width: 120, optional: true },
				],
				actions: ui.rowActions("payees"),
				rows: shown.map((p) => payeeRow(m, p, n, ctx, byPayee.get(p.id) ?? [])),
				empty: view.search.trim() ? { title: "Nothing matches", description: "Try other words.", icon: "search" } : { title: "No payees yet", description: "Who money goes to or comes from. Typing a new name in a transaction's Payee adds one.", icon: "store" },
			},
		],
		...(draft?.dialog === "payee-new" && { dialog: payeeDialog(draft) }),
	};
}

// ── Settings ────────────────────────────────────────────────────────────

function categoryRow(m: Money, c: Category, labels: Map<number, string>, used: number, siblings: Category[]): Row {
	const at = siblings.findIndex((x) => x.id === c.id);
	const top = c.parent === null;
	const children = top ? m.childrenOf(c.id).length : 0;
	return ui.row("categories", {
		id: String(c.id),
		group: [{ id: c.type, label: c.type === "income" ? "Income" : "Expenses", icon: c.type === "income" ? "trending-up" : "trending-down" }],
		facts: categoryFacts(used > 0, at === 0, at === siblings.length - 1),
		cells: {
			name: { text: c.name, icon: top ? (children ? "folder" : "tag") : "corner-down-right" },
			group: top ? (children ? { text: plural(children, "category", "categories"), tone: "muted" } : null) : (labels.get(c.parent!)?.split(": ")[0] ?? null),
			count: used,
		},
	});
}

function categoryDialog(m: Money, d: CategoryDraft) {
	const editing = d.id !== undefined ? m.category(d.id) : undefined;
	return ui.dialog("category", {
		values: { title: editing ? `Edit ${editing.name}` : "New category" },
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("category-draft", {
				values: { name: d.name, type: d.type, parent: d.parent },
				fields: { name: { placeholder: "Groceries, Childcare, Bonus…", autofocus: true }, parent: { placeholder: "None: a top-level category", description: "A group holds categories of its type, one level deep." } },
			}),
		],
	});
}

function categoryMoveDialog(m: Money, d: CategoryMoveDraft) {
	const c = m.category(d.id);
	const uses = m.categoryUses(d.id);
	const what = [uses.transactions.length ? plural(uses.transactions.length, "transaction") : "", uses.payees.length ? plural(uses.payees.length, "payee") : ""].filter(Boolean).join(" and ");
	return ui.dialog("category-delete", {
		values: { name: c?.name ?? "category" },
		submit: { label: "Delete", tone: "destructive" },
		children: [
			...errorText(d.error),
			{ type: "text", text: `${what || "Nothing"} ${uses.transactions.length + uses.payees.length === 1 ? "uses" : "use"} ${c?.name ?? "it"}: choose the category they move to, or none.${c && m.childrenOf(c.id).length ? " The categories in it come out of the group." : ""}`, tone: "muted" },
			ui.form("category-move", { values: { to: d.to }, fields: { to: { placeholder: "No category" } } }),
		],
	});
}

export function settingsPage(m: Money, draft: Draft | undefined): Node {
	const categories = m.categories();
	const labels = m.categoryLabels(categories);
	const uses = new Map<number, number>();
	for (const t of m.transactions()) if (t.category !== null) uses.set(t.category, (uses.get(t.category) ?? 0) + 1);
	for (const p of m.payees()) if (p.category !== null) uses.set(p.category, (uses.get(p.category) ?? 0) + 1);
	const c = m.currency();
	return {
		type: "page",
		summary: `${c.code} · ${plural(categories.length, "category", "categories")}`,
		children: [
			ui.form("currency", {
				title: "Currency",
				description: "Every amount in Money is in this currency.",
				values: { currency: c.code },
				fields: { currency: { placeholder: "USD, EUR, GBP…", description: `${c.name}: ${c.digits === 0 ? "whole units" : `${c.digits} decimals`}. Once amounts are kept, only a currency with as many decimals can take its place.` } },
			}),
			{
				type: "card",
				id: "categories",
				title: "Categories",
				description: "What money comes in for and goes out on, in the order choices list them. A group holds categories of its type, one level deep.",
				actions: [ui.action("new-category")],
				children: [
					{
						type: "table",
						id: "categories",
						columns: [
							{ key: "name", title: "Category", grow: true, minWidth: 160 },
							{ key: "group", title: "Group", width: 150, optional: true },
							{ key: "count", title: "Used", align: "right", width: 70 },
						],
						actions: ui.rowActions("categories"),
						rows: categories.map((x) => categoryRow(m, x, labels, uses.get(x.id) ?? 0, m.siblings(x))),
						empty: { title: "No categories", icon: "tag" },
					},
				],
			},
		],
		...(draft?.dialog === "category" && { dialog: categoryDialog(m, draft) }),
		...(draft?.dialog === "category-delete" && { dialog: categoryMoveDialog(m, draft) }),
	};
}
