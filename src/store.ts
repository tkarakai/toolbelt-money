// Money's data: one SQLite database, `money.sqlite`, in the plugin's data folder.
//
// Facts are never overwritten. Every record (an account, a transaction, …) is an identity
// (`record`: its id, type and when it was added) and its revisions (`revision`): every change
// adds a revision holding the record's whole state after it, as JSON with its keys in a stable
// order, with two times. `recorded_at` is when Money learned it (epoch ms); `valid_from` is when it
// became true in the world (a local date, `YYYY-MM-DD`), or null when that is when it was
// recorded. A record's state now is its newest revision. Ids come from one AUTOINCREMENT
// sequence, so a deleted record's id is never given to another, of any type.
//
// `seen` is not a fact: it keeps the names World last gave the things, arrangements and happenings
// Money links to, so the screens read without World. It changes in place.
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

/** The data schema this code reads and writes (the manifest's `data.schema`). */
export const SCHEMA = 1;

export class Invalid extends Error {}

/** A record as it is now: its newest state, with its id and times. */
export type Current<S> = S & { id: number; created: number; updated: number };

/** One revision of a record: its whole state after a change, with both times. */
export type Revision<S> = { rev: number; state: S; recordedAt: number; validFrom: string | null };

/** JSON with keys in sorted order at every level, so equal states write equal bytes. */
export const stable = (v: unknown): string =>
	JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

type Row = { id: number; created: number; state: string; recorded_at: number };

export class Store {
	readonly db: Database;
	/**
	 * Called with each record a change writes (added, given a revision or deleted), inside its
	 * transaction: act on it once that has committed, such as on a later tick.
	 */
	onWrite?: (type: string, id: number) => void;

	constructor(readonly file: string) {
		mkdirSync(dirname(file), { recursive: true });
		this.db = new Database(file, { create: true, strict: true });
		this.db.run("pragma journal_mode = wal");
		this.db.run("pragma foreign_keys = on");
		this.db.transaction(() => {
			this.db.run("create table if not exists meta(key text primary key, value text not null)");
			this.db.run("create table if not exists record(id integer primary key autoincrement, type text not null, created integer not null)");
			this.db.run("create index if not exists record_type on record(type)");
			this.db.run(
				"create table if not exists revision(record integer not null references record(id) on delete cascade, rev integer not null, state text not null, valid_from text, recorded_at integer not null, primary key (record, rev))",
			);
			this.db.run("create table if not exists seen(id text primary key, name text not null, type text not null, at integer not null)");
			this.db.run("insert or ignore into meta(key, value) values ('schema', ?)", [String(SCHEMA)]);
		})();
		const schema = Number(this.meta("schema"));
		if (schema !== SCHEMA) throw new Error(`money.sqlite has data schema ${schema}; this version reads ${SCHEMA}`);
	}

	close() {
		this.db.close();
	}

	meta(key: string): string | undefined {
		return this.db.query<{ value: string }, [string]>("select value from meta where key = ?").get(key)?.value;
	}

	setMeta(key: string, value: string) {
		this.db.run("insert into meta(key, value) values (?, ?) on conflict(key) do update set value = excluded.value", [key, value]);
	}

	/** The name World last gave a subject (by World's id), and its type. */
	seen(id: string): { name: string; type: string } | undefined {
		return this.db.query<{ name: string; type: string }, [string]>("select name, type from seen where id = ?").get(id) ?? undefined;
	}

	/** Every subject's name last seen, by World's id. */
	allSeen(): Map<string, { name: string; type: string }> {
		return new Map(this.db.query<{ id: string; name: string; type: string }, []>("select id, name, type from seen").all().map((r) => [r.id, { name: r.name, type: r.type }]));
	}

