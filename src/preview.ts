// What an agent's change would do, in Money's words, before the person is asked to allow it
// (approval previews, `preview: true` in declared.ts). Each answer is a summary ToolBelt draws as
// the approval's headline: the verb, the record it acts on, the facts the person knows it by, what
// it adds or sets, and one closing line. It reads the books and changes nothing; a payload Money
// would refuse is described as unavailable, with the reason Money would give.
import { InvalidInput, SUMMARY_LIMITS, type PreviewResult, type PreviewSummary, type SummaryChip } from "@toolbelt/sdk";
import { L, N, STATUS_LABELS } from "./labels";
import type { Entry, Obligation } from "./model";
import { Invalid } from "./store";
import { splitOf, splitTarget, transactionTitle, type Draft, type Names, type Seen } from "./ui";

/** What a preview reads: the books' names, the dialog's draft and the rows the payload names. */
export type PreviewEnv = {
	n: Names;
	draft: Draft | undefined;
	/** The entry a row names, seen from the account its view filters. Throws when it's gone. */
	seen: (rowId: unknown) => Seen;
	/** The obligation a row names. Throws when it's gone. */
	obligation: (rowId: unknown) => Obligation;
	/** The World thing a schedule's obligation is for, if any. */
	subjectOf: (o: Obligation) => { id: string; name: string } | null;
};

/** A text within the summary's limit. */
const fit = (s: string) => (s.length > SUMMARY_LIMITS.text ? `${s.slice(0, SUMMARY_LIMITS.text - 1)}…` : s);
const chip = (label: string, text: string, icon?: string): SummaryChip => ({ label, text: fit(text), ...(icon && { icon }) });
const plural = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/** Describes the event `name` would run, or null when Money has nothing to add to what ToolBelt shows. */
export function describe(env: PreviewEnv, name: string, payload: Record<string, unknown> | undefined): PreviewResult {
	try {
		const summary = summarize(env, name, payload ?? {});
		return summary && { summary };
	} catch (e) {
		if (e instanceof InvalidInput) return { unavailable: e.message };
		throw e;
	}
}

