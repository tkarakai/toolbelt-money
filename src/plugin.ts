// Money: charts of accounts (each in its own currency), financial accounts, journal entries with
// their splits and attribution, counterparties and obligations, with a permanent record of every
// change (store.ts, model.ts). Amounts and dates follow the person's Language & region: screens
// show typed values ToolBelt formats, and text Money writes uses the SDK's formatting with
// `ctx.preferences`. Screens are drawn in ui.ts; everything they offer is declared
// in declared.ts; World's subjects come through world.ts. Every change is written before its event
// returns, so there's never pending work.
import { dataDir, DEFAULT_PREFERENCES, formatTime, InvalidInput, parseMoney, PERSON, type Context, type PluginDefinition, type RecordChange, type RevertRecord, type View } from "@toolbelt/sdk";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { about, aboutParams, ATTRIBUTIONS, changedIds, fingerprints, IDS_LIMIT } from "./attributions";
import { ACCOUNTS_SERVICE, ARRANGEMENTS_LIMIT, linked as linkedAccounts, linkedFingerprints, linkedParams } from "./accounts";
import { OBLIGATIONS_SERVICE, SIGNAL_LIMIT, status as obligationStatus, statusFingerprints, statusParams } from "./obligations";
import { ACCOUNTS, bindLists, CHARTS_SIDEBAR, COUNTERPARTIES, OBLIGATIONS, SETTINGS, surface, TRANSACTIONS, ui } from "./declared";
import { L, N } from "./labels";
import { repaymentOn } from "./loans";
import { addDays, BETWEEN_CURRENCIES, currencies, currency, currencyNamed, HORIZON_DAYS, isAccountKind, isCategoryType, MAX_AMOUNT, Money, NEW_LEDGER, type Doc, type Entry, type Obligation, type Party, type Portion, type Posting, type SplitPlan } from "./model";
import { describe } from "./preview";
import { scheduleOccurrences, type ArrangementDetail } from "./schedules";
import { SAMPLE_ACCOUNTS, SAMPLE_ATTRIBUTIONS, SAMPLE_CHARTS, SAMPLE_CURRENCY, SAMPLE_COUNTERPARTIES, SAMPLE_MORTGAGE, SAMPLE_OBLIGATIONS, SAMPLE_RECEIPTS, SAMPLE_SPLITS, SAMPLE_TRANSACTIONS, SAMPLE_TRANSFERS } from "./sample";
import { Invalid, Store } from "./store";
import {
	accountDraft,
	accountsPage,
	counterpartiesPage,
	counterpartyDraft,
	namesOf,
	openObligations,
	settlePostings,
	obligationDraft,
	obligationsPage,
	seenFrom,
	chosenChart,
	entityWords,
	settingsPage,
	splitOf,
	splitTarget,
	transactionDraft,
	transactionsPage,
	transactionTitle,
	transferDraft,
	withDefaults,
	type Draft,
	type Names,
	type Skipped,
} from "./ui";
import { SUBJECTS, world, type Subject, type SubjectKind } from "./world";

/** Opens a file, or shows it in Finder (`reveal`), on the person's Mac. */
export type Opener = (path: string, reveal: boolean) => void;
const openWithMac: Opener = (path, reveal) => void Bun.spawn(["/usr/bin/open", ...(reveal ? ["-R"] : []), path], { stdout: "ignore", stderr: "ignore" });

/** Tests pass their own clock, database file and file opener. */
export type Options = { now?: () => number; file?: string; open?: Opener };

/** What a flag's record puts back: an account's archive, a posting's cleared flag, an obligation's void. */
type FlagRevert = { archived?: boolean; cleared?: boolean; key?: number; void?: boolean };
/**
 * How a settlement's record is put back: the settlement it made goes, or the one it removed comes
 * back; the attribution it set goes back; the postings Settle and split divided the entry into go
 * back to what they were (`split`).
 */
type SettlementRevert = { unsettle?: number; settle?: { obligation: number; entry: number; posting: number; amount: number }; attribution?: { posting: number; from: Portion[]; to: Portion[] }; split?: { posting: number; was: SplitSide; now: SplitSide } };
/**
 * An entry's postings other than the cash posting it is seen from, with the attribution of its
 * income and expense ones: what Settle and split changes, and what its revert puts back.
 */
type SplitSide = { postings: Posting[]; portions: Record<string, Portion[]> };
/** The actions whose records are settlements made or removed (`SettlementRevert`). */
const SETTLEMENT_ACTIONS = new Set(["save-settle-entry", "settle-suggested", "settle-and-split", "save-settle-obligation", "remove-settlement"]);

/** Whether two attributions say the same, whatever order their keys were written in. */
const samePortions = (a: Portion[], b: Portion[]) => {
	const flat = (ps: Portion[]) => JSON.stringify(ps.map((x) => [x.amount, x.subject, x.subjectName, x.context, x.contextName, x.unclassified]));
	return Array.isArray(a) && Array.isArray(b) && flat(a) === flat(b);
};

/** Turns `Invalid` from the model into `InvalidInput`, which the person and agents read. */
function guard<T>(fn: () => T): T {
	try {
		return fn();
	} catch (e) {
		if (e instanceof Invalid) throw new InvalidInput(e.message);
		throw e;
	}
}

/** A choice's value: a record's id as text, or "" for none. */
const idOrNull = (value: unknown): number | null => (typeof value === "string" && /^\d+$/.test(value) ? Number(value) : typeof value === "number" && Number.isSafeInteger(value) ? value : null);
const idOf = (rowId: unknown) => idOrNull(rowId) ?? -1;
const text = (v: unknown) => String(v ?? "");
const sign = (n: number) => (n > 0 ? 1 : n < 0 ? -1 : 0);

