// Every word Money's screens show for its concepts, in one place, so the wording can change here
// alone: screen and column titles, field and action labels, filter options, empty states and the
// nouns messages use. Screens use LifeOR2's names (docs/architecture.md, "Glossary"): journal
// entries, ledger accounts (income and expense ones too), financial accounts, postings, monetary
// obligations. The manifest's screen titles (toolbelt.json) repeat `SCREENS`: change both.

const listOf = (items: string[]) => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** Nouns the screens and messages use for each concept. */
export const N = {
	chart: "chart of accounts",
	charts: "charts of accounts",
	Chart: "Chart of accounts",
	Charts: "Charts of accounts",
	ledger: "ledger account",
	ledgers: "ledger accounts",
	Ledger: "Ledger account",
	Ledgers: "Ledger accounts",
	account: "financial account",
	accounts: "financial accounts",
	Account: "Financial account",
	Accounts: "Financial accounts",
	entry: "journal entry",
	entries: "journal entries",
	Entry: "Journal entry",
	Entries: "Journal entries",
	posting: "posting",
	postings: "postings",
	Posting: "Posting",
	Postings: "Postings",
	transfer: "transfer",
	Transfer: "Transfer",
	counterparty: "counterparty",
	counterparties: "counterparties",
	Counterparty: "Counterparty",
	Counterparties: "Counterparties",
	obligation: "monetary obligation",
	obligations: "monetary obligations",
	Obligation: "Monetary obligation",
	Obligations: "Monetary obligations",
	settlement: "settlement",
	settlements: "settlements",
	Settlements: "Settlements",
	adjustment: "adjustment",
	adjustments: "adjustments",
	Adjustments: "Adjustments",
	expected: "expected flow",
	expecteds: "expected flows",
	Expected: "Expected flow",
	Expecteds: "Expected flows",
	attribution: "attribution",
	Attribution: "Attribution",
	portion: "portion",
	portions: "portions",
	subject: "subject",
	Subject: "Subject",
	context: "context",
	Context: "Context",
	/** What a context is (LifeOR2 §10.3): what the money was part of. */
	contextIs: "an arrangement or an event",
	document: "document",
	documents: "documents",
	Documents: "Documents",
	entity: "reporting entity",
	Entity: "Reporting entity",
	schedule: "commitment schedule",
	Schedule: "Commitment schedule",
} as const;

/** The manifest's screens' titles (toolbelt.json repeats them). */
export const SCREENS = { transactions: N.Entries, accounts: N.Accounts, counterparties: N.Counterparties, obligations: N.Obligations, settings: "Settings" };

/** The five types of ledger account, as the screens name them. */
export const LEDGER_TYPE_LABELS = {
	asset: { label: "Asset", plural: "Assets" },
	liability: { label: "Liability", plural: "Liabilities" },
	equity: { label: "Equity", plural: "Equity" },
	income: { label: "Income", plural: "Income" },
	expense: { label: "Expense", plural: "Expenses" },
} as const;

/** Kinds of financial account. */
export const ACCOUNT_KIND_LABELS = {
	checking: { label: "Checking", plural: "Checking" },
	savings: { label: "Savings", plural: "Savings" },
	cash: { label: "Cash", plural: "Cash" },
	wallet: { label: "Digital wallet", plural: "Digital wallets" },
	brokerage: { label: "Brokerage", plural: "Brokerage" },
	retirement: { label: "Retirement", plural: "Retirement" },
	hsa: { label: "Health savings", plural: "Health savings" },
	education: { label: "Education savings", plural: "Education savings" },
	crypto: { label: "Crypto", plural: "Crypto" },
	other: { label: "Other asset", plural: "Other assets" },
	credit: { label: "Credit card", plural: "Credit cards" },
	line: { label: "Line of credit", plural: "Lines of credit" },
	loan: { label: "Loan", plural: "Loans" },
	mortgage: { label: "Mortgage", plural: "Mortgages" },
	"other-debt": { label: "Other debt", plural: "Other debts" },
} as const;
/** The sections of the Kind filter, in Financial accounts' order (`ACCOUNT_KINDS` in model.ts). */
export const ACCOUNT_KIND_SECTIONS = { banking: "Cash and banking", investing: "Investments", otherAsset: "Other assets", debt: "Debt" } as const;

