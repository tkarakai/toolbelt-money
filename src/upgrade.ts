// Upgrades money.sqlite to the schema this code reads (store.ts SCHEMA), in one transaction, so a
// failure leaves it as it was and a retry starts over. Schema 1 (Money 0.1.0–0.4.0) → 2: every chart
// gets its system ledger account Investment gains & losses (income), as a new chart has it. A
// ledger account of the person's by that name stays theirs: the system one then takes the next free
// name ("Investment gains & losses 2"). Nothing else is rewritten.
import { Database } from "bun:sqlite";
import { SYSTEM_LEDGER_NAMES } from "./labels";
import { CHART, freeName, LEDGER, type LedgerState } from "./model";
import { SCHEMA, stable } from "./store";

const OLDEST = 1;

/** Upgrades the database at `file`; returns the schema it had. */
export function upgrade(file: string, now = Date.now()): number {
	const db = new Database(file, { strict: true });
	try {
		const schema = Number(db.query<{ value: string }, []>("select value from meta where key = 'schema'").get()?.value);
		if (schema === SCHEMA) return schema;
		if (!Number.isInteger(schema) || schema < OLDEST || schema > SCHEMA) throw new Error(`money.sqlite has data schema ${schema}; this version upgrades ${OLDEST} to ${SCHEMA}`);
		db.transaction(() => {
			if (schema <= 1) upgrade1to2(db, now);
			db.run("update meta set value = ? where key = 'schema'", [String(SCHEMA)]);
		})();
		return schema;
	} finally {
		db.close();
	}
}

function upgrade1to2(db: Database, now: number) {
	const current = (type: string) =>
		db
			.query<{ id: number; state: string }, [string]>("select r.id, v.state from record r join revision v on v.record = r.id and v.rev = (select max(rev) from revision where record = r.id) where r.type = ? order by r.id")
			.all(type)
			.map((r) => ({ id: r.id, state: JSON.parse(r.state) }));
	const ledgers = current(LEDGER) as { id: number; state: LedgerState }[];
	let order = Math.max(0, ...ledgers.map((l) => l.state.order));
	for (const chart of current(CHART)) {
		const top = ledgers.filter((l) => l.state.chart === chart.id && l.state.parent === null);
		if (top.some((l) => l.state.system === "gains")) continue;
		const state: LedgerState = { chart: chart.id, name: freeName(SYSTEM_LEDGER_NAMES.gains, top.map((l) => l.state.name)), type: "income", parent: null, order: ++order, system: "gains" };
		const id = Number(db.run("insert into record(type, created) values (?, ?)", [LEDGER, now]).lastInsertRowid);
		db.run("insert into revision(record, rev, state, valid_from, recorded_at) values (?, 1, ?, null, ?)", [id, stable(state), now]);
	}
}
