// Upgrading data an older Money wrote. test/fixtures/money-0.4.0.sqlite is fictional books made by
// the released 0.4.0 (schema 1): two charts, and a ledger account of the person's own named
// Investment gains & losses with an entry on it.
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Money } from "../src/model";
import { SCHEMA, Store } from "../src/store";
import { upgrade } from "../src/upgrade";

let dir: string;
let file: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "money-upgrade-"));
	file = join(dir, "money.sqlite");
	copyFileSync(join(import.meta.dir, "fixtures/money-0.4.0.sqlite"), file);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const revisions = () => {
	const db = new Database(file, { readonly: true });
	const rows = db.query<{ record: number; rev: number; state: string }, []>("select record, rev, state from revision order by record, rev").all();
	db.close();
	return rows;
};

test("schema 1 to 2: every chart gets Investment gains & losses; everything else stays as it was", () => {
	expect(() => new Store(file)).toThrow("money.sqlite has data schema 1");
	const before = revisions();
	expect(upgrade(file, Date.parse("2026-12-20T12:00:00Z"))).toBe(1);
	const after = revisions();
	expect(after.slice(0, before.length)).toEqual(before);
	expect(after).toHaveLength(before.length + 2);
	const m = new Money(new Store(file), () => Date.parse("2026-12-20T18:00:00Z"));
	const [me, studio] = m.charts().map((c) => c.id);
	// The person's own by that name stays theirs, with its entry; the system one takes the next name.
	const own = m.ledgers(me).filter((l) => l.name.startsWith("Investment gains")).map((l) => [l.name, l.system, m.ledgerUses(l.id).entries.length]);
	expect(own).toEqual([["Investment gains & losses", null, 1], ["Investment gains & losses 2", "gains", 0]]);
	expect(m.systemLedger(studio, "gains")).toMatchObject({ name: "Investment gains & losses", type: "income", parent: null });
	// The upgraded books work: an account made an investment takes a value update.
	const fund = m.accountNamed("Index fund account")!;
	m.changeAccount(fund.id, { kind: "brokerage" });
	m.updateValue({ account: fund.id, value: 1_500_000 });
	expect(m.balance(fund.id).balance).toBe(1_500_000);
	m.store.close();
});

test("upgrading twice changes nothing more; data from a newer Money is refused untouched", () => {
	upgrade(file);
	const once = revisions();
	expect(upgrade(file)).toBe(SCHEMA);
	expect(revisions()).toEqual(once);
	const db = new Database(file);
	db.run("update meta set value = '99' where key = 'schema'");
	db.close();
	expect(() => upgrade(file)).toThrow("data schema 99");
	expect(revisions()).toEqual(once);
});
