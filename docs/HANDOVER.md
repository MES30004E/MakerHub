# MakerHub 0.1.0 handover

## Delivered

| Area | Local behaviour |
| --- | --- |
| Dashboard | Stored counts, overdue tasks, active project progress, manual print queue, outstanding purchases, pending requests and recorded spending. Dashboard sections and branding are configurable. |
| Projects and tasks | Editable projects, linked image covers, light project templates, list/cards/board views, subtasks, scheduling, milestones, research and progress fields. |
| Inventory, BOM and shopping | Locations and individual filament balances, stock movements, atomic reservations, fulfilled and remaining BOM quantities, selected/ordered/received purchase tracking, original supplier currencies and repeat-safe receipts. |
| Printing and requests | Per-copy manual cost input, batches by label, print statuses and reprint references. A separate requester session submits a model URL or file. The owner reviews, clarifies, quotes, approves and explicitly converts a request into one queued job. |
| Attachments | Target-scoped permissions, bounded uploads, SHA-256 integrity, duplicate blob reuse, versions, raster previews and recoverable trash. |
| Data exchange and recovery | CSV mapping, selected-row import, bounded undo, CSV exports, versioned task JSON, SQLite snapshot and isolated file-integrity-checked restore. |

## Verification

- Node 24.16.0. Lint, TypeScript and the Vite production build passed.
- Seventeen Node tests passed. They exercised a real HTTP server and SQLite, including restart persistence, competing stock reservations, idempotent receiving and conversion, requester isolation, draft file visibility, file versions and cover validation, CSV import and undo, stale print/request status handling, and backup restore and corruption rejection. Two of the tests used a local cloud-protocol fixture.
- Fourteen Playwright checks passed using installed Chrome. The desktop and mobile profiles used separate seeded workspaces. The checks exercised project/task creation, owner–requester handoff, upload, validation recovery, CSV mapping, stock reservations and purchase receipt, focus/account transitions, themes and responsive layouts. The layouts were checked at widths from 320 to 1440 CSS pixels. Representative desktop and mobile screens were inspected.
- Production boot refused a workspace without an owner. A generated owner credential worked with a clean, non-demo workspace and the demo credential was rejected. The Vite development proxy accepted a normal sign-in and rejected a direct database request.
- The compiled assets were checked for demo credentials, demonstration records, selected private catalogue text and private-key markers. npm’s runtime dependency audit reported zero known vulnerabilities at verification time.
- The Compose file and manual CI workflow parse as YAML. Docker was unavailable locally, so the container image, bind configuration and persistent volume still need a real Docker run.

The real planner was inspected only for its tab and header structure. No real rows were imported. The optional idea catalogue is separate from the Git source and static build. It has no invented costs, stock or progress.

## Boundaries and priorities

1. **Phase 2**. Exercise Compose on an approved local Docker host. Rehearse a backup/restore and a rollback with a restored copy. Qualify the private GS65 setup separately before moving real workshop data.
2. **Phase 3**. Build and qualify the public request portal, hosted identity, RLS and private file staging. Add a durable outbound worker and status outbox. The current cloud cases are local protocol fixtures.
3. **Later workflow depth**. Add direct XLSX and linked-sheet import, installable PWA packaging, richer model and plate views, per-spool usage reconciliation and automated notifications. Current stock usage and print progress are entered manually. A linked spool and a print’s measured consumption remain separate records.
4. **Hardware and integrations**. Qualify P2S LAN and slicer support, monitoring, NAS storage and Notionary synchronisation separately. The MVP includes a Notionary task export but does not modify Notionary.
