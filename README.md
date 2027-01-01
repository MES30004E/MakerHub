# MakerHub

A private, local-first workshop for engineering projects, stock, purchases and manual 3D print work. The owner workspace and requester portal share a local API with separate permissions.

## Start the workshop

Use Node.js 24.16 or a newer Node 24 release.

```sh
npm ci
npm run build
npm run admin -- account owner owner
npm start
```

Open [http://127.0.0.1:4178](http://127.0.0.1:4178) and sign in as `owner` with the password printed by the account command. Run account creation once per username. Store the generated password in your password manager. **Settings → Sign-in** adds passkeys and recovery codes and changes the password. Browsers allow passkeys only at a named address, so run MakerHub with `MAKERHUB_ORIGIN=http://localhost:4178` to use them on this computer. To test the requester side with your own local data, create a separate requester and sign in from a private window or separate browser profile.

```sh
npm run admin -- account friend guest
```

`MAKERHUB_DATA_DIR` sets the database and attachment root. Use the same value for the server, development runner and admin commands. New installs use the operating system data directory (`~/Library/Application Support/MakerHub` on macOS, and `${XDG_DATA_HOME:-~/.local/share}/MakerHub` on Linux). A checkout with an existing `.data/makerhub.sqlite` keeps that store. Use an explicit path on an internal filesystem for SQLite when the source sits on exFAT. Data persists after restart. The minimum supported storage setup is a single process writing to a local volume with SQLite-compatible locking.

## Manage workspaces

Use the workspace selector to switch workshops or start a new one. Workspace settings control the name, assigned local accounts and archive state. Existing data is in Personal workshop. Projects in one workspace can reserve the same physical part from a common balance.

A project's **Plan** tab is where you record decisions and attach reusable component specifications before selecting a BOM part. For a requirement without a part, use **Choose stock part** to add one to the project BOM, then **Compare suppliers** to price its saved offers for the quantity you need.

Open **Suppliers** from a stock part or BOM line to compare pack prices and confirm a proposed purchase.

When several projects use the same part, open its purchase and choose **Split between projects** to record each project's share. Units left over go to general stock, and receiving the order adds its full quantity once.

Link a project to its parent in **Edit context** and enter how many copies the parent needs. The parent's **Assembly material plan** combines the linked BOMs, shows stock once per part and lists requirements that still need a part. Record reservations and purchases from the existing BOM workflows.

## Take print requests from guests

In **Print requests**, use **Create request link** and share the link. One link works for all your friends. A friend can send a model link or file with their name, filaments, weights, budget and other details, without an account. They get a private tracking link to see the status, accept a quote, send messages or cancel. Guest requests appear in **Print requests** marked **Guest**. If a friend loses their tracking link, open the request and use **New tracking link**.

**My requests**, at `/request`, lists everything a friend has sent. A username and six-digit PIN open the same list on their other devices.

MakerHub listens on this computer only by default, so these links do not work from other devices. [Putting it online from the GS65](docs/DEPLOYMENT.md#online-from-the-gs65) changes that.

## Quote a print request

Open a request and use **Prepare quote**. Start from the production cost, a fixed price or free, then add labour or a discount if you want. **Check price** shows the result before anything is sent. The friend accepts the quote before the print can be queued, or you can use **Record acceptance** if they agreed elsewhere. Changing the price asks them to accept again. Save your usual labour rate, electricity rate and printer power in **Settings**.

## Record payments and share photos

An accepted quote shows what is paid and what is still owed. Use **Record payment** when a friend has paid you by PayNow, cash or bank transfer, and **Record refund** if you give money back. MakerHub only keeps the record and never moves money. Choose **Money owed** in **Print requests** to list what is outstanding.

When a print is finished, use **Add a photo** on its request. The friend sees a photo only after you press **Share photo**. Location details are removed first.

## Turn on notifications

Open **Settings → Notifications** on each device that should hear about new requests, replies and accepted prices. Friends can turn on their own from their request page, for questions, prices and finished prints. Browsers need an HTTPS address or `localhost` for this. iPhones and iPads also need MakerHub added to the home screen first.

## Add your own pictures

Open a project, a part or a line in **Bill of materials** and use **Add picture**. Choose a photo, or copy a screenshot and paste it. Component specifications have the same action in a project's **Plan** tab. Friends cannot see these pictures.

## Explore the isolated demo

```sh
npm run build
npm run demo
```

Open [http://127.0.0.1:4181](http://127.0.0.1:4181). The terminal prints the demo credentials. Use `owner` for the dashboard and `friend` for the request portal. The demo has its own temporary storage and removes it on an ordinary shutdown. Its records are synthetic.

The optional private idea catalogue is a local CSV if delivered with your workspace. In Projects, open **Import or export**, choose **Import CSV or Excel**, open the CSV, preview the rows and confirm the selection. A fresh workspace starts empty.

## Develop and test

```sh
npm run dev
npx playwright install chromium
npm run verify
```

Development runs Vite at [http://127.0.0.1:4179](http://127.0.0.1:4179) and its local API proxy on port 4180. Create a workspace owner first. For installed Chrome, skip the Playwright install and use `MAKERHUB_PLAYWRIGHT_CHANNEL=chrome npm run verify`.

`npm run verify` runs every check at the same time. To run one alone, use `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` or `npm run test:browser`. Browser tests use isolated demos on ports 4200 to 4204, a synthetic vision fixture on port 4197 and a synthetic Auth fixture on port 4198.

## Review Pinduoduo screenshots and recordings

Open Shopping assistant in an owner workspace. Create a review, add PNG or JPEG screenshots or sample a short recording, and optionally select a project, component requirement or BOM line. Use the optional local OCR or vision provider, paste visible text, or enter product details by hand. Check the selected variant, compatibility and pack price before approving. The approved item appears in Purchases and links back to the evidence.

[Set up the local providers and run the benchmark](docs/SHOPPING_ASSISTANT.md)

## Track filament and print usage

Create a stock part with unit `g` and set its filament material in More details. Add the manufacturer, empty spool weight, new filament weight and purchase price if known. The part details show remaining grams and the calculated unit cost. Record a scale reading to reconcile the balance after subtracting the empty spool.

Assign the spool when creating a print job. The editor can copy its purchase rate into the job estimate. For a completed or failed job, use **Record filament use** to enter measured total grams across all copies. Confirm **Deduct from spool** to record one stock movement; it appears in the spool's History tab.

## Organise models

Use **Model library** to add a source and licence, assign tags and collections, and link a remix to its source model. Upload geometry and images from the model's entry. Files keep their checksums and versions. Identical geometry in other models in this workshop is shown beside the attachment.

Open an STL preview to rotate or tilt it, then use **Use as thumbnail** to save the current view. You can also choose an image attached to the model. **Use in print job** opens the existing print editor with the library entry, source and licence prefilled.

## Test requester sign-in

The owner can generate requester invitations when the development Auth adapter is configured. Set up a separate loopback Supabase test stack, then follow the verification and recovery steps. Local workshop credentials are available on the sign-in page. [Requester authentication setup](docs/CLOUD.md#requester-authentication-preparation)

## Backup and restore

```sh
npm run admin -- backup ./backups/workshop-2026-12-29
npm run admin -- restore ./backups/workshop-2026-12-29 ./restored-workshop
MAKERHUB_DATA_DIR=./restored-workshop MAKERHUB_PORT=4182 npm start
```

The restored owner signs in again at [http://127.0.0.1:4182](http://127.0.0.1:4182). Restore needs a path that does not exist. Treat the backup as private and keep a verified copy on another physical disk.

## Documentation

- [Architecture and research](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Feature matrix](docs/FEATURE_MATRIX.md)
- [Reference-code audit](docs/REFERENCE_RESEARCH.md)
- [Handover and test evidence](docs/HANDOVER.md)
- [Security and privacy](docs/SECURITY.md)
- [Spreadsheet and Notionary data exchange](docs/DATA_EXCHANGE.md)
- [Private Compose setup and GS65 deployment preparation](docs/DEPLOYMENT.md)
- [Future public portal and synchronisation](docs/CLOUD.md)
