// How Money's screens look, all drawn from the declaration (declared.ts) so they can't drift from
// what agents are told, with every label from labels.ts and every amount and date in the home
// currency's format: Journal entries (each seen from one financial account, its other postings and
// attribution), Financial accounts (by chart, with balances), Counterparties, Monetary obligations
// (outstanding and status, derived) and Settings (currency, charts, ledger accounts).
import type { Context, Dialog, Node, Row, View } from "@toolbelt/sdk";
import { existsSync } from "node:fs";
import { accountFacts, ACCOUNTS, ARCHIVED, chartFacts, COUNTERPARTIES, DATE_RANGES, expectedFacts, ledgerFacts, OBLIGATIONS, obligationFacts, TRANSACTIONS, transactionFacts, ui, UNCLASSIFIED, UPCOMING } from "./declared";
import { ACCOUNT_KIND_LABELS, DIRECTION_LABELS, L, LEDGER_TYPE_LABELS, N, STATUS_LABELS } from "./labels";
import { accountKind, amountText, dateWords, fileName, HORIZON_DAYS, isCategoryType, kindLabel, LEDGER_TYPES, localDate, money, monthWords, type Account, type AccountKind, type Chart, type Counterparty, type Currency, type Doc, type Entry, type Expected, type Ledger, type Money, type Obligation, type Portion, type Posting } from "./model";
import type { World } from "./world";

// ── drafts ──────────────────────────────────────────────────────────────

/** New transaction's draft: the account's id, the counterparty's name, a category id ("" none), World ids, until Save. */
export type TransactionDraft = { dialog: "transaction-new"; account: string; counterparty: string; amount: string; date: string; category: string; subject: string; context: string; cleared: boolean; notes: string; error?: string };
export type TransferDraft = { dialog: "transfer-new"; from: string; to: string; amount: string; date: string; notes: string; error?: string };
/** A split's draft on the entry seen from posting `from`: Add split, or Edit split (`key`). */
export type SplitDraft = { dialog: "split-new" | "split-edit"; entry: number; from: number; key?: number; ledger: string; amount: string; memo: string; subject: string; context: string; portions: boolean; error?: string };
/** A portion's draft: Attribution (edit portion `index`) or Split off part (from portion `index`). */
export type PortionDraft = { dialog: "portion-edit" | "portion-split"; entry: number; posting: number; index: number; amount: string; subject: string; context: string; classified: boolean; error?: string };
export type SettleEntryDraft = { dialog: "settle-entry"; entry: number; obligation: string; amount: string; error?: string };
export type SettleObligationDraft = { dialog: "settle-obligation"; obligation: number; posting: string; amount: string; error?: string };
/** Add receipt or Add document (on an entry or an obligation), or Edit (with the document's id). */
export type DocumentDraft = { dialog: "document-new" | "document-edit"; entry?: number; obligation?: number; document?: number; path: string; title: string; notes: string; error?: string };
export type AccountDraft = { dialog: "account-new"; name: string; kind: AccountKind; chart: string; opening: string; opened: string; arrangement: string; notes: string; error?: string };
export type CounterpartyDraft = { dialog: "counterparty-new"; name: string; ledger: string; subject: string; notes: string; error?: string };
export type ObligationDraft = { dialog: "obligation-new"; direction: "receivable" | "payable"; chart: string; counterparty: string; reference: string; amount: string; due: string; context: string; notes: string; error?: string };
export type AdjustmentDraft = { dialog: "adjustment-new"; obligation: number; amount: string; date: string; reason: string; error?: string };
export type ChartDraft = { dialog: "chart"; id?: number; name: string; entity: string; entityName: string; error?: string };
export type LedgerDraft = { dialog: "ledger"; id?: number; chart: string; name: string; type: "income" | "expense"; parent: string; fixed: boolean; error?: string };
export type LedgerMoveDraft = { dialog: "ledger-delete"; id: number; to: string; error?: string };
export type Draft =
	| TransactionDraft
	| TransferDraft
	| SplitDraft
	| PortionDraft
	| SettleEntryDraft
	| SettleObligationDraft
	| DocumentDraft
	| AccountDraft
	| CounterpartyDraft
	| ObligationDraft
	| AdjustmentDraft
	| ChartDraft
	| LedgerDraft
	| LedgerMoveDraft;

export const transactionDraft = (today: string, account = ""): TransactionDraft => ({ dialog: "transaction-new", account, counterparty: "", amount: "", date: today, category: "", subject: "", context: "", cleared: false, notes: "" });
export const transferDraft = (today: string, from = "", to = ""): TransferDraft => ({ dialog: "transfer-new", from, to, amount: "", date: today, notes: "" });
export const accountDraft = (today: string, chart: string): AccountDraft => ({ dialog: "account-new", name: "", kind: "checking", chart, opening: "", opened: today, arrangement: "", notes: "" });
export const counterpartyDraft = (): CounterpartyDraft => ({ dialog: "counterparty-new", name: "", ledger: "", subject: "", notes: "" });
export const obligationDraft = (chart: string, due: string): ObligationDraft => ({ dialog: "obligation-new", direction: "receivable", chart, counterparty: "", reference: "", amount: "", due, context: "", notes: "" });

/** How many transactions a drawer lists; the rest are on Transactions. */
export const RECENT_SHOWN = 10;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const words = (search: string) => search.toLowerCase().split(/\s+/).filter(Boolean);
const history = (ctx: Context, row: number, created: number): Node[] =>
	ctx.capabilities.has("ui.history") ? [{ type: "card", title: "History", children: [{ type: "history", row: String(row), created }] }] : [];
const errorText = (error?: string): Node[] => (error ? [{ type: "text", text: error, tone: "danger" }] : []);
const idText = (id: number | string | null | undefined) => (id === null || id === undefined ? "" : String(id));
const muted = (text: string) => ({ text, tone: "muted" as const });
/** Placeholder amounts are written in cents: this many minor units make one of the home currency's cents. */
const scale = (n: Pick<Names, "currency">) => 10 ** (n.currency.digits - 2);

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

// ── what a render needs ─────────────────────────────────────────────────

/** Everything a page needs to draw names, computed once per render. */
export type Names = {
	m: Money;
	w: World;
	currency: Currency;
	accounts: Map<number, Account>;
	byLedger: Map<number, Account>;
	labels: Map<number, string>;
	counterparties: Map<number, Counterparty>;
	charts: Map<number, Chart>;
	portions: Map<string, Portion[]>;
	/** The obligations still owed, for settlement suggestions. */
	open: Obligation[];
	/** World's schedules left out for their currency, by name. */
	otherCurrency: string[];
};
export const namesOf = (m: Money, w: World): Names => {
	const accounts = m.accounts();
	return {
		m,
		w,
		currency: m.currency(),
		accounts: new Map(accounts.map((a) => [a.id, a])),
		byLedger: new Map(accounts.map((a) => [a.ledger, a])),
		labels: m.ledgerLabels(),
		counterparties: new Map(m.counterparties().map((c) => [c.id, c])),
		charts: new Map(m.charts().map((c) => [c.id, c])),
		portions: m.allPortions(),
		open: m.obligations().filter((o) => !o.void && m.outstanding(o) > 0),
		otherCurrency: [],
	};
};

/** A ledger account as a split names it: an account by its name, uncategorized as none, a category by its label in its chart. */
const ledgerWords = (n: Names, ledger: number) => {
	const a = n.byLedger.get(ledger);
	if (a) return L.accountChoice(a.name);
	if (n.m.isUncategorized(ledger)) return L.noCategory;
	return n.m.ledgerLabel(ledger);
};
const chartName = (n: Names, id: number) => n.charts.get(id)?.name ?? "—";
/** A chart's reporting entity as it reads now: World's name, else the one last seen or kept. */
export const entityWords = (n: Pick<Names, "w">, c: Chart) => (c.entity !== null ? n.w.name(c.entity, c.entityName) : c.entityName);

/** A portion as it reads: its subject and context, or Unclassified. */
export function portionWords(n: Names, p: Portion): string {
	const parts = [p.subject !== null ? n.w.name(p.subject, p.subjectName) : "", p.context !== null ? n.w.name(p.context, p.contextName) : ""].filter(Boolean);
	return parts.length ? parts.join(" · ") : p.unclassified ? L.unclassified : L.general;
}

/** An entry seen from one of its postings on the register. */
export type Seen = { entry: Entry; posting: Posting; account: Account };
const portionsOf = (n: Names, e: Entry, p: Posting) => n.portions.get(`${e.id}:${p.key}`) ?? [{ amount: p.amount, subject: null, subjectName: "", context: null, contextName: "", unclassified: true }];
/** The postings of an entry to attribute: those on income and expense ledger accounts. */
const categoryPostings = (n: Names, e: Entry) => e.postings.filter((p) => isCategoryType(n.m.ledger(p.ledger)?.type));

