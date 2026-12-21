// Money: accounts, transactions, payees and categories in one home currency, with a permanent
// record of every change (store.ts, model.ts). Screens are drawn in ui.ts; everything they offer
// is declared in declared.ts. Every change is written before its event returns, so there's never
// pending work.
import { dataDir, InvalidInput, PERSON, type Context, type PluginDefinition, type RecordChange, type RevertRecord } from "@toolbelt/sdk";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ACCOUNTS, bindLists, PAYEES, SETTINGS, surface, TRANSACTIONS, ui } from "./declared";
import { CURRENCIES, isAccountType, isCategoryType, localDate, money, Money, parseAmount, type Receipt, type TransactionState } from "./model";
import { SAMPLE_ACCOUNTS, SAMPLE_PAYEES, SAMPLE_RECEIPTS, SAMPLE_TRANSACTIONS, SAMPLE_TRANSFERS } from "./sample";
import { Invalid, Store } from "./store";
import { accountDraft, accountsPage, payeeDraft, payeesPage, settingsPage, transactionDraft, transactionsPage, transactionTitle, transferDraft, type CategoryDraft, type CategoryMoveDraft, type Draft } from "./ui";

/** Opens a file, or shows it in Finder (`reveal`), on the person's Mac. */
export type Opener = (path: string, reveal: boolean) => void;
const openWithMac: Opener = (path, reveal) => void Bun.spawn(["/usr/bin/open", ...(reveal ? ["-R"] : []), path], { stdout: "ignore", stderr: "ignore" });

/** The Mac's region and language ("en_HU" → "en-HU"), for a new Money's currency; the process's locale elsewhere. */
function macLocale(): string | undefined {
	try {
		const r = Bun.spawnSync(["/usr/bin/defaults", "read", "-g", "AppleLocale"], { stdout: "pipe", stderr: "ignore", timeout: 2000 });
		const locale = r.success ? r.stdout.toString().trim().split("@")[0].replace(/_/g, "-") : "";
		return locale || undefined;
	} catch {
		return undefined;
	}
}

/** Tests pass their own clock, database file, file opener and locale. */
export type Options = { now?: () => number; file?: string; open?: Opener; locale?: () => string | undefined };

/** What an archive's or a cleared flag's record puts back. */
type FlagRevert = { archived?: boolean; cleared?: boolean };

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

