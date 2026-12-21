# toolbelt-money — notes for coding agents

Read [README.md](README.md) and [docs/architecture.md](docs/architecture.md). Read
[docs/releases.md](docs/releases.md) before any version, tag or publication work. Keep these
documents accurate when behavior or contracts change; write maintenance references, not diaries.

## Workflow

- Never use the no-mistakes tool, plugin, skill or pipeline. Work directly.
- One agent per checkout. Stop and ask if unexpected edits appear.
- Never commit directly to `main`; use a branch and a PR and let CI pass. The user owns merges;
  merging a validated release PR authorizes its CI publication. Do not enable auto-merge unasked.
- Add user-visible changes to `## Unreleased` in `CHANGELOG.md`. Feature PRs do not bump
  versions; use a release PR. The version stays `0.0.0` until the first release PR.
- Pin workflow actions to full SHAs and keep permissions minimal. Allowed actions are
  GitHub-owned actions, `oven-sh/setup-bun` and `zizmorcore/zizmor-action`.

## Implementation and validation

- Use Bun commands, not node/npm/yarn/pnpm or other test runners.
- Depend on the pinned public SDK package. Do not copy SDK source or import a host checkout.
  New host needs are host/SDK contracts: add them in the Toolbelt repo, wait for the SDK release,
  then pin it here with a matching `requires.host`.
- Data is SQLite (`bun:sqlite`) in the plugin's data folder. Keep the plugin id, the data schema
  and settings keys stable; schema changes need a migration. Facts are never overwritten: an edit
  adds a revision that records when the fact was true and when it was recorded.
- Amounts are integers in the home currency's minor unit. Never store or sum floats.
- Receipts are links to the person's files where they are. Never copy, move, rename or change
  those files.
- Links to World (payees, accounts, transactions to World's things and arrangements) are planned
  as a `subjects` service use; until then Money stands alone and provides no service.
- One person's data: no accounts or sharing. Tests and fixtures use fictional people and
  businesses, never the person's own data.
- Run `bun run typecheck` and `bun test`. Check the UI in ToolBelt's plugin development mode with a
  disposable, sandboxed profile.

Follow the [release procedure](docs/releases.md). Local builds create files only. Published bytes
are immutable; corrections require a new version.
