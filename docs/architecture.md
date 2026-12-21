# Architecture

Money is a portable ToolBelt plugin (`money`): a person's accounts, the transactions in them and
their balances, typed in by hand, with links to receipts. It keeps what money moved; what is
agreed (a lease, a subscription) belongs to World, and what is to be done about it to OnTrack. One
person's data, on one Mac, in one currency: there are no bank connections, no accounts and no
sharing.

| File | What it holds |
| --- | --- |
| `src/index.ts` | The entry: `definePlugin(moneyPlugin())`. |
| `src/plugin.ts` | The plugin: lifecycle, events, reverts, the dialogs' drafts, opening files, the sandbox sample. |
| `src/declared.ts` | Everything the screens offer, declared once (`declarePlugin`): agents' map and the screens' builders. |
| `src/ui.ts` | How the screens look: tables, drawers, dialogs; search, filters and date ranges. |
| `src/model.ts` | What Money keeps and its rules: currency and amounts, accounts, categories, payees, transactions, transfers, receipts, balances. |
| `src/store.ts` | The SQLite database: records and their revisions (World's store). |
| `src/sample.ts` | The fictional data a sandboxed profile starts with. |

## Data

One SQLite database, `money.sqlite`, in the plugin's data folder (`dataDir()`), in WAL mode.
Every change is written in a transaction before its event returns, so `prepare` always answers
ready. Changes that touch several records (a transfer's two sides, a deleted category's uses, a
Save that also adds a payee) run in one `store.transaction`; nested ones are savepoints and roll
back with the outer one.

| Table | Columns |
| --- | --- |
| `meta` | `key`, `value`: `schema`, the data schema (1), checked on open; `currency`, the home currency's ISO code; `seeded`, set once the currency and the default categories are made |
| `record` | `id` (one AUTOINCREMENT sequence across types: a deleted id is never reused), `type` (`account`, `category`, `payee`, `transaction`, `receipt`), `created` (epoch ms) |
| `revision` | `record`, `rev` (1, 2, …), `state` (JSON, keys sorted), `valid_from`, `recorded_at` |

**Facts are never overwritten.** As in World, every change adds a revision holding the record's
whole state after it; a change that changes nothing adds none; `recorded_at` is when Money learned
it and `valid_from` the local day it became true (an account's opening date, a transaction's date)
or null. Deleting a record deletes it and its revisions for good. ToolBelt's per-record History
(90 days, revertible) sits beside this.

A data schema change needs a new `data.schema`, an upgrade step and a manifest migration entry
(`migrate.js`, as World builds it from `src/migrate.ts`); Money has none yet.

### Currency and amounts

Every amount is an **integer in minor units** (cents for USD, yen for JPY), never a float, up to
`MAX_AMOUNT` (99,999,999,999,999). The home currency (`meta.currency`) gives the minor digits.
A new Money takes it from the Mac's region (`AppleLocale` through `/usr/bin/defaults`, else the
process's locale; `REGION_CURRENCY`), else USD. Settings offers `CURRENCIES`, a curated list, and
takes any other three-letter ISO code Intl knows. Once any amount is kept, a currency with a
different number of decimals is refused: the kept integers would change meaning. Changing to one
with the same decimals relabels every amount; nothing is converted.

`parseAmount` reads amounts as people write them: "1,234.56", "1.234,56", "1 234,56",
"(45.20)", "-$45.20", "€12", "12 EUR", with a real minus "−" too. The last `.` or `,` is the
decimal mark, except that a single mark followed by exactly three digits is grouping
("1,234" and "1.234" are a thousand two hundred thirty-four) unless the currency has three
decimals. Groups after the first must be three digits. More decimals than the currency has are
refused, not rounded. It answers the minor units and the sign written: `-1` for "-", "−" or
parentheses, `1` for "+", `0` for none.

A transaction's amount without a sign is **money out** unless its category is an income category
(`signedAmount`). An opening balance or a transfer's amount without a sign is positive. Amounts
show in en-US form with the currency's narrow symbol (`money`): "−$1,234.56", transactions with
"+" for money in; fields show them plain (`amountText`, "-1,234.56").

### Accounts

`{ name, type, opening, openingDate, notes, archived }`. `type` is one of `ACCOUNT_TYPES`
(checking, savings, credit card, cash, loan, other; each with an icon and a group name). Names
are unique without case, 1–200 characters; notes at most 100,000. `opening` is what was in it on
`openingDate` (negative for what is owed); the date can't be after today or after its first
transaction. An archived account keeps its transactions but takes no new ones. An account with
transactions can't be deleted: archive it, or delete them first.

**Balances** (`balances`): an account's balance is its opening plus every transaction; its
cleared balance the opening plus the cleared ones. The total adds the accounts that aren't
archived.

### Categories

`{ name, type, parent, order }`: `type` is `income` or `expense`; `parent` a group's id or null.
Groups are one level deep, and a group's categories have its type (changing a group's type
changes theirs). A name is unique among its siblings. A new Money starts with
`DEFAULT_CATEGORIES` (25: Salary, Interest and more for income; Home, Food and Transport groups
and others for expenses), once. Choices list them income first, each group followed by its
categories, labeled "Group: Name" (`categoryLabels`); `categoryNamed` takes a label or a unique
name. Deleting a used category moves its transactions and payees to another category, or to
none, and ungroups its categories.