/** How a transaction reads: its counterparty, or "Transfer to/from" the other account, else "No counterparty". */
export function transactionTitle(n: Names, s: Seen): string {
	const shape = n.m.shape(s.entry, n.byLedger);
	if (shape === "transfer") {
		const other = n.m.cashPostings(s.entry, n.byLedger).find((c) => c.posting.key !== s.posting.key);
		const name = other?.account.name ?? "—";
		return s.posting.amount < 0 ? L.transferTo(name) : L.transferFrom(name);
	}
	return s.entry.counterparty !== null ? (n.counterparties.get(s.entry.counterparty)?.name ?? L.noCounterparty) : L.noCounterparty;
}

/** An entry seen from the first of `accounts` it is on (the Account filter), else its own perspective. */
export function seenFrom(n: Names, e: Entry, accounts: number[] = []): Seen {
	const posting = n.m.perspective(e, accounts, n.byLedger);
	return { entry: e, posting, account: n.byLedger.get(posting.ledger)! };
}

/** Facts of an entry as seen. */
export function factsOf(n: Names, s: Seen) {
	const shape = n.m.shape(s.entry, n.byLedger);
	const cats = categoryPostings(n, s.entry);
	const one = shape === "simple" ? cats[0] : undefined;
	return transactionFacts({
		cleared: s.posting.cleared,
		transfer: shape === "transfer",
		split: shape === "split",
		cross: shape === "transfer" && n.m.crossChart(s.entry),
		portions: !!one && portionsOf(n, s.entry, one).length > 1,
		category: cats.length > 0,
		suggested: shape !== "transfer" && n.open.length > 0 && !!n.m.suggestSettlement(s.entry, n.open),
	});
}

/** The words a transaction is found by. */
function searchText(n: Names, s: Seen): string {
	const e = s.entry;
	const parts = [transactionTitle(n, s), e.notes, s.account.name, amountText(s.posting.amount, n.currency), money(s.posting.amount, n.currency)];
	for (const p of e.postings) {
		parts.push(p.memo, ledgerWords(n, p.ledger));
		for (const x of portionsOf(n, e, p)) parts.push(portionWords(n, x));
	}
	return parts.join("\n").toLowerCase();
}

/** The transactions a view shows: its search and filters applied, newest first, each seen from the filtered account. */
export function visibleTransactions(n: Names, view: Pick<View, "search" | "filters">): Seen[] {
	const { m } = n;
	const f = view.filters;
	const accounts = (f.account ?? []).map(Number);
	const ledgers = new Set(accounts.map((id) => n.accounts.get(id)?.ledger));
	const ranges = (f.date ?? []).map((o) => dateRange(o, m.today())).filter((r) => r !== undefined);
	// A group in the Category filter takes the categories in it.
	const categories = new Set((f.category ?? []).flatMap((id) => [Number(id), ...m.childrenOf(Number(id)).map((c) => c.id)]));
	const counterparties = new Set((f.counterparty ?? []).map(Number));
	const unclassifiedOnly = (f.attribution ?? []).includes(UNCLASSIFIED);
	const w = words(view.search);
	return m
		.entries()
		.filter((e) => n.m.cashPostings(e, n.byLedger).length > 0)
		.filter((e) => !accounts.length || e.postings.some((p) => ledgers.has(p.ledger)))
		.filter((e) => !categories.size || e.postings.some((p) => categories.has(p.ledger)))
		.filter((e) => !counterparties.size || (e.counterparty !== null && counterparties.has(e.counterparty)))
		.filter((e) => !ranges.length || ranges.some(([a, b]) => e.date >= a && e.date <= b))
		.filter((e) => !unclassifiedOnly || m.unclassifiedIn(e, n.portions))
		.map((e) => seenFrom(n, e, accounts))
		.filter((s) => !w.length || w.every((x) => searchText(n, s).includes(x)));
}

// ── Transactions ────────────────────────────────────────────────────────

/** An entry's or an obligation's documents: links to files where they are, each with whether it's there. */
function documentsCard(m: Money, docs: Doc[], title: string, list: "receipts" | "documents", action: "add-receipt" | "add-document", empty: string): Node {
	return {
		type: "card",
		title,
		actions: [ui.action(action)],
		children: !docs.length
			? [{ type: "text", text: empty, tone: "muted" }]
			: [
					{
						type: "list",
						id: list,
						of: list,
						items: docs.map((d) => {
							const file = m.filePath(d);
							const there = existsSync(file);
							return { id: String(d.id), title: d.title, subtitle: m.shownPath(d), icon: there ? `file:${file}` : "file-x", ...(!there && { meta: "File missing" }), actions: ui.itemActions(list) };
						}),
					},
				],
	};
}

/** The entry's other postings, seen from the account (amounts in its sign: they add up to its amount). */
function splitsCard(n: Names, s: Seen, facts: ReturnType<typeof factsOf>): Node {
	const others = s.entry.postings.filter((p) => p.key !== s.posting.key);
	const myChart = s.account.chart;
	return {
		type: "card",
		title: N.Postings,
		actions: [ui.action("add-split"), ...(facts.split || facts.portions || !facts.category ? [] : [ui.action("split-attribution")])],
		children: facts.split
			? [
					{
						type: "list",
						id: "splits",
						of: "splits",
						items: others.map((p) => {
							const chart = n.m.ledger(p.ledger)?.chart ?? myChart;
							const ps = portionsOf(n, s.entry, p);
							const sub = [p.memo, chart !== myChart ? chartName(n, chart) : "", isCategoryType(n.m.ledger(p.ledger)?.type) ? (ps.length > 1 ? plural(ps.length, N.portion, N.portions) : portionWords(n, ps[0])) : ""].filter(Boolean).join(" · ");
							return { id: String(p.key), title: ledgerWords(n, p.ledger), ...(sub && { subtitle: sub }), meta: money(-p.amount, n.currency, true), icon: n.byLedger.has(p.ledger) ? "arrow-left-right" : "tag", actions: ui.itemActions("splits") };
						}),
					},
				]
			: [{ type: "text", text: `One income or expense ${N.ledger}. Add a ${N.posting} to divide it, or split off part of its ${N.attribution}.`, tone: "muted" }],
	};
}

/** Every portion of every income and expense posting: what each part was for. */
function attributionCard(n: Names, s: Seen, facts: ReturnType<typeof factsOf>): Node {
	const cats = categoryPostings(n, s.entry);
	return {
		type: "card",
		title: N.Attribution,
		description: `What each part was for, from World: a ${N.Subject.toLowerCase()}, and a ${N.Context.toLowerCase()}: ${N.contextIs} it was part of.`,
		children: [
			{
				type: "list",
				id: "portions",
				of: "portions",
				items: cats.flatMap((p) =>
					portionsOf(n, s.entry, p).map((x, i) => ({
						id: `${p.key}:${i}`,
						title: portionWords(n, x),
						...(facts.split && { subtitle: ledgerWords(n, p.ledger) }),
						meta: money(-x.amount, n.currency, true),
						icon: x.unclassified ? "circle-dashed" : x.subject !== null ? "box" : x.context !== null ? "handshake" : "circle-check",
						...(x.unclassified && { tone: "muted" as const }),
						actions: ui.itemActions("portions"),
					})),
				),
			},
		],
	};
}

function settlesCard(n: Names, s: Seen, ctx: Context, facts: ReturnType<typeof factsOf>): Node {
	const list = n.m.settlementsOfEntry(s.entry.id);
	const hit = facts.suggested ? n.m.suggestSettlement(s.entry, n.open) : undefined;
	const o = hit?.obligation;
	return {
		type: "card",
		title: L.settles,
		actions: [...(hit ? [ui.action("settle-suggested")] : []), ui.action("settle-transaction")],
		children: o
			? [{ type: "text", text: `${L.suggested} ${n.m.obligationTitle(o)}${o.context !== null ? ` (${n.w.name(o.context, o.contextName)})` : ""}: ${money(n.m.outstanding(o), n.currency)} ${L.due.toLowerCase()} ${dateWords(o.due, n.currency)}.` }]
			: !list.length
			? [{ type: "text", text: `Paid an invoice or a bill? Settle the ${N.obligation} with it.`, tone: "muted" }]
			: [
					{
						type: "list",
						id: "settles",
						of: "settles",
						items: list.map((x) => {
							const o = n.m.obligation(x.obligation)!;
							return { id: String(x.id), title: n.m.obligationTitle(o), subtitle: `${STATUS_LABELS[n.m.status(o)]} · ${L.due} ${dateWords(o.due, n.currency)}`, meta: money(x.amount, n.currency), icon: "badge-check", actions: ui.itemActions("settles") };
						}),
						...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-obligation") }),
					},
				],
	};
}