export function moneyPlugin(options: Options = {}): PluginDefinition {
	const now = options.now ?? Date.now;
	const open = options.open ?? openWithMac;
	let model: Money | undefined;
	let context: Context | undefined;
	/** The day schedules were last brought in step with World, and the terms left out for their currency. */
	let syncedDay: string | undefined;
	let otherCurrency: Skipped[] = [];
	let midnight: ReturnType<typeof setTimeout> | undefined;
	/** What `attributions` could answer per id when consumers last heard, and the pending comparison. */
	let told: Map<string, string> | undefined;
	/** What `obligations` could answer per occurrence key when consumers last heard. */
	let toldStatus: Map<string, string> | undefined;
	/** What `accounts` could answer per arrangement id when consumers last heard. */
	let toldLinked: Map<string, string> | undefined;
	let telling: ReturnType<typeof setTimeout> | undefined;
	/** The person's language and region preferences (ToolBelt's Settings → Language & region). */
	const prefs = () => context?.preferences ?? DEFAULT_PREFERENCES;
	const m = () => (model ??= new Money(new Store(options.file ?? join(dataDir(), "money.sqlite")), now, dataDir, prefs));
	const w = world({
		now,
		invalidate: () => context?.invalidate(),
		seen: () => m().store.allSeen(),
		remember: (list) => void m().store.remember(list.map((s) => ({ id: s.id, name: s.name, type: s.type })), now()),
		changed: (list) => linkSelf(list),
		arranged: (details) => syncSchedules(details),
	});
	const names = (): Names => ({ ...namesOf(m(), w), otherCurrency });

	/**
	 * Brings expected flows and obligations in step with World's commitment schedules: every
	 * occurrence from each linked chart's books start (today without accounts) to the horizon, in the
	 * chart's currency; schedules in another currency are named on Obligations instead. Returns
	 * whether anything changed.
	 */
	function syncSchedules(details: ArrangementDetail[]): boolean {
		const mm = m();
		const today = mm.today();
		const charts = mm.charts().flatMap((c) => {
			if (c.entity === null) return [];
			const start = mm.booksStart(c.id);
			return [{ id: c.id, entity: c.entity, from: start && start < today ? start : today }];
		});
		const all = scheduleOccurrences(details, charts, addDays(today, HORIZON_DAYS));
		const codes = new Map(charts.map((c) => [c.id, mm.chartCurrency(c.id).code]));
		const fits = (o: (typeof all)[number]) => o.currency === codes.get(o.chart);
		const left = [...new Map(all.filter((o) => !fits(o)).map((o) => [`${o.term}\n${o.chart}`, { term: o.termName, arrangement: o.arrangementName, currency: o.currency, chart: o.chart }])).values()];
		const leftChanged = JSON.stringify(left) !== JSON.stringify(otherCurrency);
		otherCurrency = left;
		const r = guard(() => mm.syncSchedules(all.filter(fits), today));
		syncedDay = today;
		// The names of what the new obligations link to, for when World isn't there.
		const kept = all.filter((o) => r.incurred.some((ob) => ob.occurrence === o.key));
		mm.store.remember([...kept.flatMap((o) => [...o.parties.map((p) => ({ ...p, type: "thing" })), { id: o.arrangement, name: o.arrangementName, type: "arrangement" }])], now());
		const sampled = sampleMortgage(details);
		return sampled || leftChanged || r.added + r.changed + r.voided + r.incurred.length > 0;
	}

	/** Before a render: a stale catalog is asked for again, and so is World on a new day (schedules come due). */
	function touch(ctx: Context) {
		w.touch(ctx);
		if (syncedDay !== undefined && syncedDay !== m().today() && w.schedules(ctx)) void w.changed(ctx);
	}

	/**
	 * At each midnight in the person's time zone (Language & region), World is asked again so
	 * occurrences that came due become obligations. A render on a new day does too (`touch`).
	 */
	function everyDay(ctx: Context) {
		if (midnight) clearTimeout(midnight);
		const [h, mi, sec] = formatTime(now(), { ...prefs(), hourCycle: "h23" }, true).split(":").map(Number);
		const untilMidnight = (86_400 - (h * 3_600 + mi * 60 + sec)) * 1_000 + 5_000;
		midnight = setTimeout(() => {
			if (w.schedules(ctx)) void w.changed(ctx);
			everyDay(ctx);
		}, Math.max(1_000, untilMidnight));
		(midnight as { unref?: () => void }).unref?.();
	}

	/** After a change that moves which occurrences Money wants (a chart's entity or currency, its books' start): World is asked again. */
	function resync(ctx: Context) {
		if (w.schedules(ctx)) void w.changed(ctx);
	}

	/** What a schedule's obligation is for: its occurrence's subject thing, else the first World lists for its arrangement. */
	function subjectOf(o: Obligation): { id: string; name: string } | null {
		const e = m().expectedOf(o.id);
		if (e?.subject) return { id: e.subject, name: w.name(e.subject, e.subjectName) };
		const s = o.context !== null ? w.suggest(o.context) : undefined;
		return s ? { id: s.id, name: s.name } : null;
	}

	/** An entry's postings but its cash posting `key`, with their attribution: the side Settle and split divides. */
	function splitSide(e: Entry, key: number): SplitSide {
		const postings = e.postings.filter((p) => p.key !== key);
		return { postings, portions: Object.fromEntries(postings.filter((p) => isCategoryType(m().ledger(p.ledger)?.type)).map((p) => [String(p.key), m().portions(e.id, p.key)])) };
	}
	/** Whether an entry's other postings and their attribution are what a record left: the same ledger accounts and amounts, attributed the same. */
	function sameSide(a: SplitSide, b: SplitSide): boolean {
		const flat = (x: SplitSide) => JSON.stringify([...(x.postings ?? [])].sort((p, q) => p.key - q.key).map((p) => [p.key, p.ledger, p.amount]));
		const keys = (x: SplitSide) => Object.keys(x.portions ?? {}).sort();
		return flat(a) === flat(b) && keys(a).join() === keys(b).join() && keys(a).every((k) => samePortions(a.portions[k], b.portions[k]));
	}
	/** A side's postings as a record reads: "Fees & interest $1,203.11, Maple Street mortgage $496.89". */
	const sideWords = (x: SplitSide, chart: number) => x.postings.map((p) => `${splitTarget(names(), p.ledger)} ${m().moneyIn(chart, Math.abs(p.amount))}`).join(", ").slice(0, 200) || "—";

	/** A split plan with the interest ledger account it was to add (`NEW_LEDGER`) as `id`. */
	const withLedger = (plan: SplitPlan, id: number): SplitPlan => ({
		...plan,
		create: undefined,
		parts: plan.parts.map((x) => (x.ledger === NEW_LEDGER ? { ...x, ledger: id } : x)),
		postings: plan.postings.map((p) => (p.ledger === NEW_LEDGER ? { ...p, ledger: id } : p)),
	});

	/**
	 * Settle and split, as one change of the books: the suggested settlement is made, the entry's
	 * postings become the plan's, and its income and expense postings nobody attributed yet are
	 * attributed to the obligation's arrangement and subject. Answers the settlement and the entry's
	 * other side before and after, for the records.
	 */
	function settleAndSplit(e: Entry, hit: { obligation: Obligation; posting: Posting }, planned: SplitPlan) {
		const o = hit.obligation;
		const amount = Math.min(m().outstanding(o), m().capacity(e.id, hit.posting.key));
		const was = splitSide(e, planned.posting);
		return m().store.transaction(() => {
			// The loan's interest ledger account, added first when the chart doesn't have it yet.
			const added = planned.create ? m().addLedger({ chart: o.chart, name: planned.create.name, type: "expense", parent: planned.create.parent }) : undefined;
			const plan = added ? withLedger(planned, added.id) : planned;
			const settlement = m().settle({ obligation: o.id, entry: e.id, posting: hit.posting.key, amount });
			const attribute = m().splitToAttribute(e, plan, o);
			m().changeEntry(e.id, { postings: plan.postings, next: plan.next });
			const subject = subjectOf(o);
			for (const p of attribute) m().replaceAttribution(e.id, p.key, [{ amount: p.amount, subject: subject?.id ?? null, subjectName: subject?.name ?? "", context: o.context, contextName: o.contextName, unclassified: false }]);
			return { settlement, was, now: splitSide(m().entry(e.id)!, plan.posting) };
		});
	}

	/**
	 * In a sandbox, once: World's sample mortgage (the arrangement named as `SAMPLE_MORTGAGE` says,
	 * whose payment schedule repays its loan) gets its loan account here, linked to it, and its
	 * payments from the sample's checking account: the latest one left for the person to settle (and
	 * split), the one before settled and split already, earlier ones dropped. Nothing without that
	 * arrangement, Money's own sample or a payment that has come due.
	 */
	function sampleMortgage(details: ArrangementDetail[]): boolean {
		const mm = m();
		if (!context?.sandbox || mm.store.meta("sample-mortgage")) return false;
		const d = details.find((x) => x.name === SAMPLE_MORTGAGE.arrangement);
		const paying = mm.accounts().find((a) => a.name === SAMPLE_MORTGAGE.from && !a.archived);
		if (!d || !paying || mm.accounts().some((a) => a.arrangement === d.id)) return false;
		const termsOf = (o: Obligation) => {
			const x = mm.expectedOf(o.id);
			return x ? repaymentOn(details, d.id, x.term, x.date, o.due) : undefined;
		};
		const due = mm
			.obligations()
			.filter((o) => o.chart === paying.chart && o.context === d.id && o.occurrence !== null && !o.void && mm.direction(o) === "payable" && mm.outstanding(o) > 0 && termsOf(o))
			.sort((a, b) => (a.due < b.due ? 1 : -1));
		if (!due.length) return false;
		const [latest, before, ...earlier] = due;
		mm.store.transaction(() => {
			mm.addAccount({ name: SAMPLE_MORTGAGE.account, kind: "mortgage", chart: paying.chart, opening: -Math.round(SAMPLE_MORTGAGE.owed * 100), opened: paying.opened, arrangement: d.id, arrangementName: d.name, notes: SAMPLE_MORTGAGE.notes });
			const category = mm.categoryNamed(SAMPLE_MORTGAGE.category, paying.chart)?.id ?? null;
			for (const o of earlier) mm.deleteObligation(o.id);
			for (const o of [before, latest]) {
				if (!o || o.due < paying.opened) continue;
				const e = mm.addTransaction({ account: paying.id, counterparty: mm.counterpartyOf(o), category, amount: -mm.outstanding(o), date: o.due, cleared: o !== latest });
				if (o === latest) continue;
				const terms = termsOf(o);
				const plan = terms && terms.rate !== null ? mm.planSplit(e, 1, o, { arrangement: d.id, rate: terms.rate, escrow: terms.escrow }) : undefined;
				if (plan) settleAndSplit(e, { obligation: o, posting: e.postings[0] }, plan);
				else mm.settle({ obligation: o.id, entry: e.id, posting: 1, amount: mm.outstanding(o) });
			}
			mm.store.setMeta("sample-mortgage", "1");
		});
		return true;
	}

	/** After a settlement: an entry nobody has attributed yet is attributed to the obligation's arrangement and subject. Reverting puts it back. */
	function attributeSettled(ctx: Context, entry: number, o: Obligation) {
		const changed = m().attributeToObligation(entry, o, subjectOf(o));
		if (changed && changed.before !== changed.after) recordAttribution(ctx, entry, changed.after.posting, changed.before.portions, changed.after.portions);
	}
	/** An attribution a settlement set, or a revert put back: from one set of portions to another. */
	function recordAttribution(ctx: Context, entry: number, posting: number, from: Portion[], to: Portion[]) {
		const words = (ps: Portion[]) => (ps.length === 1 && ps[0].unclassified ? "Unclassified" : ps.map((x) => [x.subjectName, x.contextName].filter(Boolean).join(" · ") || "Nothing in particular").join(", ").slice(0, 200));
		ctx.recorded({ row: String(entry), field: N.Attribution, from: words(from), to: words(to), revert: { attribution: { posting, from: to, to: from } } satisfies SettlementRevert });
	}

	/** The person's chart takes World's Me as its reporting entity, once, when World first answers. */
	function linkSelf(list: Subject[]) {
		const self = list.find((s) => s.type === "thing" && s.self);
		const personal = Number(m().store.meta("personal-chart") ?? m().charts()[0]?.id);
		const chart = m().chart(personal);
		if (!self || !chart || m().store.meta("self-linked") || chart.entity !== null) return;
		m().store.transaction(() => {
			if (!m().store.all<{ entity: string | null }>("chart").some((c) => c.entity === self.id)) m().changeChart(chart.id, { entity: self.id, entityName: self.name });
			m().store.remember([{ id: self.id, name: self.name, type: self.type }], now());
			m().store.setMeta("self-linked", "1");
		});
	}

	/** The New dialogs' drafts, per surface and instance. */
	const drafts = new Map<string, Draft>();
	const key = (surface: string, instance: string) => `${surface}\n${instance}`;

	const entryOf = (rowId: unknown) => {
		const e = m().entry(idOf(rowId));
		if (!e || e.opening !== null) throw new InvalidInput(`That ${N.entry} is no longer here.`);
		return e;
	};
	/** The entry a row shows, seen from the account its view filters (the Account filter), else its own perspective. */
	const seenOf = (rowId: unknown, view?: Pick<View, "filters">) => {
		const n = names();
		return seenFrom(n, entryOf(rowId), (view?.filters?.account ?? []).map(Number));
	};
	const accountOf = (rowId: unknown) => {
		const a = m().account(idOf(rowId));
		if (!a) throw new InvalidInput(`That ${N.account} is no longer here.`);
		return a;
	};
	const counterpartyOf = (rowId: unknown) => {
		const c = m().counterparty(idOf(rowId));
		if (!c) throw new InvalidInput(`That ${N.counterparty} is no longer here.`);
		return c;
	};
	const obligationOf = (rowId: unknown) => {
		const o = m().obligation(idOf(rowId));
		if (!o) throw new InvalidInput(`That ${N.obligation} is no longer here.`);
		return o;
	};
	const chartOf = (rowId: unknown) => {
		const c = m().chart(idOf(rowId));
		if (!c) throw new InvalidInput(`That ${N.chart} is no longer here.`);
		return c;
	};
	const ledgerOf = (rowId: unknown) => {
		const l = m().ledger(idOf(rowId));
		if (!l) throw new InvalidInput(`That ${N.ledger} is no longer here.`);
		return l;
	};
	/** The document a list item names, on the entry or obligation whose row it's in. */
	function documentOf(s: string, rowId: unknown, item: unknown): Doc {
		const d = m().document(idOf(item));
		const owner = s === surface(OBLIGATIONS) ? d?.obligation : d?.entry;
		if (!d || String(owner) !== String(rowId)) throw new InvalidInput("That link is no longer here.");
		return d;
	}
	const documentWords = (d: Doc) => `${d.title} (${m().shownPath(d)})`.slice(0, 200);

	/**
	 * A money field's value, in minor units of `code` (its chart's currency), or null when empty.
	 * ToolBelt sends `{ minor, currency }`; text is read by the person's region as a money field
	 * reads it. Another currency is refused (also `picked`, the one the person chose beside an empty
	 * amount): moving money between currencies comes later.
	 */
	function moneyFrom(value: unknown, code: string, label = "The amount", picked?: unknown): number | null {
		// Another currency picked beside an empty amount, where the chart fixes it: said in words.
		if (typeof picked === "string" && picked !== code) throw new InvalidInput(`${label} stays in ${code}, the currency of its ${N.chart}: ${BETWEEN_CURRENCIES.charAt(0).toLowerCase()}${BETWEEN_CURRENCIES.slice(1)}.`);
		if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return null;
		let minor: number | null = null;
		if (typeof value === "object" && !Array.isArray(value)) {
			const v = value as { minor?: unknown; currency?: unknown };
			if (v.currency !== undefined && v.currency !== code) throw new InvalidInput(`${label} is in ${String(v.currency)}, and these books are in ${code}: ${BETWEEN_CURRENCIES}.`);
			if (typeof v.minor === "number" && Number.isSafeInteger(v.minor)) minor = v.minor;
		} else if (typeof value === "string") minor = parseMoney(value, code, prefs());
		if (minor === null) throw new InvalidInput(`${label} isn't an amount in ${code}: "${typeof value === "string" ? value : JSON.stringify(value)}".`);
		if (Math.abs(minor) > MAX_AMOUNT) throw new InvalidInput(`${label} is too large.`);
		return minor;
	}
	/** Which way an account's posting moved money: 1 in, -1 out (and for nothing yet). */
	const way = (amount: number) => (amount > 0 ? 1 : -1);
	/** Text written with a "+" ("+20", as an agent may write it) is money in. */
	const plusWritten = (value: unknown) => typeof value === "string" && /^\s*\+/.test(value);
	/** An amount that must be given and isn't zero. */
	function needAmount(minor: number | null | undefined, label = "the amount"): number {
		if (minor === null || minor === undefined) throw new InvalidInput(`Give ${label}.`);
		if (minor === 0) throw new InvalidInput(`Give ${label}: it can't be zero.`);
		return minor;
	}
	/** The currency of the chart a financial account is in, else the first chart's. */
	const accountCode = (account: unknown) => m().chartCurrency(m().account(idOrNull(account) ?? -1)?.chart ?? m().charts()[0].id).code;
	/** The currency of the chart a ledger account is in. */
	const ledgerCode = (ledger: number | undefined) => m().ledgerCurrency(ledger ?? -1).code;
	/** The currency a dialog's amount is in: the chart of its account, entry or obligation. */
	function draftCode(d: Draft): string {
		switch (d.dialog) {
			case "transaction-new":
				return accountCode(d.account);
			case "transfer-new":
				return accountCode(d.from);
			case "split-new":
			case "split-edit":
				return ledgerCode(m().entry(d.entry)?.postings.find((p) => p.key === d.from)?.ledger);
			case "portion-edit":
			case "portion-split":
				return ledgerCode(m().entry(d.entry)?.postings.find((p) => p.key === d.posting)?.ledger);
			case "settle-entry": {
				const e = m().entry(d.entry);
				return ledgerCode(e ? m().cashPostings(e)[0]?.posting.ledger : undefined);
			}
			case "account-value":
				return accountCode(String(d.account));
			case "settle-obligation":
			case "adjustment-new":
				return m().chartCurrency(m().obligation(d.obligation)?.chart ?? -1).code;
			case "account-new":
			case "obligation-new":
				return m().chartCurrency(idOrNull(d.chart) ?? -1).code;
		}
		return m().defaultCurrency();
	}
	/** An amount a dialog keeps when its chart changes: the same while the new chart's currency has as many decimals, else none. */
	function keptAmount(minor: number | null, from: string, to: string): number | null {
		return minor === null || currency(from)?.decimals === currency(to)?.decimals ? minor : null;
	}
	/** A Counterparty field's counterparty: one by that name, a new one (`create`), or none for "". */
	function counterpartyFrom(value: unknown, create: boolean): number | null {
		const name = text(value).replace(/\s+/g, " ").trim();
		if (!name) return null;
		const c = m().counterpartyNamed(name) ?? (idOrNull(name) !== null ? m().counterparty(idOrNull(name)!) : undefined);
		if (c) return c.id;
		if (!create) return null;
		return guard(() => m().addCounterparty({ name })).id;
	}
	/** A Category field's ledger account: its id or label (as an agent may send it), preferring `chart`, or none for "". */
	function categoryFrom(value: unknown, chart?: number): number | null {
		const t = text(value).trim();
		if (!t) return null;
		const id = idOrNull(t);
		if (id !== null && m().isCategory(m().ledger(id))) return id;
		const named = m().categoryNamed(t, chart);
		if (!named) throw new InvalidInput(`Money has no ${N.ledger} "${t}": choose one, or add it in Settings.`);
		return named.id;
	}
	function accountFrom(value: unknown, label = `the ${N.account}`): number {
		const id = idOrNull(value);
		if (id !== null && m().account(id)) return id;
		const named = typeof value === "string" ? m().accountNamed(value) : undefined;
		if (!named) throw new InvalidInput(`Choose ${label}.`);
		return named.id;
	}
	/** An account a new entry or transfer can be on: one that isn't archived (the `open-accounts` vocabulary). */
	function openAccountFrom(value: unknown, label?: string): number {
		const a = m().account(accountFrom(value, label))!;
		if (a.archived) throw new InvalidInput(`${a.name} is archived: choose an open ${N.account}, or unarchive it first.`);
		return a.id;
	}
	/** The chart and type a ledger accounts group header stands for (`<chart>:<type>`), from a `groupAdd`'s header keys. */
	function ledgerGroup(groups: unknown): { chart: number; type: "income" | "expense" } | undefined {
		if (!Array.isArray(groups)) return undefined;
		for (const key of [...groups].reverse()) {
			const [chart, type] = String(key).split(":");
			if (m().chart(Number(chart)) && isCategoryType(type)) return { chart: Number(chart), type };
		}
		return undefined;
	}

	function chartFrom(value: unknown): number {
		const id = idOrNull(value);
		if (id !== null && m().chart(id)) return id;
		const named = typeof value === "string" ? m().chartNamed(value) : undefined;
		if (!named) throw new InvalidInput(`Choose the ${N.chart}.`);
		return named.id;
	}
	/** A split's ledger account: a category or an account's ledger, by id or label ("Account: Savings"). */
	function splitLedgerFrom(value: unknown, chart: number): number {
		const t = text(value).trim();
		if (!t) throw new InvalidInput(`Choose a ${N.ledger} or a ${N.account}.`);
		const id = idOrNull(t);
		if (id !== null && m().ledger(id)) return id;
		const account = m().accountNamed(t.replace(/^(financial\s+)?account:\s*/i, ""));
		if (account) return account.ledger;
		return categoryFrom(t, chart)!;
	}
	/** What a chart books a cross-chart transfer as: a ledger account by id or label. */
	function bookedFrom(value: unknown, chart: number): number {
		const t = text(value).trim();
		const id = idOrNull(t);
		if (id !== null && m().ledger(id)) return id;
		if (/between charts/i.test(t)) return m().systemLedger(chart, "between").id;
		return categoryFrom(t, chart) ?? m().systemLedger(chart, "between").id;
	}

	/** Every World id Money links to as a thing, a context or an arrangement. */
	function linked(kind: SubjectKind): string[] {
		const out = new Set<string>();
		if (kind === "thing") {
			for (const c of m().charts()) if (c.entity !== null) out.add(c.entity);
			for (const c of m().counterparties()) if (c.subject !== null) out.add(c.subject);
			for (const p of m().allPortions().values()) for (const x of p) if (x.subject !== null) out.add(x.subject);
		} else if (kind === "context") {
			for (const p of m().allPortions().values()) for (const x of p) if (x.context !== null) out.add(x.context);
			for (const o of m().obligations()) if (o.context !== null) out.add(o.context);
		} else for (const a of m().accounts()) if (a.arrangement !== null) out.add(a.arrangement);
		return [...out];
	}
	/** A World field's subject, remembered by name; null for "". */
	function subjectFrom(value: unknown, kind: SubjectKind): { id: string; name: string } | null {
		const r = w.resolve(value, kind, linked(kind));
		if (r === undefined) throw new InvalidInput(w.connected() ? `World has no "${text(value)}" to choose.` : `World isn't connected: choose from what Money links to already.`);
		if (r) m().store.remember([{ id: r.id, name: r.name, type: w.subject(r.id)?.type ?? kind }], now());
		return r;
	}

	function setFlag(row: string, revert: FlagRevert, field: string, on: boolean, ctx: Context, change: () => { before: unknown; after: unknown } | undefined) {
		const changed = guard(change);
		if (!changed || changed.before === changed.after) return { unchanged: true };
		ctx.recorded({ row, field, from: on ? "No" : "Yes", to: on ? "Yes" : "No", revert });
		ctx.invalidate();
	}

	/**
	 * A settlement as a record's value reads, from the side it's on: an entry's Settles names the
	 * obligation and amount, an obligation's Settlements the entry's day and amount.
	 */
	function settlementWords(field: string, st: { obligation: number; entry: number; amount: number }): string {
		const o = m().obligation(st.obligation);
		if (!o) return "—";
		const e = m().entry(st.entry);
		return field === N.Settlements ? `${e ? m().day(e.date) : "—"} ${m().moneyIn(o.chart, st.amount)}` : `${m().obligationTitle(o)} ${m().moneyIn(o.chart, st.amount)}`;
	}
	/** Records a settlement made, on the row it was made from; reverting it removes it. */
	function recordSettled(row: number, field: string, st: { id: number; obligation: number; entry: number; amount: number }, ctx: Context) {
		ctx.recorded({ row: String(row), field, from: "—", to: settlementWords(field, st), revert: { unsettle: st.id } satisfies SettlementRevert });
	}

	/** Saves a New dialog's draft: adds the record(s), closes the dialog and, given a screen, selects the new row there. */
	function save(k: string, instance: string, screen: string | null, ctx: Context, add: (d: Draft) => { id: number; title: string; records?: RecordChange[] }) {
		const draft = drafts.get(k);
		if (!draft) return false;
		try {
			const made = guard(() => m().store.transaction(() => add(draft)));
			drafts.delete(k);
			for (const r of made.records ?? [{ row: String(made.id), kind: "add" as const }]) ctx.recorded(r);
			ctx.toast(`Added ${made.title}`, "success");
			if (instance === PERSON && screen) ctx.navigate(screen, { select: String(made.id) });
			ctx.invalidate();
			return { data: { id: String(made.id) } };
		} catch (e) {
			if (e instanceof InvalidInput) {
				drafts.set(k, { ...draft, error: e.message });
				ctx.invalidate();
			}
			throw e;
		}
	}

	/** Runs a dialog's change on its draft: closes it when it works, shows why in it when refused. */
	function inDialog(k: string, ctx: Context, run: (d: Draft) => void) {
		const d = drafts.get(k);
		if (!d) return false;
		try {
			guard(() => m().store.transaction(() => run(d)));
			drafts.delete(k);
			ctx.invalidate();
		} catch (e) {
			if (e instanceof InvalidInput) {
				drafts.set(k, { ...d, error: e.message });
				ctx.invalidate();
			}
			throw e;
		}
	}

	/** A World field in a draft: the subject's id; picking a context suggests its subject when none is chosen. */
	function worldDraft(d: { subject: string; context: string }, field: "subject" | "context", value: unknown) {
		const r = subjectFrom(value, field === "subject" ? "thing" : "context");
		if (field === "subject") return { subject: r?.id ?? "" };
		const suggested = !d.subject && r ? w.suggest(r.id) : undefined;
		if (suggested) m().store.remember([{ id: suggested.id, name: suggested.name, type: suggested.type }], now());
		return { context: r?.id ?? "", ...(suggested && { subject: suggested.id }) };
	}

	/** The open account a dialog moves to for a currency: the one used last in it, else the first. */
	function accountIn(code: string): string | undefined {
		const fits = (a: { chart: number; archived: boolean }) => !a.archived && m().chartCurrency(a.chart).code === code;
		const byLedger = m().accountsByLedger();
		const last = m().entries().flatMap((e) => m().cashPostings(e, byLedger)).find((c) => fits(c.account));
		const id = last?.account.id ?? m().accounts().find(fits)?.id;
		return id === undefined ? undefined : String(id);
	}
	/**
	 * A New dialog's draft moved to the currency the person picked beside its empty amount (the
	 * `field` event's `currency`): to an account, or a chart, in it. Undefined where the dialog's
	 * chart is fixed, or nothing is kept in that currency.
	 */
	function inCurrency(d: Draft, code: string): object | undefined {
		const chart = m().charts().find((c) => c.currency === code);
		switch (d.dialog) {
			case "transaction-new": {
				const account = accountIn(code);
				return account ? { account, amount: null } : undefined;
			}
			case "transfer-new": {
				const from = accountIn(code);
				return from ? { from, amount: null } : undefined;
			}
			case "obligation-new":
				return chart && { chart: String(chart.id), amount: null };
			case "account-new":
				return chart && { chart: String(chart.id), opening: null };
		}
		return undefined;
	}

	function draftField(k: string, field: string, value: unknown, ctx: Context, picked?: unknown) {
		const d = drafts.get(k);
		if (!d) return false;
		const set = (patch: object) => drafts.set(k, { ...d, ...patch, error: undefined } as Draft);
		const plain = ["date", "notes", "memo", "reason", "reference", "due", "path", "title", "name", "opened", "entityName"];
		// An amount, in the currency of the dialog's chart.
		if ((field === "amount" && "amount" in d) || (field === "opening" && d.dialog === "account-new")) {
			const label = field === "opening" ? "The opening balance" : "The amount";
			const code = draftCode(d);
			if (value === null && typeof picked === "string" && picked !== code) {
				const moved = inCurrency(d, picked);
				if (!moved) {
					const what = d.dialog === "transaction-new" || d.dialog === "transfer-new" ? `No open ${N.account} is in ${picked}` : `No ${N.chart} keeps its books in ${picked}`;
					if (d.dialog === "transaction-new" || d.dialog === "transfer-new" || d.dialog === "obligation-new" || d.dialog === "account-new") throw new InvalidInput(`${what}: ${label.toLowerCase()} stays in ${code}.`);
				} else {
					set(d.dialog === "transaction-new" ? withDefaults(m(), { ...d, ...moved }) : moved);
					ctx.invalidate();
					return;
				}
			}
			const minor = moneyFrom(value, code, label, picked);
			if (d.dialog === "transaction-new") set(withDefaults(m(), { ...d, amount: minor === null ? null : Math.abs(minor), ...(minor !== null && minor < 0 && { flow: "out", flowSet: true }), ...(minor !== null && minor > 0 && plusWritten(value) && { flow: "in", flowSet: true }) }));
			else if (d.dialog === "transfer-new" || d.dialog === "portion-edit" || d.dialog === "portion-split" || d.dialog === "settle-entry" || d.dialog === "settle-obligation" || d.dialog === "obligation-new") set({ amount: minor === null ? null : Math.abs(minor) });
			else set({ [field]: minor });
			ctx.invalidate();
			return;
		}
		if (d.dialog === "transaction-new") {
			const fill = (patch: Partial<typeof d>) => set(withDefaults(m(), { ...d, ...patch }));
			if (field === "counterparty") fill({ counterparty: text(value).replace(/\s+/g, " ").trim() });
			else if (field === "category") {
				const id = categoryFrom(value, m().account(Number(d.account))?.chart);
				fill({ category: id === null ? "" : String(id), categorySet: true });
			} else if (field === "flow") {
				if (value !== "out" && value !== "in") throw new InvalidInput("Choose money out or money in.");
				fill({ flow: value, flowSet: true });
			} else if (field === "account") {
				const account = String(openAccountFrom(value));
				fill({ account, amount: keptAmount(d.amount, accountCode(d.account), accountCode(account)) });
			} else if (field === "cleared") set({ cleared: value === true, clearedSet: true });
			else if (field === "subject" || field === "context") set(worldDraft(d, field, value));
			else if (plain.includes(field)) set({ [field]: text(value) });
			else return false;
		} else if (d.dialog === "transfer-new") {
			// The same account on both sides stays in the draft: the dialog says why Save waits.
			if (field === "from") {
				const from = String(openAccountFrom(value));
				set({ from, amount: keptAmount(d.amount, accountCode(d.from), accountCode(from)) });
			} else if (field === "to") set({ to: String(openAccountFrom(value)) });
			else if (plain.includes(field)) set({ [field]: text(value) });
			else return false;
		} else if (d.dialog === "split-new" || d.dialog === "split-edit") {
			if (field === "ledger") {
				const e = entryOf(d.entry);
				const from = e.postings.find((p) => p.key === d.from);
				set({ ledger: String(splitLedgerFrom(value, m().ledger(from?.ledger ?? -1)?.chart ?? 0)) });
			} else if (field === "subject" || field === "context") set(worldDraft(d, field, value));
			else if (plain.includes(field)) set({ [field]: text(value) });
			else return false;
		} else if (d.dialog === "portion-edit" || d.dialog === "portion-split") {
			if (field === "subject" || field === "context") {
				const patch = worldDraft(d, field, value);
				set({ ...patch, ...((patch.subject || ("context" in patch && patch.context)) && { classified: true }) });
			} else if (field === "classified") set({ classified: value === true });
			else if (plain.includes(field)) set({ [field]: text(value) });
			else return false;
		} else if (d.dialog === "settle-entry") {
			if (field === "obligation") set({ obligation: String(obligationOf(value).id) });
			else return false;
		} else if (d.dialog === "settle-obligation") {
			if (field === "posting") set({ posting: text(value) });
			else return false;
		} else if (d.dialog === "document-new" || d.dialog === "document-edit" || d.dialog === "adjustment-new" || d.dialog === "account-value") {
			if (plain.includes(field)) set({ [field]: text(value) });
			else return false;
		} else if (d.dialog === "account-new") {
			if (field === "kind") {
				if (!isAccountKind(value)) throw new InvalidInput("Choose one of the kinds.");
				set({ kind: value });
			} else if (field === "chart") {
				const chart = String(chartFrom(value));
				set({ chart, opening: keptAmount(d.opening, m().chartCurrency(Number(d.chart)).code, m().chartCurrency(Number(chart)).code) });
			} else if (field === "arrangement") set({ arrangement: subjectFrom(value, "arrangement")?.id ?? "" });
			else if (plain.includes(field)) set({ [field]: text(value) });
			else return false;
		} else if (d.dialog === "counterparty-new") {
			if (field === "ledger") set({ ledger: String(categoryFrom(value) ?? "") });
			else if (field === "subject") set({ subject: subjectFrom(value, "thing")?.id ?? "" });
			else if (plain.includes(field)) set({ [field]: text(value) });
			else return false;
		} else if (d.dialog === "obligation-new") {
			if (field === "direction") {
				if (value !== "receivable" && value !== "payable") throw new InvalidInput("Choose who owes whom.");
				set({ direction: value });
			} else if (field === "chart") {
				const chart = String(chartFrom(value));
				set({ chart, amount: keptAmount(d.amount, m().chartCurrency(Number(d.chart)).code, m().chartCurrency(Number(chart)).code) });
			} else if (field === "counterparty") set({ counterparty: text(value).replace(/\s+/g, " ").trim() });
			else if (field === "context") set({ context: subjectFrom(value, "context")?.id ?? "" });
			else if (plain.includes(field)) set({ [field]: text(value) });
			else return false;
		} else if (d.dialog === "chart") {
			if (field === "entity") {
				const r = subjectFrom(value, "thing");
				// World's name is the entity's name from now on (kept for when World isn't there).
				set({ entity: r?.id ?? "", ...(r && { entityName: r.name }), ...(r && !d.name && { name: r.name }) });
			} else if (field === "currency") {
				const c = currencyNamed(text(value));
				if (!c) throw new InvalidInput(`"${text(value)}" isn't a currency ToolBelt knows: choose one, like USD or EUR.`);
				set({ currency: c.code });
			} else if (plain.includes(field)) set({ [field]: text(value) });
			else return false;
		} else if (d.dialog === "ledger") {
			if (field === "name") set({ name: text(value) });
			else if (field === "chart") set({ chart: String(chartFrom(value)), parent: "" });
			else if (field === "type") {
				if (!isCategoryType(value)) throw new InvalidInput(`A ${N.ledger} is income or expense.`);
				set({ type: value });
			} else if (field === "parent") set({ parent: String(categoryFrom(value, Number(d.chart)) ?? "") });
			else return false;
		} else if (d.dialog === "ledger-delete") {
			if (field === "to") set({ to: String(categoryFrom(value, m().ledger(d.id)?.chart) ?? "") });
			else return false;
		} else return false;
		ctx.invalidate();
	}

	/** The account a New transaction starts on: the one filtered to, else the one used last, else the first open one. */
	function startingAccount(filter: string[] | undefined): string {
		const openAccounts = m().accounts().filter((a) => !a.archived);
		if (filter?.length === 1 && openAccounts.some((a) => String(a.id) === filter[0])) return filter[0];
		const byLedger = m().accountsByLedger();
		const last = m().entries().flatMap((e) => m().cashPostings(e, byLedger)).find((c) => !c.account.archived);
		return String(last?.account.id ?? openAccounts[0]?.id ?? "");
	}

	/** A portion from a draft's World fields. */
	const portionOf = (d: { subject: string; context: string }, classified: boolean): Omit<Portion, "amount"> => ({
		subject: d.subject || null,
		subjectName: d.subject ? w.name(d.subject) : "",
		context: d.context || null,
		contextName: d.context ? w.name(d.context) : "",
		unclassified: !classified && !d.subject && !d.context,
	});

	/** The sandbox's fictional charts, accounts, counterparties, transactions and obligations, once. */
	function sample() {
		const mm = m();
		// The sample's amounts are US dollars, whatever the person's currency.
		const minor = (v: number) => Math.round(v * 100);
		const today = mm.today();
		const day = (ago: number) => addDays(today, -ago);
		mm.store.transaction(() => {
			const charts = new Map<string, number>([["Personal", mm.charts()[0].id]]);
			mm.changeChart(mm.charts()[0].id, { currency: SAMPLE_CURRENCY });
			for (const ch of SAMPLE_CHARTS) charts.set(ch.name, mm.addChart({ name: ch.name, entityName: ch.name, currency: SAMPLE_CURRENCY }).id);
			const ledger = (label: string, chart: string) => mm.categoryNamed(label, charts.get(chart))!.id;
			const accounts = new Map(SAMPLE_ACCOUNTS.map((a) => [a.name, mm.addAccount({ name: a.name, kind: a.kind, chart: charts.get(a.chart ?? "Personal"), opening: minor(a.opening), opened: day(a.daysAgo), notes: a.notes ?? "" })]));
			const counterparties = new Map(SAMPLE_COUNTERPARTIES.map((p) => [p.name, mm.addCounterparty({ name: p.name, ledger: p.category ? ledger(p.category, p.chart ?? "Personal") : null, notes: p.notes ?? "" })]));
			const made = new Map<string, number>();
			for (const t of SAMPLE_TRANSACTIONS) {
				const a = accounts.get(t.account)!;
				const p = t.counterparty ? counterparties.get(t.counterparty) : undefined;
				const chartName = [...charts].find(([, id]) => id === a.chart)![0];
				const category = t.category ? ledger(t.category, chartName) : (p?.ledger ?? null);
				const e = mm.addTransaction({ account: a.id, counterparty: p?.id ?? null, category, amount: minor(t.amount), date: day(t.daysAgo), cleared: t.cleared, notes: t.notes ?? "" });
				if (t.id) made.set(t.id, e.id);
			}
			for (const s of SAMPLE_SPLITS) {
				const e = made.get(s.transaction)!;
				const chartName = [...charts].find(([, id]) => id === mm.ledger(mm.entry(e)!.postings[0].ledger)!.chart)![0];
				mm.addSplit(e, 1, { ledger: ledger(s.category, chartName), amount: minor(s.amount), memo: s.memo ?? "" });
			}
			for (const t of SAMPLE_TRANSFERS) {
				const from = accounts.get(t.from)!;
				const to = accounts.get(t.to)!;
				const fromChart = [...charts].find(([, id]) => id === from.chart)![0];
				const toChart = [...charts].find(([, id]) => id === to.chart)![0];
				mm.addTransfer({ from: from.id, to: to.id, amount: minor(t.amount), date: day(t.daysAgo), cleared: t.cleared, notes: t.notes ?? "", ...(t.fromBooked && { fromBooked: ledger(t.fromBooked, fromChart) }), ...(t.toBooked && { toBooked: ledger(t.toBooked, toChart) }) });
			}
			for (const a of SAMPLE_ATTRIBUTIONS) {
				const e = made.get(a.transaction)!;
				const total = mm.entry(e)!.postings[1].amount;
				const part = sign(total) * minor(a.classified);
				const none = { subject: null, subjectName: "", context: null, contextName: "" };
				mm.replaceAttribution(e, 2, [
					{ ...none, amount: part, unclassified: false },
					{ ...none, amount: total - part, unclassified: true },
				]);
			}
			for (const o of SAMPLE_OBLIGATIONS) {
				const party: Party = { kind: "counterparty", id: counterparties.get(o.counterparty)!.id };
				const ob = mm.addObligation({ chart: charts.get(o.chart ?? "Personal")!, creditor: o.direction === "receivable" ? { kind: "entity" } : party, debtor: o.direction === "receivable" ? party : { kind: "entity" }, reference: o.reference, amount: minor(o.amount), due: day(o.dueDaysAgo), notes: o.notes ?? "" });
				for (const s of o.settledBy ?? []) mm.settle({ obligation: ob.id, entry: made.get(s.transaction)!, posting: 1, amount: minor(s.amount) });
			}
			for (const a of SAMPLE_ACCOUNTS) if (a.archived) mm.changeAccount(accounts.get(a.name)!.id, { archived: true });
			// Sample files live in Money's own data folder: the person's files are never touched.
			const folder = join(dataDir(), "Sample receipts");
			mkdirSync(folder, { recursive: true });
			for (const r of SAMPLE_RECEIPTS) {
				const e = made.get(r.transaction);
				if (e === undefined) continue;
				const path = join(folder, r.file);
				if (r.text !== undefined && !existsSync(path)) writeFileSync(path, r.text);
				mm.addDocument({ entry: e, path: join("Sample receipts", r.file), title: r.title }, { inData: true });
			}
		});
	}

	/** A cash posting of an entry that can settle an obligation: in its chart, the right way, with room; the one it's seen from first. */
	function settlingPosting(entry: number, obligation: number, prefer?: number) {
		const o = obligationOf(obligation);
		const e = entryOf(entry);
		const want = m().direction(o) === "receivable" ? 1 : -1;
		const cash = m()
			.cashPostings(e)
			.filter((c) => c.account.chart === o.chart && sign(c.posting.amount) === want && m().capacity(e.id, c.posting.key) > 0)
			.sort((a, b) => Number(b.posting.key === prefer) - Number(a.posting.key === prefer));
		if (!cash.length) throw new InvalidInput(m().direction(o) === "receivable" ? `It is owed to you: settle it with money in to a ${N.account} of ${m().chart(o.chart)?.name}.` : `You owe it: settle it with money out of a ${N.account} of ${m().chart(o.chart)?.name}.`);
		return cash[0].posting;
	}

	/**
	 * After a write has committed (a later tick), tells `attributions` consumers which subject and
	 * context ids may answer differently now, `obligations` consumers which occurrence keys and
	 * `accounts` consumers which arrangement ids; many ids at once say "anything may have changed".
	 */
	function tellLater(ctx: Context) {
		if (telling || !told || !toldStatus || !toldLinked) return;
		telling = setTimeout(() => {
			telling = undefined;
			if (!model || !told || !toldStatus || !toldLinked) return;
			const after = fingerprints(model);
			const ids = changedIds(told, after);
			told = after;
			if (ids.length) ctx.services.notify(ATTRIBUTIONS, ids.length > IDS_LIMIT ? undefined : { ids });
			const status = statusFingerprints(model);
			const keys = changedIds(toldStatus, status);
			toldStatus = status;
			if (keys.length) ctx.services.notify(OBLIGATIONS_SERVICE, keys.length > SIGNAL_LIMIT ? undefined : { ids: keys });
			const accounts = linkedFingerprints(model);
			const arrangements = changedIds(toldLinked, accounts);
			toldLinked = accounts;
			if (arrangements.length) ctx.services.notify(ACCOUNTS_SERVICE, arrangements.length > ARRANGEMENTS_LIMIT ? undefined : { ids: arrangements });
		}, 0);
		(telling as { unref?: () => void }).unref?.();
	}

	return {
		declared: ui,
		views: {
			[surface(TRANSACTIONS)]: { search: true, filters: { account: [], category: [], counterparty: [], date: [], attribution: [] } },
			[surface(ACCOUNTS)]: { search: true, filters: { chart: [], kind: [], archived: [] } },
			[surface(COUNTERPARTIES)]: { search: true },
			[surface(OBLIGATIONS)]: { search: true, filters: { status: [], direction: [], chart: [] } },
			[surface(SETTINGS)]: { sidebar: { [CHARTS_SIDEBAR]: null } },
		},
		start(ctx) {
			context = ctx;
			const mm = m();
			const currencyList = () => currencies().map((x) => ({ id: x.code, label: `${x.code} · ${x.name}` }));
			bindLists({
				accounts: () => mm.accounts().map((a) => ({ id: String(a.id), label: a.name })),
				openAccounts: () => mm.accounts().filter((a) => !a.archived).map((a) => ({ id: String(a.id), label: a.name })),
				charts: () => mm.charts().map((c) => ({ id: String(c.id), label: c.name })),
				categories: () => {
					const cats = mm.categories();
					const labels = mm.ledgerLabels(cats);
					return cats.map((l) => ({ id: String(l.id), label: labels.get(l.id)! }));
				},
				groups: () => {
					const cats = mm.categories().filter((l) => l.parent === null && l.system === null);
					const labels = mm.ledgerLabels(cats);
					return cats.map((l) => ({ id: String(l.id), label: labels.get(l.id)! }));
				},
				splitTargets: () => {
					const cats = mm.categories();
					const labels = mm.ledgerLabels(cats);
					return [...cats.map((l) => ({ id: String(l.id), label: labels.get(l.id)! })), ...mm.accounts().filter((a) => !a.archived).map((a) => ({ id: String(a.ledger), label: L.accountChoice(a.name) }))];
				},
				booked: () => {
					const between = mm.charts().map((c) => mm.systemLedger(c.id, "between"));
					const all = [...between, ...mm.categories()];
					const labels = mm.ledgerLabels(all);
					return all.map((l) => ({ id: String(l.id), label: labels.get(l.id)! }));
				},
				counterparties: () => mm.counterparties().map((c) => ({ id: String(c.id), label: c.name })),
				things: () => w.entries("thing", linked("thing")),
				contexts: () => w.entries("context", linked("context")),
				arrangements: () => w.entries("arrangement", linked("arrangement")),
				openObligations: () => openObligations(names()).map(({ id, label }) => ({ id, label })),
				settlePostings: () => settlePostings(names()).map(({ id, label }) => ({ id, label })),
				currencies: currencyList,
			});
			mm.seed();
			if (!mm.store.meta("personal-chart")) mm.store.setMeta("personal-chart", String(mm.charts()[0].id));
			// A sandboxed profile starts with fictional data, so the screens have something to show.
			if (ctx.sandbox && !mm.accounts().length) sample();
			if (ctx.capabilities.has("services")) {
				w.onState(ctx);
				everyDay(ctx);
			}
			if (ctx.capabilities.has("services.changes")) {
				told = fingerprints(mm);
				toldStatus = statusFingerprints(mm);
				toldLinked = linkedFingerprints(mm);
				mm.store.onWrite = () => tellLater(ctx);
			}
		},
		// Another time zone moves midnight (and maybe today): the screens render again by themselves.
		onPreferences(_preferences, ctx) {
			if (midnight) everyDay(ctx);
		},
		onServiceState(service, _status, ctx) {
			if (service === SUBJECTS) w.onState(ctx);
		},
		// World says when its subjects change (`services.changes`, subjects 1.3): ask again.
		onServiceChange(service, _change, ctx) {
			if (service === SUBJECTS) return w.changed(ctx);
		},
		// Money's books, read for World's drawers (docs/architecture.md, "The attributions service").
		services: {
			[ATTRIBUTIONS]: {
				methods: { about: (params) => about(m(), aboutParams(params)) },
				// Money keeps nothing for a caller.
				forget: () => {},
			},
			// Whether World's schedule occurrences are paid (docs/architecture.md, "The obligations service").
			[OBLIGATIONS_SERVICE]: {
				methods: { status: (params) => obligationStatus(m(), statusParams(params)) },
				forget: () => {},
			},
			// The financial accounts linked to World's arrangements, with their balances (docs/architecture.md, "The accounts service").
			[ACCOUNTS_SERVICE]: {
				methods: { linked: (params) => linkedAccounts(m(), linkedParams(params)) },
				forget: () => {},
			},
		},
		prepare: () => ({ ready: true }),
		stop() {
			if (midnight) clearTimeout(midnight);
			midnight = undefined;
			if (telling) clearTimeout(telling);
			telling = undefined;
			told = undefined;
			toldStatus = undefined;
			model?.store.close();
			model = undefined;
			context = undefined;
		},
		render: {
			[surface(TRANSACTIONS)]: (ctx, view) => (touch(ctx), transactionsPage(names(), view, ctx, drafts.get(key(surface(TRANSACTIONS), view.instance)))),
			[surface(ACCOUNTS)]: (ctx, view) => (touch(ctx), accountsPage(names(), view, ctx, drafts.get(key(surface(ACCOUNTS), view.instance)))),
			[surface(COUNTERPARTIES)]: (ctx, view) => (touch(ctx), counterpartiesPage(names(), view, ctx, drafts.get(key(surface(COUNTERPARTIES), view.instance)))),
			[surface(OBLIGATIONS)]: (ctx, view) => (touch(ctx), obligationsPage(names(), view, ctx, drafts.get(key(surface(OBLIGATIONS), view.instance)))),
			[surface(SETTINGS)]: (ctx, view) => (touch(ctx), settingsPage(names(), drafts.get(key(surface(SETTINGS), view.instance)), ctx, view)),
		},
		onClose(s, _ctx, { instance }) {
			drafts.delete(key(s, instance));
		},
		onEvent(s, name, payload, ctx, { instance, view }) {
			const k = key(s, instance);
			const open1 = (d: Draft) => {
				drafts.set(k, d);
				ctx.invalidate();
			};
			switch (name) {
				case "dialog-close":
					drafts.delete(k);
					ctx.invalidate();
					return;
				// ── transactions ──
				case "new-transaction":
					return open1(withDefaults(m(), transactionDraft(m().today(), startingAccount(view?.filters?.account))));
				case "account-transaction":
					return open1(withDefaults(m(), transactionDraft(m().today(), String(accountOf(payload?.rowId).id))));
				case "update-value":
					return open1({ dialog: "account-value", account: accountOf(payload?.rowId).id, amount: null, date: m().today(), notes: "" });
				case "save-value":
					if (drafts.get(k)?.dialog !== "account-value") return false;
					return save(k, instance, null, ctx, (d) => {
						if (d.dialog !== "account-value") throw new Error("unreachable");
						// Zero is a value too: a coin worth nothing now.
						if (d.amount === null) throw new InvalidInput("Give what it is worth.");
						const e = m().updateValue({ account: d.account, value: d.amount, date: d.date, notes: d.notes });
						const a = m().account(d.account)!;
						return { id: e.id, title: `${L.valueUpdate} ${a.name} ${m().moneyIn(a.chart, e.postings[0].amount, true)}` };
					});
				case "new-transfer": {
					const openAccounts = m().accounts().filter((a) => !a.archived);
					const from = startingAccount(view?.filters?.account);
					const fromChart = m().account(Number(from))?.chart;
					const to = openAccounts.find((a) => String(a.id) !== from && a.chart === fromChart) ?? openAccounts.find((a) => String(a.id) !== from);
					return open1(transferDraft(m().today(), from, String(to?.id ?? "")));
				}
				case "save-transaction":
					if (drafts.get(k)?.dialog !== "transaction-new") return false;
					return save(k, instance, s === surface(TRANSACTIONS) ? TRANSACTIONS : null, ctx, (d) => {
						if (d.dialog !== "transaction-new") throw new Error("unreachable");
						const account = m().account(accountFrom(d.account))!;
						const category = categoryFrom(d.category, account.chart);
						const amount = (d.flow === "in" ? 1 : -1) * Math.abs(needAmount(d.amount));
						const counterparty = counterpartyFrom(d.counterparty, true);
						const e = m().addTransaction({ account: account.id, date: d.date, amount, counterparty, category, cleared: d.cleared, notes: d.notes, ...((d.subject || d.context) && { attribution: portionOf(d, true) }) });
						return { id: e.id, title: `${transactionTitle(names(), seenFrom(names(), e))} ${m().moneyIn(account.chart, amount, true)}` };
					});
				case "save-transfer":
					if (drafts.get(k)?.dialog !== "transfer-new") return false;
					return save(k, instance, TRANSACTIONS, ctx, (d) => {
						if (d.dialog !== "transfer-new") throw new Error("unreachable");
						const amount = needAmount(d.amount);
						const from = accountFrom(d.from, `the ${N.account} it leaves`);
						const e = m().addTransfer({ from, to: accountFrom(d.to, `the ${N.account} it goes to`), amount, date: d.date, notes: d.notes });
						return { id: e.id, title: `${transactionTitle(names(), seenFrom(names(), e))} ${m().moneyIn(m().account(from)!.chart, amount)}` };
					});
				case "clear":
				case "unclear": {
					const seen = seenOf(payload?.rowId, view);
					const on = name === "clear";
					if (seen.posting.cleared === on) return { unchanged: true };
					return setFlag(String(seen.entry.id), { cleared: !on, key: seen.posting.key }, "Cleared", on, ctx, () => m().setCleared(seen.entry.id, seen.posting.key, on));
				}
				case "delete-transaction": {
					const seen = seenOf(payload?.rowId, view);
					const title = transactionTitle(names(), seen);
					guard(() => m().deleteEntry(seen.entry.id));
					ctx.recorded({ row: String(seen.entry.id), kind: "remove" });
					ctx.toast(`Deleted ${title}`);
					ctx.invalidate();
					return;
				}
				case "open-transaction":
					ctx.navigate(TRANSACTIONS, { select: String(entryOf(payload?.item ?? payload?.rowId).id) });
					return;
				case "open-obligation":
					ctx.navigate(OBLIGATIONS, { select: String(obligationOf(payload?.item ?? payload?.rowId).id) });
					return;
				// ── splits and attribution ──
				case "add-split": {
					const seen = seenOf(payload?.rowId, view);
					return open1({ dialog: "split-new", entry: seen.entry.id, from: seen.posting.key, ledger: "", amount: null, memo: "", subject: "", context: "", portions: false });
				}
				case "edit-split": {
					const seen = seenOf(payload?.rowId, view);
					const p = seen.entry.postings.find((x) => String(x.key) === text(payload?.item));
					if (!p || p.key === seen.posting.key) throw new InvalidInput(`That ${N.posting} is no longer here.`);
					const portions = m().portions(seen.entry.id, p.key);
					// Positive goes the way the account's money went: out for spending, in for income.
					return open1({ dialog: "split-edit", entry: seen.entry.id, from: seen.posting.key, key: p.key, ledger: String(p.ledger), amount: -way(seen.posting.amount) * p.amount, memo: p.memo, subject: portions[0]?.subject ?? "", context: portions[0]?.context ?? "", portions: portions.length > 1 });
				}
				case "save-split":
				case "save-split-edit": {
					const d = drafts.get(k);
					if (d?.dialog !== (name === "save-split" ? "split-new" : "split-edit")) return false;
					return inDialog(k, ctx, (x) => {
						if (x.dialog !== "split-new" && x.dialog !== "split-edit") return;
						const e = entryOf(x.entry);
						const from = e.postings.find((p) => p.key === x.from);
						if (!from) throw new InvalidInput(`That ${N.account} is no longer in it.`);
						const chart = m().ledger(from.ledger)!.chart;
						const ledger = splitLedgerFrom(x.ledger, chart);
						// Positive goes the way the account's money went; booked to the split the other way round.
						const amount = -way(from.amount) * needAmount(x.amount);
						let splitKey = x.key;
						if (x.dialog === "split-new") {
							m().addSplit(e.id, x.from, { ledger, amount, memo: x.memo });
							splitKey = e.next;
						} else {
							const before = e.postings.find((p) => p.key === x.key);
							const changed = m().changeSplit(e.id, x.from, x.key!, { ledger, amount, memo: x.memo });
							if (before && changed && changed.before !== changed.after) ctx.recorded({ row: String(e.id), field: N.Posting, from: `${m().ledgerLabel(before.ledger)} ${m().moneyIn(chart, -before.amount)}`, to: `${m().ledgerLabel(ledger)} ${m().moneyIn(chart, -amount)}` });
						}
						if (!x.portions && isCategoryType(m().ledger(ledger)?.type)) {
							const kept = m().portions(e.id, splitKey!);
							if (kept.length === 1 && ((kept[0].subject ?? "") !== x.subject || (kept[0].context ?? "") !== x.context)) m().setPortion(e.id, splitKey!, 0, { ...portionOf(x, true) });
						}
						if (x.dialog === "split-new") ctx.recorded({ row: String(e.id), field: N.Posting, from: "—", to: `${m().ledgerLabel(ledger)} ${m().moneyIn(chart, -amount)}` });
					});
				}
				case "remove-split": {
					const seen = seenOf(payload?.rowId, view);
					const p = seen.entry.postings.find((x) => String(x.key) === text(payload?.item));
					if (!p) throw new InvalidInput(`That ${N.posting} is no longer here.`);
					guard(() => m().removeSplit(seen.entry.id, seen.posting.key, p.key));
					ctx.recorded({ row: String(seen.entry.id), field: N.Posting, from: `${m().ledgerLabel(p.ledger)} ${m().moneyIn(seen.account.chart, -p.amount)}`, to: "—" });
					ctx.invalidate();
					return;
				}
				case "split-attribution": {
					const seen = seenOf(payload?.rowId, view);
					const p = seen.entry.postings.find((x) => x.key !== seen.posting.key && isCategoryType(m().ledger(x.ledger)?.type));
					if (!p) throw new InvalidInput(`It has no ${N.ledger} to attribute.`);
					return open1({ dialog: "portion-split", entry: seen.entry.id, posting: p.key, index: 0, amount: null, subject: "", context: "", classified: false });
				}
				case "edit-portion":
				case "split-portion": {
					const e = entryOf(payload?.rowId);
					const [pk, pi] = text(payload?.item).split(":").map(Number);
					const portion = m().portions(e.id, pk)[pi];
					if (!portion) throw new InvalidInput(`That ${N.portion} is no longer here.`);
					if (name === "split-portion") return open1({ dialog: "portion-split", entry: e.id, posting: pk, index: pi, amount: null, subject: "", context: "", classified: false });
					return open1({ dialog: "portion-edit", entry: e.id, posting: pk, index: pi, amount: Math.abs(portion.amount), subject: portion.subject ?? "", context: portion.context ?? "", classified: !portion.unclassified });
				}
				case "save-portion":
				case "save-portion-split": {
					const d = drafts.get(k);
					if (d?.dialog !== (name === "save-portion" ? "portion-edit" : "portion-split")) return false;
					return inDialog(k, ctx, (x) => {
						if (x.dialog !== "portion-edit" && x.dialog !== "portion-split") return;
						const p = entryOf(x.entry).postings.find((q) => q.key === x.posting);
						if (!p) throw new InvalidInput("That posting is no longer here.");
						const before = m().portions(x.entry, x.posting);
						const minor = x.amount === null ? undefined : Math.abs(x.amount);
						const fields = portionOf(x, x.classified);
						if (x.dialog === "portion-split") {
							if (!minor) throw new InvalidInput("Give the amount to split off.");
							m().splitPortion(x.entry, x.posting, x.index, { ...fields, amount: minor });
						} else m().setPortion(x.entry, x.posting, x.index, { ...fields, ...(minor !== undefined && { amount: sign(p.amount) * minor }) });
						const after = m().portions(x.entry, x.posting);
						const chart = m().ledger(p.ledger)?.chart ?? 0;
						const words = (list: Portion[]) => list.map((y) => `${y.subject !== null ? w.name(y.subject, y.subjectName) : y.context !== null ? w.name(y.context, y.contextName) : y.unclassified ? "Unclassified" : "General"} ${m().moneyIn(chart, Math.abs(y.amount))}`).join(", ").slice(0, 200);
						if (JSON.stringify(before) !== JSON.stringify(after)) ctx.recorded({ row: String(x.entry), field: N.Attribution, from: words(before), to: words(after) });
					});
				}
				case "remove-portion": {
					const e = entryOf(payload?.rowId);
					const [pk, pi] = text(payload?.item).split(":").map(Number);
					guard(() => m().removePortion(e.id, pk, pi));
					ctx.recorded({ row: String(e.id), field: N.Attribution, from: `${m().portions(e.id, pk).length + 1} ${N.portions}`, to: `${m().portions(e.id, pk).length}` });
					ctx.invalidate();
					return;
				}
				// ── settlements ──
				case "settle-transaction":
					return open1({ dialog: "settle-entry", entry: seenOf(payload?.rowId, view).entry.id, obligation: "", amount: null });
				case "save-settle-entry": {
					if (drafts.get(k)?.dialog !== "settle-entry") return false;
					return inDialog(k, ctx, (x) => {
						if (x.dialog !== "settle-entry") return;
						if (!x.obligation) throw new InvalidInput(`Choose the ${N.obligation} it pays.`);
						const o = obligationOf(x.obligation);
						const seen = seenOf(x.entry, view);
						const p = settlingPosting(x.entry, o.id, seen.posting.key);
						const amount = x.amount ?? Math.min(m().outstanding(o), m().capacity(x.entry, p.key));
						recordSettled(x.entry, L_SETTLES, m().settle({ obligation: o.id, entry: x.entry, posting: p.key, amount }), ctx);
						attributeSettled(ctx, x.entry, o);
						ctx.toast(`Settled ${m().moneyIn(o.chart, amount)} of ${m().obligationTitle(o)}`, "success");
					});
				}
				case "settle-suggested": {
					const seen = seenOf(payload?.rowId, view);
					const hit = m().suggestSettlement(seen.entry);
					if (!hit) throw new InvalidInput(`Nothing open looks like what it pays: choose the ${N.obligation} with Settle.`);
					const o = hit.obligation;
					const amount = Math.min(m().outstanding(o), m().capacity(seen.entry.id, hit.posting.key));
					guard(() => m().store.transaction(() => {
						recordSettled(seen.entry.id, L_SETTLES, m().settle({ obligation: o.id, entry: seen.entry.id, posting: hit.posting.key, amount }), ctx);
						attributeSettled(ctx, seen.entry.id, o);
					}));
					ctx.toast(`Settled ${m().moneyIn(o.chart, amount)} of ${m().obligationTitle(o)}`, "success");
					ctx.invalidate();
					return;
				}
				case "settle-and-split": {
					// Settle it, and the loan payment divided into interest, principal and escrow: one change.
					const seen = seenOf(payload?.rowId, view);
					const hit = m().suggestSettlement(seen.entry);
					if (!hit) throw new InvalidInput(`Nothing open looks like what it pays: choose the ${N.obligation} with Settle.`);
					const plan = splitOf(names(), seen.entry, hit);
					if (!plan) throw new InvalidInput(L.noSplit);
					const o = hit.obligation;
					const e = seen.entry;
					const done = guard(() => settleAndSplit(e, hit, plan));
					recordSettled(e.id, L_SETTLES, done.settlement, ctx);
					ctx.recorded({ row: String(e.id), field: N.Postings, from: sideWords(done.was, o.chart), to: sideWords(done.now, o.chart), revert: { split: { posting: plan.posting, was: done.was, now: done.now } } satisfies SettlementRevert });
					ctx.toast(`Settled ${m().moneyIn(o.chart, done.settlement.amount)} of ${m().obligationTitle(o)} and split the payment`, "success");
					ctx.invalidate();
					return;
				}
				case "settle-obligation":
					return open1({ dialog: "settle-obligation", obligation: obligationOf(payload?.rowId).id, posting: "", amount: null });
				case "save-settle-obligation": {
					if (drafts.get(k)?.dialog !== "settle-obligation") return false;
					return inDialog(k, ctx, (x) => {
						if (x.dialog !== "settle-obligation") return;
						const [entry, posting] = x.posting.split(":").map(Number);
						if (!entry || !posting) throw new InvalidInput(`Choose the ${N.entry} that paid it.`);
						const o = obligationOf(x.obligation);
						const amount = x.amount ?? Math.min(m().outstanding(o), m().capacity(entry, posting));
						recordSettled(o.id, N.Settlements, m().settle({ obligation: o.id, entry, posting, amount }), ctx);
						attributeSettled(ctx, entry, o);
						ctx.toast(`Settled ${m().moneyIn(o.chart, amount)} of ${m().obligationTitle(o)}`, "success");
					});
				}
				case "remove-settlement": {
					const st = m().settlement(idOf(payload?.item));
					const owner = s === surface(OBLIGATIONS) ? st?.obligation : st?.entry;
					if (!st || String(owner) !== text(payload?.rowId)) throw new InvalidInput(`That ${N.settlement} is no longer here.`);
					const field = s === surface(OBLIGATIONS) ? N.Settlements : L_SETTLES;
					const from = settlementWords(field, st);
					m().unsettle(st.id);
					ctx.recorded({ row: text(payload?.rowId), field, from, to: "—", revert: { settle: { obligation: st.obligation, entry: st.entry, posting: st.posting, amount: st.amount } } satisfies SettlementRevert });
					ctx.invalidate();
					return;
				}
				// ── documents ──
				case "add-receipt":
					return open1({ dialog: "document-new", entry: entryOf(payload?.rowId).id, path: "", title: "", notes: "" });
				case "add-document":
					return open1({ dialog: "document-new", obligation: obligationOf(payload?.rowId).id, path: "", title: "", notes: "" });
				case "edit-document": {
					const d = documentOf(s, payload?.rowId, payload?.item);
					return open1({ dialog: "document-edit", ...(d.entry !== null ? { entry: d.entry } : { obligation: d.obligation! }), document: d.id, path: m().shownPath(d), title: d.title, notes: d.notes });
				}
				case "save-document":
					if (drafts.get(k)?.dialog !== "document-new") return false;
					return save(k, instance, null, ctx, (d) => {
						if (d.dialog !== "document-new") throw new Error("unreachable");
						const doc = m().addDocument({ ...(d.entry !== undefined ? { entry: d.entry } : { obligation: d.obligation }), path: d.path, title: d.title, notes: d.notes });
						return { id: doc.id, title: doc.title, records: [{ row: String(d.entry ?? d.obligation), field: "Document", to: documentWords(doc) }] };
					});
				case "save-document-edit": {
					if (drafts.get(k)?.dialog !== "document-edit") return false;
					let unchanged = false;
					const done = inDialog(k, ctx, (x) => {
						if (x.dialog !== "document-edit") return;
						const d = m().document(x.document!);
						if (!d) throw new InvalidInput("That link is no longer here.");
						// A path left as shown stays as it is (Money's own sample files are shown, not kept, that way).
						const path = x.path.trim() === m().shownPath(d) ? {} : { path: x.path };
						const changed = m().changeDocument(d.id, { ...path, title: x.title, notes: x.notes })!;
						if (changed.before === changed.after) unchanged = true;
						else ctx.recorded({ row: String(x.entry ?? x.obligation), field: "Document", from: documentWords(changed.before), to: documentWords(changed.after) });
					});
					return unchanged ? { unchanged: true } : done;
				}
				case "remove-document": {
					const d = documentOf(s, payload?.rowId, payload?.item);
					m().deleteDocument(d.id);
					ctx.recorded({ row: text(payload?.rowId), field: "Document", from: documentWords(d), to: "—" });
					ctx.toast(`Removed the link to ${d.title}`);
					ctx.invalidate();
					return;
				}
				case "open-document":
				case "reveal-document": {
					const d = documentOf(s, payload?.rowId, payload?.item);
					const file = m().filePath(d);
					if (!existsSync(file)) throw new InvalidInput(`${d.title} isn't at ${m().shownPath(d)} any more. Edit the link to where it is now.`);
					// A sandboxed profile never opens the person's apps.
					if (ctx.sandbox) ctx.toast(`Sandbox: Money would ${name === "open-document" ? "open" : "show in Finder"} ${m().shownPath(d)}`);
					else open(file, name === "reveal-document");
					return;
				}
				// ── accounts ──
				case "new-account":
					return open1(accountDraft(m().today(), String(m().charts()[0].id)));
				case "save-account":
					if (drafts.get(k)?.dialog !== "account-new") return false;
					return save(k, instance, ACCOUNTS, ctx, (d) => {
						if (d.dialog !== "account-new") throw new Error("unreachable");
						const a = m().addAccount({ name: d.name, kind: d.kind, chart: chartFrom(d.chart), opening: d.opening ?? 0, opened: d.opened, notes: d.notes, arrangement: d.arrangement || null, arrangementName: d.arrangement ? w.name(d.arrangement) : "" });
						return { id: a.id, title: a.name };
					});
				case "archive":
				case "unarchive": {
					const a = accountOf(payload?.rowId);
					const on = name === "archive";
					if (a.archived === on) return { unchanged: true };
					return setFlag(String(a.id), { archived: !on }, "Archived", on, ctx, () => m().changeAccount(a.id, { archived: on }));
				}
				case "delete-account": {
					const a = accountOf(payload?.rowId);
					guard(() => m().deleteAccount(a.id));
					ctx.recorded({ row: String(a.id), kind: "remove" });
					ctx.toast(`Deleted ${a.name}`);
					ctx.invalidate();
					return;
				}
				// ── counterparties ──
				case "new-counterparty":
					return open1(counterpartyDraft());
				case "save-counterparty":
					if (drafts.get(k)?.dialog !== "counterparty-new") return false;
					return save(k, instance, COUNTERPARTIES, ctx, (d) => {
						if (d.dialog !== "counterparty-new") throw new Error("unreachable");
						const p = m().addCounterparty({ name: d.name, ledger: d.ledger ? Number(d.ledger) : null, subject: d.subject || null, subjectName: d.subject ? w.name(d.subject) : "", notes: d.notes });
						return { id: p.id, title: p.name };
					});
				case "delete-counterparty": {
					const p = counterpartyOf(payload?.rowId);
					const gone = guard(() => m().deleteCounterparty(p.id));
					ctx.recorded({ row: String(p.id), kind: "remove" });
					for (const e of gone?.entries ?? []) ctx.recorded({ row: String(e.id), field: N.Counterparty, from: p.name, to: "—" });
					ctx.toast(`Deleted ${p.name}`);
					ctx.invalidate();
					return;
				}
				// ── obligations ──
				case "new-obligation":
					return open1(obligationDraft(String(m().charts()[0].id), addDays(m().today(), 30)));
				case "save-obligation":
					if (drafts.get(k)?.dialog !== "obligation-new") return false;
					return save(k, instance, OBLIGATIONS, ctx, (d) => {
						if (d.dialog !== "obligation-new") throw new Error("unreachable");
						const amount = needAmount(d.amount, "the amount owed");
						const id = counterpartyFrom(d.counterparty, true);
						if (id === null) throw new InvalidInput(`Give the ${N.counterparty}.`);
						const party: Party = { kind: "counterparty", id };
						const o = m().addObligation({ chart: chartFrom(d.chart), creditor: d.direction === "receivable" ? { kind: "entity" } : party, debtor: d.direction === "receivable" ? party : { kind: "entity" }, reference: d.reference, amount, due: d.due, context: d.context || null, contextName: d.context ? w.name(d.context) : "", notes: d.notes });
						return { id: o.id, title: m().obligationTitle(o) };
					});
				case "add-adjustment":
					return open1({ dialog: "adjustment-new", obligation: obligationOf(payload?.rowId).id, amount: null, date: m().today(), reason: "" });
				case "save-adjustment":
					if (drafts.get(k)?.dialog !== "adjustment-new") return false;
					return inDialog(k, ctx, (x) => {
						if (x.dialog !== "adjustment-new") return;
						const a = m().adjust({ obligation: x.obligation, amount: needAmount(x.amount), date: x.date, reason: x.reason });
						ctx.recorded({ row: String(x.obligation), field: N.Adjustments, from: "—", to: `${m().moneyIn(m().obligation(x.obligation)!.chart, a.amount, true)} ${a.reason}`.slice(0, 200) });
					});
				case "remove-adjustment": {
					const a = m().adjustment(idOf(payload?.item));
					if (!a || String(a.obligation) !== text(payload?.rowId)) throw new InvalidInput("That adjustment is no longer here.");
					guard(() => m().removeAdjustment(a.id));
					ctx.recorded({ row: String(a.obligation), field: N.Adjustments, from: `${m().moneyIn(m().obligation(a.obligation)?.chart ?? 0, a.amount, true)} ${a.reason}`.slice(0, 200), to: "—" });
					ctx.invalidate();
					return;
				}
				case "void":
				case "unvoid": {
					const o = obligationOf(payload?.rowId);
					const on = name === "void";
					if (o.void === on) return { unchanged: true };
					return setFlag(String(o.id), { void: !on }, "Void", on, ctx, () => m().changeObligation(o.id, { void: on }));
				}
				case "delete-obligation": {
					const o = obligationOf(payload?.rowId);
					m().deleteObligation(o.id);
					ctx.recorded({ row: String(o.id), kind: "remove" });
					ctx.toast(`Deleted ${m().counterparty(m().counterpartyOf(o))?.name ?? N.obligation}`);
					ctx.invalidate();
					return;
				}
				// ── settings: charts ──
				case "new-chart":
					return open1({ dialog: "chart", name: "", entity: "", entityName: "", currency: m().defaultCurrency() });
				case "save-chart": {
					const d = drafts.get(k);
					if (d?.dialog !== "chart") return false;
					const f = { name: d.name, entity: d.entity || null, entityName: d.entity ? w.name(d.entity, d.entityName) : d.entityName.trim(), currency: d.currency };
					let made: number | undefined;
					const result = save(k, instance, null, ctx, () => {
						const ch = m().addChart(f);
						made = ch.id;
						resync(ctx);
						return { id: ch.id, title: ch.name };
					});
					// The new chart of accounts is the one Settings shows.
					if (made !== undefined) ctx.selectItem(s, CHARTS_SIDEBAR, String(made), instance);
					return result;
				}
				// The sidebar's items: their menu sends `{ sidebar, item }`, a drag `sidebar-reorder`.
				case "delete-chart": {
					const ch = chartOf(payload?.item);
					const at = m().charts().findIndex((c) => c.id === ch.id);
					guard(() => m().deleteChart(ch.id));
					ctx.recorded({ row: String(ch.id), kind: "remove" });
					ctx.toast(`Deleted ${ch.name}`);
					// The one before it is shown next (the first, when it was first).
					const next = m().charts()[Math.max(0, at - 1)];
					if (next && view?.sidebar?.[CHARTS_SIDEBAR] === String(ch.id)) ctx.selectItem(s, CHARTS_SIDEBAR, String(next.id), instance);
					ctx.invalidate();
					return;
				}
				case "move-chart-up":
				case "move-chart-down": {
					const ch = chartOf(payload?.item);
					const moved = guard(() => m().moveChart(ch.id, name === "move-chart-up"));
					if (!moved) return { unchanged: true };
					ctx.recorded({ row: String(ch.id), field: "Order", from: String(moved.from), to: String(moved.to) });
					ctx.invalidate();
					return;
				}
				case "sidebar-reorder": {
					if (payload?.sidebar !== CHARTS_SIDEBAR) return false;
					const ch = chartOf(payload?.item);
					const before = payload?.before === null || payload?.before === undefined ? null : chartOf(payload.before).id;
					const moved = guard(() => m().moveChartBefore(ch.id, before));
					if (!moved) return { unchanged: true };
					ctx.recorded({ row: String(ch.id), field: "Order", from: String(moved.from), to: String(moved.to) });
					ctx.invalidate();
					return;
				}
				// ── settings: ledger accounts ──
				case "new-ledger": {
					// From a group header's + (`groupAdd`), its chart and type fill the dialog in.
					const at = ledgerGroup(payload?.groups);
					return open1({ dialog: "ledger", chart: String(at?.chart ?? m().charts()[0].id), name: "", type: at?.type ?? "expense", parent: "" });
				}
				case "save-ledger": {
					const d = drafts.get(k);
					if (d?.dialog !== "ledger") return false;
					const parent = d.parent ? Number(d.parent) : null;
					return save(k, instance, null, ctx, () => {
						const chart = chartFrom(d.chart);
						const l = m().addLedger({ chart, name: d.name, type: parent !== null ? (m().ledger(parent)?.type ?? d.type) : d.type, parent });
						return { id: l.id, title: l.name };
					});
				}
				case "delete-ledger": {
					const l = ledgerOf(payload?.rowId);
					const gone = guard(() => m().deleteLedger(l.id, null));
					ctx.recorded({ row: String(l.id), kind: "remove" });
					for (const u of gone?.ungrouped ?? []) ctx.recorded({ row: String(u.id), field: L.group, from: l.name, to: "—" });
					ctx.toast(`Deleted ${l.name}`);
					ctx.invalidate();
					return;
				}
				case "delete-used-ledger":
					return open1({ dialog: "ledger-delete", id: ledgerOf(payload?.rowId).id, to: "" });
				case "confirm-delete-ledger":
					if (drafts.get(k)?.dialog !== "ledger-delete") return false;
					return inDialog(k, ctx, (x) => {
						if (x.dialog !== "ledger-delete") return;
						const gone = m().deleteLedger(x.id, x.to ? Number(x.to) : null);
						if (!gone) throw new InvalidInput(`That ${N.ledger} is no longer here.`);
						ctx.recorded({ row: String(x.id), kind: "remove" });
						for (const u of gone.ungrouped) ctx.recorded({ row: String(u.id), field: L.group, from: gone.ledger.name, to: "—" });
						ctx.toast(`Deleted ${gone.ledger.name}`);
					});
				case "move-up":
				case "move-down": {
					const l = ledgerOf(payload?.rowId);
					const moved = guard(() => m().moveLedger(l.id, name === "move-up"));
					if (!moved) return { unchanged: true };
					ctx.recorded({ row: String(l.id), field: "Order", from: String(moved.from), to: String(moved.to) });
					ctx.invalidate();
					return;
				}
				// ── fields ──
				case "field":
					return fieldEvent(k, payload ?? {}, ctx, view);
			}
			return false;
		},
		// What an agent's change would do, for the person to read before allowing it (preview.ts).
		onPreview(s, name, payload, _ctx, { instance, view }) {
			return describe({ n: names(), draft: drafts.get(key(s, instance)), seen: (rowId) => seenOf(rowId, view), obligation: obligationOf, subjectOf }, name, payload);
		},
		onRevert(record: RevertRecord, ctx) {
			const revert = record.revert as FlagRevert | undefined;
			if ((record.name === "archive" || record.name === "unarchive") && typeof revert?.archived === "boolean") {
				const a = accountOf(record.row);
				if (a.archived === revert.archived) throw new InvalidInput(`${a.name} is ${a.archived ? "archived" : "not archived"} already.`);
				return void setFlag(String(a.id), { archived: !revert.archived }, "Archived", revert.archived, ctx, () => m().changeAccount(a.id, { archived: revert.archived }));
			}
			if ((record.name === "clear" || record.name === "unclear") && typeof revert?.cleared === "boolean" && typeof revert.key === "number") {
				const e = entryOf(record.row);
				const p = e.postings.find((x) => x.key === revert.key);
				if (!p) throw new InvalidInput("That posting is no longer here.");
				if (p.cleared === revert.cleared) throw new InvalidInput(`It is ${p.cleared ? "cleared" : "not cleared"} already.`);
				return void setFlag(String(e.id), { cleared: !revert.cleared, key: p.key }, "Cleared", revert.cleared, ctx, () => m().setCleared(e.id, p.key, revert.cleared!));
			}
			if ((record.name === "void" || record.name === "unvoid") && typeof revert?.void === "boolean") {
				const o = obligationOf(record.row);
				if (o.void === revert.void) throw new InvalidInput(`It is ${o.void ? "void" : "not void"} already.`);
				return void setFlag(String(o.id), { void: !revert.void }, "Void", revert.void, ctx, () => m().changeObligation(o.id, { void: revert.void }));
			}
			// A settlement made goes again; one removed comes back, if the money and what's owed still allow it.
			const back = record.revert as SettlementRevert | undefined;
			if (SETTLEMENT_ACTIONS.has(record.name) && back?.attribution) {
				// The attribution a settlement set goes back to what it was, unless someone changed it since.
				const { posting, from, to } = back.attribution;
				const e = entryOf(record.row);
				if (!samePortions(m().portions(e.id, posting), from)) throw new InvalidInput(`Its ${N.Attribution.toLowerCase()} changed since: change it in its drawer.`);
				guard(() => m().replaceAttribution(e.id, posting, to));
				recordAttribution(ctx, e.id, posting, from, to);
				ctx.invalidate();
				return;
			}
			if (SETTLEMENT_ACTIONS.has(record.name) && back?.split) {
				// The postings Settle and split made go back to what they were (or come back), with their
				// attribution, unless someone changed them since.
				const { posting, was, now } = back.split;
				const e = entryOf(record.row);
				const cash = e.postings.find((p) => p.key === posting);
				if (!cash || !Array.isArray(was?.postings) || !Array.isArray(now?.postings) || !sameSide(splitSide(e, posting), now)) throw new InvalidInput(`Its ${N.postings} or their ${N.Attribution.toLowerCase()} changed since: change them in its drawer.`);
				guard(() =>
					m().store.transaction(() => {
						m().changeEntry(e.id, { postings: [cash, ...was.postings] });
						for (const [key, portions] of Object.entries(was.portions ?? {})) m().replaceAttribution(e.id, Number(key), portions);
					}),
				);
				const chart = m().ledger(cash.ledger)?.chart ?? 0;
				const after = splitSide(m().entry(e.id)!, posting);
				ctx.recorded({ row: String(e.id), field: N.Postings, from: sideWords(now, chart), to: sideWords(after, chart), revert: { split: { posting, was: now, now: after } } satisfies SettlementRevert });
				ctx.invalidate();
				return;
			}
			if (SETTLEMENT_ACTIONS.has(record.name) && (typeof back?.unsettle === "number" || back?.settle)) {
				const field = record.field === N.Settlements ? N.Settlements : L_SETTLES;
				if (typeof back.unsettle === "number") {
					const st = m().settlement(back.unsettle);
					if (!st) throw new InvalidInput(`That ${N.settlement} was removed since.`);
					const from = settlementWords(field, st);
					m().unsettle(st.id);
					ctx.recorded({ row: record.row, field, from, to: "—", revert: { settle: { obligation: st.obligation, entry: st.entry, posting: st.posting, amount: st.amount } } satisfies SettlementRevert });
				} else {
					const f = back.settle!;
					if (![f.obligation, f.entry, f.posting, f.amount].every(Number.isSafeInteger)) throw new InvalidInput(`That ${N.settlement}'s record is incomplete.`);
					const st = guard(() => m().settle(f));
					ctx.recorded({ row: record.row, field, from: "—", to: settlementWords(field, st), revert: { unsettle: st.id } satisfies SettlementRevert });
				}
				ctx.invalidate();
				return;
			}
			return false;
		},
	};

	/** A drawer field, saved as it changes; a dialog's field changes its draft. */
	function fieldEvent(k: string, payload: Record<string, unknown>, ctx: Context, view?: View) {
		const { form, field, value, rowId, currency: picked } = payload as { form?: string; field?: string; value?: unknown; rowId?: unknown; currency?: unknown };
		if (typeof form === "string" && typeof field === "string" && (form.endsWith("-draft") || form === "ledger-move")) return draftField(k, field, value, ctx, picked);
		const done = (r: { before: unknown; after: unknown } | undefined) => {
			ctx.invalidate();
			return r && r.before === r.after ? { unchanged: true } : undefined;
		};
		if (form === "transaction") {
			const seen = seenOf(rowId, view);
			const e = seen.entry;
			const shape = m().shape(e);
			if (shape === "transfer") throw new InvalidInput("It is a transfer: change it with its From, To and Amount.");
			const cat = e.postings.find((p) => p.key !== seen.posting.key && isCategoryType(m().ledger(p.ledger)?.type));
			if (field === "counterparty") {
				const id = counterpartyFrom(value, true);
				const cp = id !== null ? m().counterparty(id) : undefined;
				// A counterparty with a default category fills in an uncategorized one.
				return done(
					guard(() =>
						m().store.transaction(() => {
							const changed = m().changeEntry(e.id, { counterparty: id });
							const other = e.postings.find((p) => p.key !== seen.posting.key)!;
							if (shape === "simple" && cp?.ledger != null && m().isUncategorized(other.ledger) && m().ledger(cp.ledger)?.chart === seen.account.chart) m().setCategory(e.id, cp.ledger);
							return changed;
						}),
					),
				);
			}
			if (field === "amount") {
				// Unsigned, it keeps the way the money moved; a negative amount is money out, "+20" money in.
				const minor = needAmount(moneyFrom(value, seen.account ? m().chartCurrency(seen.account.chart).code : m().defaultCurrency(), undefined, picked));
				const amount = minor < 0 || plusWritten(value) ? minor : Math.sign(seen.posting.amount) * minor;
				return done(guard(() => m().setAmount(e.id, seen.posting.key, amount)));
			}
			if (field === "flow") {
				if (value !== "out" && value !== "in") throw new InvalidInput("Choose money out or money in.");
				if ((seen.posting.amount < 0) === (value === "out")) return { unchanged: true };
				return done(guard(() => m().setAmount(e.id, seen.posting.key, -seen.posting.amount)));
			}
			if (field === "category") return done(guard(() => m().setCategory(e.id, categoryFrom(value, seen.account.chart))));
			if (field === "account") return done(guard(() => m().setAccount(e.id, seen.posting.key, accountFrom(value))));
			if (field === "cleared") return done(guard(() => m().setCleared(e.id, seen.posting.key, value === true)));
			if (field === "date" || field === "notes") return done(guard(() => m().changeEntry(e.id, { [field]: text(value) })));
			if (field === "subject" || field === "context" || field === "classified") {
				if (!cat || shape !== "simple") throw new InvalidInput(`It has ${N.postings}: attribute each in its drawer's ${N.Attribution}.`);
				const [portion] = m().portions(e.id, cat.key);
				let patch: Partial<Portion>;
				if (field === "classified") patch = { unclassified: value !== true, ...(value !== true && { subject: null, subjectName: "", context: null, contextName: "" }) };
				else {
					const r = subjectFrom(value, field === "subject" ? "thing" : "context");
					patch = field === "subject" ? { subject: r?.id ?? null, subjectName: r?.name ?? "" } : { context: r?.id ?? null, contextName: r?.name ?? "" };
					// Picking a context suggests its subject when none is chosen.
					const suggested = field === "context" && r && portion.subject === null ? w.suggest(r.id) : undefined;
					if (suggested) patch = { ...patch, subject: suggested.id, subjectName: suggested.name };
				}
				const changed = guard(() => m().setPortion(e.id, cat.key, 0, patch));
				ctx.invalidate();
				return changed && changed.before !== changed.after ? undefined : { unchanged: true };
			}
			return false;
		}
		if (form === "transfer") {
			const seen = seenOf(rowId, view);
			if (field === "cleared") return done(guard(() => m().setCleared(seen.entry.id, seen.posting.key, value === true)));
			let patch: Parameters<Money["changeTransfer"]>[1];
			if (field === "from" || field === "to") patch = { [field]: accountFrom(value) };
			else if (field === "amount") patch = { amount: Math.abs(needAmount(moneyFrom(value, m().chartCurrency(seen.account.chart).code, undefined, picked))) }; else if (field === "fromBooked" || field === "toBooked") {
				const cash = m().cashPostings(seen.entry);
				const side = cash.find((x) => (field === "fromBooked" ? x.posting.amount < 0 : x.posting.amount > 0))!;
				patch = { [field]: bookedFrom(value, side.account.chart) };
			} else if (field === "date" || field === "notes") patch = { [field]: text(value) };
			else return false;
			return done(guard(() => m().changeTransfer(seen.entry.id, patch)));
		}
		if (form === "account") {
			const a = accountOf(rowId);
			if (field === "kind") {
				if (!isAccountKind(value)) throw new InvalidInput("Choose one of the kinds.");
				return done(guard(() => m().changeAccount(a.id, { kind: value })));
			}
			if (field === "chart" || field === "opened") resync(ctx);
			if (field === "chart") return done(guard(() => m().changeAccount(a.id, { chart: chartFrom(value) })));
			if (field === "opening") return done(guard(() => m().changeAccount(a.id, { opening: moneyFrom(value, m().chartCurrency(a.chart).code, "The opening balance", picked) ?? 0 })));
			if (field === "arrangement") {
				const r = subjectFrom(value, "arrangement");
				return done(guard(() => m().changeAccount(a.id, { arrangement: r?.id ?? null, arrangementName: r?.name ?? "" })));
			}
			if (field === "name" || field === "opened" || field === "notes") return done(guard(() => m().changeAccount(a.id, { [field]: text(value) })));
			return false;
		}
		if (form === "chart") {
			// The chart of accounts Settings shows (the sidebar's chosen one, in this view).
			const ch = chosenChart(names(), view);
			let patch: Partial<{ name: string; entity: string | null; entityName: string; currency: string }>;
			if (field === "name") patch = { name: text(value) };
			else if (field === "entityName") patch = { entityName: text(value).trim() };
			else if (field === "entity") {
				const r = subjectFrom(value, "thing");
				// World's name is the entity's name from now on (kept for when World isn't there).
				patch = r ? { entity: r.id, entityName: r.name } : { entity: null };
			} else if (field === "currency") {
				const c = currencyNamed(text(value));
				if (!c) throw new InvalidInput(`"${text(value)}" isn't a currency ToolBelt knows: choose one, like USD or EUR.`);
				patch = { currency: c.code };
			} else return false;
			const changed = guard(() => m().changeChart(ch.id, patch));
			if (!changed || changed.before === changed.after) return { unchanged: true };
			resync(ctx);
			const fields: [string, string, string][] = [
				[L.name, changed.before.name, changed.after.name],
				[N.Entity, entityWords({ w }, changed.before), entityWords({ w }, changed.after)],
				[L.currency, changed.before.currency, changed.after.currency],
			];
			for (const [f, from, to] of fields) if (from !== to) ctx.recorded({ row: String(ch.id), field: f, from: from || "—", to: to || "—" });
			ctx.invalidate();
			return;
		}
		if (form === "ledger") {
			const l = ledgerOf(rowId);
			if (field === "name") {
				// An account's ledger account is renamed through its account, which keeps names unique.
				const account = m().accountOfLedger(l.id);
				return done(guard(() => (account ? m().changeAccount(account.id, { name: text(value) }) : m().changeLedger(l.id, { name: text(value) }))));
			}
			if (field === "type") {
				if (!isCategoryType(value)) throw new InvalidInput(`A ${N.ledger} is income or expense.`);
				return done(guard(() => m().changeLedger(l.id, { type: value })));
			}
			if (field === "parent") return done(guard(() => m().changeLedger(l.id, { parent: categoryFrom(value, l.chart) })));
			return false;
		}
		if (form === "counterparty") {
			const p = counterpartyOf(rowId);
			if (field === "ledger") return done(guard(() => m().changeCounterparty(p.id, { ledger: categoryFrom(value) })));
			if (field === "subject") {
				const r = subjectFrom(value, "thing");
				return done(guard(() => m().changeCounterparty(p.id, { subject: r?.id ?? null, subjectName: r?.name ?? "" })));
			}
			if (field === "name" || field === "notes") return done(guard(() => m().changeCounterparty(p.id, { [field]: text(value) })));
			return false;
		}
		if (form === "obligation") {
			const o = obligationOf(rowId);
			if (field === "direction") {
				if (value !== "receivable" && value !== "payable") throw new InvalidInput("Choose who owes whom.");
				if (m().direction(o) === value) return { unchanged: true };
				return done(guard(() => m().changeObligation(o.id, { creditor: o.debtor, debtor: o.creditor })));
			}
			if (field === "chart") return done(guard(() => m().changeObligation(o.id, { chart: chartFrom(value) })));
			if (field === "counterparty") {
				const id = counterpartyFrom(value, true);
				if (id === null) throw new InvalidInput(`Give the ${N.counterparty}.`);
				const party: Party = { kind: "counterparty", id };
				return done(guard(() => m().changeObligation(o.id, o.creditor.kind === "counterparty" ? { creditor: party } : { debtor: party })));
			}
			if (field === "amount") {
				const amount = needAmount(moneyFrom(value, m().chartCurrency(o.chart).code, undefined, picked), "the amount owed");
				if (amount < 0) throw new InvalidInput("Give the amount owed: more than zero. Credits are adjustments.");
				return done(guard(() => m().changeObligation(o.id, { amount })));
			}
			if (field === "context") {
				const r = subjectFrom(value, "context");
				return done(guard(() => m().changeObligation(o.id, { context: r?.id ?? null, contextName: r?.name ?? "" })));
			}
			if (field === "reference" || field === "due" || field === "notes") return done(guard(() => m().changeObligation(o.id, { [field]: text(value) })));
			return false;
		}
		return false;
	}
}

const L_SETTLES = "Settles";
