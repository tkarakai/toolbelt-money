# Architecture

Money is a portable ToolBelt plugin (`money`): the person's books, typed in by hand. It follows
LifeOR2's finance design (`lifeor2/docs/design/redesign-spec.md`, sections 10–12): charts of
accounts with ledger accounts, financial accounts on them, balanced journal entries, attribution
of each posting to World's subjects, counterparties, and monetary obligations with their
settlements and adjustments. It keeps what money moved and what is owed; the people, things and
arrangements money is about belong to World, and what is to be done to OnTrack. One person's data,
on one Mac, in one currency: no bank connections, no accounts and no sharing.

| File | What it holds |
| --- | --- |
| `src/index.ts` | The entry: `definePlugin(moneyPlugin())`. |
| `src/plugin.ts` | The plugin: lifecycle, events, drawer fields, reverts, the dialogs' drafts, World's service, opening files, the sandbox sample. |
| `src/declared.ts` | Everything the screens offer, declared once (`declarePlugin`): agents' map and the screens' builders. |
| `src/ui.ts` | How the screens look: tables, drawers, dialogs; search, filters and date ranges. |
| `src/labels.ts` | Every word the screens show for a concept, a field, a column or an action, in one place. |
| `src/model.ts` | What Money keeps and its rules: charts, ledger accounts, financial accounts, entries, attribution, counterparties, documents, obligations. |
| `src/amounts.ts` | The home currency, parsing and showing amounts and dates in its format (over `src/currency.ts`), and the size limits. |
| `src/currency.ts` | The currencies (`CURRENCIES`, with each one's decimals and conventional locale), the region's currency, and the rules that write and read amounts and dates by a locale. One file shared with World, byte for byte (see "Format"). |
| `src/world.ts` | World's `subjects` service as Money uses it: the catalog, names last seen, suggestions, arrangements in detail. |
| `src/attributions.ts` | The `attributions` service Money provides: its params, answers and the fingerprints its change signals compare. |
| `src/obligations.ts` | The `obligations` service Money provides: whether each schedule occurrence is paid, as a record facet status, and the fingerprints its change signals compare. |
| `src/schedules.ts` | World's commitment schedules read into occurrences for each chart: roles on a day, shares, segments, keys. |
| `src/store.ts` | The SQLite database: records and their revisions (World's store), and World's names last seen. |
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
- **One currency.** Every chart, ledger account and posting is in the home currency, so "sum to
  zero per currency" is "sum to zero per chart".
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
| `meta` | `key`, `value`: `schema`, the data schema (1), checked on open; `currency`, the home currency's ISO code; `seeded`, set once the currency and the person's chart are made; `personal-chart`, that chart's id; `self-linked`, set once the person's chart took World's Me |
| `record` | `id` (one AUTOINCREMENT sequence across types: a deleted id is never reused), `type` (`chart`, `ledger`, `account`, `counterparty`, `entry`, `attribution`, `document`, `obligation`, `settlement`, `adjustment`, `expected`), `created` (epoch ms) |
| `revision` | `record`, `rev` (1, 2, …), `state` (JSON, keys sorted), `valid_from`, `recorded_at` |
| `seen` | `id` (World's), `name`, `type`, `at`: the names World last gave what Money links to. Not facts: changed in place |

**Facts are never overwritten.** As in World, every change adds a revision holding the record's
whole state after it; a change that changes nothing adds none; `recorded_at` is when Money learned
it and `valid_from` the local day it became true (an entry's day, an account's opening day) or
null. Deleting a record deletes it and its revisions for good. ToolBelt's per-record History
(90 days, revertible) sits beside this.

Money is unreleased: data schema 1 is this model, and a data schema change after the first release
needs a new `data.schema`, an upgrade step and a manifest migration entry (`migrate.js`, as World
builds it from `src/migrate.ts`).

### Currency and amounts

Every amount is an **integer in minor units** (cents for USD, yen for JPY), never a float, up to
`MAX_AMOUNT` (99,999,999,999,999). Postings are **debit positive**: money into an asset, an
expense, less owed on a liability. The home currency (`meta.currency`) gives the minor digits. A
new Money takes it from the Mac's region (`AppleLocale` through `/usr/bin/defaults`, else the
process's locale; `regionCurrency`), else USD. Settings offers `CURRENCIES` and takes any other
three-letter ISO code Intl knows (`currencyOf`). Once an entry or an obligation is kept, a currency with a
different number of decimals is refused; one with the same decimals relabels every amount.

**Format.** Every amount and date is written the way the home currency is usually written:
`src/currency.ts` gives each listed currency its decimals and conventional locale (`CURRENCIES`,
`CURRENCY_LOCALES`: USD en-US, EUR de-DE, GBP en-GB, HUF hu-HU, CHF de-CH, JPY ja-JP, CAD en-CA, AUD
en-AU, KWD and BHD with three decimals, …; where the region's language is written right to left, its
English locale, so AED is en-AE). A currency not in it takes
the Mac's locale (the same `AppleLocale`, asked once). `Currency` carries its `locale`. That locale
gives the symbol's place, grouping and decimal mark of every amount (`money`, `amountText`), in
Latin digits. Dates (`dateWords`, `monthWords`, `periodWords`) are English, the screens' language,
on the Gregorian calendar, in the order the locale writes dates (`dateOrder`, `formatDate`: en-US
"Mar 3, 2027", de-DE "3 Mar 2027", hu-HU "2027 Mar 3"). `formatDate` builds the words itself rather
than asking the platform for English in the region's style, which differs between ICU builds (macOS
and the Linux CI). The one exception is kept text: a schedule
occurrence's reference ("Rent, Jan 2027") is a name stored on the expected flow and its obligation,
so it is always en-US's. Changing the currency invalidates every screen, which draws again in the
new format; History keeps what was recorded as it was written then.

**One file in two plugins.** `src/currency.ts` is World's `src/currency.ts` too, byte for byte, so
an amount is written and typed alike in both: it imports nothing, and each plugin wraps it (here
`src/amounts.ts`, turning its `AmountError` into `Invalid`). Change both copies in the same change;
`test/currency-copy.test.ts` in each repo pins the file's SHA-256 and fails, naming the other copy,
when they drift.

`parseAmount` (over `readAmount`) reads amounts as people write them in that format, with "(45.20)", "-$45.20", "€12",
"12 EUR" and "−" too. Spaces and apostrophes always group. Of `.` and `,`, the locale's decimal mark
(once) starts the fraction and the other only groups before it ("1.234,56" with EUR, "1,234.56" with
USD, Indian "12,34,567.89" with INR); without the decimal mark, the other mark groups when it groups
digits ("1.234" is 1234 with EUR) and a single one that can't is read as the decimal mark ("12.50"
or "1234.5" with EUR, "1,5" with USD), so a plain number works with any currency (`readDecimal`).
More decimals than the currency has are refused, not rounded; a refusal shows how the currency
writes an amount ("1.234,56"). It answers the minor units and the sign written (`-1`, `1` or `0`
for none).

On screen every amount reads as the financial account sees it: negative is money out of it. A
transaction's amount without a sign is **money out** unless its category is income; an opening
balance, a transfer's, an obligation's or a settlement's amount is as written. Amounts show with
the currency's narrow symbol and a true minus (`money`): "−$1,234.56", "−1.234,56 €", with "+" for
money in; fields show them without the symbol and with the minus a keyboard types (`amountText`,
"-1.234,56"), which `parseAmount` reads back. Messages give amounts the same way.

### Charts and ledger accounts

A **chart** is `{ name, entity, entityName, order }`: the books of one reporting entity. `entity`
is a World thing's id or null; `entityName` is its name without World. Names are unique; one
chart per entity. A new Money makes the person's chart, "Personal" for "Me", once; when World
first answers, it takes World's `self` thing as its entity (`meta.self-linked`), unless another
chart has it. The last chart and a used one (with accounts, entries or obligations) can't be
deleted.

A **ledger account** is `{ chart, name, type, parent, order, system }`. `type` is one of
`LEDGER_TYPES` (income, expense, asset, liability, equity, each with its normal balance). A
parent is in the same chart, of the same type, one level deep. Names are unique among siblings.
Every chart has four **system** ledger accounts (`system`): Opening balances and Between charts
(Equity), Uncategorized income and Uncategorized expenses. They can be renamed, never deleted, and
are made again if missing. A posting without a category goes to uncategorized income (a credit)
or expenses (a debit).

A chart's **income and expense ledger accounts** that aren't system ones are what code calls
categories (`isCategory`). The person's chart starts with `DEFAULT_CATEGORIES` (25), a new chart
with `DEFAULT_BUSINESS_CATEGORIES` (Sales, Interest, Salaries, Rent, …). Screens call a parent a
**Parent account**. Choices label them "Parent: Name", with " · Chart" after it when there is more
than one chart (`ledgerLabels`); `categoryNamed` takes a label or a unique name, preferring a chart.
Deleting a used one moves its postings to another income or expense ledger account of its chart, or
to Uncategorized income or expenses by sign, as revisions of each entry; its counterparties' default
moves too, and those under it move to the top level.

### Financial accounts

`{ ledger, kind, opened, arrangement, arrangementName, notes, archived }`: typed metadata on its
**designated ledger account**, which holds its name and chart (one ledger account, at most one
financial account). `kind` is one of `ACCOUNT_KINDS`: checking, savings, cash and other are assets;
credit card and loan are liabilities; changing the kind retypes the ledger account. Names are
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
split's amount is taken up by the posting it's seen from. `cleared` is per posting.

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
estimate? }`. A party is `{ kind: "entity" }` (the chart's reporting entity) or `{ kind:
"counterparty", id }`; exactly one party is the entity: **receivable** when it's the creditor ("Owed
to us"), **payable** when it's the debtor ("We owe"). `amount` is the original, positive.
`occurrence` is the key of the schedule occurrence a World schedule incurred it from (below);
hand-entered ones have none. `estimate` is true while the amount is a variable schedule's estimate:
changing the amount clears it.

A **settlement** `{ obligation, entry, posting, amount }` applies part of one **canonical cash
posting** (a financial account's posting in the obligation's chart: money in for a receivable,
out for a payable) to an obligation. Many-to-many: one payment can settle several obligations and
one obligation can have several payments, but a posting's settlements never exceed it
(`capacity`). An **adjustment** `{ obligation, amount, date, reason }` is signed: positive raises
the claim (a fee), negative lowers it (a credit).

**Outstanding** is the amount plus adjustments less settlements; **status** is void, else paid
when nothing is outstanding, else overdue past its due day, else partly paid when something is
settled, else open. Neither is kept. Outstanding can't go below zero (settling, an adjustment or a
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

### Schedules, expected flows and obligations

World keeps commitment schedules (rent, premiums, utilities) as terms of its arrangements; Money
reads them from `subjects.arrangements` (World 1.4) and keeps what they mean for each chart
(LifeOR2 §12.1 and §13). `src/schedules.ts` is pure: World's answer in, occurrences out.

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
- **Currency.** Occurrences in another currency than the home currency are left out, and Obligations
  names their schedules.
- **Expected flows** (`expected`, `ExpectedState`): `{ chart, occurrence, term, termName,
  arrangement, arrangementName, reference, date, amount, estimate, direction, parties, subject,
  subjectName, obligation, void }`, one per chart and key, its first revision valid from its date.
- **Reconciling** (`syncSchedules`, in one transaction, idempotent: the same answer writes nothing):
  a new occurrence is added; one kept and not incurred takes World's date, amount and parties now
  (a revision when something changed); one kept, not incurred and missing from World's answer (the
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
  the catalog stale, and on a new day (at local midnight, and on the first render after the day
  changed). A change that moves which occurrences Money wants (a chart's entity, a new account or
  its opening day, the currency) asks World again. Without World nothing is generated or voided:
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
subject things, for suggestions, and its commitment schedules, which `arranged` brings expected
flows and obligations in step with (above). It draws again when the answer or Money changed. Money sends World nothing of its own
through `subjects`; what World reads from Money goes through `attributions` (below), when the
person allows World to use it.

The names World last gave the subjects Money links to are kept in `seen` (World's fields write it
when a subject is chosen; a catalog answer refreshes those already there), so without World the
screens still show them. Choices list World's catalog and every linked id; one World no longer lists
reads "(not in World)". Without World, a World field takes only what Money links to already.

## The attributions service

Money provides `attributions` (API 1.0.0, in `services.provides`; capability `services`, with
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
| `currency`, `decimals` | The home currency's code (`"EUR"`) and its minor unit's decimals (2): every amount is in it. A consumer writes them by the same locale rule as Money (`src/currency.ts`, `formatMinor(amount, { code: currency, digits: decimals, locale: currencyLocale(currency) })`; World keeps an identical copy), so an amount reads alike in both plugins. |
| `spent` | The sum of the id's portions on expense postings (category or Uncategorized expenses), in minor units: a refund takes it down, so it can be negative. |
| `earned` | The sum of its portions on income postings, credits made positive. |
| `portions` | How many classified portions name the id (as `as`) in the period. |
| `lines` | The latest portions, newest first (by date, then the later entry): `{ entry, date, amount, counterparty, account, chart, screen, select }`. `amount` is signed as money in (+) or out (−) of the books: spent negative, earned positive. `counterparty` is the entry's (`""` without one), `account` the ledger account's label in its chart (`"Food: Groceries"`), `chart` its chart's name. `screen` (`"transactions"`) and `select` (the entry's id as text) show the entry: `ctx.navigate(screen, { plugin: "money", select })`. |

Only classified portions of income and expense postings count, on every chart; opening entries,
transfers and unclassified portions never do. An id Money has nothing for answers zeros and no
lines. Params are checked as untrusted input: a bad one answers `invalid`.

**Change signals.** After a write has committed (on a later tick), Money compares a fingerprint
of what `about` could answer for each subject and context id over all time (each portion's entry,
posting, date, type, amount, counterparty, account and chart, and the currency) with the one
consumers last heard, and notifies `{ ids }` with the ids that differ (subject and context ids
alike), or with no ids when more than 100 differ. A change that touches no attributed portion,
such as marking a posting cleared, says nothing. Changes made by reverting from the history are
writes too and are told the same way. Hosts without `services.changes` get no signals; consumers
ask again when they show a drawer.

## The obligations service

Money provides `obligations` (API 1.0.0, in `services.provides`; capability `services`, with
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
| `currency`, `decimals` | The home currency's code and its minor unit's decimals, as `attributions` gives them. |
| `due` | The day it's due (`YYYY-MM-DD`). |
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

Overdue isn't a state: a consumer derives it from `due`. Money has no write-off, so it never
answers `failed`; a written-off obligation would be the one case for it, should Money add one.

An occurrence is kept per chart: when several charts take the same key (Me pays, a company I run
receives), the person's own chart answers, else the first chart in the person's order. An
obligation answers before an expected flow of the same chart; an incurred flow whose obligation
was deleted answers nothing.

**Change signals.** Beside `attributions`' comparison, after a committed write Money compares a
fingerprint of what `status` answers for every key it keeps (state, reason, amounts, due day,
settled day, currency, estimate and the row) with the one consumers last heard, and notifies
`obligations` with `{ ids }` holding the keys that differ, or no ids when more than 100 differ
(`SIGNAL_LIMIT`). A settlement, an adjustment, a void or restore, a schedule's change in World and
incurring on a new day are writes and are told; time passing alone isn't (overdue is derived).
Hosts without `services.changes` get no signals.

## Screens

Each page has a search box and filters (the SDK's view: their events never reach `onEvent`), a
summary and New (N). New opens a dialog over a draft kept per surface and instance, so an
agent's dialog never touches the person's. Save checks the draft, adds the record (and a new
counterparty), records the add, toasts and, for the person, selects the new row (`navigate`). A
refused Save shows why in the dialog and adds nothing. Drawer forms save each field as it changes;
with `ui.history` every drawer ends with History.

**Journal entries** (`screen:transactions`, the default): the table `transactions`, one row per
entry seen from one financial account: Counterparty (or "Transfer to/from X"; marks for Cleared,
other postings and documents), Ledger account (or "N postings", "Transfer"), Financial account,
Date and Amount, newest first, grouped by month. Filters: Financial account, Ledger account (a
parent takes those under it), Counterparty, Date (this month, last month, 30 and 90 days, this
year, last year) and Attribution (unclassified). With one financial account filtered the table adds
Balance (running) and the summary gives that account's balance and cleared balance; otherwise it
counts entries, money in and out.

- Row actions: Mark cleared (C) or not, on the posting seen, revertible; Delete, which asks first.
- New (N) starts in the filtered financial account, else the last used, else the first open one,
  today: Counterparty, Amount, Date, Ledger account, Subject, Context, Classified, Financial
  account, Cleared, Notes. Transfer (T): From, To, Amount, Date, Notes; across charts the books'
  counter-accounts are set in its drawer.
- The drawer: the `transaction` form (Ledger account, Subject, Context and Classified only for one
  income or expense posting with one portion), or for a transfer the `transfer` form and **Other
  side**. Then **Postings** (Add posting, Split attribution; each posting's Edit and Remove),
  **Attribution** when a posting has several portions or there are several postings (each portion's
  Edit, Split off, Remove), **Settles** (Settle a monetary obligation; each settlement's Remove;
  while `suggested`, "Looks like it pays Jordan Lee · Rent, Dec 2026 (Harbor View lease): $2,000.00
  due Dec 1, 2026." and Settle it), **Documents** (Add document; Open, Show in Finder, Edit,
  Remove).

**Financial accounts** (`screen:accounts`): the table `accounts`, Financial account, Kind, Cleared
and Balance, grouped by chart; the summary gives each chart's total. Filters: Chart of accounts,
Kind and Archive (without it archived accounts are left out; with it only they show). Row actions:
Archive (A) or Unarchive, revertible; Delete only without journal entries. The drawer: the
`account` form (Name, Kind, Chart of accounts, Opening balance, Opened, Arrangement in World,
Notes), Balance and Cleared, and its ten newest journal entries, each opening it on Journal
entries; New journal entry opens the New journal entry dialog in it.

**Counterparties** (`screen:counterparties`): the table `counterparties`, Counterparty, Default
ledger account, In World, Journal entries and Last used. Row action Delete asks first. The drawer:
the `counterparty` form, its ten newest journal entries and its monetary obligations.

**Monetary obligations** (`screen:obligations`): first, while there are any, the **Expected flows**
card: the table `expected`, the expected flows still to come, soonest first: "Rent, Jan 2027:
$2,000.00 from Jordan Lee & Priya Shah" (an estimate reads "about …" with a dashed mark), Context
(the arrangement), Due and Amount (+ for money in); each drawer gives its amount and day, the
commitment schedule and arrangement, who pays or receives and what it is for. Read only: the
schedule changes in World. Its description says when World isn't connected. A muted line names
schedules in another currency. Then the table `obligations`, Monetary obligation (counterparty ·
reference), Context, Direction (Receivable, Payable), Due, Amount, Outstanding and Status (Open,
Partly settled, Settled, Overdue in red, Void; an estimate's dashed mark), soonest due first,
grouped by chart. Filters: Status (Expected flows and the statuses; without it, Expected flows,
open, partly settled and overdue), Direction and Chart of accounts, applied to both tables; the
summary gives what's receivable and payable when one chart is in view, and the expected flows'
money in and out. Row actions: Settle with a journal entry (S), Void or Restore (revertible),
Delete. New (N): Direction, Chart of accounts, Counterparty (free form), Reference, Amount, Due,
Context, Notes. The drawer: the `obligation` form, Outstanding, Settlements and Adjustments in
figures, **Settlements** (Settle with a journal entry: pick an entry's Posting and an amount; each
Remove and Open), **Adjustments** (Add adjustment: signed amount, day, reason; each Remove) and
**Documents**.

**Settings** (`screen:settings`, `role: "settings"`): the `currency` form (its description names the
currency's decimals and shows how it writes an amount), the **Charts of accounts** card (table
`charts`: Chart of accounts, Reporting entity, Financial accounts; Edit, Move up and down, Delete;
New chart of accounts: Name, Reporting entity from World, Name without World) and the **Ledger
accounts** card (table `ledgers`, grouped by chart and type: Ledger account, Parent account, Used;
Edit, Move up and down among siblings, Delete (at once when unused, else `ledger-delete`, which
asks where its postings go); New ledger account: Chart of accounts, Name, Type, Parent account).
System and financial accounts' ledger accounts are only renamed here.

**Sandbox mode**: a sandboxed profile without accounts starts with `SAMPLE_CHARTS` (Northwind
Studio Ltd beside Personal), `SAMPLE_ACCOUNTS` (one archived), `SAMPLE_COUNTERPARTIES`,
`SAMPLE_TRANSACTIONS` with `SAMPLE_SPLITS` and `SAMPLE_ATTRIBUTIONS`, `SAMPLE_TRANSFERS` (a
cross-chart salary), `SAMPLE_OBLIGATIONS` (an invoice partly paid, a bill overdue, one paid) and
`SAMPLE_RECEIPTS` (one written into the data folder, one left missing), dated back from today. All
fictional, once.

## Agents

The manifest declares `agent.access: "act"`. `declared.ts` is the map agents read and the
screens' only source of actions and forms; ToolBelt refuses a render that doesn't match it.
Opening a dialog is `view`; its Save is the one change. Fields are set in drawers (`write` forms).
Vocabularies: `accounts`, `charts`, `categories` (income and expense ledger accounts) and
`category-groups` (their possible parents), by id, labeled as above, `split-targets` (those and
"Financial account: Name"), `booked` (each chart's Between charts and
categories), `counterparties` (by id, for filters) and `counterparty-names` (by name, for free-form
fields), `world-things`, `world-contexts` and `world-arrangements` (World's ids),
`open-obligations`, `settle-postings` ("entry:posting") and `currencies`. An agent may also name an
account, a chart, a ledger account or a World subject by its label. Amounts an agent types are read
like the person's, in the home currency's format; a plain "1234.56" works with any currency. Splits, portions, receipts,
settlements, adjustments and documents are lists (`agent.lists`): agents run an item's action with
row and item. Deletes and removals are `destructive` and always ask (removing a portion, which
merges it into another, is `write`); Settle it (`settle-suggested`, a transaction's drawer while
`suggested`) is `write`; Upcoming's rows have no actions; Open and Show in Finder are `external`. Following links
between screens (`open-transaction`, `open-obligation`) is the person's only.

## Tests

`test/currency-copy.test.ts`: `src/currency.ts` is the copy World keeps (its pinned SHA-256).
`test/store.test.ts`: revisions and both times, unchanged changes, records by type, deletion and
ids, stable JSON, the schema check, nested transactions rolling back together, and `seen`.
`test/model.test.ts`: reading and showing amounts per locale family (en-US, de-DE and pt-BR, hu-HU
and sv-SE, de-CH, en-IN, whole units and three decimals; every listed currency's field text reads
back), each listed currency's locale, dates in each region's order, the default currency, charts
and their system ledger accounts, income and expense ledger accounts (defaults, parents, moves,
deletes moving postings), financial accounts
and their opening entries, balances, entries' checks, register edits, splits, transfers in one
chart and across charts (the salary example), attribution sets (replacement, revisions, rescaling),
counterparties, documents, obligations, settlements' capacity and adjustments.
`test/schedules.test.ts`: reading World's answer defensively, shares on a day, occurrences (segments,
keys, the horizon and the books start, the arrangement's end, once and variable schedules, a shared
role), syncing (incurring, counterparties by link, idempotence), reconciling (incurred kept, future
following, a deleted obligation not made again, voiding and coming back), estimates, settlement
suggestions and the attribution a settlement gives.
`test/plugin.test.ts` runs the plugin on the SDK's fake host with a fake World `subjects` service,
checking every render against the declaration (`host.rejected`) and every message against the
host's validators (`host.invalid`): every screen, drawers, dialogs and refusals, a typed new
counterparty and its default category, the sign rule, World subjects and contexts (the suggestion,
names kept without World, a change signal), World's schedules (Upcoming and obligations, Settle it,
a rent change, without World, a new day, deletion, another currency), splits and portions, both kinds of transfer, settling
from either side, Clear, Archive and Void with their reverts, Settings' currency (switching USD →
EUR → HUF → USD redraws every screen and reads typed amounts each way), charts and
ledger accounts, the attributions service (totals as subject and context, a period, lines and
where they open, refused params, `forget`) and its change signals (the ids a committed change
touched, nothing for an unrelated change or without `services.changes`), the obligations service
(an expected flow open with its predicted amount, partly paid open, settled succeeded with its
day, void canceled, a schedule World stopped canceled, unknown keys left out, refused params) and
its signals (the keys a settlement, a void and World's change touched), the map's effects, the
vocabularies and the sandbox sample.
`scripts/verify-package.ts` runs the built archive as ToolBelt does, adds an account and a
transaction through events and checks `money.sqlite` keeps the account, its opening entry and the
transaction's balanced entry.