function transactionRow(n: Names, s: Seen, ctx: Context, running?: Map<number, number>, receipts = 0): Row {
	const { m, currency: c } = n;
	const e = s.entry;
	const facts = factsOf(n, s);
	const shape = m.shape(e, n.byLedger);
	const cats = categoryPostings(n, e);
	const other = e.postings.find((p) => p.key !== s.posting.key)!;
	const settles = m.settlementsOfEntry(e.id).length;
	let form: Node;
	if (facts.transfer) {
		const cash = m.cashPostings(e, n.byLedger);
		const out = cash.find((x) => x.posting.amount < 0)!;
		const into = cash.find((x) => x.posting.amount > 0)!;
		const counters = m.counterPostings(e, n.byLedger);
		form = ui.form("transfer", {
			appearance: "inline",
			facts,
			values: {
				from: String(out.account.id),
				to: String(into.account.id),
				amount: amountText(Math.abs(s.posting.amount), c),
				date: e.date,
				...(facts.cross && { fromBooked: idText(counters.get(out.account.chart)?.ledger), toBooked: idText(counters.get(into.account.chart)?.ledger) }),
				cleared: s.posting.cleared,
				notes: e.notes,
			},
			fields: {
				cleared: { description: `Cleared in ${s.account.name}` },
				notes: { markdown: true },
				...(facts.cross && { fromBooked: { description: `In ${chartName(n, out.account.chart)}'s books` }, toBooked: { description: `In ${chartName(n, into.account.chart)}'s books` } }),
			},
		});
	} else {
		const one = shape === "simple" ? cats[0] : undefined;
		const portion = one ? portionsOf(n, e, one)[0] : undefined;
		form = ui.form("transaction", {
			appearance: "inline",
			facts,
			values: {
				counterparty: e.counterparty !== null ? (n.counterparties.get(e.counterparty)?.name ?? "") : "",
				amount: amountText(s.posting.amount, c),
				date: e.date,
				...(!facts.split && { category: m.isUncategorized(other.ledger) ? "" : String(other.ledger) }),
				...(!facts.split && !facts.portions && { subject: idText(portion?.subject), context: idText(portion?.context), classified: !!portion && !portion.unclassified }),
				account: String(s.account.id),
				cleared: s.posting.cleared,
				notes: e.notes,
			},
			fields: {
				counterparty: { placeholder: L.noCounterparty },
				amount: { description: facts.split ? `Negative: money out. The ${N.postings} add up to it.` : "Negative: money out" },
				...(!facts.split && { category: { placeholder: L.noCategory } }),
				...(!facts.split && !facts.portions && { subject: { placeholder: n.w.connected() ? "Nothing in particular" : "World isn't connected" }, context: { placeholder: "None" } }),
				notes: { markdown: true, placeholder: "What it was, who it was with" },
			},
		});
	}
	const otherSide = facts.transfer ? m.cashPostings(e, n.byLedger).find((x) => x.posting.key !== s.posting.key) : undefined;
	const marks = [...(s.posting.cleared ? [{ icon: "circle-check", tooltip: L.cleared }] : []), ...(receipts ? [{ icon: "paperclip", tooltip: plural(receipts, N.document, N.documents) }] : []), ...(settles ? [{ icon: "file-check", tooltip: `${L.settles} ${plural(settles, N.obligation, N.obligations)}` }] : [])];
	const categoryCell = facts.transfer
		? muted(facts.cross ? `${N.Transfer} · ${chartName(n, otherSide!.account.chart)}` : N.Transfer)
		: facts.split
			? muted(L.splitCount(e.postings.length - 1))
			: m.isUncategorized(other.ledger)
				? muted(L.noCategory)
				: m.ledgerLabel(other.ledger);
	return ui.row("transactions", {
		id: String(e.id),
		group: [{ id: e.date.slice(0, 7), label: monthWords(e.date, n.currency), icon: "calendar" }],
		facts,
		cells: {
			counterparty: { text: transactionTitle(n, s), icon: facts.transfer ? "arrow-left-right" : facts.split ? "split" : "receipt", ...(e.counterparty === null && !facts.transfer && { tone: "muted" as const }), ...(marks.length && { marks }) },
			category: categoryCell,
			account: s.account.name,
			date: dateWords(e.date, n.currency),
			amount: { text: money(s.posting.amount, c, true), ...(s.posting.amount > 0 && { tone: "success" as const }) },
			...(running && { balance: money(running.get(e.id) ?? 0, c) }),
		},
		pane: [
			form,
			...(otherSide
				? [
						{
							type: "card",
							title: L.otherSide,
							children: [
								{
									type: "list",
									id: "transfer",
									items: [{ id: String(e.id), title: otherSide.account.name, subtitle: [otherSide.posting.cleared ? L.cleared : `Not ${L.cleared.toLowerCase()}`, ...(facts.cross ? [chartName(n, otherSide.account.chart)] : [])].join(" · "), meta: money(otherSide.posting.amount, c, true), icon: accountKind(otherSide.account.kind).icon }],
								},
							],
						} satisfies Node,
					]
				: []),
			...(!facts.transfer ? [splitsCard(n, s, facts)] : []),
			...(cats.length && (facts.split || facts.portions) ? [attributionCard(n, s, facts)] : []),
			...(!facts.transfer ? [settlesCard(n, s, ctx, facts)] : []),
			documentsCard(m, m.documentsOf({ entry: e.id }), N.Documents, "receipts", "add-receipt", "Link a receipt or an invoice where it is: Money never copies it."),
			...history(ctx, e.id, e.created),
		],
	});
}

function transactionDialog(d: TransactionDraft, n: Names) {
	return ui.dialog("transaction-new", {
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("transaction-draft", {
				values: { account: d.account, counterparty: d.counterparty, amount: d.amount, date: d.date, category: d.category, subject: d.subject, context: d.context, cleared: d.cleared, notes: d.notes },
				fields: {
					counterparty: { placeholder: `Choose or type a ${N.counterparty}…`, autofocus: true },
					amount: { placeholder: `${amountText(4_520 * scale(n), n.currency)} (${n.currency.code})`, description: `Money out unless the ${N.ledger} is income; "+" for money in, "-" for out.` },
					category: { placeholder: L.noCategory },
					subject: { placeholder: n.w.connected() ? "Nothing in particular" : "World isn't connected" },
					context: { placeholder: "None", description: L.contextHint },
					notes: { markdown: true },
				},
			}),
		],
	});
}

function transferDialog(d: TransferDraft, n: Names) {
	const from = n.accounts.get(Number(d.from));
	const to = n.accounts.get(Number(d.to));
	const cross = from && to && from.chart !== to.chart;
	return ui.dialog("transfer-new", {
		submit: { label: L.save },
		...(cross && { description: `Between ${chartName(n, from.chart)} and ${chartName(n, to.chart)}: each books it as Between charts. Change that in its drawer (a salary: Salaries and Salary).` }),
		children: [...errorText(d.error), ui.form("transfer-draft", { values: { from: d.from, to: d.to, amount: d.amount, date: d.date, notes: d.notes }, fields: { amount: { placeholder: `${amountText(50_000 * scale(n), n.currency)} (${n.currency.code})`, autofocus: true }, notes: { markdown: true } } })],
	});
}

function splitDialog(d: SplitDraft, n: Names) {
	return ui.dialog(d.dialog, {
		facts: { ...(d.portions && { portions: true }) },
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("split-draft", {
				facts: { ...(d.portions && { portions: true }) },
				values: { ledger: d.ledger, amount: d.amount, memo: d.memo, ...(!d.portions && { subject: d.subject, context: d.context }) },
				fields: { ledger: { placeholder: `A ${N.ledger}, or a ${N.account}…`, autofocus: d.dialog === "split-new" }, amount: { placeholder: `${amountText(3_000 * scale(n), n.currency)} (${n.currency.code})`, description: `Unsigned: money out of the ${N.account} for it; "+" for money in.` }, ...(!d.portions && { subject: { placeholder: "Nothing in particular" }, context: { placeholder: "None", description: L.contextHint } }) },
			}),
		],
	});
}

function portionDialog(d: PortionDraft, n: Names) {
	return ui.dialog(d.dialog, {
		submit: { label: L.save },
		...(d.dialog === "portion-split" && { description: `The part split off comes out of the ${N.portion} it splits.` }),
		children: [
			...errorText(d.error),
			ui.form("portion-draft", {
				values: { amount: d.amount, subject: d.subject, context: d.context, classified: d.classified },
				fields: { amount: { placeholder: n.currency.code, autofocus: d.dialog === "portion-split" }, subject: { placeholder: "Nothing in particular" }, context: { placeholder: "None", description: L.contextHint }, classified: { description: "Off: nobody has said yet." } },
			}),
		],
	});
}

