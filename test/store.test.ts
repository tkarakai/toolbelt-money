import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stable, Store } from "../src/store";

type S = { name: string; notes: string };
let dir: string;
let store: Store;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "money-store-"));
	store = new Store(join(dir, "money.sqlite"));
});
afterEach(() => {
	store.close();
	rmSync(dir, { recursive: true, force: true });
});

test("a change adds a revision with the whole state and both times; nothing is overwritten", () => {
	const acct = store.add<S>("account", { name: "Everyday checking", notes: "" }, 1000);
	store.change<S>("account", acct.id, { notes: "Branch downtown" }, 2000);
	store.change<S>("account", acct.id, { name: "Main checking" }, 3000, "2026-01-15");
	expect(store.get<S>("account", acct.id)).toEqual({ id: acct.id, name: "Main checking", notes: "Branch downtown", created: 1000, updated: 3000 });
	expect(store.revisions<S>(acct.id)).toEqual([
		{ rev: 1, state: { name: "Everyday checking", notes: "" }, recordedAt: 1000, validFrom: null },
		{ rev: 2, state: { name: "Everyday checking", notes: "Branch downtown" }, recordedAt: 2000, validFrom: null },
		{ rev: 3, state: { name: "Main checking", notes: "Branch downtown" }, recordedAt: 3000, validFrom: "2026-01-15" },
	]);
});

test("a change that changes nothing adds no revision", () => {
	const t = store.add<S>("account", { name: "Wallet", notes: "" }, 1000);
	const { before, after } = store.change<S>("account", t.id, { name: "Wallet" }, 2000)!;
	expect(after).toBe(before);
	expect(store.revisions(t.id)).toHaveLength(1);
});

test("records are kept by type; a record of another type isn't found", () => {
	const t = store.add("account", { name: "A" }, 1);
	store.add("payee", { name: "Grocer" }, 2);
	expect(store.all("account").map((r) => r.id)).toEqual([t.id]);
	expect(store.get("payee", t.id)).toBeUndefined();
	expect(store.change("payee", t.id, { x: 1 }, 3)).toBeUndefined();
});

test("a deleted record goes with its revisions, and its id is never given to another", () => {
	const a = store.add<S>("account", { name: "A", notes: "" }, 1);
	store.change<S>("account", a.id, { notes: "n" }, 2);
	expect(store.delete<S>("account", a.id)?.name).toBe("A");
	expect(store.get("account", a.id)).toBeUndefined();
	expect(store.revisions(a.id)).toEqual([]);
	expect(store.add("payee", {}, 3).id).toBeGreaterThan(a.id);
});

test("states are written with their keys in a stable order", () => {
	expect(stable({ b: 1, a: { d: 2, c: [{ f: 1, e: 2 }] } })).toBe('{"a":{"c":[{"e":2,"f":1}],"d":2},"b":1}');
	store.add("account", { notes: "x", name: "y" }, 1);
	store.close();
	store = new Store(join(dir, "money.sqlite"));
	expect(store.all("account")[0]).toMatchObject({ name: "y", notes: "x" });
	expect(readFileSync(join(dir, "money.sqlite")).length).toBeGreaterThan(0);
});

test("a database from another data schema is refused", () => {
	store.setMeta("schema", "99");
	store.close();
	expect(() => (store = new Store(join(dir, "money.sqlite")))).toThrow("data schema 99");
	store = new Store(join(dir, "other.sqlite"));
});

test("a transaction inside a transaction is undone with it when it fails", () => {
	expect(() =>
		store.transaction(() => {
			store.add<S>("payee", { name: "New payee", notes: "" }, 1);
			store.transaction(() => store.add<S>("account", { name: "A", notes: "" }, 2));
			throw new Error("refused");
		}),
	).toThrow("refused");
	expect(store.all("payee")).toEqual([]);
	expect(store.all("account")).toEqual([]);
});

test("World's names last seen are kept apart from the facts and change in place", () => {
	expect(store.remember([{ id: "2", name: "Honda Civic", type: "thing" }], 1)).toBe(true);
	expect(store.remember([{ id: "2", name: "Honda Civic", type: "thing" }], 2)).toBe(false);
	expect(store.remember([{ id: "2", name: "Honda Civic 2019", type: "thing" }], 3)).toBe(true);
	expect(store.seen("2")).toEqual({ name: "Honda Civic 2019", type: "thing" });
	expect([...store.allSeen()]).toEqual([["2", { name: "Honda Civic 2019", type: "thing" }]]);
	expect(store.db.query("select count(*) as n from record").get()).toEqual({ n: 0 });
});