function summarize(env: PreviewEnv, name: string, payload: Record<string, unknown>): PreviewSummary | null {
	const { n, draft } = env;
	const { m } = n;
	switch (name) {
		case "save-transaction": {
			if (draft?.dialog !== "transaction-new") return null;
			const account = n.accounts.get(Number(draft.account));
			if (!account) throw new InvalidInput(`Choose the ${N.account} first.`);
			if (draft.amount === null) throw new InvalidInput("Give the amount first.");
			const amount = (draft.flow === "in" ? 1 : -1) * Math.abs(draft.amount);
			const who = draft.counterparty.trim();
			const known = who ? m.counterpartyNamed(who) : undefined;
			const category = draft.category ? (n.labels.get(Number(draft.category)) ?? L.noCategory) : L.noCategory;
			return {
				verb: L.newTransactionTitle,
				icon: "plus",
				tone: "add",
				item: N.entry,
				subjects: [
					{
						title: fit(who || L.noCounterparty),
						new: true,
						context: [
							chip(L.amount, m.moneyIn(account.chart, amount, true), amount < 0 ? "arrow-up-right" : "arrow-down-left"),
							chip(L.account, account.name, "landmark"),
							chip(L.date, m.day(draft.date), "calendar"),
							chip(L.category, category, "tag"),
							...(draft.subject ? [chip(N.Subject, n.w.name(draft.subject), "box")] : []),
							...(draft.context ? [chip(N.Context, n.w.name(draft.context), "calendar-range")] : []),
						],
					},
				],
				// A name Money doesn't know yet adds that counterparty too.
				changes: who && !known ? [{ field: L.newCounterparty, kind: "add", to: fit(who) }] : [],
			};
		}
		case "save-value": {
			if (draft?.dialog !== "account-value") return null;
			if (draft.amount === null) throw new InvalidInput("Give the value first.");
			try {
				const { account, before, change } = m.valueChange(draft.account, draft.amount, draft.date);
				const gains = m.systemLedger(account.chart, "gains").name;
				return {
					verb: L.updateValue,
					icon: "trending-up",
					tone: "add",
					item: N.entry,
					subjects: [{ title: fit(account.name), context: [chip(L.date, m.day(draft.date), "calendar"), chip(L.category, gains, "tag")] }],
					changes: [{ field: L.newValue, kind: "set", from: m.moneyIn(account.chart, before), to: m.moneyIn(account.chart, draft.amount) }, { field: L.valueChange, kind: "add", to: m.moneyIn(account.chart, change, true) }],
				};
			} catch (e) {
				if (e instanceof Invalid) throw new InvalidInput(e.message);
				throw e;
			}
		}
		case "save-transfer": {
			if (draft?.dialog !== "transfer-new") return null;
			const from = n.accounts.get(Number(draft.from));
			const to = n.accounts.get(Number(draft.to));
			if (!from || !to) throw new InvalidInput(`Choose the ${N.accounts} it moves between first.`);
			if (from.id === to.id) throw new InvalidInput(L.sameAccount(from.name));
			if (draft.amount === null) throw new InvalidInput("Give the amount first.");
			const cross = from.chart !== to.chart;
			return {
				verb: N.Transfer,
				icon: "arrow-left-right",
				tone: "add",
				item: N.transfer,
				subjects: [{ title: fit(`${from.name} → ${to.name}`), new: true, context: [chip(L.amount, m.moneyIn(from.chart, Math.abs(draft.amount)), "banknote"), chip(L.date, m.day(draft.date), "calendar")] }],
				changes: [],
				...(cross && { scope: fit(`Between ${n.charts.get(from.chart)?.name} and ${n.charts.get(to.chart)?.name}: each books it as Between charts.`) }),
			};
		}
		case "settle-suggested": {
			const seen = env.seen(payload.rowId);
			const hit = m.suggestSettlement(seen.entry);
			if (!hit) throw new InvalidInput(`Nothing open looks like what it pays: choose the ${N.obligation} with Settle.`);
			const amount = Math.min(m.outstanding(hit.obligation), m.capacity(seen.entry.id, hit.posting.key));
			return settling(env, hit.obligation, seen.entry, hit.posting.key, amount);
		}
		case "settle-and-split": {
			const seen = env.seen(payload.rowId);
			const hit = m.suggestSettlement(seen.entry);
			if (!hit) throw new InvalidInput(`Nothing open looks like what it pays: choose the ${N.obligation} with Settle.`);
			const plan = splitOf(n, seen.entry, hit);
			if (!plan) throw new InvalidInput(L.noSplit);
			const o = hit.obligation;
			const amount = Math.min(m.outstanding(o), m.capacity(seen.entry.id, hit.posting.key));
			const base = settling(env, o, seen.entry, hit.posting.key, amount);
			const left = m.outstanding(o) - amount;
			const attributed = m.splitToAttribute(seen.entry, plan, o);
			const subject = attributed.length ? env.subjectOf(o) : null;
			return {
				...base,
				verb: L.settleSplit,
				icon: "split",
				changes: [...base.changes, ...plan.parts.map((x) => ({ field: L.splitMemo[x.kind], kind: "add" as const, to: fit(`${m.moneyIn(o.chart, x.amount)} to ${splitTarget(n, x.ledger, plan)}`) }))],
				scope: fit(
					[
						left <= 0 ? "Then nothing is outstanding: it is settled." : `${m.moneyIn(o.chart, left)} stays outstanding.`,
						`The ${N.entry} becomes a split you can edit.`,
						attributed.length ? `Its ${attributed.map((p) => (plan.parts.find((x) => x.ledger === p.ledger)?.kind ?? "")).filter(Boolean).join(" and ")} ${attributed.length === 1 ? "is" : "are"} attributed to ${[subject?.name, n.w.name(o.context, o.contextName)].filter(Boolean).join(" · ")}.` : "",
					]
						.filter(Boolean)
						.join(" "),
				),
			};
		}
		case "save-settle-entry": {
			if (draft?.dialog !== "settle-entry") return null;
			if (!draft.obligation) throw new InvalidInput(`Choose the ${N.obligation} it pays first.`);
			const o = env.obligation(draft.obligation);
			const seen = env.seen(draft.entry);
			const want = m.direction(o) === "receivable" ? 1 : -1;
			const cash = m.cashPostings(seen.entry).filter((c) => c.account.chart === o.chart && Math.sign(c.posting.amount) === want && m.capacity(seen.entry.id, c.posting.key) > 0);
			const p = cash.find((c) => c.posting.key === seen.posting.key) ?? cash[0];
			if (!p) throw new InvalidInput(want > 0 ? `It is owed to you: settle it with money in.` : `You owe it: settle it with money out.`);
			return settling(env, o, seen.entry, p.posting.key, draft.amount ?? Math.min(m.outstanding(o), m.capacity(seen.entry.id, p.posting.key)));
		}
		case "save-settle-obligation": {
			if (draft?.dialog !== "settle-obligation") return null;
			const [entry, posting] = draft.posting.split(":").map(Number);
			const e = entry ? m.entry(entry) : undefined;
			if (!e || !posting) throw new InvalidInput(`Choose the ${N.entry} that paid it first.`);
			const o = env.obligation(draft.obligation);
			return settling(env, o, e, posting, draft.amount ?? Math.min(m.outstanding(o), m.capacity(e.id, posting)));
		}
		case "remove-settlement": {
			const st = m.settlement(Number(payload.item));
			const o = st && m.obligation(st.obligation);
			const e = st && m.entry(st.entry);
			if (!st || !o || !e) throw new InvalidInput(`That ${N.settlement} is no longer here.`);
			return {
				verb: L.removeSettlement,
				icon: "unlink",
				tone: "remove",
				item: N.obligation,
				subjects: [{ title: fit(m.obligationTitle(o)), context: obligationChips(n, o) }],
				changes: [{ field: N.Settlements, kind: "remove", to: fit(paidWith(n, e, st.posting, st.amount, o.chart)) }],
				scope: fit(`${m.moneyIn(o.chart, m.outstanding(o) + st.amount)} is owed again. The ${N.entry} and the ${N.obligation} stay.`),
			};
		}
		case "void":
		case "unvoid": {
			const o = env.obligation(payload.rowId);
			const on = name === "void";
			const after = m.status({ ...o, void: on });
			return {
				verb: on ? L.voidIt : L.unvoid,
				icon: on ? "ban" : "rotate-ccw",
				tone: "change",
				item: N.obligation,
				subjects: [{ title: fit(m.obligationTitle(o)), context: obligationChips(n, o) }],
				changes: [{ field: L.status, kind: "set", from: STATUS_LABELS[m.status(o)], to: STATUS_LABELS[after] }],
				scope: on ? "It is kept, and owes nothing: an invoice cancelled." : `It is owed again: ${m.moneyIn(o.chart, m.outstanding(o))} outstanding.`,
			};
		}
		case "delete-transaction": {
			const seen = env.seen(payload.rowId);
			const e = seen.entry;
			const documents = m.documentsOf({ entry: e.id }).length;
			const settlements = m.settlementsOfEntry(e.id).length;
			const transfer = m.shape(e, n.byLedger) === "transfer";
			const goes = [documents ? plural(documents, `${N.document} link`) : "", settlements ? plural(settlements, N.settlement) : ""].filter(Boolean);
			return {
				verb: L.delete,
				icon: "trash-2",
				tone: "danger",
				item: N.entry,
				subjects: [{ title: fit(transactionTitle(n, seen)), context: [chip(L.amount, m.moneyIn(seen.account.chart, seen.posting.amount, true)), chip(L.account, seen.account.name, "landmark"), chip(L.date, m.day(e.date), "calendar")] }],
				changes: [],
				scope: fit(`For good${transfer ? ", both sides of the transfer" : ""}${goes.length ? `, with its ${goes.join(" and ")}` : ""}.${documents ? " The files stay where they are." : ""}${settlements ? ` What it settled is owed again.` : ""}`),
			};
		}
		case "delete-obligation": {
			const o = env.obligation(payload.rowId);
			const settlements = m.settlementsOf(o.id).length;
			const adjustments = m.adjustmentsOf(o.id).length;
			const goes = [settlements ? plural(settlements, N.settlement) : "", adjustments ? plural(adjustments, N.adjustment) : ""].filter(Boolean);
			return {
				verb: L.delete,
				icon: "trash-2",
				tone: "danger",
				item: N.obligation,
				subjects: [{ title: fit(m.obligationTitle(o)), context: obligationChips(n, o) }],
				changes: [],
				scope: fit(`For good${goes.length ? `, with its ${goes.join(" and ")}` : ""}. The ${N.entries} stay.`),
			};
		}
	}
	return null;
}