/** An open obligation as settling choices name it: its title, due day and what's outstanding. */
export const obligationChoice = (n: Names, o: Obligation) => `${n.m.obligationTitle(o)} · due ${dateWords(o.due, n.currency)} · ${money(n.m.outstanding(o), n.currency)}`;
/** A cash posting as settling choices name it: its day, title, amount and account. */
export const postingChoice = (n: Names, c: { entry: Entry; posting: Posting; account: Account }) => `${dateWords(c.entry.date, n.currency)} · ${transactionTitle(n, c)} · ${money(c.posting.amount, n.currency, true)} · ${c.account.name}`;

/** Whether a cash posting can pay an obligation: its chart, money in for a receivable and out for a payable. */
const pays = (n: Names, o: Obligation, c: { posting: Posting; account: Account }) => c.account.chart === o.chart && Math.sign(c.posting.amount) === (n.m.direction(o) === "receivable" ? 1 : -1);

/** The open obligations, as the `open-obligations` vocabulary and settling dialogs list them. */
export function openObligations(n: Names) {
	return n.m.obligations().filter((o) => !o.void && n.m.outstanding(o) > 0).map((o) => ({ id: String(o.id), label: obligationChoice(n, o), obligation: o }));
}

/**
 * The cash postings that could settle an open obligation (newest first, at most 400), as the
 * `settle-postings` vocabulary and settling dialogs list them, by "entry:posting".
 */
export function settlePostings(n: Names) {
	const open = openObligations(n).map((x) => x.obligation);
	const byLedger = n.m.accountsByLedger();
	const labels = new Set<string>();
	const out: { id: string; label: string; entry: Entry; posting: Posting; account: Account }[] = [];
	for (const entry of n.m.entries()) {
		for (const c of n.m.cashPostings(entry, byLedger)) {
			if (out.length >= 400) return out;
			if (n.m.capacity(entry.id, c.posting.key) <= 0 || !open.some((o) => pays(n, o, c))) continue;
			let label = postingChoice(n, { entry, posting: c.posting, account: c.account });
			if (labels.has(label)) label = `${label} (${entry.id})`;
			labels.add(label);
			out.push({ id: `${entry.id}:${c.posting.key}`, label, entry, posting: c.posting, account: c.account });
		}
	}
	return out;
}

function settleEntryDialog(d: SettleEntryDraft, n: Names) {
	// Every open obligation (the vocabulary), those this entry's money can settle first.
	const e = n.m.entry(d.entry);
	const cash = e ? n.m.cashPostings(e).filter((c) => n.m.capacity(e.id, c.posting.key) > 0) : [];
	const all = openObligations(n);
	const fits = all.filter((x) => cash.some((c) => pays(n, x.obligation, c)));
	const options = [...fits, ...all.filter((x) => !fits.includes(x))].map((x) => ({ value: x.id, label: x.label }));
	return ui.dialog("settle-entry", {
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("settle-entry-draft", {
				values: { obligation: d.obligation, amount: d.amount },
				fields: { obligation: { options, placeholder: fits.length ? `Choose the ${N.obligation}…` : `No open ${N.obligation} this can settle` }, amount: { placeholder: `What's outstanding (${n.currency.code})` } },
			}),
		],
	});
}

function documentDialog(d: DocumentDraft) {
	const title = d.obligation !== undefined ? L.addDocumentTitle : L.addReceipt;
	return ui.dialog(d.dialog, {
		...(d.dialog === "document-new" && { values: { title } }),
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("document-draft", {
				values: { path: d.path, title: d.title, notes: d.notes },
				fields: { path: { placeholder: d.obligation !== undefined ? "~/Documents/Invoices/INV-2231.pdf" : "~/Documents/Receipts/Groceries.pdf", autofocus: d.dialog === "document-new" }, title: { placeholder: d.path.trim() ? fileName(d.path.trim()) : "The file's name" } },
			}),
		],
	});
}

/** The dialogs Transactions shows. */
function transactionDialogs(draft: Draft | undefined, n: Names): { dialog?: Dialog } {
	if (draft?.dialog === "transaction-new") return { dialog: transactionDialog(draft, n) };
	if (draft?.dialog === "transfer-new") return { dialog: transferDialog(draft, n) };
	if (draft?.dialog === "split-new" || draft?.dialog === "split-edit") return { dialog: splitDialog(draft, n) };
	if (draft?.dialog === "portion-edit" || draft?.dialog === "portion-split") return { dialog: portionDialog(draft, n) };
	if (draft?.dialog === "settle-entry") return { dialog: settleEntryDialog(draft, n) };
	if (draft?.dialog === "document-new" || draft?.dialog === "document-edit") return { dialog: documentDialog(draft) };
	return {};
}

export function transactionsPage(n: Names, view: View, ctx: Context, draft: Draft | undefined): Node {
	const { m, currency: c } = n;
	const all = m.entries();
	const shown = visibleTransactions(n, view);
	const only = (view.filters.account ?? []).length === 1 ? n.accounts.get(Number(view.filters.account![0])) : undefined;
	const running = only ? m.runningBalances(only.id) : undefined;
	const receipts = m.receiptCounts();
	// Money in and out of what's shown: a transfer between two accounts moves nothing, unless one is filtered.
	const counted = shown.filter((s) => !(m.shape(s.entry, n.byLedger) === "transfer" && !only));
	const into = counted.filter((s) => s.posting.amount > 0).reduce((t, s) => t + s.posting.amount, 0);
	const out = counted.filter((s) => s.posting.amount < 0).reduce((t, s) => t + s.posting.amount, 0);
	const balance = only ? m.balance(only.id) : undefined;
	const summary = [plural(shown.length, N.entry, N.entries), ...(balance ? [`${L.balance} ${money(balance.balance, c)}`, `${L.cleared} ${money(balance.cleared, c)}`] : [`In ${money(into, c)}`, `Out ${money(out, c)}`])].join(" · ");
	const count = (keys: (e: Entry) => (number | null)[]) => {
		const counts = new Map<string, number>();
		for (const e of all) for (const k of new Set(keys(e))) if (k !== null) counts.set(String(k), (counts.get(String(k)) ?? 0) + 1);
		return Object.fromEntries([...counts].map(([k, v]) => [k, { count: v }]));
	};
	const today = m.today();
	const dateCounts = Object.fromEntries(DATE_RANGES.map((r) => [r.value, { count: all.filter((e) => { const [a, b] = dateRange(r.value, today)!; return e.date >= a && e.date <= b; }).length }]));
	const filtered = !!view.search.trim() || Object.values(view.filters).some((v) => v.length);
	const unclassifiedCount = all.filter((e) => m.unclassifiedIn(e, n.portions)).length;
	return {
		type: "page",
		search: { placeholder: `Search ${N.entries}` },
		actions: ui.toolbar(TRANSACTIONS),
		filters: [
			ui.filter(TRANSACTIONS, "account", { options: count((e) => e.postings.map((p) => n.byLedger.get(p.ledger)?.id ?? null)) }),
			ui.filter(TRANSACTIONS, "category", { options: count((e) => e.postings.flatMap((p) => [p.ledger, m.ledger(p.ledger)?.parent ?? null])) }),
			ui.filter(TRANSACTIONS, "counterparty", { options: count((e) => [e.counterparty]) }),
			ui.filter(TRANSACTIONS, "date", { options: dateCounts }),
			ui.filter(TRANSACTIONS, "attribution", { options: { [UNCLASSIFIED]: { count: unclassifiedCount } } }),
		],
		summary,
		children: [
			...(!n.accounts.size ? [{ type: "text", text: `Add a ${N.account} on ${N.Accounts} first: every ${N.entry} is on one.`, tone: "muted" } satisfies Node] : []),
			{
				type: "table",
				id: "transactions",
				columns: [
					{ key: "counterparty", title: L.counterparty, grow: true, minWidth: 200 },
					{ key: "category", title: L.category, width: 160, optional: true, priority: 9 },
					{ key: "account", title: L.account, width: 140, optional: true, priority: 10 },
					{ key: "date", title: L.date, width: 120 },
					{ key: "amount", title: L.amount, align: "right", width: 120 },
					...(running ? [{ key: "balance", title: L.balance, align: "right" as const, width: 120, optional: true }] : []),
				],
				actions: ui.rowActions("transactions"),
				rows: shown.map((s) => transactionRow(n, s, ctx, running, receipts.get(s.entry.id) ?? 0)),
				empty: filtered ? { title: "Nothing matches", description: "Try other words, or clear the filters.", icon: "search" } : { title: `No ${N.entries} yet`, description: `Press N to add what you spent or received, T to move money between ${N.accounts}.`, icon: "receipt" },
			},
		],
		...transactionDialogs(draft, n),
	};
}

