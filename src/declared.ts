// Everything Money's screens offer, declared once (`declarePlugin`, capability
// `agent.declared-map`): ToolBelt computes Money's map for agents from this alone and refuses a
// screen that isn't what it says, and ui.ts draws the screens from it. Opening a dialog is `view`;
// its Save is the change. A record's fields are set in its drawer, which saves as it changes.
// Every label is in labels.ts.
import { declarePlugin, type Facts, type VocabularyEntry } from "@toolbelt/sdk";
import { ACCOUNT_KIND_LABELS, DIRECTION_LABELS, L, N, SCREENS, STATUS_LABELS, UPCOMING_LABEL } from "./labels";
import { ACCOUNT_KINDS, hasValue, type AccountKind } from "./model";

/** The screens, by manifest id, and their surfaces. */
export const TRANSACTIONS = "transactions";
export const ACCOUNTS = "accounts";
export const COUNTERPARTIES = "counterparties";
export const OBLIGATIONS = "obligations";
export const SETTINGS = "settings";
/** Settings' sidebar of charts of accounts (capability `ui.page-sidebar`): the page shows the one chosen. */
export const CHARTS_SIDEBAR = "charts";
export const surface = (screen: string) => `screen:${screen}`;
/** The Archive filter's one option; the Attribution filter's. */
export const ARCHIVED = "yes";
export const UNCLASSIFIED = "unclassified";
/** The Status filter's option for expected flows. */
export const UPCOMING = "upcoming";

/** The Date filter's options: each a range of days ending today (`dateRange` in ui.ts). */
export const DATE_RANGES = Object.entries(L.dateRanges).map(([value, label]) => ({ value, label }));
export const STATUS_OPTIONS = [{ value: UPCOMING, label: UPCOMING_LABEL }, ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))];
export const DIRECTION_OPTIONS = Object.entries(DIRECTION_LABELS).map(([value, label]) => ({ value, label }));
const KIND_OPTIONS = ACCOUNT_KINDS.map((k) => ({ value: k.value, label: ACCOUNT_KIND_LABELS[k.value].label }));
/** The In or out field's options. */
export const FLOW_OPTIONS = [
	{ value: "out", label: L.flowOut },
	{ value: "in", label: L.flowIn },
];

/** Every amount is in its chart of accounts' currency; agents write it in plain digits with "." and the code. */
const MONEY = `in the ${N.chart}'s currency, in plain digits with "." as the decimal mark and its code ("45.20 USD")`;
const AMOUNT = `How much, ${MONEY}, without a sign: ${L.flow} says which way it moved. A negative amount is money out.`;
const FLOW = `"out": money out of the ${N.account} (spending, a payment); "in": money into it (income, a refund, a deposit). Unless set, an income ${N.ledger} makes it "in", anything else "out".`;
const COUNTERPARTY = `Who the money went to or came from, by name (Vocabulary "counterparty-names"), or a new name, which adds that ${N.counterparty}. Picking one with a default ${N.ledger} fills in its ${L.category} field when that is empty.`;
const CATEGORY = `What it was for: an income or expense ${N.ledger} of the ${N.account}'s ${N.chart}, by label (Vocabulary "categories"; "Food: Groceries" for one under a parent account), or "" for none (Uncategorized income or expenses). They are made in Settings.`;
const DATE = `The day the money moved: today or earlier, not before the ${N.account} opened.`;
const CLEARED = "On when the bank shows it (on the statement): the cleared balance counts only these.";
const TRANSFER_AMOUNT = `How much moved from From to To, ${MONEY}; always positive. Both ${N.accounts} keep the same currency.`;
const SUBJECT = `The World thing it was for (the car, the house, a person), by World's id or label (Vocabulary "world-things"), or "" for none. Naming one classifies it.`;
const CONTEXT = `The World arrangement or event it was part of (a lease, an insurance, a trip), by World's id or label (Vocabulary "world-contexts"), or "" for none. Picking one may suggest its ${N.Subject.toLowerCase()}.`;
const PORTIONS_FACT = `The ${N.posting}'s attribution has several ${N.portions}: they're changed in the drawer's ${N.Attribution}.`;
const WORLD_FACT = `World is connected, or its attribution names something in World: its ${N.Subject}, ${N.Context} and Classified fields show.`;
const CLASSIFIED =  `On once someone has said what it was for; off is unclassified. On with neither a ${N.Subject.toLowerCase()} nor a ${N.Context.toLowerCase()}: about nothing in particular.`;

/** A transaction's facts, which its row's actions, fields and drawer depend on. A true-or-false fact left out is false. */
export const transactionFacts = (f: { cleared: boolean; transfer: boolean; split: boolean; cross: boolean; portions: boolean; category: boolean; suggested: boolean; splittable: boolean; world: boolean }): Facts =>
	Object.fromEntries(Object.entries(f).filter(([, v]) => v).map(([k]) => [k, true]));
export const accountFacts = (a: { archived: boolean; kind: AccountKind }, used: boolean): Facts => ({ ...(hasValue(a.kind) && { valued: true }), ...(a.archived && { archived: true }), ...(used && { used: true }) });
export const obligationFacts = (o: { void: boolean; estimate?: boolean; occurrence: string | null; autopay?: boolean }, settled: boolean, paid: boolean, grace: boolean): Facts => ({
	...(o.void && { void: true }),
	...(settled && { settled: true }),
	...(paid && { paid: true }),
	...(o.estimate && { estimate: true }),
	...(o.occurrence !== null && { scheduled: true }),
	...(o.autopay && { autopay: true }),
	...(grace && { grace: true }),
});
export const expectedFacts = (e: { estimate: boolean; autopay?: boolean }): Facts => ({ expected: true, ...(e.estimate && { estimate: true }), ...(e.autopay && { autopay: true }) });
export const ledgerFacts = (f: { used: boolean; first: boolean; last: boolean; fixed: boolean; grouped: boolean; holds: boolean }): Facts => Object.fromEntries(Object.entries(f).filter(([, v]) => v).map(([k]) => [k, true]));
export const chartFacts = (f: { used: boolean; first: boolean; last: boolean; only: boolean }): Facts => Object.fromEntries(Object.entries(f).filter(([, v]) => v).map(([k]) => [k, true]));

/** What the vocabularies read from the running plugin's data (plugin.ts binds them when it starts). */
export type Lists = Record<
	"accounts" | "openAccounts" | "charts" | "categories" | "groups" | "splitTargets" | "booked" | "counterparties" | "things" | "contexts" | "arrangements" | "openObligations" | "settlePostings" | "currencies",
	() => VocabularyEntry[]