	/** Remembers the names World gives subjects; returns whether any changed. */
	remember(subjects: { id: string; name: string; type: string }[], now: number): boolean {
		let changed = false;
		this.db.transaction(() => {
			for (const s of subjects) {
				const before = this.seen(s.id);
				if (before?.name === s.name && before.type === s.type) continue;
				this.db.run("insert into seen(id, name, type, at) values (?, ?, ?, ?) on conflict(id) do update set name = excluded.name, type = excluded.type, at = excluded.at", [s.id, s.name, s.type, now]);
				changed = true;
			}
		})();
		return changed;
	}

	private readonly current = "select r.id, r.created, v.state, v.recorded_at from record r join revision v on v.record = r.id and v.rev = (select max(rev) from revision where record = r.id)";

	private toCurrent<S>(row: Row): Current<S> {
		return { ...(JSON.parse(row.state) as S), id: row.id, created: row.created, updated: row.recorded_at };
	}

	/** Every record of a type as it is now, oldest first. */
	all<S>(type: string): Current<S>[] {
		return this.db.query<Row, [string]>(`${this.current} where r.type = ? order by r.id`).all(type).map((r) => this.toCurrent<S>(r));
	}

	get<S>(type: string, id: number): Current<S> | undefined {
		const row = this.db.query<Row, [string, number]>(`${this.current} where r.type = ? and r.id = ?`).get(type, id);
		return row ? this.toCurrent<S>(row) : undefined;
	}

	/** Adds a record with its first revision; returns it. */
	add<S extends object>(type: string, state: S, now: number, validFrom: string | null = null): Current<S> {
		return this.db.transaction(() => {
			const id = Number(this.db.run("insert into record(type, created) values (?, ?)", [type, now]).lastInsertRowid);
			this.db.run("insert into revision(record, rev, state, valid_from, recorded_at) values (?, 1, ?, ?, ?)", [id, stable(state), validFrom, now]);
			this.onWrite?.(type, id);
			return this.get<S>(type, id)!;
		})();
	}

	/**
	 * Changes a record: adds a revision with its whole state after the change. Returns it before and
	 * after (the same object when nothing changed, which adds no revision), or undefined when there's
	 * no such record.
	 */
	change<S extends object>(type: string, id: number, patch: Partial<S>, now: number, validFrom: string | null = null): { before: Current<S>; after: Current<S> } | undefined {
		return this.db.transaction(() => {
			const before = this.get<S>(type, id);
			if (!before) return undefined;
			const { id: _id, created: _c, updated: _u, ...state } = before;
			const next = stable({ ...state, ...patch });
			if (next === stable(state)) return { before, after: before };
			const rev = this.db.query<{ n: number }, [number]>("select max(rev) as n from revision where record = ?").get(id)!.n + 1;
			this.db.run("insert into revision(record, rev, state, valid_from, recorded_at) values (?, ?, ?, ?, ?)", [id, rev, next, validFrom, now]);
			this.onWrite?.(type, id);
			return { before, after: this.get<S>(type, id)! };
		})();
	}

	/** Deletes a record and every revision of it, for good. Returns what it was. */
	delete<S>(type: string, id: number): Current<S> | undefined {
		return this.db.transaction(() => {
			const before = this.get<S>(type, id);
			if (before) {
				this.db.run("delete from record where id = ?", [id]);
				this.onWrite?.(type, id);
			}
			return before;
		})();
	}

	/** A record's revisions, oldest first. */
	revisions<S>(id: number): Revision<S>[] {
		return this.db
			.query<{ rev: number; state: string; valid_from: string | null; recorded_at: number }, [number]>("select rev, state, valid_from, recorded_at from revision where record = ? order by rev")
			.all(id)
			.map((r) => ({ rev: r.rev, state: JSON.parse(r.state) as S, recordedAt: r.recorded_at, validFrom: r.valid_from }));
	}

	/** Runs `fn` in one transaction: every change in it is written, or none. */
	transaction<T>(fn: () => T): T {
		return this.db.transaction(fn)();
	}
}