// ── Accounts ────────────────────────────────────────────────────────────

/** A list of transactions, newest first, for an account's or a counterparty's drawer. */
function recentCard(n: Names, list: Seen[], ctx: Context, title: string, empty: string, actions: ReturnType<typeof ui.action>[] = [], description?: string): Node {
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
						items: shown.map((s) => {
							const shape = n.m.shape(s.entry, n.byLedger);
							const other = s.entry.postings.find((p) => p.key !== s.posting.key)!;
							const what = shape === "simple" ? ledgerWords(n, other.ledger) : shape === "split" ? L.splitCount(s.entry.postings.length - 1) : "";
							return { id: String(s.entry.id), title: transactionTitle(n, s), subtitle: [dateWords(s.entry.date, n.currency), what].filter(Boolean).join(" · "), meta: money(s.posting.amount, n.currency, true), icon: shape === "transfer" ? "arrow-left-right" : "receipt" };
						}),
						...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-transaction") }),
					},
					...(list.length > shown.length ? [{ type: "text" as const, text: `${plural(list.length - shown.length, "earlier one")} on ${N.Entries}.`, tone: "muted" as const }] : []),
				],
	};
}

function accountRow(n: Names, a: Account, ctx: Context, balances: ReturnType<Money["balances"]>): Row {
	const { m, currency: c } = n;
	const b = balances.get(a.id) ?? { balance: 0, cleared: 0, count: 0 };
	const kind = accountKind(a.kind);
	const facts = accountFacts(a, b.count > 0);
	const chart = n.charts.get(a.chart);
	return ui.row("accounts", {
		id: String(a.id),
		group: [{ id: String(a.chart), label: chart ? `${chart.name}` : "—", icon: "book-open" }],
		facts,
		cells: {
			name: { text: a.name, icon: kind.icon, ...(a.archived && { tone: "muted" as const }) },
			kind: kindLabel(a.kind),
			cleared: { text: money(b.cleared, c), ...(b.cleared < 0 && { tone: "danger" as const }) },
			balance: { text: money(b.balance, c), ...(b.balance < 0 && { tone: "danger" as const }) },
		},
		pane: [
			ui.form("account", {
				appearance: "inline",
				facts,
				values: { name: a.name, kind: a.kind, chart: String(a.chart), opening: amountText(m.opening(a.id), c), opened: a.opened, arrangement: idText(a.arrangement), notes: a.notes },
				fields: {
					name: { heading: true, placeholder: L.name },
					opening: { description: "Negative for what is owed" },
					chart: { description: b.count ? `It has ${N.entries}: it stays in this ${N.chart}.` : `Whose books it is in.` },
					arrangement: { placeholder: n.w.connected() ? "None" : a.arrangement !== null ? n.w.name(a.arrangement, a.arrangementName) : "World isn't connected" },
					notes: { markdown: true, placeholder: "Account number, branch, what it's for" },
				},
			}),
			{
				type: "stats",
				items: [
					{ label: L.balance, value: money(b.balance, c), ...(b.balance < 0 && { tone: "danger" as const }) },
					{ label: L.cleared, value: money(b.cleared, c), hint: b.balance === b.cleared ? "Everything cleared" : `${money(b.balance - b.cleared, c, true)} not cleared` },
				],
			},
			recentCard(n, m.entriesOf(a.id).map((e) => seenFrom(n, e, [a.id])), ctx, N.Entries, `No ${N.entries} yet. Filter ${N.Entries} by this ${N.account} to see its running balance.`, a.archived ? [] : [ui.action("account-transaction")], plural(b.count, N.entry, N.entries)),
			...history(ctx, a.id, a.created),
		],
	});
}

function accountDialog(d: AccountDraft, n: Names) {
	return ui.dialog("account-new", {
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("account-draft", {
				values: { name: d.name, kind: d.kind, chart: d.chart, opening: d.opening, opened: d.opened, arrangement: d.arrangement, notes: d.notes },
				fields: { name: { placeholder: "Everyday checking, Visa card, Wallet…", autofocus: true }, opening: { placeholder: `${amountText(0, n.currency)} (${n.currency.code})`, description: "What was in it on the day it opened; negative for what is owed." }, arrangement: { placeholder: "None" }, notes: { markdown: true } },
			}),
		],
	});
}

export function accountsPage(n: Names, view: View, ctx: Context, draft: Draft | undefined): Node {
	const { m, currency: c } = n;
	const all = [...n.accounts.values()];
	const balances = m.balances();
	const archived = (view.filters.archived ?? []).includes(ARCHIVED);
	const kinds = view.filters.kind ?? [];
	const charts = view.filters.chart ?? [];
	const pool = all.filter((a) => a.archived === archived);
	const shown = pool.filter((a) => (!kinds.length || kinds.includes(a.kind)) && (!charts.length || charts.includes(String(a.chart))) && words(view.search).every((w) => `${a.name}\n${kindLabel(a.kind)}\n${a.notes}\n${chartName(n, a.chart)}`.toLowerCase().includes(w)));
	const totals = m.chartTotals();
	const countBy = (key: (a: Account) => string) => Object.fromEntries([...new Set(pool.map(key))].map((k) => [k, { count: pool.filter((a) => key(a) === k).length }]));
	const filtered = !!view.search.trim() || kinds.length > 0 || charts.length > 0;
	const shownCharts = [...n.charts.values()].filter((ch) => shown.some((a) => a.chart === ch.id));
	const summary = archived ? plural(shown.length, `archived ${N.account}`, `archived ${N.accounts}`) : [plural(shown.length, N.account, N.accounts), ...shownCharts.map((ch) => `${ch.name} ${money(totals.get(ch.id)?.balance ?? 0, c)}`)].join(" · ");
	return {
		type: "page",
		search: { placeholder: `Search ${N.accounts}` },
		actions: ui.toolbar(ACCOUNTS),
		filters: [ui.filter(ACCOUNTS, "chart", { options: countBy((a) => String(a.chart)) }), ui.filter(ACCOUNTS, "kind", { options: countBy((a) => a.kind) }), ui.filter(ACCOUNTS, "archived")],
		summary,
		children: [
			{
				type: "table",
				id: "accounts",
				columns: [
					{ key: "name", title: L.account, grow: true, minWidth: 160 },
					{ key: "kind", title: L.kind, width: 120, optional: true },
					{ key: "cleared", title: L.cleared, align: "right", width: 130, optional: true },
					{ key: "balance", title: L.balance, align: "right", width: 130 },
				],
				actions: ui.rowActions("accounts"),
				rows: shown.map((a) => accountRow(n, a, ctx, balances)),
				empty: filtered
					? { title: "Nothing matches", description: "Try other words, or clear the filters.", icon: "search" }
					: archived
						? { title: "Nothing archived", icon: "archive" }
						: { title: `No ${N.accounts} yet`, description: "Your checking and savings accounts, credit cards, cash and loans, each with what was in it when you start.", icon: "landmark" },
			},
		],
		...(draft?.dialog === "account-new" && { dialog: accountDialog(draft, n) }),
		...(draft?.dialog === "transaction-new" && { dialog: transactionDialog(draft, n) }),
	};
}

// ── Counterparties ──────────────────────────────────────────────────────

function obligationsCard(n: Names, list: Obligation[], ctx: Context): Node {
	return {
		type: "card",
		title: N.Obligations,
		children: !list.length
			? [{ type: "text", text: `No ${N.obligations} with them.`, tone: "muted" }]
			: [
					{
						type: "list",
						id: "obligations",
						items: list.map((o) => ({ id: String(o.id), title: o.reference || DIRECTION_LABELS[n.m.direction(o)], subtitle: `${STATUS_LABELS[n.m.status(o)]} · ${L.due} ${dateWords(o.due, n.currency)}`, meta: money(n.m.outstanding(o), n.currency), icon: n.m.direction(o) === "receivable" ? "arrow-down-left" : "arrow-up-right" })),
						...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-obligation") }),
					},
				],
	};
}

