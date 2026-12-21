// src/currency.ts is one file kept in two repos: toolbelt-world and toolbelt-money each have it,
// byte for byte the same, so an amount reads and is typed alike in both plugins. This pins its
// SHA-256: a change here fails until the same change is made in toolbelt-world's
// src/currency.ts and PINNED is updated in test/currency-copy.test.ts of both repos.
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PINNED = "bc7132003930c10b5bb46b438259cf1b4706221bff8e60f81867bb90d39fd252";

test("src/currency.ts is the copy toolbelt-world keeps, byte for byte", () => {
	const hash = createHash("sha256").update(readFileSync(join(import.meta.dir, "..", "src", "currency.ts"))).digest("hex");
	if (hash !== PINNED)
		throw new Error(`src/currency.ts no longer matches the copy pinned here (SHA-256 ${hash}, pinned ${PINNED}). It must stay byte-identical to toolbelt-world's src/currency.ts: make the same change there, then set PINNED to the new hash in test/currency-copy.test.ts of both repos.`);
	expect(hash).toBe(PINNED);
});
