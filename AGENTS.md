# MakerHub development

Shared rules for every coding agent (Codex, Claude Code and others). `CLAUDE.md` imports this file, so edit the rules here.

## Resume work

- Read the current section of [the handover](docs/HANDOVER.md) first, then [the roadmap](docs/ROADMAP.md). Open [the feature matrix](docs/FEATURE_MATRIX.md), [architecture](docs/ARCHITECTURE.md) or [security notes](docs/SECURITY.md) when the task needs them.
- Check the branch, recent commits and working tree before editing, and preserve uncommitted work. One agent edits a checkout at a time; use a separate worktree for parallel work.
- If packages are missing, compare `npm ls --depth=0` with the lockfile before treating failures as code faults.
- Work on the latest approved task. At each verified checkpoint, commit the reviewed project changes and push the working branch to its upstream. The owner has authorised these checkpoint pushes. Merging, tagging a release and deploying still require approval.

## Rules

- MakerHub is independent of Notionary. Use British English and default to SGD.
- Keep SQLite, attachments and credentials outside Git and static builds.
- Match security controls to the sensitivity of the data and the impact of misuse. Start with the simplest protection that fits.
- Validate permissions in the API. Keep stock, receiving, conversion and requirement changes transactional and safe to retry.
- Keep money in the fixed-point helpers in `server/money.mjs`. Never invent prices, exchange rates, stock or specifications: show unknown values as unknown.
- Purchases, stock changes and reservations need an explicit owner action.
- Use synthetic test data in isolated storage. Real hardware, cloud resources and publication require approval.

## Versions

Work in versions, as described in [the roadmap](docs/ROADMAP.md). Build only the features chosen for the current version, then rewrite [the QA checklist](docs/QA.md) for it with steps and expected results. Work through it yourself in a real browser at desktop and phone sizes, using a demo on a spare port, and look at every screen. Fix what you find, then leave the owner a short check. Fix what the owner finds before releasing. Put new ideas in the roadmap instead of the current version.

## Verification

Run `npm run verify` before a checkpoint. It runs lint, types, server tests, the build and browser tests at the same time. With installed Chrome, use `MAKERHUB_PLAYWRIGHT_CHANNEL=chrome npm run verify`. Browser tests each get a demo of their own, so add long journeys near the top of `tests/browser.spec.ts` and keep them separate. Inspect changed screens at both sizes.

## Handover

At each milestone and before switching agents, replace the current section of `docs/HANDOVER.md` with the Git state, what changed, observed results, limitations and next steps.
