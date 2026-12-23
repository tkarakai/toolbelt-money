// Runs the built archive the way Toolbelt does: extracted into a temporary folder with no source
// checkout or node_modules and a fresh data directory. Accounts renders empty; New account and
// Save add one, which the next render shows; New transaction and Save add a transaction on it,
// which Transactions shows; money.sqlite keeps the account, its opening entry and the
// transaction's balanced journal entry; then a clean prepare and shutdown. Its migration then
// upgrades a Money 0.4.0's data as ToolBelt's migration request does.
import { $ } from "bun";
import { Database } from "bun:sqlite";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HOST_VERSION } from "@toolbelt/sdk";
import { parsePackageManifest } from "@toolbelt/sdk/package";

const version = JSON.parse(await Bun.file("toolbelt.json").text()).version;
const archive = `artifacts/toolbelt-money-${version}-portable.tar.gz`;
const root = mkdtempSync(join(tmpdir(), "money-package-"));
try {
	const pkg = join(root, "package");
	const data = join(root, "data");
	mkdirSync(pkg);
	mkdirSync(data);
	await $`tar -xzf ${archive} -C ${pkg}`;
	const m = parsePackageManifest(await Bun.file(join(pkg, "toolbelt.json")).json());
	const env = { PATH: "/usr/bin:/bin", HOME: root, TOOLBELT_PLUGIN: m.id, TOOLBELT_PLUGIN_VERSION: m.version, TOOLBELT_DATA_DIR: data, TOOLBELT_PACKAGE_ROOT: pkg };
	const proc = Bun.spawn([process.execPath, join(pkg, "index.js")], { cwd: root, env, stdin: "pipe", stdout: "pipe", stderr: "inherit", timeout: 15000 });
	const send = (msg: unknown) => proc.stdin.write(JSON.stringify(msg) + "\n");
	const event = (surface: string, id: string, name: string, payload: unknown) => send({ type: "event", id, surface, instance: "person", name, payload, origin: "person" });
	const A = "screen:accounts";
	const T = "screen:transactions";
	send({ type: "hello", protocol: m.protocol, capabilities: [...m.capabilities.required, ...m.capabilities.optional], plugin: { id: m.id }, host: { name: "verify", version: HOST_VERSION } });

	const table = (msg: any) => msg.tree.children.find((n: any) => n.type === "table");
	let buffer = "";
	let step = "ready";
	for await (const bytes of proc.stdout) {
		buffer += new TextDecoder().decode(bytes);
		for (let at; (at = buffer.indexOf("\n")) >= 0; ) {
			const line = buffer.slice(0, at);
			buffer = buffer.slice(at + 1);
			if (!line) continue;
			const msg = JSON.parse(line);
			if (msg.type === "result" && msg.error) throw Error(`Event ${msg.id} failed: ${msg.error}`);
			if (msg.type === "ready" && step === "ready") {
				step = "render";
				send({ type: "open", surface: A, instance: "person" });
			}
			if (msg.type === "render" && msg.surface === A && step === "render") {
				if (table(msg).rows.length !== 0) throw Error("Expected Accounts to be empty");
				step = "new-account";
				event(A, "new-account", "new-account", {});
			}
			if (msg.type === "result" && msg.id === "new-account") {
				step = "name";
				event(A, "name", "field", { form: "account-draft", field: "name", value: "Everyday checking" });
			}
			if (msg.type === "result" && msg.id === "name") {
				step = "opening";
				event(A, "opening", "field", { form: "account-draft", field: "opening", value: "1,250.00" });
			}
			if (msg.type === "result" && msg.id === "opening") {
				step = "save-account";
				event(A, "save-account", "save-account", { dialog: "account-new" });
			}
			if (msg.type === "render" && msg.surface === A && step === "save-account" && table(msg).rows.length === 1) {
				// Amounts are typed values ToolBelt writes by the person's region, in the chart's currency.
				const balance = table(msg).rows[0].cells.balance.text;
				if (balance?.typed !== "money" || balance.minor !== 125_000 || balance.currency !== "USD") throw Error(`Expected the new account's balance, got ${JSON.stringify(table(msg).rows[0].cells)}`);
				step = "open-transactions";
				send({ type: "open", surface: T, instance: "person" });
			}
			if (msg.type === "render" && msg.surface === T && step === "open-transactions") {
				step = "new-transaction";
				event(T, "new-transaction", "new-transaction", {});
			}
			if (msg.type === "result" && msg.id === "new-transaction") {
				step = "counterparty";
				event(T, "counterparty", "field", { form: "transaction-draft", field: "counterparty", value: "Greenleaf Market" });
			}
			if (msg.type === "result" && msg.id === "counterparty") {
				step = "amount";
				event(T, "amount", "field", { form: "transaction-draft", field: "amount", value: "45.20" });
			}
			if (msg.type === "result" && msg.id === "amount") {
				step = "save-transaction";
				event(T, "save-transaction", "save-transaction", { dialog: "transaction-new" });
			}
			if (msg.type === "render" && msg.surface === T && step === "save-transaction" && table(msg).rows.length === 1) {
				const cells = table(msg).rows[0].cells;
				const amount = cells.amount.text;
				if (cells.counterparty.text !== "Greenleaf Market" || amount?.typed !== "money" || amount.minor !== -4_520 || amount.currency !== "USD") throw Error(`Expected the new transaction on the screen, got ${JSON.stringify(cells)}`);
				step = "prepare";
				send({ type: "prepare", requestId: "verify", reason: "upgrade" });
			}
			if (msg.type === "prepared") {
				if (!msg.ready) throw Error("Expected readiness");
				step = "done";
				send({ type: "shutdown" });
				proc.stdin.end();
			}
		}
	}
	if ((await proc.exited) !== 0 || step !== "done") throw Error(`Package contract failed at ${step}`);
	const db = new Database(join(data, "money.sqlite"), { readonly: true });
	const states = (type: string) =>
		db
			.query<{ state: string }, [string]>("select v.state from record r join revision v on v.record = r.id where r.type = ? and v.rev = (select max(rev) from revision where record = r.id) order by r.id")
			.all(type)
			.map((r) => JSON.parse(r.state));
	const accounts = states("account");
	const entries = states("entry");
	const counterparties = states("counterparty");
	const schema = db.query<{ value: string }, []>("select value from meta where key = 'schema'").get()?.value;
	db.close();
	if (schema !== String(m.data!.schema)) throw Error(`Expected data schema ${m.data!.schema}, got ${schema}`);
	const amounts = (e: { postings: { amount: number }[] } | undefined) => JSON.stringify(e?.postings.map((p) => p.amount));
	const opening = entries.find((e) => e.opening !== null);
	const transaction = entries.find((e) => e.opening === null);
	if (accounts.length !== 1 || amounts(opening) !== "[125000,-125000]") throw Error(`Expected money.sqlite to keep the account and its opening entry, got ${JSON.stringify({ accounts, entries })}`);
	if (entries.length !== 2 || amounts(transaction) !== "[-4520,4520]" || counterparties[0]?.name !== "Greenleaf Market") throw Error(`Expected money.sqlite to keep the transaction's entry and its counterparty, got ${JSON.stringify({ entries, counterparties })}`);
	// The migration, on a copy of a Money 0.4.0's data (schema 1).
	if (!m.migration) throw Error("Expected the manifest to declare a migration");
	const staged = join(root, "staged");
	mkdirSync(staged);
	copyFileSync("test/fixtures/money-0.4.0.sqlite", join(staged, "money.sqlite"));
	const request = { type: "migrate", transactionId: "verify", fromVersion: "0.4.0", toVersion: m.version, fromSchema: 1, toSchema: m.data!.schema, sourceDir: data, targetDir: staged };
	const migrate = Bun.spawn([process.execPath, join(pkg, m.migration.entry)], { cwd: root, env, stdin: "pipe", stdout: "pipe", stderr: "inherit", timeout: 15000 });
	migrate.stdin.write(`${JSON.stringify(request)}\n`);
	migrate.stdin.end();
	const said = (await new Response(migrate.stdout).text()).trim().split("\n").map((l) => JSON.parse(l));
	if ((await migrate.exited) !== 0 || said.at(-1)?.type !== "migration-complete") throw Error(`Migration from 0.4.0 failed: ${JSON.stringify(said)}`);
	const upgraded = new Database(join(staged, "money.sqlite"), { readonly: true });
	const at = upgraded.query<{ value: string }, []>("select value from meta where key = 'schema'").get()?.value;
	const gains = upgraded.query<{ n: number }, []>("select count(*) n from revision where json_extract(state, '$.system') = 'gains'").get()?.n;
	upgraded.close();
	if (at !== String(m.data!.schema) || gains !== 2) throw Error(`Expected the migration to give both charts Investment gains & losses at schema ${m.data!.schema}, got ${gains} at ${at}`);
	console.log("Clean package: screens, adding an account and a transaction, their records in money.sqlite, prepare, shutdown and the migration from Money 0.4.0 pass.");
} finally {
	rmSync(root, { recursive: true, force: true });
}
