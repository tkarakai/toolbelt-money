# Toolbelt Money

Your money, typed in, as a [Toolbelt](https://github.com/tkarakai/toolbelt) plugin: your books and
any business's you run, your accounts, what money moved and what each part was for, and what is
owed. It sits beside [World](https://github.com/tkarakai/toolbelt-world), which keeps the people,
things and arrangements in your life, and [OnTrack](https://github.com/tkarakai/toolbelt-ontrack),
which keeps your tasks.

## Using it

Money keeps **books**: a chart of accounts for you, and one for each business you run. Each has
its categories (income and expense), and every transaction balances in it, as in double-entry
bookkeeping, without you having to think about debits and credits.

**Accounts** lists your checking and savings accounts, credit cards, cash and loans, grouped by
whose books they are in, each with its balance and its cleared balance (what the bank has shown),
and each book's total. Press **N** for a new one: its name, its kind, whose books, and what was in
it on the day you start (negative for what you owe). Link it to its arrangement in World if you
like. Archive (A) keeps a closed account out of the way; one without transactions can be deleted.

**Transactions** is every transaction, newest first, grouped by month. Press **N** for a new one:
the account, the counterparty, the amount, the day (today or earlier), the category, and, if you
use World, what it was for (a subject, such as your car) and what it was part of (a context, such
as the car lease or a trip; picking an arrangement suggests what it is about). An amount without a sign
is money out, unless its category is income; write "+" for money in (a refund). Amounts can be
written as you like: "1,234.56", "1.234,56", "$45", "(12.50)". **C** marks one cleared.

- **Splits**: one payment for several things (groceries and a lamp) gets a split per category in
  its drawer; part of it can go to another of your accounts.
- **Attribution**: each part can be divided further by what it was for, or marked as not
  classified yet. Filter by Attribution to find what still needs it.
- **Transfers** (T) move money between two of your accounts. Between your books and a company's
  (paying yourself a salary), each book records it its own way: the company as Salaries, you as
  Salary, or "Between charts" until you say.
- **Filters**: Account, Category, Counterparty, Date and Attribution. Filtered to one account,
  each transaction shows the balance after it. **Search** finds words and amounts.
- **Receipts**: link a receipt or an invoice from a transaction's drawer. Money opens it or shows
  it in Finder, says when it's missing, and never copies, moves or changes your files.

**Counterparties** are who money goes to or comes from, each with a default category that fills in
when you pick them, and optionally who they are in World. Type a new name to add one.

**Obligations** are invoices and bills: who owes whom, how much, and when it's due. Press **N** for
one you issued or received. Settle it (S) with the transaction that paid it, in part or in full;
one payment can settle several, and one invoice can take several payments. A credit or a late fee
is an adjustment. What's outstanding and whether it's open, partly paid, paid, overdue or void are
worked out from those, never typed. By default you see what's still owed.

With World, its **schedules** come in by themselves: the rent your tenants pay you, the premium you
pay your insurer, a variable utilities bill (by its estimate). **Upcoming** lists what they predict
for the next 90 days ("Rent, Jan 2027: €2,000.00 from Jordan Lee"), and each becomes an obligation
on its day, with its arrangement as the context and its counterparty linked to the person or
company in World. Change a schedule in World and what's still to come follows; what's already due
or paid stays as it was. When a transaction looks like it pays one (the same counterparty, about the
amount, near the due day), its drawer says so: **Settle it** settles it and says what the payment
was for (the arrangement and what it's about), unless you already have.

**Settings** (ToolBelt's Settings → Plugin settings → Money) holds the **home currency** every
amount is in, which starts as your region's, the **charts of accounts** (one per person or
business, optionally linked to World), and each chart's **categories**, optionally in groups one
level deep (Food: Groceries). Deleting a category in use asks where its transactions go.

- **Nothing is overwritten.** Money keeps every version of everything you change, with when it
  changed. A drawer's **History** shows recent changes and can revert them.
- **World** is optional. With it, Money's subject, context, entity and arrangement fields list
  World's people, things, arrangements and happenings; without it, Money shows the names it last
  saw. Allow Money to use World's subjects in ToolBelt's plugin manager. In turn, Money offers
  World what was spent on and earned from each of your people, things, arrangements and
  happenings (its `attributions` service, described in [docs/architecture.md](docs/architecture.md#the-attributions-service)),
  once you allow World to use it.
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
profile starts with a fictional person's and company's books: accounts, counterparties,
transactions with splits and attribution, a salary between the two, invoices and a sample receipt in
Money's own data folder. How it works: [docs/architecture.md](docs/architecture.md). Releases:
[docs/releases.md](docs/releases.md).