function counterpartyRow(n: Names, p: Counterparty, ctx: Context, entries: Entry[]): Row {
	const subject = p.subject !== null ? n.w.name(p.subject, p.subjectName) : "";
	return ui.row("counterparties", {
		id: String(p.id),
		cells: {
			name: { text: p.name, icon: "store" },
			ledger: p.ledger !== null ? (n.labels.get(p.ledger) ?? null) : null,
			subject: subject || null,
			count: entries.length,
			last: entries[0] ? dateWords(entries[0].date, n.currency) : null,
		},
		pane: [
			ui.form("counterparty", {
				appearance: "inline",
				values: { name: p.name, ledger: idText(p.ledger), subject: idText(p.subject), notes: p.notes },
				fields: { name: { heading: true, placeholder: L.name }, ledger: { placeholder: "None" }, subject: { placeholder: n.w.connected() ? "None" : "World isn't connected" }, notes: { markdown: true, placeholder: "Who they are, account numbers" } },
			}),
			recentCard(n, entries.map((e) => seenFrom(n, e)), ctx, N.Entries, `No ${N.entries} with them yet.`),
			obligationsCard(n, n.m.obligationsWith(p.id), ctx),
			...history(ctx, p.id, p.created),
		],
	});
}

function counterpartyDialog(d: CounterpartyDraft) {
	return ui.dialog("counterparty-new", {
		submit: { label: L.save },
		children: [...errorText(d.error), ui.form("counterparty-draft", { values: { name: d.name, ledger: d.ledger, subject: d.subject, notes: d.notes }, fields: { name: { placeholder: "Greenleaf Market, Employer Ltd…", autofocus: true }, ledger: { placeholder: "None" }, subject: { placeholder: "None" }, notes: { markdown: true } } })],
	});
}

export function counterpartiesPage(n: Names, view: View, ctx: Context, draft: Draft | undefined): Node {
	const byCounterparty = new Map<number, Entry[]>();
	for (const e of n.m.entries()) if (e.counterparty !== null) byCounterparty.set(e.counterparty, [...(byCounterparty.get(e.counterparty) ?? []), e]);
	const shown = [...n.counterparties.values()].filter((p) => words(view.search).every((w) => `${p.name}\n${p.ledger !== null ? n.labels.get(p.ledger) : ""}\n${p.subject !== null ? n.w.name(p.subject, p.subjectName) : ""}\n${p.notes}`.toLowerCase().includes(w)));
	return {
		type: "page",
		search: { placeholder: `Search ${N.counterparties}` },
		actions: ui.toolbar(COUNTERPARTIES),
		summary: plural(shown.length, N.counterparty, N.counterparties),
		children: [
			{
				type: "table",
				id: "counterparties",
				columns: [
					{ key: "name", title: L.counterparty, grow: true, minWidth: 160 },
					{ key: "ledger", title: L.defaultLedger, width: 170, optional: true },
					{ key: "subject", title: L.worldThing, width: 150, optional: true, priority: 9 },
					{ key: "count", title: N.Entries, align: "right", width: 110, optional: true },
					{ key: "last", title: L.lastUsed, width: 120, optional: true },
				],
				actions: ui.rowActions("counterparties"),
				rows: shown.map((p) => counterpartyRow(n, p, ctx, byCounterparty.get(p.id) ?? [])),
				empty: view.search.trim() ? { title: "Nothing matches", description: "Try other words.", icon: "search" } : { title: `No ${N.counterparties} yet`, description: `Who money goes to or comes from. Typing a new name in a ${N.entry}'s ${N.Counterparty} adds one.`, icon: "store" },
			},
		],
		...(draft?.dialog === "counterparty-new" && { dialog: counterpartyDialog(draft) }),
	};
}

// ── Obligations ─────────────────────────────────────────────────────────

const STATUS_TONES = { open: undefined, partly: "warning", paid: "success", overdue: "danger", void: "muted" } as const;
/** Without a Status filter, the obligations still owed. */
const OWED = ["open", "partly", "overdue"];

function obligationRow(n: Names, o: Obligation, ctx: Context): Row {
	const { m, currency: c } = n;
	const status = m.status(o);
	const outstanding = m.outstanding(o);
	const settlements = m.settlementsOf(o.id);
	const adjustments = m.adjustmentsOf(o.id);
	const facts = obligationFacts(o, settlements.length > 0, status === "paid");
	const counterparty = n.counterparties.get(m.counterpartyOf(o));
	const direction = m.direction(o);
	return ui.row("obligations", {
		id: String(o.id),
		...(n.charts.size > 1 && { group: [{ id: String(o.chart), label: chartName(n, o.chart), icon: "book-open" }] }),
		facts,
		cells: {
			title: { text: m.obligationTitle(o), icon: direction === "receivable" ? "arrow-down-left" : "arrow-up-right", ...(o.void && { tone: "muted" as const }), ...(o.estimate && { marks: [{ icon: "circle-dashed", tooltip: L.estimateHint }] }) },
			context: o.context !== null ? n.w.name(o.context, o.contextName) : null,
			direction: DIRECTION_LABELS[direction],
			due: { text: dateWords(o.due, n.currency), ...(status === "overdue" && { tone: "danger" as const }) },
			amount: money(o.amount, c),
			outstanding: { text: money(outstanding, c), ...(outstanding === 0 && { tone: "muted" as const }) },
			status: { text: STATUS_LABELS[status], ...(STATUS_TONES[status] && { tone: STATUS_TONES[status] }) },
		},
		pane: [
			ui.form("obligation", {
				appearance: "inline",
				facts,
				values: { direction, chart: String(o.chart), counterparty: counterparty?.name ?? "", reference: o.reference, amount: amountText(o.amount, c), due: o.due, context: idText(o.context), notes: o.notes },
				fields: { reference: { placeholder: "INV-2231, December rent" }, context: { placeholder: n.w.connected() ? "None" : o.context !== null ? n.w.name(o.context, o.contextName) : "World isn't connected" }, notes: { markdown: true } },
			}),
			{
				type: "stats",
				items: [
					{ label: L.outstanding, value: money(outstanding, c), ...(status === "overdue" && { tone: "danger" as const }) },
					{ label: N.Settlements, value: money(settlements.reduce((t, s) => t + s.amount, 0), c) },
					// Three figures don't fit a narrow drawer: adjustments only when there are any.
					...(adjustments.length ? [{ label: N.Adjustments, value: money(adjustments.reduce((t, a) => t + a.amount, 0), c, true) }] : []),
				],
			},
			{
				type: "card",
				title: N.Settlements,
				actions: !o.void && status !== "paid" ? [ui.action("settle-obligation")] : [],
				children: !settlements.length
					? [{ type: "text", text: `Paid? Settle it with the ${N.entry} that paid it.`, tone: "muted" }]
					: [
							{
								type: "list",
								id: "settlements",
								of: "settlements",
								items: settlements.map((s) => {
									const e = m.entry(s.entry)!;
									const p = e.postings.find((x) => x.key === s.posting);
									const account = p ? n.byLedger.get(p.ledger) : undefined;
									return { id: String(s.id), title: `${dateWords(e.date, n.currency)} · ${e.counterparty !== null ? (n.counterparties.get(e.counterparty)?.name ?? L.noCounterparty) : L.noCounterparty}`, subtitle: account?.name ?? "—", meta: money(s.amount, c), icon: "badge-check", actions: ui.itemActions("settlements") };
								}),
								...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-transaction") }),
							},
						],
			},
			{
				type: "card",
				title: N.Adjustments,
				actions: [ui.action("add-adjustment")],
				children: !adjustments.length
					? [{ type: "text", text: "A credit or a fee changes what it claims.", tone: "muted" }]
					: [{ type: "list", id: "adjustments", of: "adjustments", items: adjustments.map((a) => ({ id: String(a.id), title: a.reason.split("\n")[0] || (a.amount < 0 ? "Credit" : "Fee"), subtitle: dateWords(a.date, n.currency), meta: money(a.amount, c, true), icon: a.amount < 0 ? "minus" : "plus", actions: ui.itemActions("adjustments") })) }],
			},
			documentsCard(m, m.documentsOf({ obligation: o.id }), N.Documents, "documents", "add-document", "Link the invoice where it is: Money never copies it."),
			...history(ctx, o.id, o.created),
		],
	});
}

function obligationDialog(d: ObligationDraft, n: Names) {
	return ui.dialog("obligation-new", {
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("obligation-draft", {
				values: { direction: d.direction, chart: d.chart, counterparty: d.counterparty, reference: d.reference, amount: d.amount, due: d.due, context: d.context, notes: d.notes },
				fields: { counterparty: { placeholder: `Choose or type a ${N.counterparty}…`, autofocus: true }, reference: { placeholder: "INV-2231, December rent" }, amount: { placeholder: `${amountText(180_000 * scale(n), n.currency)} (${n.currency.code})` }, context: { placeholder: "None", description: L.contextHint }, notes: { markdown: true } },
			}),
		],
	});
}

