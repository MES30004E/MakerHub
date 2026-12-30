# MakerHub development

Shared rules for every coding agent (Codex, Claude Code and others). `CLAUDE.md` imports this file, so edit the rules here.

## Resume work

- Read the current section of [the handover](docs/HANDOVER.md) first, then [the roadmap](docs/ROADMAP.md). Open [the feature matrix](docs/FEATURE_MATRIX.md), [architecture](docs/ARCHITECTURE.md) or [security notes](docs/SECURITY.md) when the task needs them.
- Check the branch, recent commits and working tree before editing, and preserve uncommitted work. One agent edits a checkout at a time; use a separate worktree for parallel work.
- If packages are missing, compare `npm ls --depth=0` with the lockfile before treating failures as code faults.
- Work on the latest approved task. Commit only when authorised.

## Rules

- MakerHub is independent of Notionary. Use British English and default to SGD.
- Keep SQLite, attachments and credentials outside Git and static builds.
- Validate permissions in the API. Keep stock, receiving, conversion and requirement changes transactional and safe to retry.
- Keep money in the fixed-point helpers in `server/money.mjs`. Never invent prices, exchange rates, stock or specifications: show unknown values as unknown.
- Purchases, stock changes and reservations need an explicit owner action.
- Use synthetic test data in isolated storage. Real hardware, cloud resources and publication require approval.

## Verification

Run `npm run check`, `npm test` and `npm run test:browser` before a checkpoint. With installed Chrome, use `MAKERHUB_PLAYWRIGHT_CHANNEL=chrome npm run test:browser -- --workers=2` to run desktop and mobile side by side. Inspect changed screens at both sizes.

## Handover

At each milestone and before switching agents, replace the current section of `docs/HANDOVER.md` with the Git state, what changed, observed results, limitations and next steps.
