# Architecture

Money is a portable ToolBelt plugin (`money`): the person's books, typed in by hand. It follows
LifeOR2's finance design (`lifeor2/docs/design/redesign-spec.md`, sections 10–12): charts of
accounts with ledger accounts, financial accounts on them, balanced journal entries, attribution
of each posting to World's subjects, counterparties, and monetary obligations with their
settlements and adjustments. It keeps what money moved and what is owed; the people, things and
arrangements money is about belong to World, and what is to be done to OnTrack. One person's data,
on one Mac: no bank connections, no accounts and no sharing. Each chart of accounts keeps its books
in one currency.

| File | What it holds |
| --- | --- |
| `src/index.ts` | The entry: `definePlugin(moneyPlugin())`. |
| `src/plugin.ts` | The plugin: lifecycle, events, drawer fields, reverts, the dialogs' drafts, World's service, opening files, the sandbox sample. |
| `src/preview.ts` | What an agent's change would do (approval previews), as a summary in Money's words; it reads and changes nothing. |
| `src/declared.ts` | Everything the screens offer, declared once (`declarePlugin`): agents' map and the screens' builders. |
| `src/ui.ts` | How the screens look: tables, drawers, dialogs; search, filters and date ranges. |
| `src/labels.ts` | Every word the screens show for a concept, a field, a column or an action, in one place. |
| `src/model.ts` | What Money keeps and its rules: charts, ledger accounts, financial accounts, entries, attribution, counterparties, documents, obligations. |
| `src/amounts.ts` | Currencies (the SDK's ISO 4217 table), writing amounts and dates by the person's preferences (the SDK's format functions), day arithmetic and the size limits. |
| `src/world.ts` | World's `subjects` service as Money uses it: the catalog, names last seen, suggestions, arrangements in detail. |
| `src/attributions.ts` | The `attributions` service Money provides: its params, answers and the fingerprints its change signals compare. |
| `src/obligations.ts` | The `obligations` service Money provides: whether each schedule occurrence is paid, as a record facet status, and the fingerprints its change signals compare. |
| `src/accounts.ts` | The `accounts` service Money provides: the financial accounts linked to World's arrangements with their balances, and the fingerprints its change signals compare. |
| `src/schedules.ts` | World's commitment schedules and deposits read into occurrences for each chart: roles on a day, shares, segments, keys, the day a payment is late. |
| `src/loans.ts` | A loan payment's parts (escrow, a month's interest, principal) in exact minor units, and what a schedule repays as World says it. |
| `src/store.ts` | The SQLite database: records and their revisions (World's store), and World's names last seen. |
| `src/upgrade.ts` | Upgrades money.sqlite from an older data schema, one step per schema. |
| `src/migrate.ts` | The manifest's migration entry (`migrate.js`): runs `upgrade.ts` on ToolBelt's staged data. |
| `src/sample.ts` | The fictional data a sandboxed profile starts with. |

## Glossary

Each concept, its record, and where LifeOR2 defines it. Screens, the agent map, code and docs all
use these names (screen titles are their plurals: Journal entries, Financial accounts, Monetary
obligations); screen words live in `src/labels.ts`. Code keeps a few older ids that are stable
contracts (the `transactions` screen and table, `category` fields and filters, `add-split`): ids
are not words on screen.

| Concept | In Money | LifeOR2 |
| --- | --- | --- |
| Chart of accounts | `chart`: the books of one reporting entity | §10.1 |
| Reporting entity | A chart's `entity`, a World thing (Me, a company), with `entityName` without World | §10.1 |
| Ledger account | `ledger`: Asset, Liability, Equity, Income or Expense, optional parent | §10.1 |
| Financial account | `account`: typed metadata (bank, card, cash, loan) on one asset or liability ledger account | §10.2 |
| Opening balance | A balanced opening entry against the chart's Opening balances (Equity) | §11 |
| Journal entry | `entry`: day, counterparty, notes and its postings | §10.1 |
| Posting | An entry's `postings[]`: ledger account and signed integer amount, debit positive | §10.1, §3.3 |
| Register row | A journal entry seen from one financial account's posting; its other postings are listed under Postings: an income or expense ledger account, or another financial account (a transfer) | §14.2 |
| Attribution | `attribution`: a posting's set of portions, replaced whole, each replacement a revision | §10.3 |
| Portion | An amount of the posting with an optional subject and context, or explicitly unclassified | §10.3 |
| Subject | The World thing a portion was for (`subject`) | §5, §10.3 |
| Context | The World arrangement or event a portion or an obligation was part of (`context`) | §10.3, §12.2 |
| Beneficiary | Not yet: shares of a portion, room left in `Portion` | §10.3 |
| Counterparty | `counterparty`: who money goes to or comes from, optionally a World thing | §10.3 |
| Monetary obligation | `obligation`: creditor, debtor, due day, original amount, optional context; receivable or payable from the reporting entity's side | §12.2 |
| Settlement | `settlement`: part of an obligation paid by one canonical cash posting | §12.2 |
| Adjustment | `adjustment`: a signed change to what an obligation claims (a credit, a fee) | §12.2, §14.3 |
| Commitment schedule | A World arrangement's `commitment-schedule` term: who pays whom, how much, how often, as a timeline of segments (World keeps it) | §12.1 |
| Schedule occurrence | One date of a schedule for one chart, keyed `world:<term>:<date>`: an expected flow's and its obligation's `occurrence` | §12.1 |
| Expected flow | `expected`: an occurrence kept before it is due (predicted date, amount, direction, source arrangement and term), linked to its obligation once incurred, void when World no longer schedules it | §13 |
| Document, receipt | `document`: a link to a file where it is, on an entry (a receipt) or an obligation | §3.4 |

Where Money differs from LifeOR2, on purpose:

- **Edits are revisions, not reversals.** LifeOR2 makes posted entries immutable and corrects them
  with reversal entries. Money changes an entry in place as a new revision of its record, which
  keeps every earlier state and when it was recorded; there are no drafts.
- **Books are cash based.** An entry's day is when money moved. Obligations aren't recognized in
  the ledger (no receivable or payable postings): outstanding is derived from settlements.
- **One currency per chart.** Every ledger account and posting of a chart is in the chart's
  currency, so "sum to zero per currency" is "sum to zero per chart". Moving money between charts
  in different currencies (exchange) comes later.
- **Financial accounts don't need World.** LifeOR2 hangs one on an account arrangement; Money's
  `arrangement` link is optional.

## Data

One SQLite database, `money.sqlite`, in the plugin's data folder (`dataDir()`), in WAL mode.
Every change is written in a transaction before its event returns, so `prepare` always answers
ready. Changes that touch several records (an entry and its attributions, a deleted category's
postings, a Save that also adds a counterparty) run in one `store.transaction`; nested ones are
savepoints and roll back with the outer one.

| Table | Columns |
| --- | --- |
| `meta` | `key`, `value`: `schema`, the data schema (2), checked on open; `seeded`, set once the person's chart is made; `personal-chart`, that chart's id; `self-linked`, set once the person's chart took World's Me |
| `record` | `id` (one AUTOINCREMENT sequence across types: a deleted id is never reused), `type` (`chart`, `ledger`, `account`, `counterparty`, `entry`, `attribution`, `document`, `obligation`, `settlement`, `adjustment`, `expected`), `created` (epoch ms) |
| `revision` | `record`, `rev` (1, 2, …), `state` (JSON, keys sorted), `valid_from`, `recorded_at` |
| `seen` | `id` (World's), `name`, `type`, `at`: the names World last gave what Money links to. Not facts: changed in place |

**Facts are never overwritten.** As in World, every change adds a revision holding the record's
whole state after it; a change that changes nothing adds none; `recorded_at` is when Money learned
it and `valid_from` the local day it became true (an entry's day, an account's opening day) or
null. Deleting a record deletes it and its revisions for good. ToolBelt's per-record History
(90 days, revertible) sits beside this.

The store refuses a data schema other than the one the code reads. ToolBelt runs the manifest's
migration entry (`migrate.js`, built from `src/migrate.ts`) on a staged copy of the data before a new
version starts; `src/upgrade.ts` upgrades it in one transaction. A data schema change needs a new
`data.schema`, a step there and a fixture written by the released version before it. Schema 1 (0.1.0
to 0.4.0) → 2: every chart gets its Investment gains & losses.

### Currency and amounts

Every amount is an **integer in minor units** (cents for USD, yen for JPY), never a float, up to
`MAX_AMOUNT` (99,999,999,999,999). Postings are **debit positive**: money into an asset, an
expense, less owed on a liability.

**Each chart has a currency** (`ChartState.currency`, an ISO 4217 code from the SDK's `CURRENCIES`),
and it gives the minor digits of everything in it: its ledger accounts, financial accounts,
postings, obligations and expected flows. The person's chart and a new chart start in the person's
currency (`ctx.preferences.currency`, ToolBelt's Settings → Language & region; USD when ToolBelt
doesn't say or names a currency the SDK doesn't list). A chart's currency can change until it has
journal entries (an opening balance counts) or monetary obligations (`currencyFixed`); then it
stays. An entry's postings are all in one currency; a transfer between financial accounts in
charts with different currencies, a posting to another currency, moving a financial account with
an opening balance or an obligation to a chart in another currency are refused with
`BETWEEN_CURRENCIES`, "Moving money between currencies comes later".

**Format.** The person's region decides how numbers and dates look; the currency supplies only its
symbol and decimals. Screens never format: every amount is a typed value (`typed.money(minor,
code)`) and every day a `typed.date`, in table cells, list subtitles and meta, stats, group summaries
and page summaries, and ToolBelt writes them by the person's Language & region (capability
`ui.typed-values`, required). What Money writes as text itself (records, toasts, refusals, dialog
and card descriptions, agents' answers) uses the SDK's `formatMoney` and `formatDate` with
`ctx.preferences` (`moneyText`, `dateText`, `Money.moneyIn`, `Money.day`); the SDK re-renders open
screens when preferences change (capability `preferences`, optional; without it the defaults, US
English). History keeps a record as it was written then. Kept text is the one exception: a schedule
occurrence's reference ("Rent, Jan 2027", `monthText`; "Cleaning, Jan 5, 2027", `keptDay`) is a name
stored on the expected flow and its obligation, so it has one form; a table title that still ends
in it shows the period typed (`periodTitle`: the month in the `month` style).

**Date styles** (`ui.date-styles`, optional; the SDK writes them as text for older hosts): the
register's Date, Due, Last used, list subtitles and sentences use `day` ("Dec 28"; "28 Dec" in
Germany) for this year's dates (`nearDay`); another year's keep the year ("Jan 5, 2027"). The
register's month header gives the year. `day` rather than `weekday`, so a folded date on a phone
leaves room for the line it joins.

**Today** is the person's, in their time zone (Language & region): `Money.today()` is
`localToday(prefs, now)`, what `ctx.today()` gives, with Money's clock so tests can set it. Overdue,
the urgency groups, Due's "In 5 days", which expected flows are incurred, the Date filter's ranges
and the latest day an entry may have all count from it.

**Amount fields** are the host's money fields (`type: "money"`, value `{ minor, currency }`), in
the chart's currency (the `currency` field extra), so the person types amounts their region's way.
A money field in another currency is refused. Agents set them as "1234.50 USD"; text Money reads
itself goes through the SDK's `parseMoney` with the person's preferences.

With charts in several currencies, the New dialogs offer the others beside the amount (the field's
`currencies`; New journal entry and Transfer only those with an open financial account). Picking one
while the amount is empty (the `field` event's `currency`) moves the dialog there (`inCurrency`):
New journal entry and Transfer to the open financial account used last in it (From for a
transfer), New monetary obligation and New financial account to the first chart in it. Elsewhere
the chart fixes the currency, and a picked one is refused in words ("The amount stays in USD, the
currency of its chart of accounts: …").

**Choices** of two to four short options are segmented controls (`appearance: "segmented"`,
`ui.segmented-field`, optional; a dropdown on older hosts): In or out, Receivable or payable, and a
ledger account's Income or expense. Columns that matter on a phone fold under the title when
ToolBelt drops them for width (`fold`): the register's Date, counterparties' Last used and a
chart's Currency. A folded value stays whole and the line it joins gives way, so Financial
accounts' Cleared doesn't fold (the kind under the name reads better on a phone), nor does Monetary
obligations' Due: the line under its title already says how soon ("67 days overdue"), which a
folded "Due Oct 15" would push out. A folded value keeps its cell's tone (ToolBelt 0.51.0), but a
red date still says less than the words it would cut ("Receivable · 6… · Due Oct 15").

**Drawer sections' buttons** are icons with their label as a tooltip, except where an icon alone
doesn't say what it does (`showLabel`, `ui.section-button-label`, optional; older hosts draw the
icon alone): a suggested settlement's Settle it (filled, `primary`, the section's main action),
Settles' Settle when there is no suggestion (its check mark alone reads as a status), Postings'
Split attribution (Add posting beside it is a plus), and a monetary obligation's Settle with a
journal entry and Add adjustment (outlined). A long label moves the buttons under the section's
title, at the right.

On screen every amount reads as the financial account sees it: negative is money out of it, "+"
money in. A money field holds no sign, so a journal entry's direction is its **In or out** field
(`flow`): an income ledger account makes it Money in unless the person chose; a negative amount
typed or "+20" written as text sets it. A split's amount is positive the way the account's money
went (spent on it for money out, earned from it for money in). An opening balance, an adjustment
and a split are signed; a transfer's, an obligation's and a settlement's amount are positive.

### Charts and ledger accounts

A **chart** is `{ name, entity, entityName, currency, order }`: the books of one reporting entity. `entity`
is a World thing's id or null; `entityName` is its name: World's, kept for when World isn't there, or
the one typed for an entity that isn't in World. Names are unique; one
chart per entity. A new Money makes the person's chart, "Personal" for "Me", once; when World
first answers, it takes World's `self` thing as its entity (`meta.self-linked`), unless another
chart has it. The last chart and a used one (with accounts, entries or obligations) can't be
deleted.

A **ledger account** is `{ chart, name, type, parent, order, system }`. `type` is one of
`LEDGER_TYPES` (income, expense, asset, liability, equity, each with its normal balance). A
parent is in the same chart, of the same type, one level deep. Names are unique among siblings.
Every chart has five **system** ledger accounts (`system`): Opening balances and Between charts
(Equity), Uncategorized income, Uncategorized expenses and Investment gains & losses (`gains`,
Income; a loss is negative). They can be renamed, never deleted, and
are made again if missing. A posting without a category goes to uncategorized income (a credit)
or expenses (a debit).

A chart's **income and expense ledger accounts** that aren't system ones, and Investment gains &
losses, are what code calls categories (`isCategory`): what an entry can be booked to by choice. The person's chart starts with `DEFAULT_CATEGORIES` (25), a new chart
with `DEFAULT_BUSINESS_CATEGORIES` (Sales, Interest, Salaries, Rent, …). Screens call a parent a
**Parent account**. Choices label them "Parent: Name", with " · Chart" after it when there is more
than one chart (`ledgerLabels`); `categoryNamed` takes a label or a unique name, preferring a chart.
Deleting a used one moves its postings to another income or expense ledger account of its chart, or
to Uncategorized income or expenses by sign, as revisions of each entry; its counterparties' default
moves too, and those under it move to the top level.

### Financial accounts

`{ ledger, kind, opened, arrangement, arrangementName, notes, archived }`: typed metadata on its
**designated ledger account**, which holds its name and chart (one ledger account, at most one
financial account). `kind` is one of `ACCOUNT_KINDS`, in Accounts' order, each with its icon, its
ledger account's type and its section of the Kind filter (Cash and banking, Investments, Other assets,
Debt); changing the kind retypes the ledger account:

| Kind | Label | Type | What it is to Money |
| --- | --- | --- | --- |
| `checking` | Checking | asset | A bank account money is spent from. |
| `savings` | Savings | asset | A bank account money is kept in. |
| `cash` | Cash | asset | Notes and coins. |
| `wallet` | Digital wallet | asset | A balance held by a payment app (PayPal, Venmo, a prepaid card). |
| `brokerage` | Brokerage | asset | A taxable investment account: stocks, funds, bonds. |
| `retirement` | Retirement | asset | A tax-advantaged retirement account (401(k), IRA, pension). |
| `hsa` | Health savings | asset | A tax-advantaged account for health costs (HSA, FSA). |
| `education` | Education savings | asset | A tax-advantaged account for school (529). |
| `crypto` | Crypto | asset | A crypto exchange account or wallet. |
| `other` | Other asset | asset | Anything else of value kept as an account. |
| `credit` | Credit card | liability | A card's balance owed. |
| `line` | Line of credit | liability | Revolving borrowing (a HELOC, an overdraft line). |
| `loan` | Loan | liability | A loan repaid in instalments; Settle and split pays it down. |
| `mortgage` | Mortgage | liability | A loan on a home; Settle and split pays it down, with escrow. |
| `other-debt` | Other debt | liability | Anything else owed (to family, a tax plan). | Names are
unique across charts. `arrangement` optionally links the banking relationship in World.

The **opening balance** is the opening entry (`entry.opening` is the account's id): the account's
posting and its opposite on the chart's Opening balances, dated `opened`, or no entry for zero.
`opened` can't be after today or after the account's first transaction. The chart can change
only while nothing but the opening is on it. An archived account takes no new postings. An
account with transactions can't be deleted: archive it.

**Balances** (`balances`): an account's balance is the sum of its ledger account's postings
(opening included); its cleared balance only the cleared ones (the opening counts as cleared).
Each chart's total adds its accounts that aren't archived (`chartTotals`).

### Journal entries

`{ date, counterparty, notes, postings, opening, next }`. Each posting is `{ key, ledger, amount,
memo, cleared }`; `key` names it within its entry and is never reused (`next`). `checkEntry`: at
least two nonzero postings; they **sum to zero in every chart** they touch; at least one is on a
financial account (no general journal yet); the day is today or earlier and not before any of its
accounts opened; an archived account takes no new posting. Newest first, by day, then the later
added first.

`shape` says how the register shows an entry, seen from one financial account's posting
(`perspective`: the first on the Account filter's accounts, else a transfer's money out, else its
first financial posting):

- **simple**: one financial account and one other ledger account (an income or expense one);
- **split**: more postings; the others are listed as its Postings, each an income or expense ledger
  account or a financial account of the same chart (part of it as a transfer);
- **transfer**: two financial accounts of one chart; or, **across charts**, four postings: each
  account and its own chart's counter-account. Paying yourself a salary from a company is: company
  current account −x, the company's Salaries +x; personal checking +x, the person's Salary −x.
  Each chart's counter-account is Between charts unless another of its ledger accounts is chosen
  ("From books it as", "To books it as");
- **opening**: a financial account's opening entry, never on the register.

Register edits keep entries balanced: a simple entry's category posting mirrors its amount (and
moves between uncategorized income and expenses with its sign); a transfer's other side and
counter-postings mirror it; in a split entry the difference goes to an uncategorized split. A
split's amount is taken up by the posting it's seen from. `cleared` is per posting. No statement
confirms a Cash or Digital wallet account (`clearsItself`), so a posting booked on one is cleared as it
is saved unless its writer says otherwise, on either side of a transfer and in splits too; moved to
another account it isn't cleared any more. Changing an account's kind leaves its entries as they are.

**Update value** (`updateValue`) is for accounts whose worth changes without money moving
(`hasValue`: Brokerage, Retirement, Crypto). The person gives what the account is worth at the end of
a day; Money books the difference from its balance then (`balanceOn`) as an entry against Investment
gains & losses, cleared, and classified as about nothing in particular. Such an entry
(`isValueUpdate`) is titled Value update and never suggested as a settlement. A day before a later
value update is refused: it would move the value that one set. An ordinary entry added later with an
earlier day does move it, until the next update. Holdings, prices and realized gains aren't tracked.

A **new entry's defaults** (`withDefaults` in `src/ui.ts`) fill what the person hasn't set in the New
journal entry dialog, again at each change: In or out by the ledger account; the ledger account by the
financial account's kind (`suggestedCategory`), else the counterparty's default; Cleared as above.
Money out of Health savings starts on the chart's expense account named Health; money into Health
savings or Retirement on its income account named Employer contributions, which a chart gets with its
first account of those kinds (`ensureContributions`). Either can be renamed or deleted: the default is then the counterparty's.

### Attribution

A posting's **attribution set** is `{ entry, posting, portions }`. Portions `{ amount, subject,
subjectName, context, contextName, unclassified }` have the posting's sign and **sum exactly to
it**. `subject` is a World thing; `context` an arrangement or an event; each keeps the name it
had. A posting without a set has one implicit unclassified portion of the whole. `unclassified`
says nobody has said yet; a classified portion with neither subject nor context is about nothing
in particular. World ids are digits (`^\d{1,18}$`).

`replaceAttribution` replaces the whole set atomically as one revision of its record, so earlier
interpretations stay; `expected` (the revision count read) refuses a set changed since. Edit,
Split off and Remove go through it. When an entry changes, `syncAttributions` keeps sets summing:
a removed posting's set goes; a sign flip flips every portion; one portion takes a new amount; with
several, an increase goes to the unclassified portion (or a new one) and a decrease comes off the
unclassified portion, then the last ones (`rescale`).

Picking a context suggests a subject when none is chosen: for an arrangement, the first thing in its
subject roles (`participation: "subject"`, from World's `arrangements`, subjects 1.4). An event
suggests nothing (World doesn't answer who was in it), nor does a World before 1.4. Beneficiaries will be shares of a portion; they aren't kept yet.

### Counterparties

`{ name, ledger, subject, subjectName, notes }`: who money goes to or comes from, for money in and
out alike. Names are unique without case. `ledger` is the category a transaction with them starts
with: picking one fills an empty or uncategorized Category in its chart. `subject` optionally links
a World thing. Typing a new name in a Counterparty field adds one. Deleting one leaves its entries
without it; one that is party to an obligation can't be deleted.

### Documents

`{ entry, obligation, title, path, notes }`: a **link** to a file where it is, on an entry (a
receipt) or an obligation (an invoice). Money never copies, moves or changes the file. A path is
absolute (`~` and `file://` expanded; at most 1,024 characters); the title defaults to the file's
name. Open and Show in Finder run `/usr/bin/open` (with `-R`); a missing file is refused with where
it was; a sandboxed profile only says what it would open. The sandbox's sample receipts live in
Money's data folder, kept as `money-data:` paths shown as "Money data/…". Deleting an entry or an
obligation deletes its links.

### Obligations

`{ chart, creditor, debtor, reference, due, amount, context, contextName, notes, void, occurrence,
estimate?, late?, autopay?, lateFee? }`. A party is `{ kind: "entity" }` (the chart's reporting entity) or `{ kind:
"counterparty", id }`; exactly one party is the entity: **receivable** when it's the creditor ("Owed
to us"), **payable** when it's the debtor ("We owe"). `amount` is the original, positive.
`occurrence` is the key of the schedule occurrence a World schedule incurred it from (below);
hand-entered ones have none. `estimate` is true while the amount is a variable schedule's estimate:
changing the amount clears it. `late`, `autopay` and `lateFee` are what its schedule said about
paying it when it was incurred (`ScheduleTerms`, below): the first day it is late, that it is paid
automatically, and the contract's late fee in the person's words. A changed due day moves `late`
by as many days.

A **settlement** `{ obligation, entry, posting, amount }` applies part of one **canonical cash
posting** (a financial account's posting in the obligation's chart: money in for a receivable,
out for a payable) to an obligation. Many-to-many: one payment can settle several obligations and
one obligation can have several payments, but a posting's settlements never exceed it
(`capacity`). An **adjustment** `{ obligation, amount, date, reason }` is signed: positive raises
the claim (a fee), negative lowers it (a credit).

**Outstanding** is the amount plus adjustments less settlements; **status** is void, else paid
when nothing is outstanding, else overdue from the day it is late (`lateFrom`: its `late` day, else
the day after it is due), else partly paid when something is settled, else open. Between its due
day and its late day it is due and not late (`graceUntil` gives the last such day). Neither is kept. Outstanding can't go below zero (settling, an adjustment or a
lower amount is refused). Once settled, an obligation's chart and direction are fixed; an entry
change can't take a settled posting below what it settles, out of its chart or to the other sign;
removing a posting removes its settlements.

**Suggested settlements** (`suggestSettlement`): a transaction that settles nothing yet is matched
against the obligations still owed. One of its cash postings matches when it is in the
obligation's chart and direction, has something left to apply, its day is within `MATCH_DAYS` (20)
of the due day, its amount within `MATCH_TOLERANCE` (10%) of what's outstanding (`MATCH_ESTIMATE`,
30%, for an estimate), and its counterparty is the obligation's, or one linked to a World thing in
the schedule's other role (a co-tenant); a transaction without a counterparty matches on the
account that settled the same counterparty's obligations before. The nearest due day, then the
nearest amount, wins. The person confirms it (Settle it); nothing is settled on its own.

**Attribution from a settlement** (`attributeToObligation`): settling an obligation with a context
(from Settle it, either Settle dialog) attributes the settling entry's one income or expense posting
in that chart to the context (the arrangement) and its subject (a schedule's subject thing, else
the first World lists for the arrangement), only while that posting is wholly unclassified. A
reviewed attribution is never changed.

**Reverting settlements.** Settling (Settle it, either Settle dialog's Save) and Remove are
revertible. A settlement's record says how to put it back (`SettlementRevert`): `unsettle` (the
settlement it made goes, refused once it was removed) or `settle` (the one it removed comes back,
refused in the model's words when the money or what's owed no longer allow it); the attribution a
settlement set carries `attribution` (the portions before and after), refused once someone changed
it since. A revert records the opposite, so it reverts too. Reverting doesn't undo a suggestion's
match: Settle it offers it again.

**Settle and split** (`planSplit`, `settle-and-split`). A loan payment is interest, principal and often
escrow in one amount. When a transaction's suggested settlement is for an obligation whose World
schedule repays a loan (`repays`, read from World's last answer by `repaymentOn` in `src/loans.ts`),
the arrangement has a borrowing interest rate on the due day, and a financial account of kind Loan
or Mortgage (`isLoanKind`) in the obligation's chart is linked to that arrangement (not archived, opened by the entry's day),
the entry can be settled and divided in one change. Only for a payable, and an entry with one
financial posting and one other (not a transfer, not already split) whose attribution the person
hasn't divided. The parts, in minor units, always adding up to the payment (`splitPayment`):

| Part | Amount | Goes to |
| --- | --- | --- |
| Escrow | The schedule's `escrow`, at most the payment | An asset financial account linked to the same arrangement that isn't a loan (an escrow account the person keeps); else the entry's ledger account; else Uncategorized expenses |
| Interest | A month's interest on what the loan account owed before the entry (`balanceBefore`), at World's yearly rate on the due day: `owed × rate ÷ 12`, rounded half up; at most the payment less escrow | The loan's own expense ledger account, "{loan account} interest" ("Maple Street mortgage interest"), found by that name anywhere in the chart, so each loan's interest adds up on its own (as a lender's yearly interest statement does); without one, Settle and split adds it (`create`, `NEW_LEDGER` in the plan until then) under Fees & interest when that is a top-level expense one, else at the top level. Reverting leaves it, unused. What the interest was for (the house) is its attribution |
| Principal | The rest | The loan's financial account (a transfer) |

The rate is decimal text in percent with up to four decimals ("6.25"); interest is computed in
integers (`rateUnits`, ten-thousandths of a percent). A rate for savings (`on: "savings"`) is not
what a loan costs; of several borrowing rates, the one the loan's borrower pays comes first. The
loan's repayment kind changes nothing: a month's interest is on what is owed. The cash posting
stays as it is, so the settlement follows every settlement rule (capacity, chart, direction); the
other posting keeps its key with the part that stays on its ledger account, else interest; new
postings carry the memo Interest, Principal or Escrow. Income and expense postings nobody attributed
are attributed to the arrangement and its subject, as a settlement does. One change with two
records: the settlement (`unsettle`) and the postings (`split`: the entry's other postings and
their attribution before and after). Reverting `split` puts the postings and attribution back,
refused once either changed since; the revert reverts too. What is left is an ordinary split the
person edits. Without the loan account, the rate or `repays`, it isn't offered and the action is
refused in words.

### Schedules, expected flows and obligations

World keeps commitment schedules (rent, premiums, utilities, loan payments) and deposits as terms
of its arrangements; Money reads them from `subjects.arrangements` (World 1.4) and keeps what they
mean for each chart (LifeOR2 §12.1 and §13). `src/schedules.ts` is pure: World's answer in,
occurrences out. What World 1.8 added is read defensively: an older World answers none of it, and
nothing changes.

- **Which schedules.** A chart linked to a World thing (`entity`: Me for the person's chart, a
  company's Organization) takes a schedule's occurrence when that thing is in the schedule's debtor
  or creditor role on the occurrence's date (`holds`: an assignment's `from` and `to` are
  inclusive). In both roles, or neither, it takes none. Receivable when it is the creditor,
  payable when the debtor.
- **Occurrences.** Each segment's dates are the SDK's `occurrences(recurrence, due)` (or `due` once)
  in [`from`, `until`), within the arrangement's start and end, from the chart's books start (its
  earliest financial account's opening day; today without accounts) to `HORIZON_DAYS` (90) ahead.
  Each comes from the segment that holds that day and has a stable key, `world:<term>:<date>`. The
  chart's amount is its entity's share of its role (`shareOn`): its recorded share in a role that
  holds shares, the unrecorded rest split evenly among those in it without one, the whole in a role
  that doesn't hold shares; rounded to the minor unit. A variable amount uses its estimate (marked
  `estimate`), or none. The reference reads "Rent, Jan 2027" (the day for weekly and daily
  schedules, the term alone for once). The first thing in the other role on the day is the other
  party; the first thing in the arrangement's subject roles is what the money is for.
- **Paying it** (World 1.8, `ScheduleTerms`). A schedule segment's `graceDays` (0 to 90) gives each
  of its occurrences a `late` day, `due + graceDays + 1` (`lateDay`): overdue only from that day.
  `autopay` says it is paid automatically (nothing settles on its own) and `lateFee` is the
  contract's late fee as text. An occurrence carries them; the expected flow keeps them, and the
  obligation it becomes. `repays` (`{ term, name }`, a loan term of the same arrangement) and
  `escrow` are read when a payment is settled (Settle and split, above), not kept.
- **Deposits** (World 1.8). A deposit term answers its money as `flows`, `[{ date, from, to,
  amount, currency, name }]` (its payment and its return; `from` and `to` are roles). Each flow is
  an occurrence by the same rules: the entity in `from` pays, in `to` receives, its share of the
  role as above; key `world:<term>:<date>`; the reference is the flow's `name`. Who is in a role on
  a day outside the arrangement (a return after it ended) is who was in it on its last day.
  Malformed flows are left out; a deposit without `flows` gives nothing.
- **Currency.** Occurrences in another currency than their chart's are left out, and Obligations
  names their schedules: "Not shown: Rent (Harbor View lease) is in EUR, and Personal's books are
  in USD. Moving money between currencies comes later."
- **Expected flows** (`expected`, `ExpectedState`): `{ chart, occurrence, term, termName,
  arrangement, arrangementName, reference, date, amount, estimate, direction, parties, subject,
  subjectName, obligation, void, late?, autopay?, lateFee? }`, one per chart and key, its first
  revision valid from its date. The last three are there only when the schedule says so.
- **Reconciling** (`syncSchedules`, in one transaction, idempotent: the same answer writes nothing):
  a new occurrence is added; one kept and not incurred takes World's date, amount, parties and what
  the schedule says about paying it now (a revision when something changed); one kept, not incurred and missing from World's answer (the
  schedule deleted, ended, its dates moved, the entity out of the role) is voided, and comes back if
  World schedules it again. Once its date has come it is **incurred**: an obligation is added with its
  key and reference, between the chart's entity and the counterparty for the first thing in the
  other role, the arrangement as its context, notes naming the schedule and anyone else in that role
  ("Jordan Lee and Priya Shah owe it together."). The counterparty is found by link
  (`counterpartyFor`: the one linked to that thing; else one of the same name linked to nothing,
  which takes the link; else a new one, linked, its name made unique). An incurred occurrence is
  never changed again: an edited schedule keeps the obligations incurred or settled under it, and a
  deleted obligation isn't made again. Without an amount, or with nobody in the other role, an
  occurrence waits as an expected flow.
- **When.** Each time World answers its arrangements (`world.ts` `arranged`): when the service becomes
  available, when World says its subjects changed (`onServiceChange("subjects")`), when a render finds
  the catalog stale, and on a new day (at midnight in the person's time zone, rescheduled when
  their preferences change, and on the first render after the day changed). A change that moves which occurrences Money wants (a chart's entity, a new account or
  its opening day, a chart's currency) asks World again. Without World nothing is generated or voided:
  what was generated stays.

## World

World's `subjects` service (API 1.6 or later: `types` lists arrangements and events, type `event`) names the
things, arrangements and events Money links to: a chart's entity, a financial account's
arrangement, a counterparty's thing, a portion's subject and context, an obligation's context. It
is optional (capabilities `services` and `services.changes`, both optional). `src/world.ts` keeps
the catalog: `subjects.list { limit: 500, types: [thing, arrangement, event], archived: true }`
when the service becomes available (`onServiceState`), when World says its subjects changed
(`onServiceChange`, ToolBelt 0.47 and later) and when a render finds it older than 30 seconds.
With a provider at 1.4 or later it also asks `subjects.arrangements {}`: each arrangement's
subject things, for suggestions, and its commitment schedules and deposits, which `arranged` brings
expected flows and obligations in step with (above); the arrangements as last answered stay at hand
(`arrangements()`) for what a loan payment repays. It draws again when the answer, a term or Money
changed. Money sends World nothing of its own
through `subjects`; what World reads from Money goes through `attributions` (below), when the
person allows World to use it.

The names World last gave the subjects Money links to are kept in `seen` (World's fields write it
when a subject is chosen; a catalog answer refreshes those already there), so without World the
screens still show them. Choices list World's catalog and every linked id; one World no longer lists
reads "(not in World)". Without World, a World field takes only what Money links to already.

## The attributions service

Money provides `attributions` (API 1.1.0, in `services.provides`; capability `services`, with
`services.changes` for its signals): what its books say about World's subjects, for World's
drawers. It reads and keeps nothing for a caller (`forget` has nothing to delete), and it answers
every allowed caller alike: the books are the person's, not a caller's. `src/attributions.ts`
holds it; `services` in `src/plugin.ts` wires it.

**`about { ids, as?, from?, to?, lines? }`**

| Param | Meaning |
| --- | --- |
| `ids` | 1 to 100 World subject ids (non-empty text, at most 200 characters each); repeats are answered once. |
| `as` | `"subject"` (default): portions saying what the money was for. `"context"`: portions saying what it was part of (an arrangement or an event). Counted separately: one call answers one of them. |
| `from`, `to` | Optional `YYYY-MM-DD`, inclusive, by the entry's date (the day money moved). Without them, all time. `from` after `to` is refused. |
| `lines` | How many of the latest lines to give per id, 0 to 20 (default 5). |

Answer: `{ as, from, to, items }` (`from`/`to` `null` when not given), one item per id in the
order asked:

| Field | Meaning |
| --- | --- |
| `id` | The subject id asked. |
| `currency`, `decimals` | The currency most of the id's portions are in (on a tie, or without any, the first chart's) and its minor unit's decimals: `spent` and `earned` are in it. A consumer writes amounts with the SDK's `formatMoney(minor, currency, ctx.preferences)`, so they read alike in every plugin. |
| `spent` | The sum of the id's portions on expense postings (category or Uncategorized expenses) in that currency, in minor units: a refund takes it down, so it can be negative. |
| `earned` | The sum of its portions on income postings in that currency, credits made positive. |
| `portions` | How many classified portions name the id (as `as`) in the period, in every currency. |
| `totals` | (1.1) `[{ currency, decimals, spent, earned, portions }]`, one per currency the id's portions are in, the top-level currency first. Amounts in different currencies are never added up. |
| `lines` | The latest portions, newest first (by date, then the later entry): `{ entry, date, amount, currency, decimals, counterparty, account, chart, screen, select }` (`currency` and `decimals` since 1.1: the chart's). `amount` is signed as money in (+) or out (−) of the books: spent negative, earned positive. `counterparty` is the entry's (`""` without one), `account` the ledger account's label in its chart (`"Food: Groceries"`), `chart` its chart's name. `screen` (`"transactions"`) and `select` (the entry's id as text) show the entry: `ctx.navigate(screen, { plugin: "money", select })`. |

Only classified portions of income and expense postings count, on every chart; opening entries,
transfers and unclassified portions never do. An id Money has nothing for answers zeros and no
lines. Params are checked as untrusted input: a bad one answers `invalid`.

**Change signals.** After a write has committed (on a later tick), Money compares a fingerprint
of what `about` could answer for each subject and context id over all time (each portion's entry,
posting, date, type, amount, currency, counterparty, account and chart) with the one
consumers last heard, and notifies `{ ids }` with the ids that differ (subject and context ids
alike), or with no ids when more than 100 differ. A change that touches no attributed portion,
such as marking a posting cleared, says nothing. Changes made by reverting from the history are
writes too and are told the same way. Hosts without `services.changes` get no signals; consumers
ask again when they show a drawer.

## The obligations service

Money provides `obligations` (API 1.1.0, in `services.provides`; capability `services`, with
`services.changes` for its signals): for World's schedule occurrences, whether the money is paid.
World coordinates reminders and what is to be done about each occurrence; Money answers only "is
it paid?". It reads and keeps nothing for a caller (`forget` has nothing to delete) and answers
every allowed caller alike. `src/obligations.ts` holds it; `services` in `src/plugin.ts` wires it.

**`status { keys }`**: 1 to 200 occurrence keys (`KEYS_LIMIT`; non-empty text, at most 200
characters each), in Money's format `world:<termId>:<YYYY-MM-DD>` (`occurrenceKey` in
`src/schedules.ts`: World's commitment-schedule term id and the occurrence's date). Repeats are
answered once. Answer: `{ items }`, one per key Money keeps, in the order asked; **keys Money has
nothing for are left out** (never scheduled for any chart, outside the books' start and the
horizon, in another currency, or an incurred obligation the person deleted).

| Field | Meaning |
| --- | --- |
| `key` | The key asked. |
| `status` | The SDK's `RecordStatusFacet` `{ state, reason?, since? }` (below). |
| `amount` | The obligation's original amount, or an expected flow's predicted amount, in minor units; `null` for a variable schedule without an estimate. |
| `outstanding` | What's still owed: amount plus adjustments less settlements; 0 once void; an expected flow's predicted amount (null without one). |
| `currency`, `decimals` | Its chart's currency and that currency's minor unit's decimals. |
| `due` | The day it's due (`YYYY-MM-DD`). |
| `late` | 1.1.0: the first day it is late, when its schedule gives days of grace (`due + graceDays + 1`); else `null`. |
| `settledOn` | Once succeeded by settlements: the day of the last settling journal entry. |
| `estimate` | The amount is a variable schedule's estimate. |
| `screen`, `select` | `"obligations"` and the obligation's (or expected flow's) id as text: `ctx.navigate(screen, { plugin: "money", select })` opens it in Money. |

**Status.** From Money's derived obligation status:

| Money | `status.state` | `reason` |
| --- | --- | --- |
| Settled (nothing outstanding) | `succeeded`, `since` the last settlement's day | "Paid on Dec 5, 2026" ("Nothing outstanding" when adjustments alone cleared it) |
| Void | `canceled` | "Voided in Money" |
| Open, overdue | `open` | "Not paid yet" |
| Partly settled | `open` | "$500.00 paid, $1,500.00 outstanding" |
| An expected flow not yet incurred | `open` | "Expected, not due yet" |
| An expected flow World no longer schedules (void) | `canceled` | "No longer scheduled" |

Overdue isn't a state: a consumer derives it from `late`, else `due`. Money has no write-off, so it never
answers `failed`; a written-off obligation would be the one case for it, should Money add one.

An occurrence is kept per chart: when several charts take the same key (Me pays, a company I run
receives), the person's own chart answers, else the first chart in the person's order. An
obligation answers before an expected flow of the same chart; an incurred flow whose obligation
was deleted answers nothing.

**Change signals.** Beside `attributions`' comparison, after a committed write Money compares a
fingerprint of what `status` answers for every key it keeps (state, reason, amounts, due day,
late day, settled day, currency, estimate and the row) with the one consumers last heard, and notifies
`obligations` with `{ ids }` holding the keys that differ, or no ids when more than 100 differ
(`SIGNAL_LIMIT`). A settlement, an adjustment, a void or restore, a schedule's change in World and
incurring on a new day are writes and are told; time passing alone isn't (overdue is derived).
Hosts without `services.changes` get no signals.

## The accounts service

Money provides `accounts` (API 1.1.0, in `services.provides`; capability `services`, with
`services.changes` for its signals): for World's arrangements, the financial accounts linked to
each (an account's `arrangement`, its Arrangement in World) and their balances, for World's
arrangement drawers. It is its own service, so the person allows reading balances apart from
reading what was spent. It reads and keeps nothing for a caller (`forget` has nothing to delete)
and answers every allowed caller alike. `src/accounts.ts` holds it; `services` in `src/plugin.ts`
wires it.

**`linked { arrangements }`**: 1 to 100 World arrangement ids (`ARRANGEMENTS_LIMIT`; non-empty
text, at most 200 characters each); repeats are answered once. Answer: `{ items }`, one
`{ arrangement, accounts }` per id in the order asked; an id no account is linked to answers an
empty `accounts`. Each account, in Accounts' order (by chart, then kind, then name), archived
ones included:

| Field | Meaning |
| --- | --- |
| `id` | The financial account's id. |
| `name` | Its name (its ledger account's). |
| `kind` | One of the kinds under Financial accounts above (`checking`, `savings`, `cash`, `wallet`, `brokerage`, `retirement`, `hsa`, `education`, `crypto`, `other`, `credit`, `line`, `loan`, `mortgage`, `other-debt`; 1.1.0 added all but `checking`, `savings`, `cash`, `other`, `credit` and `loan`); a consumer shows kinds it doesn't know as accounts. |
| `type` | Its ledger account's type: `asset` or `liability`. |
| `chart` | Its chart of accounts' name. |
| `currency`, `decimals` | Its chart's currency and that currency's minor unit's decimals: `balance` and `cleared` are in it. |
| `balance` | Its balance as Accounts shows it (`balances`): the sum of its ledger account's postings, opening included, in minor units. What a liability owes reads below zero (a card owing $245.20 is `-24520`). |
| `cleared` | The same for cleared postings only (the opening counts as cleared). |
| `opened` | The day its opening balance was true (`YYYY-MM-DD`). |
| `archived` | Whether the person archived it. |
| `screen`, `select` | `"accounts"` and the account's id as text: `ctx.navigate(screen, { plugin: "money", select })` opens it in Money. |

Params are checked as untrusted input: a bad one answers `invalid`.

**Change signals.** Beside the other two comparisons, after a committed write Money compares a
fingerprint of what `linked` answers for every arrangement an account is linked to with the one
consumers last heard, and notifies `accounts` with `{ ids }` holding the arrangement ids that
differ (one that lost its last account included), or no ids when more than 100 differ. Linking or
unlinking an account, a journal entry on a linked account, clearing one of its postings, renaming
or archiving it are writes and are told. Hosts without `services.changes` get no signals.

## Screens

Each page has a search box and filters (the SDK's view: their events never reach `onEvent`), a
summary and New (N). New opens a dialog over a draft kept per surface and instance, so an
agent's dialog never touches the person's. Save checks the draft, adds the record (and a new
counterparty), records the add, toasts and, for the person, selects the new row (`navigate`). A
refused Save shows why in the dialog and adds nothing. Drawer forms save each field as it changes;
with `ui.history` every drawer ends with History.

**Journal entries** (`screen:transactions`, the default): the table `transactions`, one row per
entry seen from one financial account: Counterparty (or "Transfer to/from X"; marks for Cleared,
other postings and documents) with what it was for under it (its ledger account, "N postings",
"Transfer"), Financial account, Date and Amount ("+" and green for money in), newest first,
grouped by month, each month's net in its header's Amount column. On a narrow screen Financial
account goes first, then Balance, then Date: Amount stays. Filters: Financial account, Ledger
account (a parent takes those under it), Counterparty, Date (this month, last month, 30 and 90
days, this year, last year) and Attribution (unclassified). With one financial account filtered the
table adds Balance (running, red below zero) and the summary gives that account's balance and
cleared balance; otherwise it counts entries, money in and out, per currency. Empty: "Add a
financial account first" without accounts, else what N and T do.

- Row actions: Mark cleared (C) or not, on the posting seen, revertible; Delete, which asks first.
- New (N) starts in the filtered financial account, else the last used, else the first open one,
  today: Counterparty (focused), Amount, In or out, Ledger account, Date, Financial account,
  Subject and Context (with World, or when set), Cleared, Notes. Return in a one-line field saves
  (ToolBelt 0.50.0; ⌘↵ anywhere), except in Counterparty's list, where it picks. Transfer (T): From,
  To, Amount (focused), Date, Notes; across charts the books' counter-accounts are set in its
  drawer, and between currencies the dialog's description says it can't and Save is disabled (an
  agent's Save is refused with the same words). Both dialogs offer only open financial accounts
  (`open-accounts`; an archived one is refused in words); a drawer's Financial account, From and To
  list every account (`accounts`), so an entry on an archived one still names it. From and To set
  to one account: the description says "From and To are both …" and Save is disabled.
- The drawer: the `transaction` form (Ledger account only for one income or expense posting;
  Subject, Context and Classified also need one portion, and World or a link already made), or for
  a transfer the `transfer` form and **Other side**. Then **Postings** (Add posting, Split
  attribution; each posting's Edit and Remove), **Attribution** when a posting has several
  portions or there are several postings (each portion's Edit, Split off, Remove), **Settles**
  (Settle, which opens Settle a monetary obligation; each settlement's Remove; while `suggested`,
  "Looks like it pays Jordan Lee · Rent, Dec 2026 (Harbor View lease): $2,000.00 due Dec 1." and
  Settle it, the card's filled, labelled button; while `splittable`, Settle and split, labelled
  beside it, and a second line with its figures: "Settle and split also divides it: interest
  $1,203.11 to Fees & interest: Maple Street mortgage interest (new), principal $496.89 to Maple
  Street mortgage, escrow $450.00 to Home: Rent or mortgage.", "(new)" while it is still to add),
  **Documents** (Add document; Open, Show in Finder, Edit, Remove).

**Financial accounts** (`screen:accounts`): the table `accounts`, Financial account (its kind
under it), Cleared and Balance, grouped by chart (with its currency when charts differ), then by its
kind's section, each chart's and section's total in its header's Balance column; the summary counts them, with the total when one
chart is in view. Filters: Chart of accounts,
Kind (in sections with `ui.filter-sections`) and Archive (without it archived accounts are left out; with it only they show). Row actions:
Update value (V) on Brokerage, Retirement and Crypto accounts, whose dialog (Value, Date, Notes) says
the gain or loss it will book; Archive (A) or Unarchive, revertible; Delete only without journal entries. The drawer: the
`account` form (Name, Kind, Chart of accounts, Opening balance, Opened, Arrangement in World,
Notes), Balance and Cleared, and its ten newest journal entries, each opening it on Journal
entries; New journal entry opens the New journal entry dialog in it.

**Counterparties** (`screen:counterparties`): the table `counterparties`, Counterparty (its default
ledger account under it), In World (once one is linked), Journal entries and Last used. Row action Delete asks first. The drawer:
the `counterparty` form, its ten newest journal entries and its monetary obligations.

**Monetary obligations** (`screen:obligations`): one table, `obligations`, so it fills the screen
and keeps what's owed in view on a phone. Monetary obligation (counterparty · reference, with
direction, how soon ("In 5 days", "Due today", "3 days overdue", counted from its last day on
time: its due day, or the last of its days of grace), "Paid automatically" when its
schedule says so (and a bolt beside the title, which a narrow row keeps), context and, with several
charts, chart under it; within its days of grace the line starts "Late after Dec 16 · due Dec 1",
before the direction, the late day first so a phone keeps it, and nothing is red), Due (red when overdue), Amount, Outstanding and Status (Open, Partly settled,
Settled, Overdue in red, Void; an estimate's dashed mark), grouped by urgency (Overdue, Next 7
days, Later), soonest due first; a group's outstanding is in its header only when its rows all go
one way (money owed to the person and money they owe are never added). After Later comes **Expected
flows · next 90 days**: the expected flows still to come, soonest first, as rows of the same table
with the fact `expected`, titled the same way, by the party who becomes the obligation's
counterparty ("Jordan Lee · Rent, Jan 2027"; anyone else in that role is in its drawer; an
estimate has a dashed mark), with direction, how soon, the arrangement and chart under it, Amount
and Outstanding the predicted amount (Outstanding muted: nothing is owed yet) and Status
"Expected". They offer no action and no editable field; each drawer gives its amount and day, and
under **From World** the commitment schedule and arrangement, who pays or receives, what it is
for, "Paid automatically" and "Late after" its last day of grace with the late fee. Read only: the
schedule changes in World. Settled and Void (shown by the Status filter) come last. A muted line
under the table says when the expected flows are as last seen (World isn't connected), another
names schedules in another currency. On a narrow screen Amount, Status and Due give way;
Outstanding stays. Filters: Status (Expected flows and the statuses; without it, Expected flows,
open, partly settled and overdue), Direction and Chart of accounts, applied to obligations and
expected flows alike; the
summary gives what's receivable and payable and the expected flows' money in and out, per
currency. Row actions: Settle with a journal entry (S), Void or Restore (revertible),
Delete. New (N): Direction, Chart of accounts, Counterparty (free form), Reference, Amount, Due,
Context, Notes. The drawer: the `obligation` form, Outstanding, Settlements and Adjustments in
figures, then, for one whose schedule says it is paid automatically or gives days of grace,
**From World** (the schedule, "Paid automatically", "Late after Dec 16, 2026" with the late fee),
**Settlements** (Settle with a journal entry: pick an entry's Posting and an amount; each
Remove and Open), **Adjustments** (Add adjustment: signed amount, day, reason; each Remove) and
**Documents**. Within its days of grace Outstanding's hint reads "Late after Dec 16, 2026" and nothing is red; it
sits with what is due in the next 7 days.

**Settings** (`screen:settings`, `role: "settings"`) is organized by chart of accounts. Its page
sidebar (`sidebar: charts`, capability `ui.page-sidebar`, required: Money needs ToolBelt 0.55.0)
lists the charts in the person's order, each with its count of ledger accounts and a hue for the
collapsed rail. The chosen one is view state (`views[screen:settings].sidebar.charts`, the first
when unset or gone; `chosenChart` in ui.ts), so the person's screen and each agent's keep their
own. Each item's menu (`on: "sidebar:charts"`, facts `used`, `first`, `last`, `only`) has Move up,
Move down and Delete chart of accounts (only when unused and not the only one; it asks first);
a drag or ⌘↑/⌘↓ sends `sidebar-reorder`, which `moveChartBefore` applies. The sidebar's "+"
(`add`) is New chart of accounts: Name ("What Money calls these books"), Reporting entity from
World, Entity's name (only while no entity is chosen from World), Currency; Save adds it and shows
it. Beside the sidebar, the chosen chart: its page form `chart` (inline, saved as it changes:
Name as the heading, Reporting entity, Entity's name without World, Currency until it is fixed;
page facts `locked`, `worldEntity`), a line saying its currency and whether it is fixed, figures
(Ledger accounts, Financial accounts, Journal entries, Monetary obligations), and the **Ledger
accounts** card (table `ledgers`, that chart's only, grouped by type, those under a parent account nested in
its row (`children`, open) so they are indented under it: Ledger account, Parent account, Used;
Move up and down among siblings, Delete (at once when unused, else `ledger-delete`, which
asks where its postings go); New ledger account: Chart of accounts, Name, Type, Parent account).
Each Income and Expenses group header has a + (`groupAdd`, `ui.group-add`, optional) that sends
New ledger account with the header's key (`<chart>:<type>`), so the dialog opens on that chart and
type; the asset, liability and equity groups have none (`add: false`): their ledger accounts come
with financial accounts and charts.
A ledger account's drawer (form `ledger`, saved as it changes) has its Name, Type (top-level only:
one under a parent account has its type, fact `grouped`) and Parent account (not for one with
others under it, fact `holds`), what it is and how
often it is used, and its history. System and financial accounts' ledger accounts (fact `fixed`)
are only renamed there; renaming a financial account's renames the account.

**Sandbox mode**: a sandboxed profile without accounts starts with `SAMPLE_CHARTS` (Northwind
Studio Ltd beside Personal), `SAMPLE_ACCOUNTS` (one archived), `SAMPLE_COUNTERPARTIES`,
`SAMPLE_TRANSACTIONS` with `SAMPLE_SPLITS` and `SAMPLE_ATTRIBUTIONS`, `SAMPLE_TRANSFERS` (a
cross-chart salary), `SAMPLE_OBLIGATIONS` (an invoice partly paid, a bill overdue, one paid) and
`SAMPLE_RECEIPTS` (one written into the data folder, one left missing), dated back from today. All
fictional, once. When World's sample answers a Maple Street mortgage whose payment repays its loan
(World 1.8), `SAMPLE_MORTGAGE` adds, once: the loan account Maple Street mortgage linked to that
arrangement, and its payments from Everyday checking, the one before the latest settled and split
already, the latest left for the person to try Settle and split on (earlier ones are dropped).

## Agents

The manifest declares `agent.access: "act"`. `declared.ts` is the map agents read and the
screens' only source of actions and forms; ToolBelt refuses a render that doesn't match it.
Opening a dialog is `view`; its Save is the one change. Fields are set in drawers (`write` forms).
Vocabularies: `accounts` (all, archived too: drawers), `open-accounts` (not archived: the New
journal entry and Transfer dialogs), `charts`, `categories` (income and expense ledger accounts) and
`category-groups` (their possible parents), by id, labeled as above, `split-targets` (those and
"Financial account: Name"), `booked` (each chart's Between charts and
categories), `counterparties` (by id, for filters) and `counterparty-names` (by name, for free-form
fields), `world-things`, `world-contexts` and `world-arrangements` (World's ids),
`open-obligations`, `settle-postings` ("entry:posting") and `currencies` ("USD · US Dollar"). An
agent may also name an account, a chart, a ledger account, a World subject or a currency by its
label. Agents set money fields as "1234.50 USD", in the chart's currency. Splits, portions, receipts,
settlements, adjustments and documents are lists (`agent.lists`): agents run an item's action with
row and item. Deletes and removals are `destructive` and always ask (removing a portion, which
merges it into another, is `write`); Settle it (`settle-suggested`, a transaction's drawer while
`suggested`) and Settle and split (`settle-and-split`, while `splittable`) are `write`; an obligation's
facts say `autopay` and `grace` (due, not late yet); Upcoming's rows have no actions; Open and Show in Finder are `external`. Following links
between screens (`open-transaction`, `open-obligation`) is the person's only.

**Approval previews** (`preview: true`, `onPreview` → `src/preview.ts`): New journal entry's and
Transfer's Save, Settle it, Settle and split and both Settle dialogs' Save, Remove settlement, Void, Restore and both
Deletes answer a summary the approval draws: the verb, the record (an obligation by its title, an
entry by its counterparty or transfer), its facts on chips (amount, account, date, ledger account;
an obligation's outstanding, original amount and due day), what it adds or sets ("Settled with:
$2,000.00 of the Dec 2, 2026 payment into Everyday checking", "Status: Overdue → Void") and one
closing line (what stays outstanding, the attribution a settlement sets, what a delete takes with
it, a new counterparty). Settle and split adds one line per part ("Interest: $1,203.11 to Fees &
interest"). A draft or row Money would refuse is unavailable with Money's reason.

## Tests

`test/store.test.ts`: revisions and both times, unchanged changes, records by type, deletion and
ids, stable JSON, the schema check, nested transactions rolling back together, and `seen`.
`test/upgrade.test.ts`: data the released 0.4.0 wrote (`test/fixtures`), upgraded; `scripts/verify-package.ts`
runs the packaged `migrate.js` on it as ToolBelt does.
`test/model.test.ts`: amounts and dates written by the person's region with each currency's symbol
and decimals, currencies by code, each chart's currency (the person's by default, fixed once used,
messages in it, money refused between currencies), charts and their system ledger accounts, income and expense ledger accounts (defaults, parents, moves,
deletes moving postings), financial accounts
and their opening entries, balances, entries' checks, register edits, splits, transfers in one
chart and across charts (the salary example), attribution sets (replacement, revisions, rescaling),
counterparties, documents, obligations, settlements' capacity and adjustments.
`test/schedules.test.ts`: reading World's answer defensively, shares on a day, occurrences (segments,
keys, the horizon and the books start, the arrangement's end, once and variable schedules, a shared
role), syncing (incurring, counterparties by link, idempotence), reconciling (incurred kept, future
following, a deleted obligation not made again, voiding and coming back), estimates, settlement
suggestions and the attribution a settlement gives; grace days, autopay and the late fee (read,
kept, absent from an older World, status within and after the days of grace), a deposit's flows as
occurrences and records, and a loan payment's plan (where each part goes, what refuses it).
`test/loans.test.ts`: rates as text, a month's interest in exact minor units, a 25-year loan's
first payments against its amortization table, parts that always add up, and what a schedule
repays as World answers it (the rate on the day, savings rates left out, an older World).
`test/plugin.test.ts` runs the plugin on the SDK's fake host with a fake World `subjects` service,
checking every render against the declaration (`host.rejected`) and every message against the
host's validators (`host.invalid`): every screen, drawers, dialogs and refusals, a typed new
counterparty and its default category, In or out and signs, World fields only with World, World subjects and contexts (the suggestion,
names kept without World, a change signal), World's schedules (Upcoming and obligations, Settle it,
a rent change, without World, a new day, deletion, another currency), a schedule's days of grace
and autopay on rows, drawers and the service, a deposit's payment and return, Settle and split (its
card, approval preview, records, both reverts, refusals, a part payment, a World that says nothing
of it), splits and portions, both kinds of transfer, settling
from either side, Clear, Archive and Void with their reverts, each chart's currency (the person's
for a new one, fixed once used, a chart in euros beside one in dollars, transfers refused between
them), the person's region (switching to Germany redraws every screen, reads typed amounts its way
and writes records its way), charts and
ledger accounts, the attributions service (totals as subject and context, a period, lines and
where they open, refused params, `forget`) and its change signals (the ids a committed change
touched, nothing for an unrelated change or without `services.changes`), the obligations service
(an expected flow open with its predicted amount, partly paid open, settled succeeded with its
day, void canceled, a schedule World stopped canceled, unknown keys left out, refused params) and
its signals (the keys a settlement, a void and World's change touched), the accounts service (an
arrangement's linked accounts with their balances, none for an id nothing is linked to, refused
params) and its signals (linking, a new entry and unlinking name the arrangement), the map's effects, the
vocabularies and the sandbox sample (in US dollars whatever the person's currency; the mortgage
with a World that answers it, and without).
`scripts/verify-package.ts` runs the built archive as ToolBelt does, adds an account and a
transaction through events and checks `money.sqlite` keeps the account, its opening entry and the
transaction's balanced entry.
