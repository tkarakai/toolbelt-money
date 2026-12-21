// Everything Money's screens offer, declared once (`declarePlugin`, capability
// `agent.declared-map`): ToolBelt computes Money's map for agents from this alone and refuses a
// screen that isn't what it says, and ui.ts draws the screens from it. Opening a dialog is `view`;
// its Save is the change. A record's fields are set in its drawer, which saves as it changes.
// Every label is in labels.ts.
import { declarePlugin, type Facts, type VocabularyEntry } from "@toolbelt/sdk";
import { ACCOUNT_KIND_LABELS, DIRECTION_LABELS, L, N, SCREENS, STATUS_LABELS, UPCOMING_LABEL } from "./labels";
import { ACCOUNT_KINDS } from "./model";

/** The screens, by manifest id, and their surfaces. */
export const TRANSACTIONS = "transactions";
export const ACCOUNTS = "accounts";
export const COUNTERPARTIES = "counterparties";
export const OBLIGATIONS = "obligations";
export const SETTINGS = "settings";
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

const AMOUNT = `The amount, as the person writes it ("45.20", "1,234.56"). Without a sign it follows the ${N.category}: money out for an expense ${N.category} or none, money in for an income one. "-45.20" is always money out and "+45.20" money in (a refund, a deposit).`;
const COUNTERPARTY = `Who the money went to or came from, by name (Vocabulary "counterparty-names"), or a new name, which adds that ${N.counterparty}. Picking one with a default ${N.category} fills in an empty ${N.Category}.`;
const CATEGORY = `What it was for: an income or expense ${N.ledger} of the account's ${N.chart}, by label (Vocabulary "categories"; "Food: Groceries" for one in a group), or "" for none (uncategorized). ${N.Categories} are made in Settings.`;
const DATE = "The day the money moved: today or earlier, not before the account opened.";
const CLEARED = "On when the bank shows it (on the statement): the cleared balance counts only these.";
const TRANSFER_AMOUNT = 'How much moved from From to To, as the person writes it ("500", "1,250.00"); always positive.';
const SUBJECT = `The World thing it was for (the car, the house, a person), by World's id or label (Vocabulary "world-things"), or "" for none. Naming one classifies it.`;
const CONTEXT = `The World arrangement or happening it was part of (a lease, an insurance, a trip), by World's id or label (Vocabulary "world-contexts"), or "" for none. Picking one may suggest its ${N.Subject.toLowerCase()}.`;
const CLASSIFIED = `On once someone has said what it was for; off is unclassified. On with neither a ${N.Subject.toLowerCase()} nor a ${N.Context.toLowerCase()}: about nothing in particular.`;

/** A transaction's facts, which its row's actions, fields and drawer depend on. A true-or-false fact left out is false. */
export const transactionFacts = (f: { cleared: boolean; transfer: boolean; split: boolean; cross: boolean; portions: boolean; category: boolean; suggested: boolean }): Facts =>
	Object.fromEntries(Object.entries(f).filter(([, v]) => v).map(([k]) => [k, true]));
export const accountFacts = (a: { archived: boolean }, used: boolean): Facts => ({ ...(a.archived && { archived: true }), ...(used && { used: true }) });
export const obligationFacts = (o: { void: boolean; estimate?: boolean; occurrence: string | null }, settled: boolean, paid: boolean): Facts => ({ ...(o.void && { void: true }), ...(settled && { settled: true }), ...(paid && { paid: true }), ...(o.estimate && { estimate: true }), ...(o.occurrence !== null && { scheduled: true }) });
export const expectedFacts = (e: { estimate: boolean }): Facts => ({ ...(e.estimate && { estimate: true }) });
export const ledgerFacts = (f: { used: boolean; first: boolean; last: boolean; fixed: boolean }): Facts => Object.fromEntries(Object.entries(f).filter(([, v]) => v).map(([k]) => [k, true]));
export const chartFacts = (f: { used: boolean; first: boolean; last: boolean; only: boolean }): Facts => Object.fromEntries(Object.entries(f).filter(([, v]) => v).map(([k]) => [k, true]));

/** What the vocabularies read from the running plugin's data (plugin.ts binds them when it starts). */
export type Lists = Record<
	"accounts" | "charts" | "categories" | "groups" | "splitTargets" | "booked" | "counterparties" | "things" | "contexts" | "arrangements" | "openObligations" | "settlePostings" | "currencies",
	() => VocabularyEntry[]
>;
const none = () => [];
let lists: Lists = { accounts: none, charts: none, categories: none, groups: none, splitTargets: none, booked: none, counterparties: none, things: none, contexts: none, arrangements: none, openObligations: none, settlePostings: none, currencies: none };
export const bindLists = (read: Lists) => void (lists = read);

