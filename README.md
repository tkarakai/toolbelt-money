# Toolbelt Money

Your money, typed in, as a [Toolbelt](https://github.com/tkarakai/toolbelt) plugin: your books and
any business's you run, your financial accounts, what money moved and what each part was for, and
what is owed. It sits beside [World](https://github.com/tkarakai/toolbelt-world), which keeps the people,
things and arrangements in your life, and [OnTrack](https://github.com/tkarakai/toolbelt-ontrack),
which keeps your tasks.

## Using it

Money uses the names of LifeOR2's finance design on every screen: charts of accounts, ledger
accounts, financial accounts, journal entries and their postings, attribution, counterparties and
monetary obligations.

Money keeps **books**: a **chart of accounts** for you, and one for each business you run. Each has
its **ledger accounts** (income and expense ones for what money is for, plus one per financial
account and a few system ones), and every **journal entry** balances in it, as in double-entry
bookkeeping, without you having to think about debits and credits.

**Financial accounts** lists your accounts, grouped by chart of accounts and by what they are, each
with its balance and its cleared balance (what the bank has shown), and each chart's total. Press
**N** for a new one: its name, its kind, its chart of accounts, and what was in it on the day you
start (negative for what you owe). Link it to its arrangement in World if you like. Archive (A)
keeps a closed account out of the way; one without journal entries can be deleted. Its kind says
what it is, and both this screen and its Kind filter group them:

- **Cash and banking**: Checking, Savings, Cash, Digital wallet (PayPal, Venmo, a prepaid card).
- **Investments**: Brokerage, Retirement (401(k), IRA, pension), Health savings (HSA, FSA),
  Education savings (529), Crypto.
- **Other assets**: Other asset.
- **Debt**: Credit card, Line of credit (a HELOC, an overdraft line), Loan, Mortgage, Other debt.

**Update value** (V, on Brokerage, Retirement and Crypto accounts) records what the account is worth
on a day, as its statement says: Money books the difference from its balance as a gain or loss to
**Investment gains & losses**. Record money you paid in or took out first, as a transfer or a
journal entry, so it doesn't count as a gain.

**Journal entries** lists every entry, seen from one of its financial accounts, newest first,
grouped by month. Press **N** for a new one: the financial account, the counterparty, the amount,
the day (today or earlier), the ledger account, and, if you use World, what it was for (a subject,
such as your car) and what it was part of (a context, such as the car lease or a trip; picking an
arrangement suggests what it is about). An amount without a sign is money out, unless its ledger
account is income; write "+" for money in (a refund). **C** marks one cleared; on Cash and Digital
wallet accounts they are cleared as you save them. Money out of a Health savings account starts on
Health, and money into it or a Retirement account on Employer contributions; choose another ledger
account if it was for something else.

- **Postings**: one payment for several things (groceries and a lamp) gets a posting per ledger
  account in its drawer; part of it can go to another of your financial accounts.
- **Attribution**: each posting can be divided further by what it was for, or marked as not
  classified yet. Filter by Attribution to find what still needs it.
- **Transfers** (T) move money between two of your financial accounts. Between your books and a
  company's (paying yourself a salary), each chart records it its own way: the company as Salaries,
  you as Salary, or "Between charts" until you say.
- **Filters**: Financial account, Ledger account, Counterparty, Date and Attribution. Filtered to
  one financial account, each entry shows the balance after it. **Search** finds words and amounts.
- **Documents**: link a receipt or an invoice from an entry's drawer. Money opens it or shows it in
  Finder, says when it's missing, and never copies, moves or changes your files.

**Counterparties** are who money goes to or comes from, each with a default ledger account that
fills in when you pick them, and optionally who they are in World. Type a new name to add one.

**Monetary obligations** are invoices and bills: who owes whom (receivable or payable), how much,
and when it's due. Press **N** for one you issued or received. Settle it (S) with the journal entry
that paid it, in part or in full; one payment can settle several, and one invoice can take several
payments. A credit or a late fee is an adjustment. What's outstanding and whether it's open, partly
settled, settled, overdue or void are worked out from those, never typed. By default you see what's
still owed.

With World, its **commitment schedules** come in by themselves: the rent your tenants pay you, the
premium you pay your insurer, a variable utilities bill (by its estimate). **Expected flows** lists
what they predict for the next 90 days ("Rent, Jan 2027: $2,000.00 from Jordan Lee"), and each
becomes a monetary obligation on its day, with its arrangement as the context and its counterparty
linked to the person or company in World. Change a schedule in World and what's still to come
follows; what's already due or paid stays as it was. When an entry looks like it pays one (the same
counterparty, about the amount, near the due day), its drawer says so: **Settle it** settles it and
says what the payment was for (the arrangement and what it's about), unless you already have.

What a schedule says about paying it comes along (a World whose `subjects` is 1.8 or later). With days of grace, a
payment is overdue only once they have run out: until then its row reads "Late after Dec 16 ·
due Dec 1" and nothing is red. One that is **paid automatically** says so under its title and in its
drawer; Money still waits for you to confirm the payment. A **deposit**'s payment and its return
are expected flows and monetary obligations like any other.

A **loan payment** is interest, principal and often escrow in one amount. When World's schedule
says which loan a payment repays, the arrangement has an interest rate, and a financial account of
kind Loan or Mortgage is linked to that arrangement, the drawer also offers **Settle and split** and says what
it would book: "interest $1,203.11 to Fees & interest: Maple Street mortgage interest, principal
$496.89 to Maple Street mortgage, escrow $450.00 to Home: Rent or mortgage". Interest is a month of
the yearly rate on what the loan account owed before the payment, on the loan's own ledger account
(added the first time; what it was for, the house, is its attribution); escrow is what the schedule names (to an escrow account linked to
the same arrangement, if you keep one); the rest is principal, a transfer that takes the loan
down. It is one change you can revert, and it leaves an ordinary split you can edit.

**Settings** (ToolBelt's Settings → Plugin settings → Money) is organized by **chart of accounts**
(one per person or business, optionally linked to World): a sidebar lists them in your order (drag
to reorder, right-click for Move and Delete, "+" for a new one), and beside it the chosen one's
name, reporting entity and **currency** (yours from ToolBelt's Language & region to start; it can
change until the chart has entries), edited in place, with its **ledger accounts**, optionally under
a parent account one level deep (Food: Groceries). A ledger
account's drawer changes its name, type and parent account as you type. Deleting a ledger
account in use asks where its postings go.

- **Amounts and dates are written your region's way.** Every amount and date follows ToolBelt's
  Settings → Language & region: the region decides how numbers and dates look, the currency only
  its symbol and decimals ("$1,234.56" and "Mar 3, 2027" in the US, "1.234,56 US$" and "3 Mar 2027"
  in Germany). Amount fields take amounts the same way. Change the region and every screen redraws.
- **One currency per chart of accounts.** Each chart keeps its books in its own currency, and
  every entry in it is in that currency. Moving money between charts in different currencies comes
  later; World schedules in another currency than their chart's are named, not used.
- **Nothing is overwritten.** Money keeps every version of everything you change, with when it
  changed. A drawer's **History** shows recent changes and can revert them.
- **World** is optional. With it, Money's subject, context, entity and arrangement fields list
  World's people, things, arrangements and events; without it, Money shows the names it last
  saw. Allow Money to use World's subjects in ToolBelt's plugin manager. In turn, Money offers
  World what was spent on and earned from each of your people, things, arrangements and
  events (its `attributions` service, described in [docs/architecture.md](docs/architecture.md#the-attributions-service)),
  whether each payment of World's schedules is paid (its `obligations` service,
  [docs/architecture.md](docs/architecture.md#the-obligations-service)) and the balances of the
  financial accounts you link to an arrangement in World (its `accounts` service,
  [docs/architecture.md](docs/architecture.md#the-accounts-service)), once you allow World to use them.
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
journal entries with postings and attribution, a salary between the two, invoices and a sample receipt
in Money's own data folder; beside a sandboxed World whose sample mortgage says what its payment
repays, also that mortgage's loan account and a payment to try Settle and split on. How it works: [docs/architecture.md](docs/architecture.md). Releases:
[docs/releases.md](docs/releases.md).
