// ToolBelt's migration entry (manifest `migration`): upgrades Money's data in the staged folder
// before the new version starts (upgrade.ts). A fresh install has no data yet: Money makes it.
import { defineMigration } from "@toolbelt/sdk";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { SCHEMA } from "./store";
import { upgrade } from "./upgrade";

defineMigration(({ toSchema, targetDir, progress }) => {
	if (toSchema !== SCHEMA) throw new Error(`This version of Money writes data schema ${SCHEMA}, not ${toSchema}`);
	const file = join(targetDir, "money.sqlite");
	if (!existsSync(file)) return;
	if (upgrade(file) !== SCHEMA) progress("Every chart of accounts has Investment gains & losses");
});