/** What a monetary obligation is from the reporting entity's side, and its derived status. */
export const DIRECTION_LABELS = { receivable: "Receivable", payable: "Payable" } as const;
export const STATUS_LABELS = { open: "Open", partly: "Partly settled", paid: "Settled", overdue: "Overdue", void: "Void" } as const;
/** The Status filter's option for expected flows (the Monetary obligations table's last group). */
export const UPCOMING_LABEL = N.Expecteds;

/** The names of the system ledger accounts every chart of accounts has (renamable). */
export const SYSTEM_LEDGER_NAMES = {
	opening: "Opening balances",
	between: "Between charts",
	"uncategorized-income": "Uncategorized income",
	"uncategorized-expense": "Uncategorized expenses",
	gains: "Investment gains & losses",
} as const;

/** The labels of fields, columns and actions. */
export const L = {
	// Journal entries
	newTransaction: "New",
	newTransactionTitle: `New ${N.entry}`,
	newTransfer: "Transfer",
	newTransferTitle: "Transfer",
	counterparty: N.Counterparty,
	amount: "Amount",
	/** Whether an amount is money out of the financial account or into it. */
	flow: "In or out",
	flowOut: "Money out",
	flowIn: "Money in",
	net: "Net",
	splitsAddUp: (account: string) => `Seen from ${account}: its amount is what these add up to.`,
	date: "Date",
	category: N.Ledger,
	account: N.Account,
	cleared: "Cleared",
	notes: "Notes",
	subject: N.Subject,
	context: N.Context,
	classified: "Classified",
	from: "From",
	to: "To",
	/** The Transfer dialog, when From and To are one account. */
	sameAccount: (name: string) => `From and To are both ${name}: a ${N.transfer} moves money between two ${N.accounts}. Choose another one.`,
	bookedFrom: "From books it as",
	bookedTo: "To books it as",
	splitTo: N.Ledger,
	memo: "Memo",
	balance: "Balance",
	markCleared: "Mark cleared",
	markNotCleared: "Mark not cleared",
	delete: "Delete",
	deleteMore: "Delete…",
	open: "Open",
	edit: "Edit",
	remove: "Remove",
	addSplit: `Add ${N.posting}`,
	addSplitTitle: `Add ${N.posting}`,
	editSplitTitle: `Edit ${N.posting}`,
	splitOff: "Split off",
	splitAttribution: `Split ${N.attribution}`,
	splitOffTitle: `Split off a ${N.portion}`,
	editPortionTitle: N.Attribution,
	addReceipt: `Add ${N.document}`,
	editReceiptTitle: `Edit ${N.document}`,
	file: "File",
	title: "Title",
	openFile: "Open",
	reveal: "Show in Finder",
	settle: "Settle",
	settleTitle: `Settle a ${N.obligation}`,
	settles: "Settles",
	otherSide: "Other side",
	transferTo: (name: string) => `Transfer to ${name}`,
	transferFrom: (name: string) => `Transfer from ${name}`,
	noCounterparty: "No counterparty",
	noCategory: `No ${N.ledger}`,
	splitCount: (n: number) => `${n} ${N.postings}`,
	unclassified: "Unclassified",
	general: "Classified: nothing in particular",
	accountChoice: (name: string) => `${N.Account}: ${name}`,
	// Filters
	attributionFilter: N.Attribution,
	unclassifiedOption: "Unclassified",
	dateRanges: { "this-month": "This month", "last-month": "Last month", "30d": "Last 30 days", "90d": "Last 90 days", "this-year": "This year", "last-year": "Last year" },
	// Financial accounts
	newAccount: `New ${N.account}`,
	name: "Name",
	kind: "Kind",
	chart: N.Chart,
	opening: "Opening balance",
	opened: "Opened",
	arrangement: "Arrangement in World",
	/** Under a Context field: what it takes. */
	contextHint: `${N.contextIs.charAt(0).toUpperCase()}${N.contextIs.slice(1)} in World it was part of.`,
	archive: "Archive",
	unarchive: "Unarchive",
	archiveFilter: "Archive",
	archivedOption: "Archived",
	accountTransaction: `New ${N.entry}`,
	updateValue: "Update value",
	/** An entry Update value made, as the register titles it. */
	valueUpdate: "Value update",
	newValue: "Value",
	valueChange: "Change",
	total: "Total",
	// Counterparties
	newCounterparty: `New ${N.counterparty}`,
	newCounterpartyTitle: `New ${N.counterparty}`,
	defaultLedger: `Default ${N.ledger}`,
	noDefault: `No default ${N.ledger}`,
	worldThing: "In World",
	lastUsed: "Last used",
	// Monetary obligations
	newObligation: "New",
	newObligationTitle: `New ${N.obligation}`,
	direction: "Direction",
	reference: "Reference",
	due: "Due",
	original: "Amount",
	outstanding: "Outstanding",
	status: "Status",
	statusFilter: "Status",
	directionFilter: "Direction",
	addAdjustment: `Add ${N.adjustment}`,
	addAdjustmentTitle: `Add ${N.adjustment}`,
	reason: "Reason",
	obligation: N.Obligation,
	voidIt: "Void",
	unvoid: "Restore",
	addDocument: `Add ${N.document}`,
	addDocumentTitle: `Add ${N.document}`,
	upcoming: N.Expecteds,
	expectedIn: "Expected in",
	expectedOut: "Expected out",
	/** The groups of Monetary obligations, by how soon they're due. */
	urgency: { overdue: "Overdue", soon: "Next 7 days", later: "Later", paid: "Settled", void: "Void" },
	/** An expected flow's Status cell: not owed yet. */
	expectedStatus: "Expected",
	/** The Monetary obligations table's last group. */
	expectedGroup: (days: number) => `${N.Expecteds} · next ${days} days`,
	expectedAsLastSeen: `${N.Expecteds} as last seen: World isn't connected.`,
	nobody: "nobody",
	estimate: "Estimate",
	estimateHint: "A variable amount: World's estimate until you change it",
	fromWorld: "From World",
	schedule: N.Schedule,
	arrangementTerm: (arrangement: string, term: string) => `${term} · ${arrangement}`,
	fromSchedule: (arrangement: string, term: string) => `From ${arrangement}'s ${term} in World.`,
	together: (names: string[], direction: "receivable" | "payable") => (direction === "receivable" ? `${listOf(names)} owe it together.` : `Owed to ${listOf(names)} together.`),
	otherCurrency: (schedule: string, currency: string, chart: string, chartCurrency: string) => `Not shown: ${schedule} is in ${currency}, and ${chart}'s books are in ${chartCurrency}. Moving money between currencies comes later.`,
	suggested: "Looks like it pays",
	settleSuggested: "Settle it",
	settleSplit: "Settle and split",
	/** Settle and split asked for a payment it can't divide by itself. */
	noSplit: "It can't be split by itself: it needs a loan's payment (World's schedule says which loan), its interest rate in World, and a financial account of kind Loan or Mortgage linked to that arrangement. Settle it, and add its postings in its drawer.",
	/** The Settles card, before what Settle and split would book: "interest $1,203.11 to Fees & interest: Maple Street mortgage interest, …". */
	splitLead: "Settle and split also divides it:",
	/** A loan payment's parts, as the Settles card and an approval name them, and as their postings' memos. */
	splitParts: { interest: "interest", principal: "principal", escrow: "escrow" },
	splitMemo: { interest: "Interest", principal: "Principal", escrow: "Escrow" },
	/** After a ledger account Settle and split would add: "Fees & interest: Maple Street mortgage interest (new)". */
	addedMark: "new",
	/** What a schedule says about paying it (World's subjects 1.8). */
	autopay: "Paid automatically",
	autopayHint: "You still confirm the payment here.",
	lateAfter: "late after",
	lateFee: "Late fee",
	/** An agent's approval: the verb that heads a settlement, what it adds, and the verb that removes one. */
	settleVerb: "Settle",
	settledWith: "Settled with",
	removeSettlement: `Remove ${N.settlement}`,
	settleWith: `Settle with a ${N.entry}`,
	settleWithTitle: `Settle with a ${N.entry}`,
	transaction: N.Posting,
	// Settings
	currency: "Currency",
	currencyFixed: `Fixed: it has ${N.entries} or ${N.obligations}`,
	newChart: `New ${N.chart}`,
	newChartTitle: `New ${N.chart}`,
	editChartTitle: "Edit {name}",
	entity: N.Entity,
	entityName: "Entity's name",
	newLedger: `New ${N.ledger}`,
	newLedgerTitle: `New ${N.ledger}`,
	type: "Type",
	group: "Parent account",
	used: "Used",
	moveUp: "Move up",
	moveDown: "Move down",
	moveTo: "Move them to",
	deleteLedgerTitle: "Delete {name}",
	save: "Save",
} as const;
