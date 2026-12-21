# Toolbelt Money

Your accounts, transactions and balances, typed in, as a
[Toolbelt](https://github.com/tkarakai/toolbelt) plugin. It sits beside
[World](https://github.com/tkarakai/toolbelt-world), which keeps the people, things and
arrangements in your life, and [OnTrack](https://github.com/tkarakai/toolbelt-ontrack), which keeps
your tasks.

## Using it

**Accounts** lists your checking and savings accounts, credit cards, cash and loans, grouped by
type, each with its balance and its cleared balance (what the bank has shown), and the total of
them all. Press **N** for a new one: its name, its type and what was in it on the day you start
(negative for what you owe, as on a card or a loan). Archive (A) keeps a closed account and its
transactions out of the way and out of the total; an account with no transactions can be deleted.

**Transactions** is every transaction, newest first, grouped by month. Press **N** for a new one:
the account, the payee, the amount, the day (today or earlier) and the category. An amount without
a sign is money out, unless its category is income; write "+" for money in (a refund) or "-" for
money out. Amounts can be written as you like: "1,234.56", "1.234,56", "$45", "(12.50)". Press
**T** to move money between two of your accounts (to savings, paying off a card): a transfer is
kept as its two sides, and changing or deleting one changes both. **C** marks one cleared.

- **Filters**: Account, Category, Payee and Date (this month, last month, the last 30 or 90 days,
  this year, last year). Filtered to one account, each transaction shows the balance after it.
- **Search** finds words in payees, categories, accounts, notes and amounts.
- **Receipts**: link a receipt or an invoice from a transaction's drawer. Money opens it or shows it
  in Finder, says when it's missing, and never copies, moves or changes your files.

**Payees** are who money goes to or comes from, each with a default category that fills in when you
pick it. Type a new name in a transaction's Payee to add one.

**Settings** (ToolBelt's Settings → Plugin settings → Money, or the cog in Money's header) holds the
**home currency** every amount is in, which starts as your region's, and the **categories**: income
and expense, optionally in groups one level deep (Food: Groceries). Add, rename, regroup, reorder
and delete them; deleting one in use asks where its transactions and payees go.

- **Nothing is overwritten.** Money keeps every version of everything you change, with when it
  changed. A drawer's **History** shows recent changes and can revert them.
- **Agents** you allow in Settings → Agent Access can read Money and add or change things; each
  change asks you first.

Your data stays on your Mac, in Money's data folder.

## Development

Use Bun 1.4.4:

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun run package && bun scripts/verify-package.ts
```

Try a build in ToolBelt's plugin development mode with a sandboxed profile
([docs](https://github.com/tkarakai/toolbelt/blob/main/docs/plugin-development.md)): a sandboxed
profile starts with fictional accounts, payees and transactions, including a sample receipt in
Money's own data folder. How it works: [docs/architecture.md](docs/architecture.md). Releases:
[docs/releases.md](docs/releases.md).
