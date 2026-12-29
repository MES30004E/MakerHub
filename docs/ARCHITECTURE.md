# Architecture

## Stack selection

| Option | Fit | Trade-off |
| --- | --- | --- |
| React/Vite, Node 24 HTTP and SQLite | One installed runtime, static assets, same-origin API and bundled SQLite | The HTTP boundary and bounded input handling are application responsibilities. The database runs on one host. |
| React/Vite, FastAPI and SQLite | Good OpenAPI and request validation | Adds Python tooling and a second runtime. The laptop has Python 3.9.6 and Node 24.16.0. |
| Hosted Supabase as the primary database | Managed Auth and PostgreSQL | Would make private work depend on connectivity, hosted credentials and quotas. |
| Browser-only static app | Very portable | Browser storage and static hosting do not deliver shared owner/requester permissions or recoverable server file storage. |

MakerHub uses the first option. The browser talks to a same-origin REST API. The application runs on loopback by default. The Personal workshop database holds local authentication and the workspace membership catalogue. Additional workshops have separate SQLite databases and blob directories. Each request authorises a membership before selecting a store. Projects that draw from one physical stock balance belong to the same workspace. No automatic stock replication is used. On the server, keep the SQLite data directory on a local disk and move backups to another device when approved. The frontend can compile independently of the backend. Private data and local test users never enter the static output.

## Public references reviewed on 29 December 2026

- Spoolman tracks separate spool identities and weights. MIT, v0.27.1 release in October 2026. [Releases](https://github.com/Donkie/Spoolman/releases)
- InvenTree ties inventory to purchasing and BOMs. MIT, 1.8.0 release in December 2026. [Releases](https://github.com/inventree/InvenTree/releases)
- Manyfold organises 3D model files and their metadata. AGPL-3.0, v0.156.0 release in December 2026. [Releases](https://github.com/manyfold3d/manyfold/releases)
- OpenProject provides project work packages and boards. GPL-3.0, v18.0.3 release in December 2026. [Releases](https://github.com/opf/openproject/releases)
- Bambu Studio and OrcaSlicer are active AGPL-3.0 slicers. Their release histories do not establish support for a safe unattended P2S workflow. Prototype manual slicer inputs first. [Bambu Studio releases](https://github.com/bambulab/BambuStudio/releases), [OrcaSlicer releases](https://github.com/OrcaSlicer/OrcaSlicer/releases)
- GitHub Pages publishes static assets. Supabase can later stage request intake with Auth and carefully tested RLS. [GitHub Pages](https://docs.github.com/en/pages), [Supabase production security checklist](https://supabase.com/docs/guides/security/production-checklist)

No code or assets from those projects are used.

## Plan

1. Define migrations, permissions and transactional workflows. Prove them against isolated SQLite and file roots.
2. Build dashboard, owner workflows, requester portal and reusable responsive forms. Verify the compiled UI in a browser.
3. Add backup and restore, data migration, deployment configuration and handover. Record what remains for the public portal and physical integrations.