>;
const none = () => [];
let lists: Lists = { accounts: none, openAccounts: none, charts: none, categories: none, groups: none, splitTargets: none, booked: none, counterparties: none, things: none, contexts: none, arrangements: none, openObligations: none, settlePostings: none, currencies: none };
export const bindLists = (read: Lists) => void (lists = read);

const ACCOUNT_FIELDS = {
	name: { label: L.name, type: "text" as const, describe: "The financial account's name as the person calls it (Everyday checking, Visa card, Wallet)." },
	kind: { label: L.kind, type: "select" as const, options: KIND_OPTIONS, describe: "Assets: checking, savings, cash, digital wallet (PayPal, Venmo, a prepaid card), brokerage (taxable investments), retirement (401(k), IRA, pension), health savings (HSA, FSA), education savings (529), crypto and other asset. Liabilities: credit card, line of credit (a HELOC, an overdraft line), loan, mortgage and other debt." },
	chart: { label: L.chart, type: "select" as const, options: { vocabulary: "charts" }, describe: `Whose books it is in (Vocabulary "charts"): the person's or a company's. It can move only before it has ${N.entries}.` },
	opening: { label: L.opening, type: "money" as const, describe: `What was in it on its opening date, ${MONEY}; negative for what is owed, as on a credit card or a loan ("-830.00 USD"). Kept as an opening entry against the Opening balances of its ${N.chart}.` },
	opened: { label: L.opened, type: "datetime" as const, time: false, describe: `The day its opening balance was true: no ${N.entry} can be before it.` },
	arrangement: { label: L.arrangement, type: "combobox" as const, options: { vocabulary: "world-arrangements" }, describe: 'The banking relationship in World (Vocabulary "world-arrangements"), or "" for none.' },
	notes: { label: L.notes, type: "textarea" as const },
};
const COUNTERPARTY_FIELDS = {
	name: { label: L.name, type: "text" as const, describe: "Who money goes to or comes from (Greenleaf Market, Employer Ltd)." },
	ledger: { label: L.defaultLedger, type: "combobox" as const, options: { vocabulary: "categories" }, describe: `The ${N.ledger} a ${N.entry} with them starts with (Vocabulary "categories"), or "" for none.` },
	subject: { label: L.worldThing, type: "combobox" as const, options: { vocabulary: "world-things" }, describe: `The World thing they are (a person, an organization; Vocabulary "world-things"), or "" for none.` },
	notes: { label: L.notes, type: "textarea" as const },
};
const OBLIGATION_FIELDS = {
	direction: { label: L.direction, type: "select" as const, options: DIRECTION_OPTIONS, describe: `"receivable": the ${N.counterparty} owes the ${N.entity} of the ${N.chart} (an invoice issued); "payable": the ${N.entity} owes them (an invoice received).` },
	chart: { label: L.chart, type: "select" as const, options: { vocabulary: "charts" }, describe: `Whose books (Vocabulary "charts"): its ${N.entity} is the creditor or the debtor.` },
	counterparty: { label: L.counterparty, type: "combobox" as const, options: { vocabulary: "counterparty-names" }, freeform: true, describe: `The other party, by name (Vocabulary "counterparty-names"), or a new name, which adds that ${N.counterparty}.` },
	reference: { label: L.reference, type: "text" as const, describe: "The invoice's number or a name for it (INV-2231, December rent)." },
	amount: { label: L.original, type: "money" as const, describe: `The original amount owed, ${MONEY}; always positive. Credits and fees are ${N.adjustments}.` },
	due: { label: L.due, type: "datetime" as const, time: false, describe: "The day it is due." },
	context: { label: L.context, type: "combobox" as const, options: { vocabulary: "world-contexts" }, describe: `The World arrangement or event it comes from (a lease, a job), or "" for none.` },
	notes: { label: L.notes, type: "textarea" as const },
};
const PORTION_FIELDS = {
	amount: { label: L.amount, type: "money" as const, describe: `This ${N.portion}'s part of the ${N.posting}, ${MONEY}, without a sign; the first other ${N.portion} takes up the difference.` },
	subject: { label: L.subject, type: "combobox" as const, options: { vocabulary: "world-things" }, describe: SUBJECT },
	context: { label: L.context, type: "combobox" as const, options: { vocabulary: "world-contexts" }, describe: CONTEXT },
	classified: { label: L.classified, type: "switch" as const, describe: CLASSIFIED },
};
const SPLIT_FIELDS = {
	ledger: { label: L.splitTo, type: "combobox" as const, options: { vocabulary: "split-targets" }, required: true, describe: `A ${N.ledger} of the ${N.account}'s ${N.chart}: an income or expense one, or another ${N.account} (a transfer), by label (Vocabulary "split-targets").` },
	amount: { label: L.amount, type: "money" as const, describe: `What went to it, ${MONEY}: positive goes the way the ${N.account}'s money went (spent on it for money out, earned from it for money in), negative the other way (money back). The ${N.account}'s amount takes it up.` },
	memo: { label: L.memo, type: "text" as const },
	subject: { label: L.subject, type: "combobox" as const, options: { vocabulary: "world-things" }, describe: SUBJECT, when: { portions: false } },
	context: { label: L.context, type: "combobox" as const, options: { vocabulary: "world-contexts" }, describe: CONTEXT, when: { portions: false } },
};
const DOCUMENT_FIELDS = {
	path: { label: L.file, type: "text" as const, describe: "The file's full path on the person's Mac (/Users/…/receipt.pdf or ~/Documents/receipt.pdf). Money links to it where it is and never copies it." },
	title: { label: L.title, type: "text" as const, describe: "What to call it (Receipt, Invoice 2231); the file's name unless set." },
	notes: { label: L.notes, type: "textarea" as const },
};
const LEDGER_TYPE_OPTIONS = [
	{ value: "income", label: "Income" },
	{ value: "expense", label: "Expense" },
];