function settleObligationDialog(d: SettleObligationDraft, n: Names) {
	// Every posting the vocabulary has, those that can pay this obligation first.
	const o = n.m.obligation(d.obligation);
	const all = settlePostings(n);
	const fits = o ? all.filter((x) => pays(n, o, x)) : [];
	const options = [...fits, ...all.filter((x) => !fits.includes(x))].map((x) => ({ value: x.id, label: x.label }));
	return ui.dialog("settle-obligation", {
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("settle-obligation-draft", {
				values: { posting: d.posting, amount: d.amount },
				fields: { posting: { options, placeholder: fits.length ? `Choose the ${N.entry}…` : `No ${N.entry} can settle it yet` }, amount: { placeholder: `What's outstanding (${n.currency.code})` } },
			}),
		],
	});
}

function adjustmentDialog(d: AdjustmentDraft, n: Names) {
	return ui.dialog("adjustment-new", {
		submit: { label: L.save },
		children: [...errorText(d.error), ui.form("adjustment-draft", { values: { amount: d.amount, date: d.date, reason: d.reason }, fields: { amount: { placeholder: `${amountText(-20_000 * scale(n), n.currency)} (${n.currency.code})`, autofocus: true, description: "Negative for a credit, positive for a fee." } } })],
	});
}

/** An expected flow as it reads: "Rent, Jan 2027: €1,200.00 to Mr. Kovacs". */
export function expectedTitle(n: Names, e: Expected): string {
	const party = e.parties.length ? e.parties.map((p) => n.w.name(p.id, p.name)).join(" & ") : L.nobody;
	return L.expectedTitle(e.reference, e.amount === null ? L.noAmount : money(e.amount, n.currency), e.direction, party, e.estimate && e.amount !== null);
}

function expectedRow(n: Names, e: Expected): Row {
	const arrangement = n.w.name(e.arrangement, e.arrangementName);
	const facts = expectedFacts(e);
	return ui.row("expected", {
		id: String(e.id),
		...(n.charts.size > 1 && { group: [{ id: String(e.chart), label: chartName(n, e.chart), icon: "book-open" }] }),
		facts,
		cells: {
			title: { text: expectedTitle(n, e), icon: e.direction === "receivable" ? "arrow-down-left" : "arrow-up-right", ...(e.estimate && { marks: [{ icon: "circle-dashed", tooltip: L.estimateHint }] }) },
			context: arrangement,
			due: dateWords(e.date, n.currency),
			amount: e.amount === null ? muted("—") : { text: money(e.direction === "receivable" ? e.amount : -e.amount, n.currency, true), ...(e.direction === "receivable" && { tone: "success" as const }) },
		},
		pane: [
			{
				type: "stats",
				items: [
					{ label: e.estimate ? L.estimate : L.amount, value: e.amount === null ? "—" : money(e.amount, n.currency), hint: DIRECTION_LABELS[e.direction] },
					{ label: L.due, value: dateWords(e.date, n.currency) },
				],
			},
			{
				type: "card",
				title: L.fromWorld,
				description: `It becomes a ${N.obligation} on ${dateWords(e.date, n.currency)}. Change the schedule in World.`,
				children: [
					{
						type: "list",
						id: "schedule",
						items: [
							{ id: "term", title: L.arrangementTerm(arrangement, e.termName), subtitle: L.schedule, icon: "repeat" },
							...e.parties.map((p) => ({ id: `party-${p.id}`, title: n.w.name(p.id, p.name), subtitle: e.direction === "receivable" ? "Pays" : "Receives", icon: "user" })),
							...(e.subject ? [{ id: "subject", title: n.w.name(e.subject, e.subjectName), subtitle: N.Subject, icon: "box" }] : []),
						],
					},
				],
			},
		],
	});
}

export function obligationsPage(n: Names, view: View, ctx: Context, draft: Draft | undefined): Node {
	const { m, currency: c } = n;
	const all = m.obligations();
	const statuses = view.filters.status ?? [];
	const directions = view.filters.direction ?? [];
	const charts = view.filters.chart ?? [];
	const wanted = statuses.length ? statuses : [UPCOMING, ...OWED];
	const status = new Map(all.map((o) => [o.id, m.status(o)]));
	const search = words(view.search);
	const shown = all.filter(
		(o) =>
			wanted.includes(status.get(o.id)!) &&
			(!directions.length || directions.includes(m.direction(o))) &&
			(!charts.length || charts.includes(String(o.chart))) &&
			search.every((w) => `${m.obligationTitle(o)}\n${o.notes}\n${o.context !== null ? n.w.name(o.context, o.contextName) : ""}\n${amountText(o.amount, c)}`.toLowerCase().includes(w)),
	);
	const upcomingAll = m.upcoming();
	const upcoming = !wanted.includes(UPCOMING)
		? []
		: upcomingAll.filter(
				(e) =>
					(!directions.length || directions.includes(e.direction)) &&
					(!charts.length || charts.includes(String(e.chart))) &&
					search.every((w) => `${expectedTitle(n, e)}\n${n.w.name(e.arrangement, e.arrangementName)}\n${e.amount === null ? "" : amountText(e.amount, c)}`.toLowerCase().includes(w)),
			);
	const count = (key: (o: Obligation) => string) => Object.fromEntries([...new Set(all.map(key))].map((k) => [k, { count: all.filter((o) => key(o) === k).length }]));
	const owed = (d: string) => shown.filter((o) => m.direction(o) === d).reduce((t, o) => t + m.outstanding(o), 0);
	const oneChart = new Set(shown.map((o) => o.chart)).size <= 1;
	const filtered = !!view.search.trim() || statuses.length > 0 || directions.length > 0 || charts.length > 0;
	const expectedIn = upcoming.filter((e) => e.direction === "receivable").reduce((t, e) => t + (e.amount ?? 0), 0);
	const expectedOut = upcoming.filter((e) => e.direction === "payable").reduce((t, e) => t + (e.amount ?? 0), 0);
	return {
		type: "page",
		search: { placeholder: `Search ${N.obligations}` },
		actions: ui.toolbar(OBLIGATIONS),
		filters: [
			ui.filter(OBLIGATIONS, "status", { options: { ...count((o) => status.get(o.id)!), [UPCOMING]: { count: upcomingAll.length } } }),
			ui.filter(OBLIGATIONS, "direction", { options: count((o) => m.direction(o)) }),
			ui.filter(OBLIGATIONS, "chart", { options: count((o) => String(o.chart)) }),
		],
		summary: [
			plural(shown.length, N.obligation, N.obligations),
			...(oneChart ? [`${DIRECTION_LABELS.receivable} ${money(owed("receivable"), c)}`, `${DIRECTION_LABELS.payable} ${money(owed("payable"), c)}`] : []),
			...(upcoming.length ? [`${L.upcoming} ${money(expectedIn, c, true)} / ${money(-expectedOut, c)}`] : []),
		].join(" · "),
		children: [
			...(upcoming.length
				? [
						{
							type: "card",
							id: "upcoming",
							title: L.upcoming,
							description: `What World's commitment schedules predict for the next ${HORIZON_DAYS} days${n.w.connected() ? "" : ", as last seen: World isn't connected"}. Each becomes a ${N.obligation} on its day.`,
							children: [
								{
									type: "table",
									id: "expected",
									columns: [
										{ key: "title", title: N.Expected, grow: true, minWidth: 200 },
										{ key: "context", title: L.context, width: 160, optional: true, priority: 9 },
										{ key: "due", title: L.due, width: 130 },
										{ key: "amount", title: L.amount, align: "right", width: 120 },
									],
									rows: upcoming.map((e) => expectedRow(n, e)),
								},
							],
						} satisfies Node,
					]
				: []),
			...(n.otherCurrency.length ? [{ type: "text", text: L.otherCurrency(n.otherCurrency, c.code), tone: "muted" } satisfies Node] : []),
			{
				type: "table",
				id: "obligations",
				columns: [
					{ key: "title", title: L.obligation, grow: true, minWidth: 180 },
					{ key: "context", title: L.context, width: 150, optional: true, priority: 7 },
					{ key: "direction", title: L.direction, width: 100, optional: true, priority: 8 },
					{ key: "due", title: L.due, width: 130 },
					{ key: "amount", title: L.original, align: "right", width: 120, optional: true, priority: 9 },
					{ key: "outstanding", title: L.outstanding, align: "right", width: 120 },
					{ key: "status", title: L.status, width: 120, optional: true },
				],
				actions: ui.rowActions("obligations"),
				rows: shown.map((o) => obligationRow(n, o, ctx)),
				empty: filtered ? { title: "Nothing matches", description: "Try other words, or clear the filters.", icon: "search" } : { title: "Nothing owed", description: `Invoices you issued and received, until they're paid. Press N to add one; the Status filter shows paid and void ones. With World, its commitment schedules (rent, premiums) come here when due.`, icon: "badge-check" },
			},
		],
		...(draft?.dialog === "obligation-new" && { dialog: obligationDialog(draft, n) }),
		...(draft?.dialog === "settle-obligation" && { dialog: settleObligationDialog(draft, n) }),
		...(draft?.dialog === "adjustment-new" && { dialog: adjustmentDialog(draft, n) }),
		...((draft?.dialog === "document-new" || draft?.dialog === "document-edit") && { dialog: documentDialog(draft) }),
	};
}