const ACCOUNT_FIELDS = {
	name: { label: L.name, type: "text" as const, describe: "The account's name as the person calls it (Everyday checking, Visa card, Wallet)." },
	kind: { label: L.kind, type: "select" as const, options: KIND_OPTIONS, describe: "Checking, savings, cash and other are assets; credit cards and loans are liabilities." },
	chart: { label: L.chart, type: "select" as const, options: { vocabulary: "charts" }, describe: `Whose books it is in (Vocabulary "charts"): the person's or a company's. It can move only before it has ${N.transactions}.` },
	opening: { label: L.opening, type: "text" as const, describe: 'What was in it on its opening date ("1,250.00"); negative for what is owed, as on a credit card or a loan ("-830.00"). Kept as an opening entry against the chart\'s Opening balances.' },
	opened: { label: L.opened, type: "datetime" as const, time: false, describe: `The day its opening balance was true: no ${N.transaction} can be before it.` },
	arrangement: { label: L.arrangement, type: "combobox" as const, options: { vocabulary: "world-arrangements" }, describe: 'The banking relationship in World (Vocabulary "world-arrangements"), or "" for none.' },
	notes: { label: L.notes, type: "textarea" as const },
};
const COUNTERPARTY_FIELDS = {
	name: { label: L.name, type: "text" as const, describe: "Who money goes to or comes from (Greenleaf Market, Employer Ltd)." },
	ledger: { label: L.defaultLedger, type: "combobox" as const, options: { vocabulary: "categories" }, describe: `The ${N.category} a ${N.transaction} with them starts with (Vocabulary "categories"), or "" for none.` },
	subject: { label: L.worldThing, type: "combobox" as const, options: { vocabulary: "world-things" }, describe: `The World thing they are (a person, an organization; Vocabulary "world-things"), or "" for none.` },
	notes: { label: L.notes, type: "textarea" as const },
};
const OBLIGATION_FIELDS = {
	direction: { label: L.direction, type: "select" as const, options: DIRECTION_OPTIONS, describe: `"receivable": the ${N.counterparty} owes the ${N.chart}'s ${N.entity} (an invoice issued); "payable": the ${N.entity} owes them (an invoice received).` },
	chart: { label: L.chart, type: "select" as const, options: { vocabulary: "charts" }, describe: `Whose books (Vocabulary "charts"): its ${N.entity} is the creditor or the debtor.` },
	counterparty: { label: L.counterparty, type: "combobox" as const, options: { vocabulary: "counterparty-names" }, freeform: true, describe: `The other party, by name (Vocabulary "counterparty-names"), or a new name, which adds that ${N.counterparty}.` },
	reference: { label: L.reference, type: "text" as const, describe: "The invoice's number or a name for it (INV-2231, December rent)." },
	amount: { label: L.original, type: "text" as const, describe: 'The original amount owed, as the person writes it ("1,800.00"); always positive. Credits and fees are adjustments.' },
	due: { label: L.due, type: "datetime" as const, time: false, describe: "The day it is due." },
	context: { label: L.context, type: "combobox" as const, options: { vocabulary: "world-contexts" }, describe: `The World arrangement or happening it comes from (a lease, a job), or "" for none.` },
	notes: { label: L.notes, type: "textarea" as const },
};
const PORTION_FIELDS = {
	amount: { label: L.amount, type: "text" as const, describe: "This portion's part of the posting, as the person writes it; the first other portion takes up the difference." },
	subject: { label: L.subject, type: "combobox" as const, options: { vocabulary: "world-things" }, describe: SUBJECT },
	context: { label: L.context, type: "combobox" as const, options: { vocabulary: "world-contexts" }, describe: CONTEXT },
	classified: { label: L.classified, type: "switch" as const, describe: CLASSIFIED },
};
const SPLIT_FIELDS = {
	ledger: { label: L.splitTo, type: "combobox" as const, options: { vocabulary: "split-targets" }, required: true, describe: `A ${N.category} of the account's ${N.chart}, or another of its accounts (a transfer), by label (Vocabulary "split-targets").` },
	amount: { label: L.amount, type: "text" as const, describe: `The ${N.split}'s amount as the person writes it: unsigned is spending (money out of the account), "+" money in. The account's amount takes it up.` },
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
	purpose: `Your money, typed in: ${N.Charts.toLowerCase()} for you and your companies, accounts, ${N.transactions} with ${N.splits}, attribution to World, ${N.counterparties} and ${N.obligations}.`,
	surfaces: {
		[surface(TRANSACTIONS)]: {
			purpose: `Every ${N.transaction} (a journal entry seen from one account), newest first, by month. Its drawer edits it, its ${N.splits} and attribution, links receipts and settles ${N.obligations}.`,
			filters: {
				account: { label: L.account, options: { vocabulary: "accounts" } },
				category: { label: L.category, options: { vocabulary: "categories" } },
				counterparty: { label: L.counterparty, options: { vocabulary: "counterparties" } },
				date: { label: L.date, options: DATE_RANGES },
				attribution: { label: L.attributionFilter, options: [{ value: UNCLASSIFIED, label: L.unclassifiedOption }] },
			},
			tables: {
				transactions: {
					row: `A ${N.transaction}, titled by its ${N.counterparty} (or Transfer to/from the other account), with its date, ${N.category}, account and amount seen from that account (negative: money out).`,
					facts: {
						cleared: { describe: "The bank has cleared its posting on this account." },
						transfer: { describe: "A transfer between two accounts; across two charts, each chart books it with its own counter-account." },
						cross: { describe: `A transfer between accounts in two ${N.charts}.` },
						split: { describe: `It has several ${N.splits} (or a split to another account): its drawer lists them.` },
						portions: { describe: `Its one ${N.split}'s attribution has several portions: the drawer lists them.` },
						category: { describe: `It has ${N.categories} to attribute.` },
						suggested: { describe: `It looks like it pays an open ${N.obligation} (same ${N.counterparty}, about the amount outstanding, near the due day): its drawer's Settles names it, and Settle it confirms.` },
					},
					forms: ["transaction", "transfer"],
					lists: {
						splits: { label: N.Splits, item: `A ${N.split}: a ${N.category} or another account, with its amount`, describe: `The entry's other postings, seen from this account, which takes up their amounts.` },
						portions: { label: N.Attribution, item: `A portion of a ${N.split}: its amount and what it was for (a World ${N.Subject.toLowerCase()} and ${N.Context.toLowerCase()}) or Unclassified`, describe: "Portions sum exactly to their split." },
						receipts: { label: N.Receipts, item: "A link to one of the person's files: its title and path", describe: "Money links to files where they are and never copies, moves or changes them." },
						settles: { label: L.settles, item: `An ${N.obligation} this ${N.transaction} pays part of, with the amount applied` },
					},
				},
			},
		},
		[surface(ACCOUNTS)]: {
			purpose: `Financial accounts (checking, savings, credit cards, cash, loans), grouped by ${N.chart}, each with its balance and cleared balance, and each ${N.chart}'s total.`,
			filters: {
				chart: { label: L.chart, options: { vocabulary: "charts" } },
				kind: { label: L.kind, options: KIND_OPTIONS },
				archived: { label: L.archiveFilter, options: [{ value: ARCHIVED, label: L.archivedOption }] },
			},
			tables: {
				accounts: {
					row: "A financial account, titled by its name.",
					facts: {
						archived: { describe: "Archived: kept, out of the way, out of the total. The Archive filter shows archived ones only." },
						used: { describe: `It has ${N.transactions}: it can be archived, not deleted.` },
					},
					forms: ["account"],
				},
			},
		},
		[surface(COUNTERPARTIES)]: {
			purpose: `${N.Counterparties}: who money goes to or comes from, each with the ${N.category} its ${N.transactions} start with and the World thing they are.`,
			tables: { counterparties: { row: `A ${N.counterparty}, titled by its name.`, forms: ["counterparty"] } },
		},
		[surface(OBLIGATIONS)]: {
			purpose: `Monetary ${N.obligations} (invoices; World schedules once due): who owes whom, when, what is outstanding. Upcoming: ${N.expected}s from World's schedules. No Status filter: Upcoming and what is owed.`,
			filters: {
				status: { label: L.statusFilter, options: STATUS_OPTIONS },
				direction: { label: L.directionFilter, options: DIRECTION_OPTIONS },
				chart: { label: L.chart, options: { vocabulary: "charts" } },
			},
			tables: {
				expected: {
					row: `An ${N.expected} from a World commitment schedule: the term and its period, the amount from the ${N.chart}'s side and the other party ("Rent, Jan 2027: €1,200.00 to Mr. Kovacs"), its arrangement and day. It becomes an ${N.obligation} on its day. Read only: change the schedule in World.`,
					facts: { estimate: { describe: "A variable amount: World's estimate." } },
				},
				obligations: {
					row: `An ${N.obligation}, titled by its ${N.counterparty} and reference, with its context, due date, amount, outstanding and status (derived).`,
					facts: {
						void: { describe: "Void: kept, owes nothing." },
						settled: { describe: `Some of it is settled: its ${N.chart} and direction stay.` },
						paid: { describe: "Nothing is outstanding." },
						estimate: { describe: "Its amount is a variable schedule's estimate: set the amount once it's known." },
						scheduled: { describe: "A World commitment schedule incurred it: its reference names the term and period, its context the arrangement." },
					},
					forms: ["obligation"],
					lists: {
						settlements: { label: N.Settlements, item: `A ${N.transaction} that paid part of it, with the amount applied` },
						adjustments: { label: N.Adjustments, item: "A signed change to what it claims (a credit, a fee), with its reason" },
						documents: { label: N.Documents, item: "A link to one of the person's files (the invoice): its title and path", describe: "Money links to files where they are and never copies, moves or changes them." },
					},
				},
			},
		},
		[surface(SETTINGS)]: {
			purpose: `Settings: the home currency every amount is in, and the ${N.Charts.toLowerCase()} (one per ${N.entity}) with their ${N.ledger}s.`,
			forms: ["currency"],
			tables: {
				charts: {
					row: `A ${N.chart}, titled by its name, with its ${N.entity}.`,
					facts: { used: { describe: `It has accounts, ${N.transactions} or ${N.obligations}.` }, first: { describe: "It is first." }, last: { describe: "It is last." }, only: { describe: `It is the only ${N.chart}.` } },
				},
				ledgers: {
					row: `A ${N.ledger}, titled by its name, in its ${N.chart} and type.`,
					facts: {
						used: { describe: `${N.Transactions} or ${N.counterparties} use it: deleting it asks where they move.` },
						first: { describe: "It is first in its group." },
						last: { describe: "It is last in its group." },
						fixed: { describe: `A system ${N.ledger} or an account's: it can be renamed only.` },
					},
				},
			},
		},
	},
	actions: {
		// ── Transactions ──
		"new-transaction": { effect: "view", label: L.newTransaction, on: `toolbar:${TRANSACTIONS}`, opens: "transaction-new", icon: "plus", primary: true, key: "n", describe: `Adds a ${N.transaction}. It opens the New ${N.transaction} dialog, whose Save adds it.` },
		"new-transfer": { effect: "view", label: L.newTransfer, on: `toolbar:${TRANSACTIONS}`, opens: "transfer-new", icon: "arrow-left-right", key: "t", describe: `Moves money between two of the person's accounts, in one ${N.chart} or across two (paying yourself from a company). It opens the Transfer dialog, whose Save adds it.` },
		"save-transaction": { effect: "write", describe: `The New ${N.transaction} dialog's Save: adds it.` },
		"save-transfer": { effect: "write", describe: "The Transfer dialog's Save: adds the transfer." },
		clear: { effect: "write", label: L.markCleared, on: "rows:transactions", when: { cleared: false }, icon: "circle-check", key: "c", revertible: true, describe: "Marks its posting on this account cleared: the bank shows it." },
		unclear: { effect: "write", label: L.markNotCleared, on: "rows:transactions", when: { cleared: true }, icon: "circle", key: "c", revertible: true },
		"delete-transaction": { effect: "destructive", label: L.delete, on: "rows:transactions", confirm: `Delete this ${N.transaction} for good, with its receipt links and ${N.settlement}s? The files stay where they are.`, icon: "trash-2", tone: "destructive", describe: `Deletes it for good (both sides of a transfer) with its receipt links and ${N.settlement}s.` },
		"add-split": { effect: "view", label: L.addSplit, on: "details:transactions", when: { transfer: false }, opens: "split-new", icon: "split", describe: `Divides it: another ${N.category}, or part to another account. It opens the Add ${N.split} dialog, whose Save adds it; the account's amount takes it up.` },
		"save-split": { effect: "write", describe: `The Add ${N.split} dialog's Save.` },
		"edit-split": { effect: "view", label: L.edit, on: "items:splits", opens: "split-edit", icon: "pencil", describe: `Changes a ${N.split}'s ${N.category} or account, amount or memo. It opens the Edit ${N.split} dialog, whose Save changes it.` },
		"save-split-edit": { effect: "write", describe: `The Edit ${N.split} dialog's Save.` },
		"remove-split": { effect: "destructive", label: L.remove, on: "items:splits", confirm: `Remove this ${N.split}? The account's amount changes by it.`, icon: "x", tone: "destructive", describe: `Removes the ${N.split}; the account's amount takes it up.` },
		"split-attribution": { effect: "view", label: L.splitAttribution, on: "details:transactions", when: { split: false, portions: false, transfer: false, category: true }, opens: "portion-split", icon: "split", describe: "Attributes part of it to something else. It opens the Split off part dialog, whose Save adds that portion." },
		"edit-portion": { effect: "view", label: L.edit, on: "items:portions", opens: "portion-edit", icon: "pencil", describe: "Changes a portion's amount, subject, context or classified state. It opens its dialog, whose Save changes it." },
		"save-portion": { effect: "write", describe: "The Attribution dialog's Save." },
		"split-portion": { effect: "view", label: L.splitOff, on: "items:portions", opens: "portion-split", icon: "split", describe: "Splits part of a portion off with its own subject and context. It opens the Split off part dialog." },
		"save-portion-split": { effect: "write", describe: "The Split off part dialog's Save: adds the portion, taken from the one it splits." },
		"remove-portion": { effect: "write", label: L.remove, on: "items:portions", icon: "x", describe: "Removes a portion; its amount goes back to the first remaining one." },
		"settle-transaction": { effect: "view", label: L.settle, on: "details:transactions", when: { transfer: false }, opens: "settle-entry", icon: "badge-check", describe: `Applies this ${N.transaction}'s money to an ${N.obligation} (an invoice). It opens its dialog, whose Save records the ${N.settlement}.` },
		"save-settle-entry": { effect: "write", describe: `The Settle dialog's Save: records the ${N.settlement}.` },
		"settle-suggested": { effect: "write", label: L.settleSuggested, on: "details:transactions", when: { suggested: true }, icon: "badge-check", describe: `Settles the open ${N.obligation} this ${N.transaction} looks like it pays (its drawer names it), with what's outstanding or what's left of the ${N.transaction}. A ${N.transaction} nobody has attributed yet is attributed to the ${N.obligation}'s arrangement.` },
		"remove-settlement": { effect: "destructive", label: L.remove, on: ["items:settles", "items:settlements"], confirm: `Remove this ${N.settlement}? The ${N.transaction} and the ${N.obligation} stay.`, icon: "unlink", tone: "destructive", describe: `Removes the ${N.settlement}; the ${N.obligation} is owed again by that much.` },
		"open-obligation": { effect: "view", agent: false, label: L.open, on: ["details:transactions", "details:counterparties"], icon: "arrow-up-right" },
		"add-receipt": { effect: "view", label: L.addReceipt, on: "details:transactions", opens: "document-new", icon: "file-plus", describe: "Links one of the person's files to it (a receipt, an invoice), where the file is. It opens the Add receipt dialog, whose Save adds the link." },
		"save-document": { effect: "write", describe: "The Add receipt or Add document dialog's Save: adds the link." },
		"open-document": { effect: "external", label: L.openFile, on: ["items:receipts", "items:documents"], icon: "external-link", describe: "Opens the file in its app on the person's Mac." },
		"reveal-document": { effect: "external", label: L.reveal, on: ["items:receipts", "items:documents"], icon: "folder-open", describe: "Shows the file in Finder." },
		"edit-document": { effect: "view", label: L.edit, on: ["items:receipts", "items:documents"], opens: "document-edit", icon: "pencil", describe: "Changes the link's path, title or notes. It opens its dialog, whose Save changes it." },
		"save-document-edit": { effect: "write", describe: "The Edit receipt dialog's Save: changes the link." },
		"remove-document": { effect: "destructive", label: L.remove, on: ["items:receipts", "items:documents"], confirm: "Remove this link? The file stays where it is.", icon: "unlink", tone: "destructive", describe: "Removes the link; the file stays where it is." },
		// ── Accounts ──
		"new-account": { effect: "view", label: L.newAccount, on: `toolbar:${ACCOUNTS}`, opens: "account-new", icon: "plus", primary: true, key: "n", describe: "Adds a financial account. It opens the New account dialog, whose Save adds it." },
		"save-account": { effect: "write", describe: "The New account dialog's Save: adds the account and its opening balance." },
		archive: { effect: "write", label: L.archive, on: "rows:accounts", when: { archived: false }, icon: "archive", key: "a", revertible: true, describe: `Keeps it with its ${N.transactions}, out of the way and out of the total (a closed account).` },
		unarchive: { effect: "write", label: L.unarchive, on: "rows:accounts", when: { archived: true }, icon: "archive-restore", key: "a", revertible: true },
		"delete-account": { effect: "destructive", label: L.delete, on: "rows:accounts", when: { used: false }, confirm: "Delete this account for good, with its opening balance?", icon: "trash-2", tone: "destructive", describe: `Deletes an account with no ${N.transactions}. One with ${N.transactions} is archived instead.` },
		"account-transaction": { effect: "view", label: L.accountTransaction, on: "details:accounts", when: { archived: false }, opens: "transaction-new", icon: "plus", describe: `Adds a ${N.transaction} on this account. It opens the New ${N.transaction} dialog with the account set.` },
		"open-transaction": { effect: "view", agent: false, label: L.open, on: ["details:accounts", "details:counterparties", "items:settlements"], icon: "arrow-up-right" },
		// ── Counterparties ──
		"new-counterparty": { effect: "view", label: L.newCounterparty, on: `toolbar:${COUNTERPARTIES}`, opens: "counterparty-new", icon: "plus", primary: true, key: "n", describe: `Adds a ${N.counterparty}. It opens its dialog, whose Save adds it. Typing a new name in a ${N.transaction}'s ${N.Counterparty} adds one too.` },
		"save-counterparty": { effect: "write", describe: `The New ${N.counterparty} dialog's Save.` },
		"delete-counterparty": { effect: "destructive", label: L.delete, on: "rows:counterparties", confirm: `Delete this ${N.counterparty}? Its ${N.transactions} stay, without one.`, icon: "trash-2", tone: "destructive", describe: `Deletes the ${N.counterparty}; its ${N.transactions} stay. One that is party to ${N.obligations} is refused.` },
		// ── Obligations ──
		"new-obligation": { effect: "view", label: L.newObligation, on: `toolbar:${OBLIGATIONS}`, opens: "obligation-new", icon: "plus", primary: true, key: "n", describe: `Adds an ${N.obligation} (an invoice issued or received). It opens its dialog, whose Save adds it.` },
		"save-obligation": { effect: "write", describe: `The New ${N.obligation} dialog's Save.` },
		"settle-obligation": { effect: "view", label: L.settleWith, on: ["rows:obligations", "details:obligations"], when: { void: false, paid: false }, opens: "settle-obligation", icon: "badge-check", key: "s", describe: `Records that a ${N.transaction} paid it, wholly or in part. It opens its dialog, whose Save records the ${N.settlement}.` },
		"save-settle-obligation": { effect: "write", describe: `The Settle dialog's Save: records the ${N.settlement}.` },
		"add-adjustment": { effect: "view", label: L.addAdjustment, on: "details:obligations", opens: "adjustment-new", icon: "plus-minus", describe: "Changes what it claims: a credit (negative) or a fee (positive). It opens its dialog, whose Save adds it." },
		"save-adjustment": { effect: "write", describe: "The Add adjustment dialog's Save." },
		"remove-adjustment": { effect: "destructive", label: L.remove, on: "items:adjustments", confirm: "Remove this adjustment?", icon: "x", tone: "destructive" },
		"add-document": { effect: "view", label: L.addDocument, on: "details:obligations", opens: "document-new", icon: "file-plus", describe: "Links the invoice or another file to it, where the file is. It opens the Add document dialog." },
		void: { effect: "write", label: L.voidIt, on: "rows:obligations", when: { void: false }, icon: "ban", revertible: true, describe: "Marks it void: kept, owes nothing (an invoice cancelled)." },
		unvoid: { effect: "write", label: L.unvoid, on: "rows:obligations", when: { void: true }, icon: "rotate-ccw", revertible: true },
		"delete-obligation": { effect: "destructive", label: L.delete, on: "rows:obligations", confirm: `Delete this ${N.obligation} for good, with its ${N.settlement}s and adjustments? The ${N.transactions} stay.`, icon: "trash-2", tone: "destructive" },
		// ── Settings ──
		"new-chart": { effect: "view", label: L.newChart, on: `page:${SETTINGS}`, opens: "chart", icon: "plus", describe: `Adds a ${N.chart} for a ${N.entity} (a company), with default ${N.categories}. It opens its dialog, whose Save adds it.` },
		"edit-chart": { effect: "view", label: L.edit, on: "rows:charts", opens: "chart", icon: "pencil", inline: true, describe: `Changes a ${N.chart}'s name or ${N.entity}.` },
		"save-chart": { effect: "write", describe: `The ${N.chart} dialog's Save: adds it, or changes it.` },
		"delete-chart": { effect: "destructive", label: L.delete, on: "rows:charts", when: { used: false, only: false }, confirm: `Delete this ${N.chart} with its ${N.ledger}s?`, icon: "trash-2", tone: "destructive" },
		"move-chart-up": { effect: "write", label: L.moveUp, on: "rows:charts", when: { first: false }, icon: "arrow-up" },
		"move-chart-down": { effect: "write", label: L.moveDown, on: "rows:charts", when: { last: false }, icon: "arrow-down" },
		"new-ledger": { effect: "view", label: L.newLedger, on: `page:${SETTINGS}`, opens: "ledger", icon: "plus", primary: true, describe: `Adds a ${N.category} (an income or expense ${N.ledger}) to a ${N.chart}. It opens its dialog, whose Save adds it.` },
		"edit-ledger": { effect: "view", label: L.edit, on: "rows:ledgers", opens: "ledger", icon: "pencil", key: "e", inline: true, describe: `Changes a ${N.ledger}: its name, and a ${N.category}'s type and group.` },
		"save-ledger": { effect: "write", describe: `The ${N.ledger} dialog's Save: adds it, or changes it.` },
		"delete-ledger": { effect: "destructive", label: L.delete, on: "rows:ledgers", when: { used: false, fixed: false }, confirm: `Delete this ${N.category}? Those in it come out of the group.`, icon: "trash-2", tone: "destructive", describe: `Deletes a ${N.category} nothing uses.` },
		"delete-used-ledger": { effect: "view", label: L.deleteMore, on: "rows:ledgers", when: { used: true, fixed: false }, opens: "ledger-delete", icon: "trash-2", tone: "destructive", describe: `Deletes a ${N.category} in use: its dialog asks the ${N.category} its postings move to (or uncategorized).` },
		"confirm-delete-ledger": { effect: "destructive", describe: `The Delete dialog's Delete: moves its postings and ${N.counterparties} and deletes it.` },
		"move-up": { effect: "write", label: L.moveUp, on: "rows:ledgers", when: { first: false, fixed: false }, icon: "arrow-up", describe: "Moves it up in its group: choices list them in this order." },
		"move-down": { effect: "write", label: L.moveDown, on: "rows:ledgers", when: { last: false, fixed: false }, icon: "arrow-down" },
	},
	dialogs: {
		"transaction-new": { title: L.newTransactionTitle, forms: ["transaction-draft"], submit: ["save-transaction"] },
		"transfer-new": { title: L.newTransferTitle, forms: ["transfer-draft"], submit: ["save-transfer"] },
		"split-new": { title: L.addSplitTitle, forms: ["split-draft"], submit: ["save-split"], facts: { portions: { describe: "The split's attribution has several portions: they're changed in the drawer's Attribution." } } },
		"split-edit": { title: L.editSplitTitle, forms: ["split-draft"], submit: ["save-split-edit"], facts: { portions: { describe: "The split's attribution has several portions: they're changed in the drawer's Attribution." } } },
		"portion-edit": { title: L.editPortionTitle, forms: ["portion-draft"], submit: ["save-portion"] },
		"portion-split": { title: L.splitOffTitle, forms: ["portion-draft"], submit: ["save-portion-split"] },
		"settle-entry": { title: L.settleTitle, forms: ["settle-entry-draft"], submit: ["save-settle-entry"] },
		"document-new": { title: "{title}", forms: ["document-draft"], submit: ["save-document"] },
		"document-edit": { title: L.editReceiptTitle, forms: ["document-draft"], submit: ["save-document-edit"] },
		"account-new": { title: L.newAccount, forms: ["account-draft"], submit: ["save-account"] },
		"counterparty-new": { title: L.newCounterpartyTitle, forms: ["counterparty-draft"], submit: ["save-counterparty"] },
		"obligation-new": { title: L.newObligationTitle, forms: ["obligation-draft"], submit: ["save-obligation"] },
		"settle-obligation": { title: L.settleWithTitle, forms: ["settle-obligation-draft"], submit: ["save-settle-obligation"] },
		"adjustment-new": { title: L.addAdjustmentTitle, forms: ["adjustment-draft"], submit: ["save-adjustment"] },
		chart: { title: "{title}", forms: ["chart-draft"], submit: ["save-chart"] },
		ledger: { title: "{title}", forms: ["ledger-draft"], submit: ["save-ledger"], facts: { editing: { describe: `It changes a ${N.ledger} that is there.` }, fixed: { describe: `A system ${N.ledger} or an account's: only its name changes.` } } },
		"ledger-delete": { title: L.deleteLedgerTitle, forms: ["ledger-move"], submit: ["confirm-delete-ledger"] },
	},
	forms: {
		// The drawers' fields, each saved as it changes; ToolBelt records and reverts them.
		transaction: {
			effect: "write",
			when: { transfer: false },
			fields: {
				counterparty: { label: L.counterparty, type: "combobox", options: { vocabulary: "counterparty-names" }, freeform: true, describe: COUNTERPARTY },
				amount: { label: L.amount, type: "text", describe: `${AMOUNT} With ${N.splits}, a new amount puts the difference on an uncategorized ${N.split}.` },
				date: { label: L.date, type: "datetime", time: false, describe: DATE },
				category: { label: L.category, type: "combobox", options: { vocabulary: "categories" }, describe: CATEGORY, when: { split: false } },
				subject: { label: L.subject, type: "combobox", options: { vocabulary: "world-things" }, describe: SUBJECT, when: { split: false, portions: false } },
				context: { label: L.context, type: "combobox", options: { vocabulary: "world-contexts" }, describe: CONTEXT, when: { split: false, portions: false } },
				classified: { label: L.classified, type: "switch", describe: CLASSIFIED, when: { split: false, portions: false } },
				account: { label: L.account, type: "select", options: { vocabulary: "accounts" }, describe: `The account it is seen from, by name (Vocabulary "accounts"): another of the same ${N.chart}.` },
				cleared: { label: L.cleared, type: "switch", describe: CLEARED },
				notes: { label: L.notes, type: "textarea" },
			},
		},
		transfer: {
			effect: "write",
			when: { transfer: true },
			fields: {
				from: { label: L.from, type: "select", options: { vocabulary: "accounts" }, describe: "The account the money left." },
				to: { label: L.to, type: "select", options: { vocabulary: "accounts" }, describe: "The account the money went to." },
				amount: { label: L.amount, type: "text", describe: TRANSFER_AMOUNT },
				date: { label: L.date, type: "datetime", time: false, describe: DATE },
				fromBooked: { label: L.bookedFrom, type: "combobox", options: { vocabulary: "booked" }, describe: `Across ${N.charts}: what the From account's ${N.chart} books it as (Vocabulary "booked": Between charts, or a ${N.category} such as Salaries).`, when: { cross: true } },
				toBooked: { label: L.bookedTo, type: "combobox", options: { vocabulary: "booked" }, describe: `Across ${N.charts}: what the To account's ${N.chart} books it as (Between charts, or a ${N.category} such as Salary).`, when: { cross: true } },
				cleared: { label: L.cleared, type: "switch", describe: `${CLEARED} Each side has its own: this row's account.` },
				notes: { label: L.notes, type: "textarea" },
			},
		},
		// The New dialogs' drafts, until Save.
		"transaction-draft": {
			effect: "view",
			fields: {
				account: { label: L.account, type: "select", options: { vocabulary: "accounts" }, required: true, describe: 'The account it is on, by name (Vocabulary "accounts").' },
				counterparty: { label: L.counterparty, type: "combobox", options: { vocabulary: "counterparty-names" }, freeform: true, describe: COUNTERPARTY },
				amount: { label: L.amount, type: "text", describe: AMOUNT },
				date: { label: L.date, type: "datetime", time: false, describe: `${DATE} Today unless set.` },
				category: { label: L.category, type: "combobox", options: { vocabulary: "categories" }, describe: CATEGORY },
				subject: { label: L.subject, type: "combobox", options: { vocabulary: "world-things" }, describe: SUBJECT },
				context: { label: L.context, type: "combobox", options: { vocabulary: "world-contexts" }, describe: CONTEXT },
				cleared: { label: L.cleared, type: "switch", describe: CLEARED },
				notes: { label: L.notes, type: "textarea" },
			},
		},
		"transfer-draft": {
			effect: "view",
			fields: {
				from: { label: L.from, type: "select", options: { vocabulary: "accounts" }, required: true, describe: "The account the money leaves." },
				to: { label: L.to, type: "select", options: { vocabulary: "accounts" }, required: true, describe: `The account the money goes to, in this ${N.chart} or another (each ${N.chart} then books it as Between charts; change that in its drawer).` },
				amount: { label: L.amount, type: "text", describe: TRANSFER_AMOUNT },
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
				amount: { label: L.amount, type: "text", describe: "How much of it to apply, as the person writes it; what's outstanding (or what's left of the transaction) unless set." },
			},
		},
		"settle-obligation-draft": {
			effect: "view",
			fields: {
				posting: { label: L.transaction, type: "select", options: { vocabulary: "settle-postings" }, required: true, describe: `The ${N.transaction} that paid it (Vocabulary "settle-postings"): money in for one owed to the person, out for one they owe, in its ${N.chart}.` },
				amount: { label: L.amount, type: "text", describe: "How much of it to apply; what's outstanding (or what's left of the transaction) unless set." },
			},
		},
		"adjustment-draft": {
			effect: "view",
			fields: {
				amount: { label: L.amount, type: "text", describe: 'The change to what it claims: negative for a credit or discount ("-200"), positive for a fee.' },
				date: { label: L.date, type: "datetime", time: false, describe: "The day it took effect; today unless set." },
				reason: { label: L.reason, type: "textarea", describe: "Why (an agreed repair credit, a late fee)." },
			},
		},
		"document-draft": { effect: "view", fields: DOCUMENT_FIELDS },
		account: { effect: "write", fields: ACCOUNT_FIELDS },
		"account-draft": { effect: "view", fields: ACCOUNT_FIELDS },
		counterparty: { effect: "write", fields: COUNTERPARTY_FIELDS },
		"counterparty-draft": { effect: "view", fields: COUNTERPARTY_FIELDS },
		obligation: { effect: "write", fields: OBLIGATION_FIELDS },
		"obligation-draft": { effect: "view", fields: OBLIGATION_FIELDS },
		// ── Settings ──
		currency: {
			effect: "write",
			fields: {
				currency: { label: L.currency, type: "combobox", options: { vocabulary: "currencies" }, freeform: true, describe: 'The currency every amount is in, by its ISO code (USD, EUR, GBP; Vocabulary "currencies", or any other ISO code). Once amounts are kept, only a currency with as many decimals is taken.' },
			},
		},
		"chart-draft": {
			effect: "view",
			fields: {
				name: { label: L.name, type: "text", describe: `The ${N.chart}'s name (Personal, Acme Ltd).` },
				entity: { label: L.entity, type: "combobox", options: { vocabulary: "world-things" }, describe: `Whose books these are: a World thing (Me, a company; Vocabulary "world-things"), or "" for none.` },
				entityName: { label: L.entityName, type: "text", describe: `The ${N.entity}'s name when World isn't there.` },
			},
		},
		"ledger-draft": {
			effect: "view",
			fields: {
				chart: { label: L.chart, type: "select", options: { vocabulary: "charts" }, describe: `The ${N.chart} it is in (Vocabulary "charts").`, when: { editing: false } },
				name: { label: L.name, type: "text", describe: `Its name (Groceries).` },
				type: { label: L.type, type: "select", options: LEDGER_TYPE_OPTIONS, describe: `Income or expense. One in a group has the group's type.`, when: { fixed: false } },
				parent: { label: L.group, type: "combobox", options: { vocabulary: "category-groups" }, describe: `The group it is in (Vocabulary "category-groups": top-level ${N.categories} of its ${N.chart}), or "" for none. Groups are one level deep.`, when: { fixed: false } },
			},
		},
		"ledger-move": {
			effect: "view",
			fields: { to: { label: L.moveTo, type: "combobox", options: { vocabulary: "categories" }, describe: `The ${N.category} of the same ${N.chart} its postings and ${N.counterparties} move to, or "" for uncategorized.` } },
		},
	},
	vocabularies: {
		accounts: { describe: "The person's financial accounts, by name", entries: () => lists.accounts() },
		charts: { describe: `The ${N.charts}, by name`, entries: () => lists.charts() },
		categories: { describe: `The ${N.categories} (income and expense ${N.ledger}s), by label; one in a group as "Group: Name", with the ${N.chart} after it when there are several`, entries: () => lists.categories() },
		"category-groups": { describe: `The top-level ${N.categories}, which can hold others`, entries: () => lists.groups() },
		"split-targets": { describe: `What a ${N.split} can be: a ${N.category}, or one of the person's accounts ("Account: Savings")`, entries: () => lists.splitTargets() },
		booked: { describe: `What a ${N.chart} books a transfer across ${N.charts} as: Between charts, or a ${N.category}`, entries: () => lists.booked() },
		counterparties: { describe: `The ${N.counterparties}, by name`, entries: () => lists.counterparties() },
		"counterparty-names": { describe: `A ${N.counterparty}, by name: one of them, or a new name, which adds it`, entries: () => lists.counterparties().map((p) => ({ id: p.label, label: p.label })) },
		"world-things": { describe: "World's people and things (and those Money links to), by World's id", entries: () => lists.things() },
		"world-contexts": { describe: "World's arrangements and happenings, by World's id", entries: () => lists.contexts() },
		"world-arrangements": { describe: "World's arrangements, by World's id", entries: () => lists.arrangements() },
		"open-obligations": { describe: `${N.Obligations} still owed, by their ${N.counterparty}, reference and due date`, entries: () => lists.openObligations() },
		"settle-postings": { describe: `${N.Transactions} with money left to apply to ${N.obligations}: their date, ${N.counterparty}, amount and account`, entries: () => lists.settlePostings() },
		currencies: { describe: "Currencies, by ISO code", entries: () => lists.currencies() },
	},
});

/** The manifest's screens' titles, as labels.ts has them. */
export const SCREEN_TITLES = SCREENS;