export const ui = declarePlugin({
	purpose: `Your money, typed in: ${N.charts} for you and your companies, ${N.accounts}, ${N.entries} with their ${N.postings}, attribution to World, ${N.counterparties} and ${N.obligations}.`,
	surfaces: {
		[surface(TRANSACTIONS)]: {
			purpose: `Every ${N.entry}, seen from one ${N.account}, newest first, by month. Its drawer edits it, its ${N.postings} and attribution, links ${N.documents} and settles ${N.obligations}.`,
			filters: {
				account: { label: L.account, options: { vocabulary: "accounts" } },
				category: { label: L.category, options: { vocabulary: "categories" } },
				counterparty: { label: L.counterparty, options: { vocabulary: "counterparties" } },
				date: { label: L.date, options: DATE_RANGES },
				attribution: { label: L.attributionFilter, options: [{ value: UNCLASSIFIED, label: L.unclassifiedOption }] },
			},
			tables: {
				transactions: {
					row: `A ${N.entry}, titled by its ${N.counterparty} (or Transfer to/from the other ${N.account}) with its ${N.ledger} under it, its ${N.account}, date and amount seen from that ${N.account} (negative: money out; "+": money in), in its ${N.chart}'s currency.`,
					facts: {
						cleared: { describe: `The bank has cleared its ${N.posting} on this ${N.account}.` },
						transfer: { describe: `A transfer between two ${N.accounts}; across two ${N.charts}, each books it with its own counter-account.` },
						cross: { describe: `A transfer between ${N.accounts} in two ${N.charts}.` },
						split: { describe: `It has several other ${N.postings} (or a ${N.posting} to another ${N.account}): its drawer lists them.` },
						portions: { describe: `Its one income or expense ${N.posting}'s attribution has several ${N.portions}: the drawer lists them.` },
						category: { describe: `It has income or expense ${N.postings} to attribute.` },
						suggested: { describe: `It looks like it pays an open ${N.obligation} (same ${N.counterparty}, about the amount outstanding, near the due day): its drawer's Settles names it, and Settle it confirms.` },
						splittable: { describe: `The ${N.obligation} it looks like it pays repays a loan (World's ${N.schedule} says which), and a ${N.account} of kind Loan or Mortgage is linked to that arrangement: its drawer's Settles says how ${L.settleSplit} would divide it into interest, principal and escrow.` },
						world: { describe: WORLD_FACT },
					},
					forms: ["transaction", "transfer"],
					lists: {
						splits: { label: N.Postings, item: `A ${N.posting}: a ${N.ledger} or another ${N.account}, with its amount`, describe: `The ${N.entry}'s other ${N.postings}, seen from this ${N.account}, which takes up their amounts.` },
						portions: { label: N.Attribution, item: `A ${N.portion} of a ${N.posting}: its amount and what it was for (a World ${N.Subject.toLowerCase()} and ${N.Context.toLowerCase()}) or Unclassified`, describe: `${N.portions[0].toUpperCase()}${N.portions.slice(1)} sum exactly to their ${N.posting}.` },
						receipts: { label: N.Documents, item: "A link to one of the person's files: its title and path", describe: "Money links to files where they are and never copies, moves or changes them." },
						settles: { label: L.settles, item: `A ${N.obligation} this ${N.entry} pays part of, with the amount applied` },
					},
				},
			},
		},
		[surface(ACCOUNTS)]: {
			purpose: `${N.Accounts} (bank, cash, investment, retirement, credit card, loan and mortgage accounts) by ${N.chart}, with balance, cleared balance and each ${N.chart}'s total.`,
			filters: {
				chart: { label: L.chart, options: { vocabulary: "charts" } },
				kind: { label: L.kind, options: KIND_OPTIONS },
				archived: { label: L.archiveFilter, options: [{ value: ARCHIVED, label: L.archivedOption }] },
			},
			tables: {
				accounts: {
					row: `A ${N.account}, titled by its name.`,
					facts: {
						archived: { describe: "Archived: kept, out of the way, out of the total. The Archive filter shows archived ones only." },
						used: { describe: `It has ${N.entries}: it can be archived, not deleted.` },
						valued: { describe: `Its worth changes without money moving (Brokerage, Retirement, Crypto): ${L.updateValue} records it.` },
					},
					forms: ["account"],
				},
			},
		},
		[surface(COUNTERPARTIES)]: {
			purpose: `${N.Counterparties}: who money goes to or comes from, each with the ${N.ledger} its ${N.entries} start with and the World thing they are.`,
			tables: { counterparties: { row: `A ${N.counterparty}, titled by its name.`, forms: ["counterparty"] } },
		},
		[surface(OBLIGATIONS)]: {
			purpose: `${N.Obligations} (invoices; World's schedules once due) by overdue, next 7 days and later, with what's outstanding; then ${N.expecteds}.`,
			filters: {
				status: { label: L.statusFilter, options: STATUS_OPTIONS },
				direction: { label: L.directionFilter, options: DIRECTION_OPTIONS },
				chart: { label: L.chart, options: { vocabulary: "charts" } },
			},
			tables: {
				obligations: {
					row: `A ${N.obligation}, titled by its ${N.counterparty} and reference, with its context, due date, amount, outstanding and status (derived). The last group, ${N.Expecteds}, holds what World's ${N.schedule}s and deposits predict for the next 90 days (the expected fact), titled the same way, by the party who becomes its ${N.counterparty} ("Jordan Lee · Rent, Jan 2027", "Jordan Lee · Deposit return"), with the amount from the ${N.entity}'s side.`,
					facts: {
						expected: { describe: `An ${N.expected}: not owed yet. It becomes a ${N.obligation} on its day. Read only: change the ${N.schedule} in World.` },
						void: { describe: "Void: kept, owes nothing." },
						settled: { describe: `Some of it is settled: its ${N.chart} and direction stay.` },
						paid: { describe: "Nothing is outstanding." },
						estimate: { describe: "Its amount is a variable schedule's estimate: set the amount once it's known." },
						scheduled: { describe: "A World commitment schedule (or a deposit's payment or return) incurred it: its reference names the term and period, its context the arrangement." },
						autopay: { describe: `Its schedule in World says it is paid automatically. Nothing is settled on its own: a ${N.settlement} is still confirmed.` },
						grace: { describe: "Its due day has passed and it isn't late yet: its schedule in World gives days before a payment is late. It is overdue from the day after the one its row names." },
					},
					forms: ["obligation"],
					lists: {
						settlements: { label: N.Settlements, item: `A ${N.entry} that paid part of it, with the amount applied` },
						adjustments: { label: N.Adjustments, item: "A signed change to what it claims (a credit, a fee), with its reason" },
						documents: { label: N.Documents, item: "A link to one of the person's files (the invoice): its title and path", describe: "Money links to files where they are and never copies, moves or changes them." },
					},
				},
			},
		},
		[surface(SETTINGS)]: {
			purpose: `Settings: a sidebar of ${N.charts} (one per ${N.entity}, each in its own currency); the chosen one's name, ${N.entity} and currency, and its ${N.ledgers}.`,
			sidebar: {
				id: CHARTS_SIDEBAR,
				label: N.Charts,
				item: `A ${N.chart}, titled by its name, with how many ${N.ledgers} it has. The page shows the chosen one.`,
				describe: `Their order is the one every ${N.chart} choice lists.`,
				facts: { used: { describe: `It has ${N.accounts}, ${N.entries} or ${N.obligations}: it can't be deleted.` }, first: { describe: "It is first." }, last: { describe: "It is last." }, only: { describe: `It is the only ${N.chart}.` } },
				reorder: true,
			},
			facts: { locked: { describe: `The chosen ${N.chart} has ${N.entries} or ${N.obligations}: its currency is fixed.` }, worldEntity: { describe: `The chosen ${N.chart}'s ${N.entity} is chosen from World: Money keeps World's name for it.` } },
			forms: ["chart"],
			tables: {
				ledgers: {
					row: `A ${N.ledger} of the chosen ${N.chart}, titled by its name, grouped by its type.`,
					forms: ["ledger"],
					facts: {
						used: { describe: `${N.Entries} or ${N.counterparties} use it: deleting it asks where they move.` },
						first: { describe: "It is first among its siblings." },
						last: { describe: "It is last among its siblings." },
						fixed: { describe: `A system ${N.ledger} or a ${N.account}'s: it can be renamed only.` },
						grouped: { describe: `It is under a parent account and has its type.` },
						holds: { describe: `Other ${N.ledgers} are under it: it can't go under another.` },
					},
				},
			},
		},
	},
	actions: {
		// ── Transactions ──
		"new-transaction": { effect: "view", label: L.newTransaction, on: `toolbar:${TRANSACTIONS}`, opens: "transaction-new", icon: "plus", primary: true, key: "n", describe: `Adds a ${N.entry}. It opens the New ${N.entry} dialog, whose Save adds it.` },
		"new-transfer": { effect: "view", label: L.newTransfer, on: `toolbar:${TRANSACTIONS}`, opens: "transfer-new", icon: "arrow-left-right", key: "t", describe: `Moves money between two of the person's ${N.accounts}, in one ${N.chart} or across two (paying yourself from a company). It opens the Transfer dialog, whose Save adds it.` },
		"save-transaction": { effect: "write", preview: true, describe: `The New ${N.entry} dialog's Save: adds it.` },
		"save-transfer": { effect: "write", preview: true, describe: "The Transfer dialog's Save: adds the transfer." },
		clear: { effect: "write", label: L.markCleared, on: "rows:transactions", when: { cleared: false }, icon: "circle-check", key: "c", revertible: true, describe: `Marks its ${N.posting} on this ${N.account} cleared: the bank shows it.` },
		unclear: { effect: "write", label: L.markNotCleared, on: "rows:transactions", when: { cleared: true }, icon: "circle", key: "c", revertible: true },
		"delete-transaction": { effect: "destructive", label: L.delete, on: "rows:transactions", confirm: `Delete this ${N.entry} for good, with its ${N.document} links and ${N.settlements}? The files stay where they are.`, icon: "trash-2", tone: "destructive", preview: true, describe: `Deletes it for good (both sides of a transfer) with its ${N.document} links and ${N.settlements}.` },
		"add-split": { effect: "view", label: L.addSplit, on: "details:transactions", when: { transfer: false }, opens: "split-new", icon: "plus", describe: `Divides it: another ${N.ledger}, or part to another ${N.account}. It opens the ${L.addSplitTitle} dialog, whose Save adds it; the ${N.account}'s amount takes it up.` },
		"save-split": { effect: "write", describe: `The ${L.addSplitTitle} dialog's Save.` },
		"edit-split": { effect: "view", label: L.edit, on: "items:splits", opens: "split-edit", icon: "pencil", describe: `Changes a ${N.posting}'s ${N.ledger}, amount or memo. It opens the ${L.editSplitTitle} dialog, whose Save changes it.` },
		"save-split-edit": { effect: "write", describe: `The ${L.editSplitTitle} dialog's Save.` },
		"remove-split": { effect: "destructive", label: L.remove, on: "items:splits", confirm: `Remove this ${N.posting}? The ${N.account}'s amount changes by it.`, icon: "x", tone: "destructive", describe: `Removes the ${N.posting}; the ${N.account}'s amount takes it up.` },
		"split-attribution": { effect: "view", label: L.splitAttribution, on: "details:transactions", when: { split: false, portions: false, transfer: false, category: true }, opens: "portion-split", icon: "split", describe: `Attributes part of it to something else. It opens the ${L.splitOffTitle} dialog, whose Save adds that ${N.portion}.` },
		"edit-portion": { effect: "view", label: L.edit, on: "items:portions", opens: "portion-edit", icon: "pencil", describe: `Changes a ${N.portion}'s amount, ${N.subject}, ${N.context} or classified state. It opens its dialog, whose Save changes it.` },
		"save-portion": { effect: "write", describe: "The Attribution dialog's Save." },
		"split-portion": { effect: "view", label: L.splitOff, on: "items:portions", opens: "portion-split", icon: "split", describe: `Splits part of a ${N.portion} off with its own ${N.subject} and ${N.context}. It opens the ${L.splitOffTitle} dialog.` },
		"save-portion-split": { effect: "write", describe: `The ${L.splitOffTitle} dialog's Save: adds the ${N.portion}, taken from the one it splits.` },
		"remove-portion": { effect: "write", label: L.remove, on: "items:portions", icon: "x", describe: `Removes a ${N.portion}; its amount goes back to the first remaining one.` },
		"settle-transaction": { effect: "view", label: L.settle, on: "details:transactions", when: { transfer: false }, opens: "settle-entry", icon: "badge-check", describe: `Applies this ${N.entry}'s money to a ${N.obligation} (an invoice). It opens its dialog, whose Save records the ${N.settlement}.` },
		"save-settle-entry": { effect: "write", preview: true, revertible: true, describe: `The Settle dialog's Save: records the ${N.settlement}.` },
		"settle-suggested": { effect: "write", label: L.settleSuggested, on: "details:transactions", when: { suggested: true }, icon: "badge-check", preview: true, revertible: true, describe: `Settles the open ${N.obligation} this ${N.entry} looks like it pays (its drawer names it), with what's outstanding or what's left of the ${N.entry}. A ${N.entry} nobody has attributed yet is attributed to the ${N.obligation}'s arrangement.` },
		"settle-and-split": { effect: "write", label: L.settleSplit, on: "details:transactions", when: { splittable: true }, icon: "split", preview: true, revertible: true, describe: `Settles the open ${N.obligation} as Settle it does, and divides the ${N.entry}'s loan payment into ${N.postings}: escrow (the schedule's, to an escrow ${N.account} linked to the arrangement, else to the ${N.entry}'s ${N.ledger}), interest (a month's on what the loan's ${N.account} owed before the payment, at World's yearly rate on the due day, to the loan's own expense ${N.ledger}, "{loan} interest", added under Fees & interest the first time) and principal (the rest, a transfer to the loan's ${N.account}). The drawer's Settles gives the figures. One change: it reverts as a whole, and the ${N.postings} can be edited after.` },
		"remove-settlement": { effect: "destructive", label: L.remove, on: ["items:settles", "items:settlements"], confirm: `Remove this ${N.settlement}? The ${N.entry} and the ${N.obligation} stay.`, icon: "unlink", tone: "destructive", preview: true, revertible: true, describe: `Removes the ${N.settlement}; the ${N.obligation} is owed again by that much.` },
		"open-obligation": { effect: "view", agent: false, label: L.open, on: ["details:transactions", "details:counterparties"], icon: "arrow-up-right" },
		"add-receipt": { effect: "view", label: L.addReceipt, on: "details:transactions", opens: "document-new", icon: "file-plus", describe: `Links one of the person's files to it (a receipt, an invoice), where the file is. It opens the ${L.addReceipt} dialog, whose Save adds the link.` },
		"save-document": { effect: "write", describe: `The ${L.addDocumentTitle} dialog's Save: adds the link.` },
		"open-document": { effect: "external", label: L.openFile, on: ["items:receipts", "items:documents"], icon: "external-link", describe: "Opens the file in its app on the person's Mac." },
		"reveal-document": { effect: "external", label: L.reveal, on: ["items:receipts", "items:documents"], icon: "folder-open", describe: "Shows the file in Finder." },
		"edit-document": { effect: "view", label: L.edit, on: ["items:receipts", "items:documents"], opens: "document-edit", icon: "pencil", describe: "Changes the link's path, title or notes. It opens its dialog, whose Save changes it." },
		"save-document-edit": { effect: "write", describe: `The ${L.editReceiptTitle} dialog's Save: changes the link.` },
		"remove-document": { effect: "destructive", label: L.remove, on: ["items:receipts", "items:documents"], confirm: "Remove this link? The file stays where it is.", icon: "unlink", tone: "destructive", describe: "Removes the link; the file stays where it is." },
		// ── Accounts ──
		"new-account": { effect: "view", label: L.newAccount, on: `toolbar:${ACCOUNTS}`, opens: "account-new", icon: "plus", primary: true, key: "n", describe: `Adds a ${N.account}. It opens the ${L.newAccount} dialog, whose Save adds it.` },
		"save-account": { effect: "write", describe: `The ${L.newAccount} dialog's Save: adds the ${N.account} and its opening balance.` },
		"update-value": { effect: "view", label: L.updateValue, on: "rows:accounts", when: { valued: true, archived: false }, opens: "account-value", icon: "trending-up", key: "v", describe: `Records what it is worth on a day, as its statement says. It opens the ${L.updateValue} dialog, whose Save books the difference from its balance to Investment gains & losses. Money paid in or out is a ${N.entry} or ${N.transfer} instead, added first.` },
		"save-value": { effect: "write", preview: true, describe: `The ${L.updateValue} dialog's Save: adds the ${N.entry} for the gain or loss.` },
		archive: { effect: "write", label: L.archive, on: "rows:accounts", when: { archived: false }, icon: "archive", key: "a", revertible: true, describe: `Keeps it with its ${N.entries}, out of the way and out of the total (a closed account).` },
		unarchive: { effect: "write", label: L.unarchive, on: "rows:accounts", when: { archived: true }, icon: "archive-restore", key: "a", revertible: true },
		"delete-account": { effect: "destructive", label: L.delete, on: "rows:accounts", when: { used: false }, confirm: `Delete this ${N.account} for good, with its opening balance?`, icon: "trash-2", tone: "destructive", describe: `Deletes a ${N.account} with no ${N.entries}. One with ${N.entries} is archived instead.` },
		"account-transaction": { effect: "view", label: L.accountTransaction, on: "details:accounts", when: { archived: false }, opens: "transaction-new", icon: "plus", describe: `Adds a ${N.entry} on this ${N.account}. It opens the New ${N.entry} dialog with the ${N.account} set.` },
		"open-transaction": { effect: "view", agent: false, label: L.open, on: ["details:accounts", "details:counterparties", "items:settlements"], icon: "arrow-up-right" },
		// ── Counterparties ──
		"new-counterparty": { effect: "view", label: L.newCounterparty, on: `toolbar:${COUNTERPARTIES}`, opens: "counterparty-new", icon: "plus", primary: true, key: "n", describe: `Adds a ${N.counterparty}. It opens its dialog, whose Save adds it. Typing a new name in a ${N.entry}'s ${N.Counterparty} adds one too.` },
		"save-counterparty": { effect: "write", describe: `The New ${N.counterparty} dialog's Save.` },
		"delete-counterparty": { effect: "destructive", label: L.delete, on: "rows:counterparties", confirm: `Delete this ${N.counterparty}? Its ${N.entries} stay, without one.`, icon: "trash-2", tone: "destructive", describe: `Deletes the ${N.counterparty}; its ${N.entries} stay. One that is party to ${N.obligations} is refused.` },
		// ── Obligations ──
		"new-obligation": { effect: "view", label: L.newObligation, on: `toolbar:${OBLIGATIONS}`, opens: "obligation-new", icon: "plus", primary: true, key: "n", describe: `Adds a ${N.obligation} (an invoice issued or received). It opens its dialog, whose Save adds it.` },
		"save-obligation": { effect: "write", describe: `The New ${N.obligation} dialog's Save.` },
		"settle-obligation": { effect: "view", label: L.settleWith, on: ["rows:obligations", "details:obligations"], when: { void: false, paid: false, expected: false }, opens: "settle-obligation", icon: "badge-check", key: "s", describe: `Records that a ${N.entry} paid it, wholly or in part. It opens its dialog, whose Save records the ${N.settlement}.` },
		"save-settle-obligation": { effect: "write", preview: true, revertible: true, describe: `The Settle dialog's Save: records the ${N.settlement}.` },
		"add-adjustment": { effect: "view", label: L.addAdjustment, on: "details:obligations", when: { expected: false }, opens: "adjustment-new", icon: "plus-minus", describe: `Changes what it claims: a credit (negative) or a fee (positive). It opens the ${L.addAdjustmentTitle} dialog, whose Save adds it.` },
		"save-adjustment": { effect: "write", describe: `The ${L.addAdjustmentTitle} dialog's Save.` },
		"remove-adjustment": { effect: "destructive", label: L.remove, on: "items:adjustments", confirm: `Remove this ${N.adjustment}?`, icon: "x", tone: "destructive" },
		"add-document": { effect: "view", label: L.addDocument, on: "details:obligations", when: { expected: false }, opens: "document-new", icon: "file-plus", describe: `Links the invoice or another file to it, where the file is. It opens the ${L.addDocumentTitle} dialog.` },
		void: { effect: "write", label: L.voidIt, on: "rows:obligations", when: { void: false, expected: false }, icon: "ban", revertible: true, preview: true, describe: "Marks it void: kept, owes nothing (an invoice cancelled)." },
		unvoid: { effect: "write", label: L.unvoid, on: "rows:obligations", when: { void: true }, icon: "rotate-ccw", revertible: true, preview: true },
		"delete-obligation": { effect: "destructive", label: L.delete, on: "rows:obligations", when: { expected: false }, confirm: `Delete this ${N.obligation} for good, with its ${N.settlements} and ${N.adjustments}? The ${N.entries} stay.`, icon: "trash-2", tone: "destructive", preview: true },
		// ── Settings ──
		"new-chart": { effect: "view", label: L.newChart, on: `page:${SETTINGS}`, opens: "chart", icon: "plus", describe: `Adds a ${N.chart} for a ${N.entity} (a company), in a currency, with default income and expense ${N.ledgers}: the "+" after the last one in the sidebar. It opens its dialog, whose Save adds it and shows it.` },
		"save-chart": { effect: "write", describe: `The New ${N.chart} dialog's Save: adds it.` },
		"delete-chart": { effect: "destructive", label: L.deleteChart, on: `sidebar:${CHARTS_SIDEBAR}`, when: { used: false, only: false }, confirm: `Delete this ${N.chart} with its ${N.ledgers}?`, icon: "trash-2", tone: "destructive", describe: `Deletes a ${N.chart} with no ${N.accounts}, ${N.entries} or ${N.obligations}, with its ${N.ledgers}; not the only one.` },
		"move-chart-up": { effect: "write", label: L.moveUp, on: `sidebar:${CHARTS_SIDEBAR}`, when: { first: false }, icon: "arrow-up" },
		"move-chart-down": { effect: "write", label: L.moveDown, on: `sidebar:${CHARTS_SIDEBAR}`, when: { last: false }, icon: "arrow-down" },
		"new-ledger": { effect: "view", label: L.newLedger, on: `page:${SETTINGS}`, opens: "ledger", icon: "plus", primary: true, describe: `Adds an income or expense ${N.ledger} to a ${N.chart}. It opens its dialog, whose Save adds it. On the header of an income or expense group of the ${N.ledgers} table it opens with that group's ${N.chart} and type.` },
		"save-ledger": { effect: "write", describe: `The ${N.ledger} dialog's Save: adds it, or changes it.` },
		"delete-ledger": { effect: "destructive", label: L.delete, on: "rows:ledgers", when: { used: false, fixed: false }, confirm: `Delete this ${N.ledger}? Those under it move to the top level.`, icon: "trash-2", tone: "destructive", describe: `Deletes an income or expense ${N.ledger} nothing uses.` },
		"delete-used-ledger": { effect: "view", label: L.deleteMore, on: "rows:ledgers", when: { used: true, fixed: false }, opens: "ledger-delete", icon: "trash-2", tone: "destructive", describe: `Deletes an income or expense ${N.ledger} in use: its dialog asks the ${N.ledger} its ${N.postings} move to (or Uncategorized income or expenses).` },
		"confirm-delete-ledger": { effect: "destructive", describe: `The Delete dialog's Delete: moves its ${N.postings} and ${N.counterparties} and deletes it.` },
		"move-up": { effect: "write", label: L.moveUp, on: "rows:ledgers", when: { first: false, fixed: false }, icon: "arrow-up", describe: "Moves it up among its siblings: choices list them in this order." },
		"move-down": { effect: "write", label: L.moveDown, on: "rows:ledgers", when: { last: false, fixed: false }, icon: "arrow-down" },
	},
	dialogs: {
		"transaction-new": { title: L.newTransactionTitle, forms: ["transaction-draft"], submit: ["save-transaction"], facts: { world: { describe: WORLD_FACT } } },
		"transfer-new": { title: L.newTransferTitle, forms: ["transfer-draft"], submit: ["save-transfer"] },
		"split-new": { title: L.addSplitTitle, forms: ["split-draft"], submit: ["save-split"], facts: { portions: { describe: PORTIONS_FACT } } },
		"split-edit": { title: L.editSplitTitle, forms: ["split-draft"], submit: ["save-split-edit"], facts: { portions: { describe: PORTIONS_FACT } } },
		"portion-edit": { title: L.editPortionTitle, forms: ["portion-draft"], submit: ["save-portion"] },
		"portion-split": { title: L.splitOffTitle, forms: ["portion-draft"], submit: ["save-portion-split"] },
		"settle-entry": { title: L.settleTitle, forms: ["settle-entry-draft"], submit: ["save-settle-entry"] },
		"document-new": { title: "{title}", forms: ["document-draft"], submit: ["save-document"] },
		"document-edit": { title: L.editReceiptTitle, forms: ["document-draft"], submit: ["save-document-edit"] },
		"account-new": { title: L.newAccount, forms: ["account-draft"], submit: ["save-account"] },
		"account-value": { title: L.updateValue, forms: ["value-draft"], submit: ["save-value"] },
		"counterparty-new": { title: L.newCounterpartyTitle, forms: ["counterparty-draft"], submit: ["save-counterparty"] },
		"obligation-new": { title: L.newObligationTitle, forms: ["obligation-draft"], submit: ["save-obligation"] },
		"settle-obligation": { title: L.settleWithTitle, forms: ["settle-obligation-draft"], submit: ["save-settle-obligation"] },
		"adjustment-new": { title: L.addAdjustmentTitle, forms: ["adjustment-draft"], submit: ["save-adjustment"] },
		chart: { title: L.newChartTitle, forms: ["chart-draft"], submit: ["save-chart"], facts: { worldEntity: { describe: `Its ${N.entity} is chosen from World: Money keeps World's name for it.` } } },
		ledger: { title: L.newLedgerTitle, forms: ["ledger-draft"], submit: ["save-ledger"] },
		"ledger-delete": { title: L.deleteLedgerTitle, forms: ["ledger-move"], submit: ["confirm-delete-ledger"] },
	},
	forms: {
		// The drawers' fields, each saved as it changes; ToolBelt records and reverts them.
		transaction: {
			effect: "write",
			when: { transfer: false },
			fields: {
				counterparty: { label: L.counterparty, type: "combobox", options: { vocabulary: "counterparty-names" }, freeform: true, describe: COUNTERPARTY },
				amount: { label: L.amount, type: "money", describe: `${AMOUNT} With several ${N.postings}, a new amount puts the difference on a ${N.posting} to Uncategorized income or expenses.` },
				flow: { label: L.flow, type: "select", options: FLOW_OPTIONS, describe: `"out": money out of this ${N.account}; "in": money into it. Changing it turns the amount around.` },
				category: { label: L.category, type: "combobox", options: { vocabulary: "categories" }, describe: CATEGORY, when: { split: false } },
				date: { label: L.date, type: "datetime", time: false, describe: DATE },
				account: { label: L.account, type: "select", options: { vocabulary: "accounts" }, describe: `The ${N.account} it is seen from, by name (Vocabulary "accounts"): another of the same ${N.chart}.` },
				subject: { label: L.subject, type: "combobox", options: { vocabulary: "world-things" }, describe: SUBJECT, when: { split: false, portions: false, world: true } },
				context: { label: L.context, type: "combobox", options: { vocabulary: "world-contexts" }, describe: CONTEXT, when: { split: false, portions: false, world: true } },
				classified: { label: L.classified, type: "switch", describe: CLASSIFIED, when: { split: false, portions: false, world: true } },
				cleared: { label: L.cleared, type: "switch", describe: CLEARED },
				notes: { label: L.notes, type: "textarea" },
			},
		},
		transfer: {
			effect: "write",
			when: { transfer: true },
			fields: {
				from: { label: L.from, type: "select", options: { vocabulary: "accounts" }, describe: `The ${N.account} the money left.` },
				to: { label: L.to, type: "select", options: { vocabulary: "accounts" }, describe: `The ${N.account} the money went to.` },
				amount: { label: L.amount, type: "money", describe: TRANSFER_AMOUNT },
				date: { label: L.date, type: "datetime", time: false, describe: DATE },
				fromBooked: { label: L.bookedFrom, type: "combobox", options: { vocabulary: "booked" }, describe: `Across ${N.charts}: what the From ${N.account}'s ${N.chart} books it as (Vocabulary "booked": Between charts, or an income or expense ${N.ledger} such as Salaries).`, when: { cross: true } },
				toBooked: { label: L.bookedTo, type: "combobox", options: { vocabulary: "booked" }, describe: `Across ${N.charts}: what the To ${N.account}'s ${N.chart} books it as (Between charts, or an income or expense ${N.ledger} such as Salary).`, when: { cross: true } },
				cleared: { label: L.cleared, type: "switch", describe: `${CLEARED} Each side has its own: this row's ${N.account}.` },
				notes: { label: L.notes, type: "textarea" },
			},
		},
		// The New dialogs' drafts, until Save.
		"transaction-draft": {
			effect: "view",
			fields: {
				counterparty: { label: L.counterparty, type: "combobox", options: { vocabulary: "counterparty-names" }, freeform: true, describe: COUNTERPARTY },
				amount: { label: L.amount, type: "money", describe: AMOUNT },
				flow: { label: L.flow, type: "select", options: FLOW_OPTIONS, describe: FLOW },
				category: { label: L.category, type: "combobox", options: { vocabulary: "categories" }, describe: `What it was for: an income or expense ${N.ledger} of the ${N.account}'s ${N.chart} (Vocabulary "categories"), or "" for none. Unless set: Health for money out of Health savings, Employer contributions for money into it or Retirement, else the ${N.counterparty}'s default.` },
				date: { label: L.date, type: "datetime", time: false, describe: `${DATE} Today unless set.` },
				account: { label: L.account, type: "select", options: { vocabulary: "open-accounts" }, required: true, describe: `The ${N.account} it is on, by name (Vocabulary "open-accounts": archived ones aren't offered); the one last used unless set.` },
				subject: { label: L.subject, type: "combobox", options: { vocabulary: "world-things" }, describe: SUBJECT, when: { world: true } },
				context: { label: L.context, type: "combobox", options: { vocabulary: "world-contexts" }, describe: CONTEXT, when: { world: true } },
				cleared: { label: L.cleared, type: "switch", describe: `${CLEARED} Unless set, on for a Cash or Digital wallet ${N.account}: no statement confirms those.` },
				notes: { label: L.notes, type: "textarea" },
				},
				},
				"transfer-draft": {
			effect: "view",
			fields: {
				from: { label: L.from, type: "select", options: { vocabulary: "open-accounts" }, required: true, describe: `The ${N.account} the money leaves (Vocabulary "open-accounts").` },
				to: { label: L.to, type: "select", options: { vocabulary: "open-accounts" }, required: true, describe: `The ${N.account} the money goes to (Vocabulary "open-accounts"), not From itself, in this ${N.chart} or another (each ${N.chart} then books it as Between charts; change that in its drawer).` },
				amount: { label: L.amount, type: "money", describe: TRANSFER_AMOUNT },
				date: { label: L.date, type: "datetime", time: false, describe: `${DATE} Today unless set.` },
				notes: { label: L.notes, type: "textarea" },
			},
		},
		"split-draft": { effect: "view", fields: SPLIT_FIELDS },
		"portion-draft": { effect: "view", fields: PORTION_FIELDS },
		"settle-entry-draft": {
			effect: "view",
			fields: {
				obligation: { label: L.obligation, type: "select", options: { vocabulary: "open-obligations" }, required: true, describe: `The ${N.obligation} it pays (Vocabulary "open-obligations"): one of its ${N.chart}, owed in the direction the money moved.` },
				amount: { label: L.amount, type: "money", describe: `How much of it to apply, ${MONEY}; what's outstanding (or what's left of the ${N.entry}) unless set.` },
			},
		},
		"settle-obligation-draft": {
			effect: "view",
			fields: {
				posting: { label: L.transaction, type: "select", options: { vocabulary: "settle-postings" }, required: true, describe: `The ${N.posting} that paid it (Vocabulary "settle-postings"): a ${N.entry}'s money in for one owed to the person, out for one they owe, in its ${N.chart}.` },
				amount: { label: L.amount, type: "money", describe: `How much of it to apply, ${MONEY}; what's outstanding (or what's left of the ${N.entry}) unless set.` },
			},
		},
		"value-draft": {
			effect: "view",
			fields: {
				amount: { label: L.newValue, type: "money", describe: `What the whole ${N.account} is worth, not the change, ${MONEY}.` },
				date: { label: L.date, type: "datetime", time: false, describe: `The day it was worth that, after that day's ${N.entries}; today unless set, and not before its last value update.` },
				notes: { label: L.notes, type: "textarea" },
			},
		},
		"adjustment-draft": {
			effect: "view",
			fields: {
				amount: { label: L.amount, type: "money", describe: `The change to what it claims, ${MONEY}: negative for a credit or discount ("-200.00 USD"), positive for a fee.` },
				date: { label: L.date, type: "datetime", time: false, describe: "The day it took effect; today unless set." },
				reason: { label: L.reason, type: "textarea", describe: "Why (an agreed repair credit, a late fee)." },
			},
		},
		"document-draft": { effect: "view", fields: DOCUMENT_FIELDS },
		account: { effect: "write", fields: ACCOUNT_FIELDS },
		"account-draft": { effect: "view", fields: ACCOUNT_FIELDS },
		counterparty: { effect: "write", fields: COUNTERPARTY_FIELDS },
		"counterparty-draft": { effect: "view", fields: COUNTERPARTY_FIELDS },
		obligation: { effect: "write", when: { expected: false }, fields: OBLIGATION_FIELDS },
		"obligation-draft": { effect: "view", fields: OBLIGATION_FIELDS },
		// ── Settings ──
		// The chosen chart of accounts, above its ledger accounts: each field saves as it changes.
		chart: {
			effect: "write",
			fields: {
				name: { label: L.name, type: "text", describe: `What Money calls the ${N.chart} (Personal, Acme Ltd).` },
				entity: { label: L.entity, type: "combobox", options: { vocabulary: "world-things" }, describe: `Whose books these are: a World thing (Me, a company; Vocabulary "world-things"), or "" for none. One ${N.chart} per ${N.entity}.` },
				entityName: { label: L.entityName, type: "text", describe: `Whose books these are, by name, when the ${N.entity} isn't chosen from World.`, when: { worldEntity: false } },
				currency: { label: L.currency, type: "combobox", options: { vocabulary: "currencies" }, describe: `The currency its books are kept in, by ISO code (Vocabulary "currencies"). Fixed once it has ${N.entries} or ${N.obligations}.`, when: { locked: false } },
			},
		},
		"chart-draft": {
			effect: "view",
			fields: {
				name: { label: L.name, type: "text", describe: `What Money calls the ${N.chart} (Personal, Acme Ltd).` },
				entity: { label: L.entity, type: "combobox", options: { vocabulary: "world-things" }, describe: `Whose books these are: a World thing (Me, a company; Vocabulary "world-things"), or "" for none.` },
				entityName: { label: L.entityName, type: "text", describe: `Whose books these are, by name, when the ${N.entity} isn't chosen from World.`, when: { worldEntity: false } },
				currency: { label: L.currency, type: "combobox", options: { vocabulary: "currencies" }, describe: `The currency its books are kept in, by ISO code (Vocabulary "currencies"); the person's currency (Language & region) unless set. Fixed once it has ${N.entries} or ${N.obligations}.` },
			},
		},
		// A ledger account's drawer: a system one's or a financial account's is only renamed.
		ledger: {
			effect: "write",
			fields: {
				name: { label: L.name, type: "text", describe: `Its name (Groceries). A ${N.account}'s ${N.ledger} has the ${N.account}'s name: renaming it renames the ${N.account}.` },
				type: { label: L.type, type: "select", options: LEDGER_TYPE_OPTIONS, describe: `Income or expense; those under it change with it.`, when: { fixed: false, grouped: false } },
				parent: { label: L.group, type: "combobox", options: { vocabulary: "category-groups" }, describe: `The ${L.group.toLowerCase()} it is under (Vocabulary "category-groups": top-level income and expense ${N.ledgers} of its ${N.chart}), or "" for none; under one, it takes its type. One level deep.`, when: { fixed: false, holds: false } },
			},
		},
		"ledger-draft": {
			effect: "view",
			fields: {
				chart: { label: L.chart, type: "select", options: { vocabulary: "charts" }, describe: `The ${N.chart} it is in (Vocabulary "charts").` },
				name: { label: L.name, type: "text", describe: `Its name (Groceries).` },
				type: { label: L.type, type: "select", options: LEDGER_TYPE_OPTIONS, describe: `Income or expense. One under a parent account has its type.` },
				parent: { label: L.group, type: "combobox", options: { vocabulary: "category-groups" }, describe: `The ${L.group.toLowerCase()} it is under (Vocabulary "category-groups": top-level income and expense ${N.ledgers} of its ${N.chart}), or "" for none. One level deep.` },
			},
		},
		"ledger-move": {
			effect: "view",
			fields: { to: { label: L.moveTo, type: "combobox", options: { vocabulary: "categories" }, describe: `The ${N.ledger} of the same ${N.chart} its ${N.postings} and ${N.counterparties} move to, or "" for Uncategorized income or expenses.` } },
		},
	},
	vocabularies: {
		accounts: { describe: "The person's financial accounts, by name, archived ones too (an entry on one still names it)", entries: () => lists.accounts() },
		"open-accounts": { describe: "The person's financial accounts that aren't archived, by name: those a new entry or transfer can be on", entries: () => lists.openAccounts() },
		charts: { describe: `The ${N.charts}, by name`, entries: () => lists.charts() },
		categories: { describe: `The income and expense ${N.ledgers}, by label; one under a parent account as "Parent: Name", with the ${N.chart} after it when there are several`, entries: () => lists.categories() },
		"category-groups": { describe: `The top-level income and expense ${N.ledgers}, which can hold others`, entries: () => lists.groups() },
		"split-targets": { describe: `What a ${N.posting} can be: an income or expense ${N.ledger}, or one of the person's ${N.accounts} ("${L.accountChoice("Savings")}")`, entries: () => lists.splitTargets() },
		booked: { describe: `What a ${N.chart} books a transfer across ${N.charts} as: Between charts, or an income or expense ${N.ledger}`, entries: () => lists.booked() },
		counterparties: { describe: `The ${N.counterparties}, by name`, entries: () => lists.counterparties() },
		"counterparty-names": { describe: `A ${N.counterparty}, by name: one of them, or a new name, which adds it`, entries: () => lists.counterparties().map((p) => ({ id: p.label, label: p.label })) },
		"world-things": { describe: "World's people and things (and those Money links to), by World's id", entries: () => lists.things() },
		"world-contexts": { describe: "World's arrangements and events, by World's id", entries: () => lists.contexts() },
		"world-arrangements": { describe: "World's arrangements, by World's id", entries: () => lists.arrangements() },
		"open-obligations": { describe: `${N.Obligations} still owed, by their ${N.counterparty}, reference and due date`, entries: () => lists.openObligations() },
		"settle-postings": { describe: `${N.Entries} with money left to apply to ${N.obligations}: their date, ${N.counterparty}, amount and ${N.account}`, entries: () => lists.settlePostings() },
		currencies: { describe: "Currencies ToolBelt knows, by ISO code", entries: () => lists.currencies() },
	},
});

/** The manifest's screens' titles, as labels.ts has them. */
export const SCREEN_TITLES = SCREENS;
