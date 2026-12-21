// Everything Money's screens offer, declared once (`declarePlugin`, capability
// `agent.declared-map`): ToolBelt computes Money's map for agents from this alone and refuses a
// screen that isn't what it says, and ui.ts draws the screens from it. Opening a dialog is `view`;
// its Save is the change. A record's fields are set in its drawer, which saves as it changes.
import { declarePlugin, type Facts, type VocabularyEntry } from "@toolbelt/sdk";
import { ACCOUNT_TYPES, CATEGORY_TYPES } from "./model";

/** The screens, by manifest id, and their surfaces. */
export const TRANSACTIONS = "transactions";
export const ACCOUNTS = "accounts";
export const PAYEES = "payees";
export const SETTINGS = "settings";
export const surface = (screen: string) => `screen:${screen}`;
/** The Archive filter's one option. */
export const ARCHIVED = "yes";

/** The Date filter's options: each a range of days ending today (`dateRange` in ui.ts). */
export const DATE_RANGES = [
	{ value: "this-month", label: "This month" },
	{ value: "last-month", label: "Last month" },
	{ value: "30d", label: "Last 30 days" },
	{ value: "90d", label: "Last 90 days" },
	{ value: "this-year", label: "This year" },
	{ value: "last-year", label: "Last year" },
];

const AMOUNT =
	'The amount, as the person writes it ("45.20", "1,234.56"). Without a sign it follows the category: money out for an expense category or none, money in for an income one. "-45.20" is always money out and "+45.20" money in (a refund, a deposit).';
const PAYEE = 'Who the money went to or came from, by name (Vocabulary "payee-names"), or a new name, which adds that payee. Picking a payee with a default category fills in an empty Category.';
const CATEGORY = 'What it was for, by name (Vocabulary "categories"; "Food: Groceries" for a category in a group), or "" for none. Categories are made in Settings.';
const DATE = "The day the money moved: today or earlier, not before the account opened.";
const CLEARED = "On when the bank shows it (on the statement): the cleared balance counts only these.";
const TRANSFER_AMOUNT = 'How much moved from From to To, as the person writes it ("500", "1,250.00"); always positive.';

/** A transaction's facts, which its row's actions and drawer depend on. A true-or-false fact left out is false. */
export const transactionFacts = (t: { cleared: boolean; transfer: number | null }): Facts => ({ ...(t.cleared && { cleared: true }), ...(t.transfer !== null && { transfer: true }) });
export const accountFacts = (a: { archived: boolean }, used: boolean): Facts => ({ ...(a.archived && { archived: true }), ...(used && { used: true }) });
export const categoryFacts = (used: boolean, first: boolean, last: boolean): Facts => ({ ...(used && { used: true }), ...(first && { first: true }), ...(last && { last: true }) });

/** What the vocabularies read from the running plugin's data (plugin.ts binds them when it starts). */
export type Lists = {
	accounts: () => VocabularyEntry[];
	categories: () => VocabularyEntry[];
	groups: () => VocabularyEntry[];
	payees: () => VocabularyEntry[];
	currencies: () => VocabularyEntry[];
};
let lists: Lists = { accounts: () => [], categories: () => [], groups: () => [], payees: () => [], currencies: () => [] };
export const bindLists = (read: Lists) => void (lists = read);

const ACCOUNT_FIELDS = {
	name: { label: "Name", type: "text" as const, describe: "The account's name as the person calls it (Everyday checking, Visa card, Wallet)." },
	type: { label: "Type", type: "select" as const, options: ACCOUNT_TYPES.map((t) => ({ value: t.value, label: t.label })) },
	opening: { label: "Opening balance", type: "text" as const, describe: 'What was in it on its opening date ("1,250.00"); negative for what is owed, as on a credit card or a loan ("-830.00").' },
	openingDate: { label: "Opened", type: "datetime" as const, time: false, describe: "The day its opening balance was true: no transaction can be before it." },
	notes: { label: "Notes", type: "textarea" as const },
};
const PAYEE_FIELDS = {
	name: { label: "Name", type: "text" as const, describe: "Who money goes to or comes from (Greenleaf Market, Employer Ltd)." },
	category: { label: "Default category", type: "combobox" as const, options: { vocabulary: "categories" }, describe: 'The category a transaction with this payee starts with (Vocabulary "categories"), or "" for none.' },
	notes: { label: "Notes", type: "textarea" as const },
};