/** An obligation's facts on chips: what's outstanding of what, and when it's due. */
function obligationChips(n: Names, o: Obligation): SummaryChip[] {
	const { m } = n;
	return [chip(L.outstanding, m.moneyIn(o.chart, m.outstanding(o)), "banknote"), ...(m.outstanding(o) !== o.amount ? [chip(L.original, m.moneyIn(o.chart, o.amount))] : []), chip(L.due, m.day(o.due), "calendar")];
}

/** "$2,000.00 of the Dec 2, 2026 payment into Everyday checking": a settlement in words. */
function paidWith(n: Names, e: Entry, posting: number, amount: number, chart: number): string {
	const p = e.postings.find((x) => x.key === posting);
	const account = p ? n.byLedger.get(p.ledger) : undefined;
	return `${n.m.moneyIn(chart, amount)} of the ${n.m.day(e.date)} payment${account ? ` ${p!.amount > 0 ? "into" : "from"} ${account.name}` : ""}`;
}

/** Settling `o` with part of an entry's cash posting: what it applies and what's left owed. */
function settling(env: PreviewEnv, o: Obligation, e: Entry, posting: number, amount: number): PreviewSummary {
	const { n } = env;
	const { m } = n;
	const left = m.outstanding(o) - amount;
	const attributes = m.toAttribute(e.id, o) && o.context !== null;
	const subject = attributes ? env.subjectOf(o) : null;
	return {
		verb: L.settleVerb,
		icon: "badge-check",
		tone: "change",
		item: N.obligation,
		subjects: [{ title: fit(m.obligationTitle(o)), context: obligationChips(n, o) }],
		changes: [{ field: L.settledWith, kind: "add", to: fit(paidWith(n, e, posting, amount, o.chart)) }],
		scope: fit(
			[
				left <= 0 ? "Then nothing is outstanding: it is settled." : `${m.moneyIn(o.chart, left)} stays outstanding.`,
				attributes ? `The ${N.entry} is attributed to ${[subject?.name, n.w.name(o.context, o.contextName)].filter(Boolean).join(" · ")}.` : "",
			]
				.filter(Boolean)
				.join(" "),
		),
	};
}