### Payees

`{ name, category, notes }`: who money went to or came from. Names are unique without case.
`category` is the default that fills an empty Category when the payee is picked (in a dialog, a
drawer or an agent's change). Typing a name no payee has in a Payee field adds a payee. Deleting a
payee leaves its transactions without one.

### Transactions and transfers

`{ account, date, amount, payee, category, notes, cleared, transfer }`. `date` is a local day, not
after today and not before the account opened; `amount` is signed and never zero; `cleared` says
the bank has it. Newest first, by date then id.

A **transfer** is two transactions, linked through `transfer`, one out of an account and one into
another, equal and opposite, with no payee or category. They share the day, amount and notes
(`changeTransaction` and `changeTransfer` keep both in step in one transaction); each side keeps
its own account, cleared flag and receipts. Deleting either side deletes both.

`runningBalances` gives each transaction of one account its balance after it, from the opening.

### Receipts

`{ transaction, title, path, notes }`: a **link** to a file where it is. Money never copies,
moves or changes the file. A path is absolute (`~` and `file://` are expanded; at most 1,024
characters); the title defaults to the file's name. Open and Show in Finder run `/usr/bin/open`
(with `-R`); a missing file is refused with where it was; a sandboxed profile only says what it
would open. The sandbox's sample receipts live in Money's data folder and are kept as
`money-data:` paths, shown as "Money data/…". Deleting a transaction deletes its receipt links.

## Screens

Each page has a search box and filters (the SDK's view: their events never reach `onEvent`), a
summary and New (N). New opens a dialog over a draft kept per surface and instance, so an
agent's dialog never touches the person's. Save checks the draft, adds the record (and a new
payee), records the add, toasts and, for the person, selects the new row (`navigate`). A refused
Save shows why in the dialog and adds nothing. Drawer forms save each field as it changes; with
`ui.history` every drawer ends with History.

**Transactions** (`screen:transactions`, the default): the table `transactions`, Payee (or
"Transfer to/from X"; marks for Cleared and receipts), Category, Account, Date and Amount
(money in green), newest first, grouped by month. Filters: Account, Category (a group takes its
categories), Payee and Date (this month, last month, 30 and 90 days, this year, last year). With
one account filtered the table adds Balance (running) and the summary gives that account's
balance and cleared balance; otherwise it counts transactions, money in and out. Category and
Account hide first when narrow.

- Row actions: Clear (C) or Unclear, revertible from History; Delete (a transfer: Delete
  transfer, both sides), which asks first.
- New (N) starts in the filtered account, else the last used, else the first open one, today.
  Transfer (T) opens New transfer: From, To, Amount, Date, Cleared (both sides), Notes.
- The drawer: the `transaction` form (Payee as a free-form combobox, Amount, Date, Category,
  Account, Cleared, Notes), or for a transfer the `transfer` form (From, To, Amount, Date, this
  side's Cleared, Notes) and **Other side**, which opens it. Then **Receipts** (the list
  `receipts`): Open, Show in Finder, Edit, Remove; Add receipt opens its dialog.

**Accounts** (`screen:accounts`): the table `accounts`, Account, Type, Cleared and Balance
(negative in red), grouped by type; the summary gives the total and cleared total. Filters: Type
and Archive (without it archived accounts are left out; with it only they show).

- Row actions: Archive (A) or Unarchive, revertible; Delete only for an account without
  transactions.
- The drawer: the `account` form (Name, Type, Opening balance, Opened, Notes), Balance and
  Cleared, and **Transactions**: its ten newest, each opening it on Transactions; New
  transaction (for an open account) opens New transaction in it.

**Payees** (`screen:payees`): the table `payees`, Payee, Default category, Transactions and Last (its newest date). Row
action Delete asks first. The drawer: the `payee` form and its ten newest transactions.

**Settings** (`screen:settings`, `role: "settings"`): a page with the `currency` form (a
free-form combobox over `currencies`) and the **Categories** card: the table `categories`
(Category, Group, Used) grouped Income and Expenses, without drawers. Each row offers Edit (E,
inline), which opens the `category` dialog with its values, Delete (at once when unused, else
`category-delete`, which asks where its uses go), Move up and Move down among its siblings.

**Sandbox mode**: a sandboxed profile without accounts starts with `SAMPLE_ACCOUNTS` (one
archived), `SAMPLE_PAYEES`, `SAMPLE_TRANSACTIONS` and `SAMPLE_TRANSFERS`, dated back from today,
and `SAMPLE_RECEIPTS`: one with text written into the data folder (`Sample receipts`), one left
missing to show that state. All fictional, once.

## Agents

The manifest declares `agent.access: "act"`. `declared.ts` is the map agents read and the
screens' only source of actions and forms; ToolBelt refuses a render that doesn't match it.
Opening a New dialog is `view`; its Save is the one change. Fields are set in drawers (`write`
forms). Vocabularies: `accounts`, `categories` (by id, labeled "Group: Name"), `category-groups`,
`payees` (by id, for filters), `payee-names` (by name, for the free-form Payee field) and
`currencies`. An agent may also name an account or a category by its label. A transaction's
receipts are a list (`agent.lists`): agents run an item's action with row and item. Deletes are
`destructive` and always ask; Open and Show in Finder are `external`. Following links between
screens (`open-transaction`, `open-transfer`) is the person's only.

## Tests

`test/store.test.ts`: revisions and both times, unchanged changes, records by type, deletion and
ids, stable JSON, the schema check, nested transactions rolling back together.
`test/model.test.ts`: parsing amounts in people's formats and refusing bad ones, display, the
default currency by region and currency changes, accounts and their checks, balances and the
total, categories (defaults, groups, moves, deletes), payees, transactions' checks, running
balances, transfers kept in step, receipts and their paths. `test/plugin.test.ts` runs the plugin
on the SDK's fake host, checking every render against the declaration (`host.rejected`) and
every message against the host's validators (`host.invalid`): the four screens, their drawers,
New dialogs and refusals, a typed new payee and its default category, the sign rule, transfers,
Clear and Archive with their reverts, deletes, filters and the running balance, receipts (the
sandbox's refusal to open, a missing file), Settings' currency and categories, and the sandbox
sample. `scripts/verify-package.ts` runs the built archive as ToolBelt does, adds an account and a
transaction through events and checks `money.sqlite` keeps them.