export const ui = declarePlugin({
	purpose: "Your money, typed in: accounts and their balances, transactions with payees and categories, transfers between accounts and links to receipts, in one home currency.",
	surfaces: {
		[surface(TRANSACTIONS)]: {
			purpose: "Every transaction, newest first, grouped by month; filtered to one account it shows the balance after each. A transaction's drawer edits it and links its receipts.",
			filters: {
				account: { label: "Account", options: { vocabulary: "accounts" } },
				category: { label: "Category", options: { vocabulary: "categories" } },
				payee: { label: "Payee", options: { vocabulary: "payees" } },
				date: { label: "Date", options: DATE_RANGES },
			},
			tables: {
				transactions: {
					row: "A transaction, titled by its payee (or Transfer to/from the other account), with its date, category, account and amount (negative: money out).",
					facts: {
						cleared: { describe: "The bank has cleared it." },
						transfer: { describe: "One side of a transfer between two accounts: its drawer edits both sides at once." },
					},
					forms: ["transaction", "transfer"],
					lists: {
						receipts: { label: "Receipts", item: "A link to one of the person's files: its title and path", describe: "Money links to files where they are and never copies, moves or changes them. The drawer's Add receipt adds one." },
					},
				},
			},
		},
		[surface(ACCOUNTS)]: {
			purpose: "Accounts (checking, savings, credit cards, cash, loans), grouped by type, each with its balance and cleared balance, and the total.",
			filters: {
				type: { label: "Type", options: ACCOUNT_TYPES.map((t) => ({ value: t.value, label: t.label })) },
				archived: { label: "Archive", options: [{ value: ARCHIVED, label: "Archived" }] },
			},
			tables: {
				accounts: {
					row: "An account, titled by its name.",
					facts: {
						archived: { describe: "Archived: kept, out of the way, out of the total. The Archive filter shows archived ones only." },
						used: { describe: "It has transactions: it can be archived, not deleted." },
					},
					forms: ["account"],
				},
			},
		},
		[surface(PAYEES)]: {
			purpose: "Payees: who money goes to or comes from, each with the category its transactions start with.",
			tables: { payees: { row: "A payee, titled by its name.", forms: ["payee"] } },
		},
		[surface(SETTINGS)]: {
			purpose: "Settings: the home currency every amount is in, and the income and expense categories, optionally in groups.",
			forms: ["currency"],
			tables: {
				categories: {
					row: "A category, titled by its name.",
					facts: {
						used: { describe: "Transactions or payees use it: deleting it asks where they move." },
						first: { describe: "It is first in its group." },
						last: { describe: "It is last in its group." },
					},
				},
			},
		},
	},
	actions: {
		// ── Transactions ──
		"new-transaction": { effect: "view", label: "New", on: `toolbar:${TRANSACTIONS}`, opens: "transaction-new", icon: "plus", primary: true, key: "n", describe: "Adds a transaction. It opens the New transaction dialog, whose Save adds it." },
		"new-transfer": { effect: "view", label: "Transfer", on: `toolbar:${TRANSACTIONS}`, opens: "transfer-new", icon: "arrow-left-right", key: "t", describe: "Moves money between two of the person's accounts (to savings, paying a card). It opens the Transfer dialog, whose Save adds both sides." },
		"save-transaction": { effect: "write", describe: "The New transaction dialog's Save: adds the transaction." },
		"save-transfer": { effect: "write", describe: "The Transfer dialog's Save: adds the transfer, both sides." },
		clear: { effect: "write", label: "Mark cleared", on: "rows:transactions", when: { cleared: false }, icon: "circle-check", key: "c", revertible: true, describe: "Marks it cleared: the bank shows it." },
		unclear: { effect: "write", label: "Mark not cleared", on: "rows:transactions", when: { cleared: true }, icon: "circle", key: "c", revertible: true },
		"delete-transaction": { effect: "destructive", label: "Delete", on: "rows:transactions", when: { transfer: false }, confirm: "Delete this transaction for good, with its receipt links? The files stay where they are.", icon: "trash-2", tone: "destructive", describe: "Deletes it for good with its receipt links (the files stay)." },
		"delete-transfer": { effect: "destructive", label: "Delete", on: "rows:transactions", when: { transfer: true }, confirm: "Delete this transfer for good, both sides, with their receipt links?", icon: "trash-2", tone: "destructive", describe: "Deletes the transfer for good: both sides, from both accounts." },
		"open-transfer": { effect: "view", agent: false, label: "Open", on: "details:transactions", icon: "arrow-up-right" },
		"add-receipt": { effect: "view", label: "Add receipt", on: "details:transactions", opens: "receipt-new", icon: "file-plus", describe: "Links one of the person's files to it (a receipt, an invoice), where the file is. It opens the Add receipt dialog, whose Save adds the link." },
		"save-receipt": { effect: "write", describe: "The Add receipt dialog's Save: adds the link." },
		"open-receipt": { effect: "external", label: "Open", on: "items:receipts", icon: "external-link", describe: "Opens the file in its app on the person's Mac." },
		"reveal-receipt": { effect: "external", label: "Show in Finder", on: "items:receipts", icon: "folder-open", describe: "Shows the file in Finder." },
		"edit-receipt": { effect: "view", label: "Edit", on: "items:receipts", opens: "receipt-edit", icon: "pencil", describe: "Changes the link's path, title or notes. It opens the Edit receipt dialog, whose Save changes it." },
		"save-receipt-edit": { effect: "write", describe: "The Edit receipt dialog's Save: changes the link." },
		"remove-receipt": { effect: "destructive", label: "Remove", on: "items:receipts", confirm: "Remove this link? The file stays where it is.", icon: "unlink", tone: "destructive", describe: "Removes the link; the file stays where it is." },
		// ── Accounts ──
		"new-account": { effect: "view", label: "New account", on: `toolbar:${ACCOUNTS}`, opens: "account-new", icon: "plus", primary: true, key: "n", describe: "Adds an account. It opens the New account dialog, whose Save adds it." },
		"save-account": { effect: "write", describe: "The New account dialog's Save: adds the account." },
		archive: { effect: "write", label: "Archive", on: "rows:accounts", when: { archived: false }, icon: "archive", key: "a", revertible: true, describe: "Keeps it with its transactions, out of the way and out of the total (a closed account)." },
		unarchive: { effect: "write", label: "Unarchive", on: "rows:accounts", when: { archived: true }, icon: "archive-restore", key: "a", revertible: true },
		"delete-account": { effect: "destructive", label: "Delete", on: "rows:accounts", when: { used: false }, confirm: "Delete this account for good?", icon: "trash-2", tone: "destructive", describe: "Deletes an account with no transactions. One with transactions is archived instead." },
		"account-transaction": { effect: "view", label: "New transaction", on: "details:accounts", when: { archived: false }, opens: "transaction-new", icon: "plus", describe: "Adds a transaction on this account. It opens the New transaction dialog with the account set, whose Save adds it." },
		"open-transaction": { effect: "view", agent: false, label: "Open", on: ["details:accounts", "details:payees"], icon: "arrow-up-right" },
		// ── Payees ──
		"new-payee": { effect: "view", label: "New payee", on: `toolbar:${PAYEES}`, opens: "payee-new", icon: "plus", primary: true, key: "n", describe: "Adds a payee. It opens the New payee dialog, whose Save adds it. Typing a new name in a transaction's Payee adds one too." },
		"save-payee": { effect: "write", describe: "The New payee dialog's Save: adds the payee." },
		"delete-payee": { effect: "destructive", label: "Delete", on: "rows:payees", confirm: "Delete this payee? Its transactions stay, without a payee.", icon: "trash-2", tone: "destructive", describe: "Deletes the payee; its transactions stay, without a payee." },
		// ── Settings ──
		"new-category": { effect: "view", label: "New category", on: `page:${SETTINGS}`, opens: "category", icon: "plus", primary: true, describe: "Adds a category. It opens the category's dialog, whose Save adds it." },
		"edit-category": { effect: "view", label: "Edit", on: "rows:categories", opens: "category", icon: "pencil", key: "e", inline: true, describe: "Changes a category: its name, type and group." },
		"save-category": { effect: "write", describe: "The category dialog's Save: adds the category, or changes it." },
		"delete-category": { effect: "destructive", label: "Delete", on: "rows:categories", when: { used: false }, confirm: "Delete this category? Categories in it come out of the group.", icon: "trash-2", tone: "destructive", describe: "Deletes a category no transaction or payee uses; categories in it, a group, come out of it." },
		"delete-used-category": { effect: "view", label: "Delete…", on: "rows:categories", when: { used: true }, opens: "category-delete", icon: "trash-2", tone: "destructive", describe: "Deletes a category transactions or payees use: its dialog asks the category they move to (or none), and its Delete moves them and deletes it." },
		"confirm-delete-category": { effect: "destructive", describe: "The Delete category dialog's Delete: moves its transactions and payees to the category chosen (or none) and deletes it." },
		"move-up": { effect: "write", label: "Move up", on: "rows:categories", when: { first: false }, icon: "arrow-up", describe: "Moves the category up in its group: choices list them in this order." },
		"move-down": { effect: "write", label: "Move down", on: "rows:categories", when: { last: false }, icon: "arrow-down", describe: "Moves the category down in its group." },
	},
	dialogs: {
		"transaction-new": { title: "New transaction", forms: ["transaction-draft"], submit: ["save-transaction"] },
		"transfer-new": { title: "Transfer", forms: ["transfer-draft"], submit: ["save-transfer"] },
		"receipt-new": { title: "Add receipt", forms: ["receipt-draft"], submit: ["save-receipt"] },
		"receipt-edit": { title: "Edit receipt", forms: ["receipt-draft"], submit: ["save-receipt-edit"] },
		"account-new": { title: "New account", forms: ["account-draft"], submit: ["save-account"] },
		"payee-new": { title: "New payee", forms: ["payee-draft"], submit: ["save-payee"] },
		category: { title: "{title}", forms: ["category-draft"], submit: ["save-category"] },
		"category-delete": { title: "Delete {name}", forms: ["category-move"], submit: ["confirm-delete-category"] },
	},
	forms: {
		// The drawer's fields, each saved as it changes; ToolBelt records and reverts them.
		transaction: {
			effect: "write",
			when: { transfer: false },
			fields: {
				payee: { label: "Payee", type: "combobox", options: { vocabulary: "payee-names" }, freeform: true, describe: PAYEE },
				amount: { label: "Amount", type: "text", describe: AMOUNT },
				date: { label: "Date", type: "datetime", time: false, describe: DATE },
				category: { label: "Category", type: "combobox", options: { vocabulary: "categories" }, describe: CATEGORY },
				account: { label: "Account", type: "select", options: { vocabulary: "accounts" }, describe: 'The account it is on, by name (Vocabulary "accounts").' },
				cleared: { label: "Cleared", type: "switch", describe: CLEARED },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		transfer: {
			effect: "write",
			when: { transfer: true },
			fields: {
				from: { label: "From", type: "select", options: { vocabulary: "accounts" }, describe: "The account the money left. Changing it changes both sides." },
				to: { label: "To", type: "select", options: { vocabulary: "accounts" }, describe: "The account the money went to. Changing it changes both sides." },
				amount: { label: "Amount", type: "text", describe: TRANSFER_AMOUNT },
				date: { label: "Date", type: "datetime", time: false, describe: `${DATE} Both sides share it.` },
				cleared: { label: "Cleared", type: "switch", describe: `${CLEARED} Each side has its own: this row's account.` },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		// The New dialogs' drafts, until Save.
		"transaction-draft": {
			effect: "view",
			fields: {
				account: { label: "Account", type: "select", options: { vocabulary: "accounts" }, required: true, describe: 'The account it is on, by name (Vocabulary "accounts").' },
				payee: { label: "Payee", type: "combobox", options: { vocabulary: "payee-names" }, freeform: true, describe: PAYEE },
				amount: { label: "Amount", type: "text", describe: AMOUNT },
				date: { label: "Date", type: "datetime", time: false, describe: `${DATE} Today unless set.` },
				category: { label: "Category", type: "combobox", options: { vocabulary: "categories" }, describe: CATEGORY },
				cleared: { label: "Cleared", type: "switch", describe: CLEARED },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		"transfer-draft": {
			effect: "view",
			fields: {
				from: { label: "From", type: "select", options: { vocabulary: "accounts" }, required: true, describe: "The account the money leaves." },
				to: { label: "To", type: "select", options: { vocabulary: "accounts" }, required: true, describe: "The account the money goes to." },
				amount: { label: "Amount", type: "text", describe: TRANSFER_AMOUNT },
				date: { label: "Date", type: "datetime", time: false, describe: `${DATE} Today unless set.` },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		"receipt-draft": {
			effect: "view",
			fields: {
				path: { label: "File", type: "text", describe: "The file's full path on the person's Mac (/Users/…/receipt.pdf or ~/Documents/receipt.pdf). Money links to it where it is and never copies it." },
				title: { label: "Title", type: "text", describe: "What to call it (Receipt, Invoice 2231); the file's name unless set." },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		account: { effect: "write", fields: ACCOUNT_FIELDS },
		"account-draft": { effect: "view", fields: ACCOUNT_FIELDS },
		payee: { effect: "write", fields: PAYEE_FIELDS },
		"payee-draft": { effect: "view", fields: PAYEE_FIELDS },
		// ── Settings ──
		currency: {
			effect: "write",
			fields: {
				currency: { label: "Home currency", type: "combobox", options: { vocabulary: "currencies" }, freeform: true, describe: 'The currency every amount is in, by its ISO code (USD, EUR, GBP; Vocabulary "currencies", or any other ISO code). Once amounts are kept, only a currency with as many decimals is taken.' },
			},
		},
		"category-draft": {
			effect: "view",
			fields: {
				name: { label: "Name", type: "text", describe: "The category's name (Groceries)." },
				type: { label: "Type", type: "select", options: CATEGORY_TYPES, describe: "Income or expense. A category in a group has the group's type." },
				parent: { label: "Group", type: "combobox", options: { vocabulary: "category-groups" }, describe: 'The group it is in (Vocabulary "category-groups": top-level categories of its type), or "" for none. Groups are one level deep.' },
			},
		},
		"category-move": {
			effect: "view",
			fields: { to: { label: "Move them to", type: "combobox", options: { vocabulary: "categories" }, describe: 'The category its transactions and payees move to (Vocabulary "categories"), or "" for none.' } },
		},
	},
	vocabularies: {
		accounts: { describe: "The person's accounts, by name", entries: () => lists.accounts() },
		categories: { describe: 'The categories, by name; one in a group as "Group: Name"', entries: () => lists.categories() },
		"category-groups": { describe: "The top-level categories, which can hold others", entries: () => lists.groups() },
		payees: { describe: "The payees, by name", entries: () => lists.payees() },
		"payee-names": { describe: "A transaction's payee, by name: one of the payees, or a new name, which adds that payee", entries: () => lists.payees().map((p) => ({ id: p.label, label: p.label })) },
		currencies: { describe: "Currencies, by ISO code", entries: () => lists.currencies() },
	},
});