// ── Settings ────────────────────────────────────────────────────────────

function chartRow(n: Names, ch: Chart, at: number, total: number): Row {
	const uses = n.m.chartUses(ch.id);
	return ui.row("charts", {
		id: String(ch.id),
		facts: chartFacts({ used: uses.accounts + uses.entries + uses.obligations > 0, first: at === 0, last: at === total - 1, only: total === 1 }),
		cells: {
			name: { text: ch.name, icon: "book-open" },
			entity: ch.entity !== null || ch.entityName ? { text: entityWords(n, ch), icon: ch.entity !== null ? "box" : "user" } : muted("—"),
			count: uses.accounts,
		},
	});
}

function ledgerRow(n: Names, l: Ledger, used: number, siblings: Ledger[]): Row {
	const at = siblings.findIndex((x) => x.id === l.id);
	const top = l.parent === null;
	const children = top ? n.m.childrenOf(l.id).length : 0;
	const account = n.byLedger.get(l.id);
	const fixed = l.system !== null || !!account;
	const type = LEDGER_TYPE_LABELS[l.type];
	return ui.row("ledgers", {
		id: String(l.id),
		group: [{ id: `${l.chart}:${l.type}`, label: n.charts.size > 1 ? `${chartName(n, l.chart)} · ${type.plural}` : type.plural, icon: LEDGER_TYPES.find((t) => t.value === l.type)!.icon }],
		facts: ledgerFacts({ used: used > 0, first: at <= 0, last: at === siblings.length - 1 || at < 0, fixed }),
		cells: {
			name: { text: l.name, icon: account ? accountKind(account.kind).icon : l.system ? "cog" : top ? (children ? "folder" : "tag") : "corner-down-right", ...(l.system && { tone: "muted" as const }) },
			group: account ? muted(`${N.Account}: ${ACCOUNT_KIND_LABELS[account.kind].label}`) : l.system ? muted("System") : top ? (children ? muted(plural(children, N.ledger, N.ledgers)) : null) : (n.m.ledger(l.parent!)?.name ?? null),
			count: used,
		},
	});
}

function chartDialog(n: Names, d: ChartDraft) {
	const editing = d.id !== undefined ? n.m.chart(d.id) : undefined;
	return ui.dialog("chart", {
		values: { title: editing ? L.editChartTitle.replace("{name}", editing.name) : L.newChartTitle },
		submit: { label: L.save },
		...(!editing && { description: `A ${N.chart} keeps one ${N.entity}'s books (a company's), with its own ${N.ledgers}.` }),
		children: [
			...errorText(d.error),
			ui.form("chart-draft", {
				values: { name: d.name, entity: d.entity, entityName: d.entityName },
				fields: { name: { placeholder: "Acme Ltd", autofocus: true }, entity: { placeholder: n.w.connected() ? "Choose from World…" : "World isn't connected" }, entityName: { placeholder: "Acme Ltd", description: "Shown when World isn't there." } },
			}),
		],
	});
}

function ledgerDialog(n: Names, d: LedgerDraft) {
	const editing = d.id !== undefined ? n.m.ledger(d.id) : undefined;
	const facts = { ...(editing && { editing: true }), ...(d.fixed && { fixed: true }) };
	return ui.dialog("ledger", {
		values: { title: editing ? L.editLedgerTitle.replace("{name}", editing.name) : L.newLedgerTitle },
		facts,
		submit: { label: L.save },
		children: [
			...errorText(d.error),
			ui.form("ledger-draft", {
				facts,
				values: { ...(!editing && { chart: d.chart }), name: d.name, ...(!d.fixed && { type: d.type, parent: d.parent }) },
				fields: { name: { placeholder: "Groceries, Childcare, Bonus…", autofocus: true }, ...(!d.fixed && { parent: { placeholder: "None: top level", description: `A parent account holds ${N.ledgers} of its type, one level deep.` } }) },
			}),
		],
	});
}

function ledgerMoveDialog(n: Names, d: LedgerMoveDraft) {
	const l = n.m.ledger(d.id);
	const uses = n.m.ledgerUses(d.id);
	const what = [uses.entries.length ? plural(uses.entries.length, N.entry, N.entries) : "", uses.counterparties.length ? plural(uses.counterparties.length, N.counterparty, N.counterparties) : ""].filter(Boolean).join(" and ");
	return ui.dialog("ledger-delete", {
		values: { name: l?.name ?? N.ledger },
		submit: { label: L.delete, tone: "destructive" },
		children: [
			...errorText(d.error),
			{ type: "text", text: `${what || "Nothing"} ${uses.entries.length + uses.counterparties.length === 1 ? "uses" : "use"} ${l?.name ?? "it"}: choose the ${N.ledger} they move to, or none (Uncategorized income or expenses).${l && n.m.childrenOf(l.id).length ? ` The ${N.ledgers} under it move to the top level.` : ""}`, tone: "muted" },
			ui.form("ledger-move", { values: { to: d.to }, fields: { to: { placeholder: L.noCategory } } }),
		],
	});
}

export function settingsPage(n: Names, draft: Draft | undefined): Node {
	const { m } = n;
	const charts = [...n.charts.values()];
	const ledgers = m.ledgers();
	const uses = new Map<number, number>();
	for (const e of m.store.all<{ postings: Posting[]; opening: number | null }>("entry")) if (e.opening === null) for (const p of new Set(e.postings.map((x) => x.ledger))) uses.set(p, (uses.get(p) ?? 0) + 1);
	for (const p of n.counterparties.values()) if (p.ledger !== null) uses.set(p.ledger, (uses.get(p.ledger) ?? 0) + 1);
	const c = n.currency;
	return {
		type: "page",
		summary: `${c.code} · ${plural(charts.length, N.chart, N.charts)} · ${plural(ledgers.length, N.ledger, N.ledgers)}`,
		children: [
			ui.form("currency", {
				title: L.currencyCard,
				description: "Every amount in Money is in this currency, and amounts and dates show as it is usually written.",
				values: { currency: c.code },
				fields: { currency: { placeholder: "USD, EUR, GBP…", description: `${c.name}: ${c.digits === 0 ? "whole units" : `${c.digits} decimals`}, written ${money(-123_456 * scale(n), c)}. Once amounts are kept, only a currency with as many decimals can take its place.` } },
			}),
			{
				type: "card",
				id: "charts",
				title: N.Charts,
				description: `Each ${N.chart} keeps one ${N.entity}'s books: yours, or a company's. Money between them is a transfer that each books on its own side.`,
				actions: [ui.action("new-chart")],
				children: [
					{
						type: "table",
						id: "charts",
						columns: [
							{ key: "name", title: L.chart, grow: true, minWidth: 140 },
							{ key: "entity", title: L.entity, width: 170, optional: true },
							{ key: "count", title: N.Accounts, align: "right", width: 140, optional: true },
						],
						actions: ui.rowActions("charts"),
						rows: charts.map((ch, i) => chartRow(n, ch, i, charts.length)),
						empty: { title: `No ${N.charts}`, icon: "book-open" },
					},
				],
			},
			{
				type: "card",
				id: "ledgers",
				title: N.Ledgers,
				description: `What money comes in for and goes out on (income and expense), the ${N.accounts}' own, and the system ones each ${N.chart} has, in the order choices list them.`,
				actions: [ui.action("new-ledger")],
				children: [
					{
						type: "table",
						id: "ledgers",
						columns: [
							{ key: "name", title: N.Ledger, grow: true, minWidth: 160 },
							{ key: "group", title: L.group, width: 150, optional: true },
							{ key: "count", title: L.used, align: "right", width: 70 },
						],
						actions: ui.rowActions("ledgers"),
						rows: ledgers.map((l) => ledgerRow(n, l, uses.get(l.id) ?? 0, m.siblings(l))),
						empty: { title: `No ${N.ledgers}`, icon: "tag" },
					},
				],
			},
		],
		...(draft?.dialog === "chart" && { dialog: chartDialog(n, draft) }),
		...(draft?.dialog === "ledger" && { dialog: ledgerDialog(n, draft) }),
		...(draft?.dialog === "ledger-delete" && { dialog: ledgerMoveDialog(n, draft) }),
	};
}