export function moneyPlugin(options: Options = {}): PluginDefinition {
	const now = options.now ?? Date.now;
	const open = options.open ?? openWithMac;
	let model: Money | undefined;
	const m = () => (model ??= new Money(new Store(options.file ?? join(dataDir(), "money.sqlite")), now, dataDir, options.locale ?? macLocale));

	/** The New dialogs' drafts, per surface and instance. */
	const drafts = new Map<string, Draft>();
	const key = (surface: string, instance: string) => `${surface}\n${instance}`;

	function transactionOf(rowId: unknown) {
		const t = m().transaction(idOf(rowId));
		if (!t) throw new InvalidInput("That transaction is no longer here.");
		return t;
	}
	function accountOf(rowId: unknown) {
		const a = m().account(idOf(rowId));
		if (!a) throw new InvalidInput("That account is no longer here.");
		return a;
	}
	function payeeOf(rowId: unknown) {
		const p = m().payee(idOf(rowId));
		if (!p) throw new InvalidInput("That payee is no longer here.");
		return p;
	}
	function categoryOf(rowId: unknown) {
		const c = m().category(idOf(rowId));
		if (!c) throw new InvalidInput("That category is no longer here.");
		return c;
	}
	/** The receipt a list item names, on the row it's in. */
	function receiptOf(rowId: unknown, item: unknown): Receipt {
		const r = m().receipt(idOf(item));
		if (!r || String(r.transaction) !== rowId) throw new InvalidInput("That receipt is no longer here.");
		return r;
	}
	/** What a history record says about a receipt. */
	const receiptWords = (r: Receipt) => `${r.title} (${m().shownPath(r)})`.slice(0, 200);

	/** An amount field's minor units; unsigned, it's money out unless the category is income. */
	function signedAmount(value: unknown, category: number | null): number {
		const text = String(value ?? "").trim();
		if (!text) throw new InvalidInput("Give the amount.");
		const { minor, sign } = guard(() => parseAmount(value, m().currency().digits, "The amount"));
		const income = category !== null && m().category(category)?.type === "income";
		return (sign || (income ? 1 : -1)) * minor;
	}
	/** An opening balance or a transfer's amount: as written ("" is zero). */
	function plainAmount(value: unknown, label: string): number {
		const text = String(value ?? "").trim();
		if (!text) return 0;
		const { minor, sign } = guard(() => parseAmount(value, m().currency().digits, label));
		return (sign || 1) * minor;
	}
	/** A Payee field's payee: one by that name, a new one (`create`), or none for "". */
	function payeeFrom(value: unknown, create: boolean): number | null {
		const name = String(value ?? "").replace(/\s+/g, " ").trim();
		if (!name) return null;
		const p = m().payeeNamed(name);
		if (p) return p.id;
		if (!create) return null;
		return guard(() => m().addPayee({ name })).id;
	}
	/** A Category field's category: its id (or label, as an agent may send it), or none for "". */
	function categoryFrom(value: unknown): number | null {
		const text = String(value ?? "").trim();
		if (!text) return null;
		const id = idOrNull(text);
		if (id !== null && m().category(id)) return id;
		const named = m().categoryNamed(text);
		if (!named) throw new InvalidInput(`Money has no category "${text}": choose one, or add it in Settings.`);
		return named.id;
	}
	function accountFrom(value: unknown, label = "the account"): number {
		const id = idOrNull(value);
		if (id !== null && m().account(id)) return id;
		const named = typeof value === "string" ? m().accountNamed(value) : undefined;
		if (!named) throw new InvalidInput(`Choose ${label}.`);
		return named.id;
	}

	function setFlag(table: "account" | "transaction", id: number, flag: "archived" | "cleared", on: boolean, ctx: Context) {
		const current = table === "account" ? accountOf(String(id)) : transactionOf(String(id));
		if ((current as { archived?: boolean; cleared?: boolean })[flag] === on) return { unchanged: true };
		guard(() => (table === "account" ? m().changeAccount(id, { archived: on }) : m().changeTransaction(id, { cleared: on })));
		const revert: FlagRevert = { [flag]: !on };
		ctx.recorded({ row: String(id), field: flag === "archived" ? "Archived" : "Cleared", from: on ? "No" : "Yes", to: on ? "Yes" : "No", revert });
		ctx.invalidate();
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
	function inDialog<D extends Draft>(k: string, is: (d: Draft) => d is D, ctx: Context, run: (d: D) => void) {
		const d = drafts.get(k);
		if (!d || !is(d)) return false;
		try {
			guard(() => run(d));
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

	function draftField(k: string, field: string, value: unknown, ctx: Context) {
		const d = drafts.get(k);
		if (!d) return false;
		const text = typeof value === "boolean" ? value : String(value ?? "");
		const set = (patch: object) => drafts.set(k, { ...d, ...patch, error: undefined } as Draft);
		if (d.dialog === "transaction-new") {
			if (field === "payee") {
				// A payee with a default category fills in an empty Category.
				const p = m().payeeNamed(String(text));
				set({ payee: String(text).replace(/\s+/g, " ").trim(), ...(!d.category && p?.category != null && { category: String(p.category) }) });
			} else if (field === "category") set({ category: categoryFrom(value) === null ? "" : String(categoryFrom(value)) });
			else if (field === "account") set({ account: String(accountFrom(value)) });
			else if (field === "cleared") set({ cleared: value === true });
			else if (["amount", "date", "notes"].includes(field)) set({ [field]: String(text) });
			else return false;
		} else if (d.dialog === "transfer-new") {
			if (field === "from" || field === "to") set({ [field]: String(accountFrom(value)) });
			else if (["amount", "date", "notes"].includes(field)) set({ [field]: String(text) });
			else return false;
		} else if (d.dialog === "receipt-new" || d.dialog === "receipt-edit") {
			if (["path", "title", "notes"].includes(field)) set({ [field]: String(text) });
			else return false;
		} else if (d.dialog === "account-new") {
			if (field === "type") {
				if (!isAccountType(value)) throw new InvalidInput("Choose one of the types.");
				set({ type: value });
			} else if (["name", "opening", "openingDate", "notes"].includes(field)) set({ [field]: String(text) });
			else return false;
		} else if (d.dialog === "payee-new") {
			if (field === "category") set({ category: categoryFrom(value) === null ? "" : String(categoryFrom(value)) });
			else if (field === "name" || field === "notes") set({ [field]: String(text) });
			else return false;
		} else if (d.dialog === "category") {
			if (field === "name") set({ name: String(text) });
			else if (field === "type") {
				if (!isCategoryType(value)) throw new InvalidInput("A category is income or expense.");
				set({ type: value });
			} else if (field === "parent") set({ parent: categoryFrom(value) === null ? "" : String(categoryFrom(value)) });
			else return false;
		} else if (d.dialog === "category-delete") {
			if (field === "to") set({ to: categoryFrom(value) === null ? "" : String(categoryFrom(value)) });
			else return false;
		} else return false;
		ctx.invalidate();
	}

	/** The account a New transaction starts on: the one filtered to, else the one used last, else the first open one. */
	function startingAccount(filter: string[] | undefined): string {
		const open = m().accounts().filter((a) => !a.archived);
		if (filter?.length === 1 && open.some((a) => String(a.id) === filter[0])) return filter[0];
		const last = m().transactions().find((t) => open.some((a) => a.id === t.account));
		return String(last?.account ?? open[0]?.id ?? "");
	}

	/** The sandbox's fictional accounts, payees and transactions, once. */
	function sample() {
		const w = m();
		const c = w.currency();
		const minor = (v: number) => Math.round(v * 10 ** c.digits);
		const day = (ago: number) => localDate(now() - ago * 86_400_000);
		w.store.transaction(() => {
			const accounts = new Map(SAMPLE_ACCOUNTS.map((a) => [a.name, w.addAccount({ name: a.name, type: a.type, opening: minor(a.opening), openingDate: day(a.daysAgo), notes: a.notes ?? "" }).id]));
			const payees = new Map(SAMPLE_PAYEES.map((p) => [p.name, w.addPayee({ name: p.name, category: p.category ? (w.categoryNamed(p.category)?.id ?? null) : null, notes: p.notes ?? "" })]));
			const made: { id: number; payee: string; daysAgo: number }[] = [];
			for (const t of SAMPLE_TRANSACTIONS) {
				const p = t.payee ? payees.get(t.payee)! : undefined;
				const category = t.category ? (w.categoryNamed(t.category)?.id ?? null) : (p?.category ?? null);
				const added = w.addTransaction({ account: accounts.get(t.account)!, payee: p?.id ?? null, category, amount: minor(t.amount), date: day(t.daysAgo), cleared: t.cleared ?? false, notes: t.notes ?? "" });
				if (t.payee) made.push({ id: added.id, payee: t.payee, daysAgo: t.daysAgo });
			}
			for (const t of SAMPLE_TRANSFERS) w.addTransfer({ from: accounts.get(t.from)!, to: accounts.get(t.to)!, amount: minor(t.amount), date: day(t.daysAgo), cleared: t.cleared ?? false, notes: t.notes ?? "" });
			for (const a of SAMPLE_ACCOUNTS) if (a.archived) w.changeAccount(accounts.get(a.name)!, { archived: true });
			// Sample files live in Money's own data folder: the person's files are never touched.
			const folder = join(dataDir(), "Sample receipts");
			mkdirSync(folder, { recursive: true });
			for (const r of SAMPLE_RECEIPTS) {
				const t = made.find((x) => x.payee === r.payee && x.daysAgo === r.daysAgo);
				if (!t) continue;
				const path = join(folder, r.file);
				if (r.text !== undefined && !existsSync(path)) writeFileSync(path, r.text);
				w.addReceipt({ transaction: t.id, path: join("Sample receipts", r.file), title: r.title }, { inData: true });
			}
		});
	}

	return {
		declared: ui,
		views: {
			[surface(TRANSACTIONS)]: { search: true, filters: { account: [], category: [], payee: [], date: [] } },
			[surface(ACCOUNTS)]: { search: true, filters: { type: [], archived: [] } },
			[surface(PAYEES)]: { search: true },
			[surface(SETTINGS)]: {},
		},
		start(ctx) {
			const w = m();
			const currencies = () => {
				const c = w.currency();
				return [...(CURRENCIES.some((x) => x.code === c.code) ? [] : [c]), ...CURRENCIES].map((x) => ({ id: x.code, label: `${x.code} · ${x.name}` }));
			};
			bindLists({
				accounts: () => w.accounts().map((a) => ({ id: String(a.id), label: a.name })),
				categories: () => [...w.categoryLabels()].map(([id, label]) => ({ id: String(id), label })),
				groups: () => w
					.categories()
					.filter((c) => c.parent === null)
					.map((c) => ({ id: String(c.id), label: c.name })),
				payees: () => w.payees().map((p) => ({ id: String(p.id), label: p.name })),
				currencies,
			});
			w.seed();
			// A sandboxed profile starts with fictional accounts and transactions, so the screens have something to show.
			if (ctx.sandbox && !w.accounts().length) sample();
		},
		prepare: () => ({ ready: true }),
		stop() {
			model?.store.close();
			model = undefined;
		},
		render: {
			[surface(TRANSACTIONS)]: (ctx, view) => transactionsPage(m(), view, ctx, drafts.get(key(surface(TRANSACTIONS), view.instance))),
			[surface(ACCOUNTS)]: (ctx, view) => accountsPage(m(), view, ctx, drafts.get(key(surface(ACCOUNTS), view.instance))),
			[surface(PAYEES)]: (ctx, view) => payeesPage(m(), view, ctx, drafts.get(key(surface(PAYEES), view.instance))),
			[surface(SETTINGS)]: (_ctx, view) => settingsPage(m(), drafts.get(key(surface(SETTINGS), view.instance))),
		},
		onClose(s, _ctx, { instance }) {
			drafts.delete(key(s, instance));
		},
		onEvent(s, name, payload, ctx, { instance, view }) {
			const k = key(s, instance);
			const c = () => m().currency();
			switch (name) {
				case "dialog-close":
					drafts.delete(k);
					ctx.invalidate();
					return;
				// ── transactions ──
				case "new-transaction":
					drafts.set(k, transactionDraft(m().today(), startingAccount(view?.filters?.account)));
					ctx.invalidate();
					return;
				case "account-transaction":
					drafts.set(k, transactionDraft(m().today(), String(accountOf(payload?.rowId).id)));
					ctx.invalidate();
					return;
				case "new-transfer": {
					const open = m().accounts().filter((a) => !a.archived);
					const from = startingAccount(view?.filters?.account);
					drafts.set(k, transferDraft(m().today(), from, String(open.find((a) => String(a.id) !== from)?.id ?? "")));
					ctx.invalidate();
					return;
				}
				case "save-transaction":
					if (drafts.get(k)?.dialog !== "transaction-new") return false;
					// From an account's drawer, the person stays with it.
					return save(k, instance, s === surface(TRANSACTIONS) ? TRANSACTIONS : null, ctx, (d) => {
						if (d.dialog !== "transaction-new") throw new Error("unreachable");
						const category = categoryFrom(d.category);
						const amount = signedAmount(d.amount, category);
						const payee = payeeFrom(d.payee, true);
						const t = m().addTransaction({ account: accountFrom(d.account), date: d.date, amount, payee, category, cleared: d.cleared, notes: d.notes });
						return { id: t.id, title: `${transactionTitle(m(), t)} ${money(t.amount, c())}` };
					});
				case "save-transfer":
					if (drafts.get(k)?.dialog !== "transfer-new") return false;
					return save(k, instance, TRANSACTIONS, ctx, (d) => {
						if (d.dialog !== "transfer-new") throw new Error("unreachable");
						const amount = Math.abs(plainAmount(d.amount, "The amount"));
						if (!amount) throw new InvalidInput("Give the amount.");
						const made = m().addTransfer({ from: accountFrom(d.from, "the account it leaves"), to: accountFrom(d.to, "the account it goes to"), amount, date: d.date, notes: d.notes });
						return { id: made.out.id, title: `${transactionTitle(m(), made.out)} ${money(amount, c())}`, records: [{ row: String(made.out.id), kind: "add" }, { row: String(made.in.id), kind: "add" }] };
					});
				case "clear":
				case "unclear":
					return setFlag("transaction", transactionOf(payload?.rowId).id, "cleared", name === "clear", ctx);
				case "delete-transaction":
				case "delete-transfer": {
					const t = transactionOf(payload?.rowId);
					if ((t.transfer !== null) !== (name === "delete-transfer")) return false;
					const title = transactionTitle(m(), t);
					const gone = m().deleteTransaction(t.id);
					for (const x of gone) ctx.recorded({ row: String(x.id), kind: "remove" });
					ctx.toast(`Deleted ${title}`);
					ctx.invalidate();
					return;
				}
				case "open-transfer":
				case "open-transaction":
					ctx.navigate(TRANSACTIONS, { select: String(transactionOf(payload?.item ?? payload?.rowId).id) });
					return;
				// ── receipts ──
				case "add-receipt":
					drafts.set(k, { dialog: "receipt-new", transaction: transactionOf(payload?.rowId).id, path: "", title: "", notes: "" });
					ctx.invalidate();
					return;
				case "edit-receipt": {
					const r = receiptOf(payload?.rowId, payload?.item);
					drafts.set(k, { dialog: "receipt-edit", transaction: r.transaction, receipt: r.id, path: m().shownPath(r), title: r.title, notes: r.notes });
					ctx.invalidate();
					return;
				}
				case "save-receipt":
					if (drafts.get(k)?.dialog !== "receipt-new") return false;
					return save(k, instance, null, ctx, (d) => {
						if (d.dialog !== "receipt-new") throw new Error("unreachable");
						const r = m().addReceipt({ transaction: d.transaction, path: d.path, title: d.title, notes: d.notes });
						return { id: r.id, title: r.title, records: [{ row: String(r.transaction), field: "Receipt", to: receiptWords(r) }] };
					});
				case "save-receipt-edit": {
					const draft = drafts.get(k);
					if (draft?.dialog !== "receipt-edit") return false;
					let unchanged = false;
					const done = inDialog(k, (x): x is typeof draft => x === draft, ctx, (d) => {
						const r = m().receipt(d.receipt!);
						if (!r) throw new InvalidInput("That receipt is no longer here.");
						// A path left as shown stays as it is (Money's own sample files are shown, not kept, that way).
						const path = d.path.trim() === m().shownPath(r) ? {} : { path: d.path };
						const changed = m().changeReceipt(r.id, { ...path, title: d.title, notes: d.notes });
						if (!changed) throw new InvalidInput("That receipt is no longer here.");
						if (changed.before === changed.after) unchanged = true;
						else ctx.recorded({ row: String(d.transaction), field: "Receipt", from: receiptWords(changed.before), to: receiptWords(changed.after) });
					});
					return unchanged ? { unchanged: true } : done;
				}
				case "remove-receipt": {
					const r = receiptOf(payload?.rowId, payload?.item);
					m().deleteReceipt(r.id);
					ctx.recorded({ row: String(r.transaction), field: "Receipt", from: receiptWords(r), to: "—" });
					ctx.toast(`Removed the link to ${r.title}`);
					ctx.invalidate();
					return;
				}
				case "open-receipt":
				case "reveal-receipt": {
					const r = receiptOf(payload?.rowId, payload?.item);
					const file = m().filePath(r);
					if (!existsSync(file)) throw new InvalidInput(`${r.title} isn't at ${m().shownPath(r)} any more. Edit the link to where it is now.`);
					// A sandboxed profile never opens the person's apps.
					if (ctx.sandbox) ctx.toast(`Sandbox: Money would ${name === "open-receipt" ? "open" : "show in Finder"} ${m().shownPath(r)}`);
					else open(file, name === "reveal-receipt");
					return;
				}
				// ── accounts ──
				case "new-account":
					drafts.set(k, accountDraft(m().today()));
					ctx.invalidate();
					return;
				case "save-account":
					if (drafts.get(k)?.dialog !== "account-new") return false;
					return save(k, instance, ACCOUNTS, ctx, (d) => {
						if (d.dialog !== "account-new") throw new Error("unreachable");
						const a = m().addAccount({ name: d.name, type: d.type, opening: plainAmount(d.opening, "The opening balance"), openingDate: d.openingDate, notes: d.notes });
						return { id: a.id, title: a.name };
					});
				case "archive":
				case "unarchive":
					return setFlag("account", accountOf(payload?.rowId).id, "archived", name === "archive", ctx);
				case "delete-account": {
					const a = accountOf(payload?.rowId);
					guard(() => m().deleteAccount(a.id));
					ctx.recorded({ row: String(a.id), kind: "remove" });
					ctx.toast(`Deleted ${a.name}`);
					ctx.invalidate();
					return;
				}
				// ── payees ──
				case "new-payee":
					drafts.set(k, payeeDraft());
					ctx.invalidate();
					return;
				case "save-payee":
					if (drafts.get(k)?.dialog !== "payee-new") return false;
					return save(k, instance, PAYEES, ctx, (d) => {
						if (d.dialog !== "payee-new") throw new Error("unreachable");
						const p = m().addPayee({ name: d.name, category: categoryFrom(d.category), notes: d.notes });
						return { id: p.id, title: p.name };
					});
				case "delete-payee": {
					const p = payeeOf(payload?.rowId);
					const gone = m().deletePayee(p.id);
					ctx.recorded({ row: String(p.id), kind: "remove" });
					for (const t of gone?.transactions ?? []) ctx.recorded({ row: String(t.id), field: "Payee", from: p.name, to: "—" });
					ctx.toast(`Deleted ${p.name}`);
					ctx.invalidate();
					return;
				}
				// ── settings: categories ──
				case "new-category":
					drafts.set(k, { dialog: "category", name: "", type: "expense", parent: "" });
					ctx.invalidate();
					return;
				case "edit-category": {
					const x = categoryOf(payload?.rowId);
					drafts.set(k, { dialog: "category", id: x.id, name: x.name, type: x.type, parent: x.parent === null ? "" : String(x.parent) });
					ctx.invalidate();
					return;
				}
				case "save-category": {
					const d = drafts.get(k);
					if (d?.dialog !== "category") return false;
					const parent = d.parent ? Number(d.parent) : null;
					if (d.id === undefined)
						return save(k, instance, null, ctx, () => {
							const x = m().addCategory({ name: d.name, type: parent !== null ? (m().category(parent)?.type ?? d.type) : d.type, parent });
							return { id: x.id, title: x.name };
						});
					return inDialog(k, (x): x is CategoryDraft => x === d, ctx, () => {
						const before = m().category(d.id!);
						if (!before) throw new InvalidInput("That category is no longer here.");
						const changed = m().changeCategory(d.id!, { name: d.name, ...(parent === null ? { type: d.type } : {}), parent });
						if (!changed || changed.before === changed.after) return;
						const labels = m().categoryLabels();
						const group = (id: number | null) => (id === null ? "—" : (labels.get(id) ?? "—"));
						const fields: [string, string, string][] = [
							["Name", before.name, changed.after.name],
							["Type", before.type === "income" ? "Income" : "Expense", changed.after.type === "income" ? "Income" : "Expense"],
							["Group", group(before.parent), group(changed.after.parent)],
						];
						for (const [field, from, to] of fields) if (from !== to) ctx.recorded({ row: String(d.id), field, from, to });
					});
				}
				case "delete-category": {
					const x = categoryOf(payload?.rowId);
					const gone = guard(() => m().deleteCategory(x.id, null));
					ctx.recorded({ row: String(x.id), kind: "remove" });
					for (const u of gone?.ungrouped ?? []) ctx.recorded({ row: String(u.id), field: "Group", from: x.name, to: "—" });
					ctx.toast(`Deleted ${x.name}`);
					ctx.invalidate();
					return;
				}
				case "delete-used-category":
					drafts.set(k, { dialog: "category-delete", id: categoryOf(payload?.rowId).id, to: "" });
					ctx.invalidate();
					return;
				case "confirm-delete-category":
					return inDialog(k, (d): d is CategoryMoveDraft => d.dialog === "category-delete", ctx, (d) => {
						const to = d.to ? Number(d.to) : null;
						const gone = m().deleteCategory(d.id, to);
						if (!gone) throw new InvalidInput("That category is no longer here.");
						ctx.recorded({ row: String(d.id), kind: "remove" });
						for (const u of gone.ungrouped) ctx.recorded({ row: String(u.id), field: "Group", from: gone.category.name, to: "—" });
						ctx.toast(`Deleted ${gone.category.name}`);
					});
				case "move-up":
				case "move-down": {
					const x = categoryOf(payload?.rowId);
					const moved = guard(() => m().moveCategory(x.id, name === "move-up"));
					if (!moved) return { unchanged: true };
					ctx.recorded({ row: String(x.id), field: "Order", from: String(moved.from), to: String(moved.to) });
					ctx.invalidate();
					return;
				}
				// ── fields ──
				case "field": {
					const { form, field, value, rowId } = payload ?? {};
					if (typeof form === "string" && (form.endsWith("-draft") || form === "category-move")) return draftField(k, field, value, ctx);
					const done = (r: { before: unknown; after: unknown } | undefined) => {
						ctx.invalidate();
						return r && r.before === r.after ? { unchanged: true } : undefined;
					};
					if (form === "transaction") {
						const t = transactionOf(rowId);
						if (t.transfer !== null) throw new InvalidInput("It is a transfer: change it with its From, To and Amount.");
						let patch: Partial<TransactionState>;
						if (field === "payee") {
							const payee = payeeFrom(value, true);
							// A payee with a default category fills in an empty Category.
							const fill = t.category === null && payee !== null ? m().payee(payee)?.category : null;
							patch = { payee, ...(fill != null && { category: fill }) };
						} else if (field === "amount") patch = { amount: signedAmount(value, t.category) };
						else if (field === "category") patch = { category: categoryFrom(value) };
						else if (field === "account") patch = { account: accountFrom(value) };
						else if (field === "date" || field === "notes") patch = { [field]: String(value ?? "") };
						else if (field === "cleared") patch = { cleared: value === true };
						else return false;
						return done(guard(() => m().store.transaction(() => m().changeTransaction(t.id, patch))));
					}
					if (form === "transfer") {
						const t = transactionOf(rowId);
						if (t.transfer === null) throw new InvalidInput("It isn't a transfer.");
						if (field === "cleared") return done(guard(() => m().changeTransaction(t.id, { cleared: value === true })));
						let patch: Parameters<Money["changeTransfer"]>[1];
						if (field === "from" || field === "to") patch = { [field]: accountFrom(value) };
						else if (field === "amount") {
							const amount = Math.abs(plainAmount(value, "The amount"));
							if (!amount) throw new InvalidInput("Give the amount: it can't be zero.");
							patch = { amount };
						} else if (field === "date" || field === "notes") patch = { [field]: String(value ?? "") };
						else return false;
						const changed = guard(() => m().changeTransfer(t.id, patch));
						ctx.invalidate();
						return changed.changed ? undefined : { unchanged: true };
					}
					if (form === "account") {
						const a = accountOf(rowId);
						if (field === "type") {
							if (!isAccountType(value)) throw new InvalidInput("Choose one of the types.");
							return done(guard(() => m().changeAccount(a.id, { type: value })));
						}
						if (field === "opening") return done(guard(() => m().changeAccount(a.id, { opening: plainAmount(value, "The opening balance") })));
						if (field === "name" || field === "openingDate" || field === "notes") return done(guard(() => m().changeAccount(a.id, { [field]: String(value ?? "") })));
						return false;
					}
					if (form === "payee") {
						const p = payeeOf(rowId);
						if (field === "category") return done(guard(() => m().changePayee(p.id, { category: categoryFrom(value) })));
						if (field === "name" || field === "notes") return done(guard(() => m().changePayee(p.id, { [field]: String(value ?? "") })));
						return false;
					}
					if (form === "currency" && field === "currency") {
						const changed = guard(() => m().setCurrency(String(value ?? "")));
						ctx.invalidate();
						if (changed.before === changed.after) return { unchanged: true };
						ctx.toast(`Amounts are in ${changed.after.name} (${changed.after.code}) now`, "success");
						return;
					}
					return false;
				}
			}
			return false;
		},
		onRevert(record: RevertRecord, ctx) {
			const revert = record.revert as FlagRevert | undefined;
			if ((record.name === "archive" || record.name === "unarchive") && typeof revert?.archived === "boolean") {
				const a = accountOf(record.row);
				if (a.archived === revert.archived) throw new InvalidInput(`${a.name} is ${a.archived ? "archived" : "not archived"} already.`);
				return void setFlag("account", a.id, "archived", revert.archived, ctx);
			}
			if ((record.name === "clear" || record.name === "unclear") && typeof revert?.cleared === "boolean") {
				const t = transactionOf(record.row);
				if (t.cleared === revert.cleared) throw new InvalidInput(`It is ${t.cleared ? "cleared" : "not cleared"} already.`);
				return void setFlag("transaction", t.id, "cleared", revert.cleared, ctx);
			}
			return false;
		},
	};
}
