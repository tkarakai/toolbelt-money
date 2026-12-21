// Fictional accounts, payees and transactions a sandboxed profile starts with (ToolBelt's sandbox
// mode), so a developer or a demo sees full screens. Never the person's own data. Amounts are in
// the currency's major units; days count back from today.

/** Accounts, with their opening balance and how many days ago they opened. */
export const SAMPLE_ACCOUNTS: { name: string; type: "checking" | "savings" | "credit" | "cash" | "loan"; opening: number; daysAgo: number; notes?: string; archived?: boolean }[] = [
	{ name: "Everyday checking", type: "checking", opening: 2450, daysAgo: 75, notes: "Harbor Bank, account ending 4471 (fictional)." },
	{ name: "Rainy-day savings", type: "savings", opening: 6000, daysAgo: 75 },
	{ name: "Visa card", type: "credit", opening: -320.4, daysAgo: 75, notes: "Statement closes on the 20th." },
	{ name: "Wallet", type: "cash", opening: 80, daysAgo: 75 },
	{ name: "Car loan", type: "loan", opening: -8900, daysAgo: 75, notes: "Northside Credit Union, 48 months." },
	{ name: "Old student account", type: "checking", opening: 0, daysAgo: 75, archived: true },
];

/** Payees, with their default category by label. */
export const SAMPLE_PAYEES: { name: string; category?: string; notes?: string }[] = [
	{ name: "Greenleaf Market", category: "Food: Groceries" },
	{ name: "Lakeside Property Management", category: "Home: Rent or mortgage" },
	{ name: "Brightwater Utilities", category: "Home: Utilities" },
	{ name: "Northside Garage", category: "Transport: Car upkeep" },
	{ name: "Quill & Ink Café", category: "Food: Eating out" },
	{ name: "Streamly", category: "Subscriptions" },
	{ name: "Acme Robotics Ltd", category: "Salary", notes: "Employer: paid on the 25th." },
	{ name: "Northside Credit Union", category: "Fees & interest" },
];

/** Transactions: account and payee by name, category by label (else the payee's), amount signed. */
export const SAMPLE_TRANSACTIONS: { account: string; payee?: string; category?: string; amount: number; daysAgo: number; cleared?: boolean; notes?: string }[] = [
	{ account: "Everyday checking", payee: "Acme Robotics Ltd", amount: 3850, daysAgo: 55, cleared: true },
	{ account: "Everyday checking", payee: "Lakeside Property Management", amount: -1400, daysAgo: 52, cleared: true },
	{ account: "Everyday checking", payee: "Brightwater Utilities", amount: -86.32, daysAgo: 48, cleared: true },
	{ account: "Visa card", payee: "Greenleaf Market", amount: -112.65, daysAgo: 45, cleared: true },
	{ account: "Visa card", payee: "Quill & Ink Café", amount: -14.8, daysAgo: 41, cleared: true },
	{ account: "Visa card", payee: "Streamly", amount: -11.99, daysAgo: 38, cleared: true },
	{ account: "Wallet", payee: "Quill & Ink Café", amount: -6.5, daysAgo: 34 },
	{ account: "Car loan", payee: "Northside Credit Union", amount: -28.4, daysAgo: 30, cleared: true, notes: "Interest." },
	{ account: "Everyday checking", payee: "Acme Robotics Ltd", amount: 3850, daysAgo: 25, cleared: true },
	{ account: "Everyday checking", payee: "Lakeside Property Management", amount: -1400, daysAgo: 22, cleared: true },
	{ account: "Visa card", payee: "Greenleaf Market", amount: -94.18, daysAgo: 16, cleared: true },
	{ account: "Visa card", payee: "Northside Garage", amount: -245, daysAgo: 12, notes: "Oil change and winter tyres on." },
	{ account: "Everyday checking", payee: "Brightwater Utilities", amount: -79.9, daysAgo: 9 },
	{ account: "Visa card", payee: "Greenleaf Market", amount: -61.37, daysAgo: 4 },
	{ account: "Visa card", payee: "Greenleaf Market", amount: 12.5, daysAgo: 3, notes: "Refund: returned the broken kettle." },
	{ account: "Wallet", payee: "Quill & Ink Café", amount: -4.75, daysAgo: 1 },
	{ account: "Rainy-day savings", category: "Interest", amount: 9.84, daysAgo: 2, cleared: true },
];

/** Transfers between accounts, by name. */
export const SAMPLE_TRANSFERS: { from: string; to: string; amount: number; daysAgo: number; cleared?: boolean; notes?: string }[] = [
	{ from: "Everyday checking", to: "Car loan", amount: 310, daysAgo: 30, cleared: true, notes: "Monthly car loan payment." },
	{ from: "Everyday checking", to: "Rainy-day savings", amount: 500, daysAgo: 24, cleared: true },
	{ from: "Everyday checking", to: "Visa card", amount: 432.53, daysAgo: 20, cleared: true, notes: "Paid last month's statement." },
	{ from: "Everyday checking", to: "Wallet", amount: 60, daysAgo: 14 },
];

/**
 * Receipt links: the transaction by its payee and how many days ago. With `text`, the file is
 * written into Money's own data folder so the link works; without it, the link shows its file as missing.
 */
export const SAMPLE_RECEIPTS: { payee: string; daysAgo: number; title: string; file: string; text?: string }[] = [
	{ payee: "Northside Garage", daysAgo: 12, title: "Garage invoice", file: "Northside Garage invoice.txt", text: "Northside Garage (fictional)\nOil change 89.00\nTyre change 156.00\nTotal 245.00\n" },
	{ payee: "Greenleaf Market", daysAgo: 16, title: "Grocery receipt", file: "Greenleaf receipt.pdf" },
];
