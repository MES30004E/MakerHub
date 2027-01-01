# MakerHub handover

## Current state — 2 January 2027

**Still testing, no real records.** On 2 January 2027 the 21 starter projects were imported on the GS65 to try the importer, and then deleted at the owner's request. The live workshop is empty. The private starter file is unchanged. Ask the owner whether records are real before adding any. A restore with real records is still to be practised.

**Released as 0.6.0 on 2 January 2027.** The owner approved merging `feat/payment-handover` into `main`, the tag `v0.6.0` and [the GitHub release](https://github.com/MES30004E/MakerHub/releases/tag/v0.6.0). It holds everything built since 0.2.0.

**0.6.0 is on the GS65.** The owner ran the install on 2 January 2027. The live page serves the same files as the verified build, the health check answered, and projects, requests, files, notifications and applications were refused without signing in. Ten half-sent requests from one address made the next one wait, and the places were free again about 35 seconds later, so the new limits work behind Caddy. Caddy itself may keep a visitor's half-sent connection open longer, which does not use up MakerHub's places. The Terminal tab had closed, so the build stamp and the name of the pre-install backup were not read.

**Review before the release.** Every change since `v0.2.0` was read through, and three faults were fixed with tests that failed first.

- Half-sent requests could hold all 100 connections for ten minutes each and shut everyone out. `arrivingRequests` in `server/limits.mjs` now closes a request that has not arrived within 30 seconds and lets one visitor have ten unfinished requests at a time.
- Two stalled uploads could stop every friend from adding a file. An upload may still take ten minutes, but it ends after 30 seconds without data.
- The print request list looked empty after the last request with the chosen status was cleared. It now goes back to current requests.

Full verification passed lint, types, the build, 221 server tests and 103 Chrome tests.

**Notifications for friends.** Commit `ceeec60`, installed on the GS65 on 2 January 2027 as build `20270102022800`. The live build matched, the health check answered, and private records, a friend's notifications from an unknown device and both application addresses were refused. The owner approved questions, prices and finished prints, off until a friend opts in. `forFriend` in `server/push.mjs` has the three messages, and `watched` in `server/app.mjs` now covers the owner's actions and print status changes. Friends without an account are stored in `guest_push` in the workspace's own database (migration `023_guest_notifications.sql`), tied to their device key. Friends with an account use the same table as the owner. The browser has one subscription for the whole site, so `web/notifications.tsx` keeps a note for each side and only ends it when neither needs it.

Full verification passed lint, types, the build, 217 server tests and 103 Chrome tests. The sent, list, iPhone and account screens were viewed at 1440 and 390 pixels in light and dark. **Live test, 2 January 2027.** In the owner's Chrome, a made-up request sent through the request link raised **New print request**, and a question sent back raised the friend's notification. The Mac's log shows both presented as banners and not muted. Turning the friend's off left the owner's on. Choosing a notification was not tried there, and neither were a live price or finished print. Safari and real phones have not been tested. Earlier images cannot open schema 23.

**Notifications and home screen.** Commit `c07280c`, installed on the GS65 on 2 January 2027 as build `20270102013152`. The live build matched, the health check answered, the service worker, manifests and icons were served, and private records, notification settings and both application addresses were refused without signing in. `server/push.mjs` does Web Push with Node's own crypto and no new package, and its encryption matches the example in RFC 8291. `watched` in `server/app.mjs` compares a request before and after a friend's action and tells the workspace's owners. Migration `022_notifications.sql` holds the signing key and devices, with a trigger that removes a device when its session is ended early. The switch is in `web/notifications.tsx`. `web/public/` holds the service worker, two manifests and the icons, and `serveStatic` lists each of those files by name.

The owner asked to keep both parts, and said test notifications disappeared too quickly. They now ask to stay until closed, but the computer's own setting decides. The browser test notes what would be shown instead of showing it. Full verification passed lint, types, the build, 215 server tests and 101 Chrome tests. The settings page was viewed at 1440 and 390 pixels in light and dark, except the blocked message, which was only viewed in light. Real delivery through Google or Apple, Safari and real phones have not been tested. **First real delivery, 2 January 2027.** The owner's **Send a test** in Chrome reached their Mac in under a second through Google's service. It did not pop up. The Mac's log gave two reasons: a Focus mode that does not allow Chrome, and `displayShared`, because the screen was being recorded. Chrome's alerts there are also set to the temporary style, which overrides the request to stay. The owner later confirmed that a test from the live site popped up. An iPhone and a friend's real request have not been tried.

**Follow-up, commit `8f8b7fb`.** The owner installed it on the GS65 on 2 January 2027. The live build matched, the health check answered, and private records and both application addresses were refused without signing in. The message after a test explains those two reasons. **Take the tour** moved to the foot of the sidebar, and the menu is tighter on screens under 800 pixels high, because on a laptop it had pushed **Files** and **Settings** out of sight. Earlier images cannot open schema 22.

**Earlier install.** The owner updated the GS65 on 2 January 2027 to build `20270102003835`, from `a166f43`. The live build matched, the health check answered, `/request` opened, and private records, the tour route and both application addresses were refused without signing in. Recovery email is installed but switched off, because no sender is set up. The tour has not been tried on the live site yet.

**Practice restore passed on the GS65.** The owner ran `rehearse` on 2 January 2027. It restored `before-20270102003835`, which was made before the update to schema 21 and holds schema 19, started a separate MakerHub from it and removed the copy. The live site answered its health check afterwards. That backup holds no projects, requests or files, so a restore with real records and attachments has only been proved on the Mac, with the 1 January copy.

**Welcome tour.** On `feat/payment-handover` after `bb621e2`. `web/tour.tsx` shows a card that opens the real pages step by step, seven for an owner with the applications, six without and three for a friend. The session reply has `tour:true` until `POST /api/session/tour` records the account in `tours_seen` (migration `021_welcome_tour.sql`). Accounts that already exist are offered it once. The demo's `visitor` is left as a new account for testing.

**Recovery email review.** The code from `bb621e2` was read through before its first install. One gap was fixed: anyone who knew a linked address could make MakerHub email it every minute. A new message now waits until the last unused link is ten minutes old. Links still last 20 minutes, so there is always a working one.

Full verification passed lint, types, the build, 209 server tests and 96 Chrome tests. The tour was viewed at 1440 and 390 pixels in light and dark. Safari and real phones were not tested. The install added migrations 020 and 021. Earlier images cannot open schema 21, so the pre-install backup is the way back. `mail` and the live PIN check are still waiting for the owner.

### Recovery email

The recovery email checkpoint is on `feat/payment-handover` after `8da448b`. A local MakerHub account can verify a recovery address in **Settings → Sign-in**. The public recovery form sends the username and a one-use password reset link to the verified address. Unlinked addresses receive the same on-screen reply. Recovery-code sign-in remains available. The flow uses SMTP and migration `020_recovery_email.sql` stores verified addresses. Verification codes and reset links expire after 20 minutes. Resetting a password ends all sessions for that account.

Full verification passed lint, types, the build, 207 server tests and 94 Chrome tests. The recovery settings, request form and reset page were checked at 1440 and 390 pixels using isolated synthetic inboxes. The GS65 still serves guest tracking build `20270101205511`. Live mail delivery needs sender credentials via `bash deploy/gs65.sh mail`, an approved install and an inbox check. [Recovery email setup](DEPLOYMENT.md#recovery-email), [recovery QA](QA.md#account-recovery-email-060)

### Guest tracking deployment

The guest tracking checkpoint is `8c76990` on `feat/payment-handover`. The print request form puts **My requests** beside the theme toggle, clear of the preview. `/request` accepts the existing username and six-digit PIN directly on a fresh browser. Secondary workshops keep their workspace query. Previously issued tracking and PIN sign-in links are supported. Existing guests can sign in at `/request` after submissions are turned off. There is no schema change. The owner’s preference for proportionate security is in [AGENTS.md](../AGENTS.md).

The full verification suite passed lint, types, the build, 204 server tests and 92 browser tests. The request form and PIN flow were checked in Chrome at 1440 and 390 pixels with synthetic data. The GS65 was updated on 1 January 2027 to build `20270101205511`. Live asset names matched the verified build, the health check answered, and the projects API and both application addresses required sign-in. A fresh Chrome session showed the username and PIN fields at `/request`. The live check with an existing guest PIN remains for the owner. [Tracking QA](QA.md#short-owner-check-for-tracking)

### Previous tracking checkpoint

The tracking follow-up is on `feat/payment-handover`, after GS65 checkpoint `97ab319`. The tracker now places **View all my requests** next to the save confirmation. **My requests** shows the PIN controls and **Add an older request** above the list. Friends can paste a tracking link to add one print, or use **Link to an existing PIN** to bring a temporary device list into the same list. A PIN-protected list has a compact sign-in link. The token permits only PIN sign-in to that list and expires if the workshop request link is replaced or disabled. Existing workshop and individual tracking links still work. There is no schema change. [Tracking QA](QA.md#short-owner-check-for-tracking)

`MAKERHUB_PLAYWRIGHT_CHANNEL=chrome npm run verify` passed lint, types, the build, 204 server tests and 92 browser tests. The guest flow was inspected in light and dark Chrome at 1440 and 390 pixels using synthetic data. The tests cover sign-in on another device, adding and linking older requests, scope, shared PIN lockouts and link invalidation. The GS65 was still serving the earlier request checkpoint at the time.

### Installed GS65 checkpoints

FreeCAD and Bambu Studio open inside MakerHub and share files with it, and projects can be deleted. The first part of this is `93c5574` on `feat/payment-handover`, pushed and installed on the GS65 on 1 January 2027. The live build matched, both application addresses had valid certificates, and pages, streams and made-up links were refused without signing in. The owner then confirmed that both applications work. `f386b41` was installed the same day as version `20270101050636`, and the live build matched. The owner confirmed **Close web page**. File sharing was tested there on 1 January in the owner's Chrome with a 20 mm cube: MakerHub sent it, Bambu Studio opened it at the right size and exported the slice, and the print job form filled in the same 3.63 g and 15 min 53 s. It showed that pop-ups had no close button, file windows could be taller than the stream, and `/config/shared` was hard to find. All three are fixed in `99e50de`, installed as version `20270101061001` and checked there the same day in the owner's Chrome, at 1470 by 722. Pop-ups in both applications have a working close button, Bambu Studio's open and save windows fit, and **MakerHub files** opens the shared folder. Bambu Studio's own minimise button does nothing. FreeCAD has no title bar, and came back within about 18 seconds of **File → Exit**. During that install the applications job failed once, because the installer overwrote its script while it was starting. It recovered, and the installer now swaps files in whole, which takes effect from the next install. `37b8c9e` added: **Close web page** for links Bambu Studio opens in Firefox, and clearer application details in `gs65.sh status`. Follow [AGENTS.md](../AGENTS.md) and the [roadmap](ROADMAP.md) on resuming. The latest release tag is `v0.2.0`.

- **Why it changed.** The owner found the SSH tunnel, Terminal window and `127.0.0.1` address awkward, and FreeCAD could be minimised into a blank stream. The tunnel scripts (`deploy/gs65-apps.sh`, `deploy/app-server.sh`) and the Mac launcher are removed. The last versions of the first two are in `8124cb2`. The uncommitted changes and launcher that came after it are kept in `.local/codex-freecad-launcher/`. `.local/MakerHub FreeCAD.app` is still registered on the Mac and no longer does anything.
- **Applications.** `server/app-stream.mjs` serves each application at its own address, `freecad.` or `bambu.` in front of the site. The owner's sign-in buys a single-use link, which becomes a pass for that address. The proxy handles pages, uploads and the WebSocket stream, and cuts streams when the sign-in ends. `web/applications.tsx` shows it in a frame that fills the window. The saved addresses in the workspace settings are gone.
- **Shared files.** `server/shared-files.mjs` reads and adds files in `/opt/makerhub-apps/exchange`, mounted at `/apps/shared`. Routes: `GET applications/shared`, `GET applications/download`, `POST files/<id>/share` and `POST files/import`. `web/shared-files.tsx` has the picker used by the Files lists and **Import sliced 3MF**. The folder belongs to group 4178 with setgid, and the server job puts that back if a desktop changes it. `.FCStd` files can now be attached. A direct save to the NAS is not part of this.
- **On the server.** `deploy/apps.sh` becomes `/usr/local/sbin/makerhub-apps`, run by systemd when MakerHub adds or removes a file, and every minute. `deploy/gs65.sh install` sets it up, adds the two addresses to Caddy and puts the earlier settings back if either address does not answer. The volumes and exchange folder from the tunnel version are reused. [Guide](DEPLOYMENT.md#freecad-and-bambu-studio-inside-makerhub), [security notes](SECURITY.md)
- **Close web page.** The window lock left no way out of Firefox when Bambu Studio opened a link. MakerHub leaves `wanted/bambustudio.return`, and the server job removes it and runs `pkill firefox` in the container. Only tested with stand-ins so far.
- **Window lock.** `deploy/apps.sh` writes `windows.xml`, mounted as `/etc/xdg/labwc/rc.xml`, which the pinned window manager (Selkies 2.3.0 and 2.3.1) reads even when it is locked down. Its rules were written from that source: a window that belongs to another is a `dialog`, the first matching rule wins, and `<size>` is applied before the window opens. The main window has no title bar, dialogs keep one with a close button, and Bambu Studio's file windows, matched by title, open at 960 by 520. The titles are in English, so another language would need its own. Menus and shortcuts that close a window are off, the main window is locked maximised, and the application restarts if it quits. Bambu Studio now has the same lock.
- **Deleting a project.** `DELETE /api/projects/<id>` needs the version being looked at. It removes tasks, the parts list and files, releases reserved stock, and keeps purchases, print jobs, specifications and stock history without the project. No migration.
- **Requests: History, delete and My requests.** Committed as `344f854` and installed on the GS65 on 1 January 2027 as version `20270101091923`. The live build matched, the health check answered, and private records, deleting a request and both application addresses were refused without signing in. The new screens have not been tried on the live site yet. It added migration `019_request_history.sql`, and earlier images cannot open schema 19, so the pre-install backup is the way back. `clear` and `restore` set `requests.cleared_at`, and `DELETE /api/requests/<id>?updatedAt=` is in `server/workspace.mjs`. Friends' lists and PINs are in `server/guest-people.mjs` and `web/my-requests.tsx`. A guest route takes either a tracking key, or a device key with `?request=<id>`. [Security notes](SECURITY.md)
- **Verification of that work.** `MAKERHUB_PLAYWRIGHT_CHANNEL=chrome npm run verify` passed lint, types, the build, 203 server tests and 92 browser tests. The owner's menu, History and delete warning, and the friend's list, PIN and tracking screens were viewed at 1440 and 390 pixels in light and dark. Safari and real phones were not tested.
- **Verification of the applications work.** The same command passed with 195 server tests and 88 browser tests. The Applications page, stream view, stop warning and delete warning were viewed at desktop and phone sizes. The browser tests use a stand-in application, and the server job and installer are tested with stand-ins for Docker, systemd and Caddy. There is no Docker on the Mac, so new changes to the server job first meet the real images on the GS65.
- **Backup copy on the Mac.** `bash deploy/gs65.sh fetch` copies the newest finished backup to the folder in `MAKERHUB_BACKUPS` (set in `.local/gs65.env`, otherwise `MakerHub backups` beside the checkout) and runs `admin.mjs check` on it, a full restore into a temporary folder. The newest is chosen by `createdAt` in each manifest, because `daily-` and `before-` names come from different clocks. The owner asked for the external drive to save space on the internal disk, so working files go there too. That drive is not encrypted. The owner's first real run on 1 January 2027 saved `before-20270101061001`, and the saved copy passed the restore check again afterwards. The NAS copy is planned and [on hold](plans/nas-backup.md).
- **Practice restore.** `bash deploy/gs65.sh rehearse` does it on the GS65 with the installed image: `rehearse` in `deploy/server.sh`. `tests/rehearse.test.mjs` runs the real restore and server through a stand-in for Docker (`tests/fixtures/docker.mjs`). The owner's first real run passed on 2 January 2027.
- **Next.** The owner does the [short check](QA.md#short-owner-check-for-applications). Bambu Studio's first start, graphics speed, NAS access is on hold, and the P2S connection waits until the owner has set up the printer. So are the restore rehearsal, the second backup location and the workbook import.

## Previous checkpoint — slicer estimates and the installed GS65 build

### Slicer import

- **Slicer import.** Owners can open **Import sliced 3MF** when editing a print job or preparing a quote. The browser reads the slicer metadata, shows one plate or all sliced plates, and divides available time and filament weight by the copy count the owner confirms. **Use slicer estimates** fills the relevant form fields and marks the measurement source **Slicer**. Queuing an accepted quote carries its estimates and source into the job. Missing values leave the form's own inputs in place. The import uses the existing cost calculation, with no migration. [Bambu Studio's export format](https://github.com/bambulab/BambuStudio/blob/master/src/libslic3r/Format/bbs_3mf.cpp)
- `MAKERHUB_PLAYWRIGHT_CHANNEL=chrome npm run verify` passed lint, types, the build, 165 server tests and 80 browser tests. The print and quote previews were inspected at 1440 and 390 pixels in light and dark with synthetic exports. Tests cover missing values, selection of one or all plates, per-copy calculation and the figures carried into the queue.
- The owner still needs to check an export from their installed Bambu Studio using [the short slicer check](QA.md#short-owner-check-for-slicer-estimates).

### Installed applications and request checkpoint

- **Request page.** The guest form draws the request as a print in its chosen filament colours and adds layers as the needed parts are filled in. `RequestPreview` in `web/request-form.tsx` and the `colours` option of `BuildPicture` do this. Common colours are buttons. Deadline, budget and notes are folded under **Add a deadline, budget or notes**, for friends with an account too. The tracking page has a picture that fills with progress, and messages are shown as a conversation on both sides. A form error now scrolls into view. No API change.
- **Applications.** `web/applications.tsx` has the owner's page and the **Onshape documents** panel in a project's **Plan** tab. Bambu Studio and FreeCAD open at addresses saved in the workspace settings. Onshape links are stored in the project record as `onshape` and checked by `shared/onshape-link.mjs`. They survive a CSV export and import. No migration. Onshape refuses to be framed by other sites, so embedding is ruled out.
- **IPv4 plan.** The owner wants to keep the DuckDNS names, so Tailscale Funnel is ruled out. The [0.6.0 roadmap](ROADMAP.md) has the relay plan, its main risk and what must change. Nothing was created or configured.
- **Installed on 1 January 2027.** The installer reported version `20270101004519` running and online. The first install of this build was rolled back by the script, and the earlier version and its records came back. The image copied one named file from `shared/`, so the server could not find `shared/onshape-link.mjs`. The `Dockerfile` now copies all of `shared/`, and `tests/deploy.test.mjs` starts the server from only the files the image holds. The unused records from the failed start are in a `data-failed-…` folder in the store.
- Projects opens in **Current projects** and excludes archived entries in Cards, List and Board. The **Archived** filter opens the saved records. If every project is archived, the empty state has a direct link to that view.
- Right-click a project or use its visible **Options** button to open, edit or archive it. The menu supports arrow keys and Escape. Archiving uses the existing project update API. Reopen an archived project by choosing a current status in **Edit project**. This checkpoint adds no migration.
- **Storage and backups** reads free space and total capacity from the active workspace's filesystem. The owner-only API shows the age of the latest completed managed backup whose manifest can be read. The GS65 container points it at the existing backup folder. The dashboard shows missing readings as unavailable.
- **Continue with Google** now shows Google's logo and follows its [button rules](https://developers.google.com/identity/branding-guidelines) for wording and colours, except the font, which stays MakerHub's. `GoogleButton` in `web/google-sign-in.tsx` serves both sign-in forms. `web/google-g.png` was drawn from the SVG in Google's official button pack, because that SVG relies on effects Safari may not draw. It stays a separate file because the page's image policy refuses inlined images. **Connect Google** in Settings stays plain, since Google ties the logo to its sign-in wording.
- `MAKERHUB_PLAYWRIGHT_CHANNEL=chrome npm run verify` passed lint, types, the build, 164 server tests and 78 browser tests after these changes. The request, tracking, Applications and sign-in pages were viewed at 1440 and 390 pixels in light and dark. The project menu, archived view and storage panel were inspected at desktop and phone widths in light and dark. The demo made a real backup of its synthetic workspace and showed its timestamp. The GS65's storage reading and backup age still need the owner's look.
- Any further deployment requires the owner's approval. The owner can now use the [short owner check](QA.md#short-owner-check-after-installation). The GS65 restore rehearsal and second backup location still need the owner, and workbook import needs the original file.

### Live GS65 checkpoint

- The checkout is `feat/payment-handover` at `10a38c3`, one commit ahead of its remote tracking ref when inspected. The deployed source includes the working-tree changes. The latest released tag remains `v0.2.0`.
- Migration `018_owner_google.sql` links one Google subject and client to an existing owner. **Settings → Sign-in** offers **Connect Google** and **Disconnect Google** after recent confirmation. **Continue with Google** appears after a connection is active. An admin password replacement clears the connection and ends every session.
- MakerHub uses Google's [Personal mode](https://support.google.com/cloud/answer/15549945) with the direct [OpenID Connect server flow](https://developers.google.com/identity/openid-connect/openid-connect). It requests `openid email`. The email is shown in Settings and the account is looked up by subject and client ID. The short-lived flow uses a Lax cookie and a same-origin finish before issuing the usual Strict session. There is no new dependency.
- `bash deploy/gs65.sh google` accepts credentials interactively and saves them outside workshop storage. Each install mounts the file read-only. The updated `open` script skips Caddy access logging on the callback. Earlier images cannot open schema 18, so keep the pre-install backup for rollback.
- `MAKERHUB_PLAYWRIGHT_CHANNEL=chrome npm run verify` passed lint, types, the build, 158 server tests and 70 browser tests. The Google flow was walked and inspected at 1440 and 390 pixels in light and dark. Local QA uses a simulated Google response and deployment stand-ins.
- The live HTTPS check observed the old build switch to the new one. The homepage and health route returned 200. Projects, requests, settings and sign-in settings returned 401 without a session. The server requires interactive SSH authentication, so the pre-install backup and active Caddy rules were not inspected directly.
- The owner confirmed passkey sign-in and sent a test guest request. The owner rejected it from the workshop and saw **Rejected** on the guest tracker. After the Google configuration install, Chrome still showed the same workspace request link and the rejected record. Request and tracking links are stored with the database and survive a normal install and reboot at the same address.
- The owner created the Personal mode client and configured the GS65. The initial attempt stopped before accepting credentials because Caddy had its earlier settings. Running `open` before `google` and `install` resolved it. In desktop Chrome, the agent connected the account, signed out, saw **Continue with Google**, and used it to sign in to the live workshop. The owner remains signed in. A mobile-data check is still pending. [GS65 setup](DEPLOYMENT.md#owner-google-sign-in)
- Named accounts, claiming existing guest requests, tracking several requests and a replayable first-sign-in tutorial are in the 0.6.0 roadmap. Project removal and clearing requests into History are in 0.7.0. Projects already have an **Archived** status. The restore rehearsal and second backup location are still open before bringing in real records.

## Earlier checkpoint — online hosting, passkeys and payments

### Checkout

- The code is public at <https://github.com/MES30004E/MakerHub>, published with the owner's approval on 31 December. `main` and `feat/payment-handover` are there; tag `v0.2.0` and the other branches are only local. Never commit the server's address, the DuckDNS name or anything from `.local/`.
- Version 0.2.0 is released as tag `v0.2.0` on `main`.
- Branch `feat/app-cleanup` holds 0.2.1 in commits `7900321` and `787c70f`. It is neither merged nor released.
- Branch `feat/payment-handover` starts from `787c70f` and holds 0.3.0 in the two commits after it, made with the owner's approval. It is neither merged nor released. `package.json` still says 0.2.0.
- The online work and the passkey work below are committed on `feat/payment-handover` with the owner's approval, and not pushed.

### Live on the GS65: MakerHub online (0.4.0)

The owner asked to host MakerHub the way the map guide is hosted: from the GS65, over IPv6, with DuckDNS and HTTPS. The owner chose to put their own sign-in online too. The owner ran `preview`, `install` and `open` on 31 December, and **it is online** with an empty workspace. [The deployment guide](DEPLOYMENT.md#online-from-the-gs65) has the commands.

- `server/limits.mjs` tells visitors apart behind the web server, groups an IPv6 /64 as one visitor and locks sign-in for 15 minutes after five wrong passwords.
- Signing in lasts 30 days unless the box is unticked. `admin password <username>` replaces a password.
- Uploads may take ten minutes, because phones on slow connections passed the old 30-second limit. Since the January review, an upload that stops moving ends after 30 seconds. Idle connections stay open longer than the web server's two minutes.
- `.dockerignore` now lets every shared file into the image. Before this, the image could not have built since the model link and sliced file changes.
- `deploy/gs65.sh` runs on the Mac and `deploy/server.sh` on the GS65. `tests/deploy.test.mjs` runs the real server script against stand-ins, including failed certificates and failed updates.
- The map guide's scripts treat the word `reverse_proxy` in the shared Caddy settings as "the map is open". MakerHub's settings therefore live in a separate file. The map's `open` command still drops MakerHub's line; run MakerHub's `open` again afterwards.
- Observed: `npm run verify` passed with 134 server tests and 64 browser tests. A scripted walk in Chrome, with the real server behind a local HTTPS proxy that behaves like Caddy, passed 16 of 16 checks at 1440 and 390 pixels: the lock, signing in on two devices, the request link, refused private records and an upload lasting 38 seconds. The review was done by the agent that wrote the code.
- Observed on the live address from the Mac, without signing in: the page loads with a trusted certificate over IPv6, nine private API paths answer 401, and the map guide's sign-in page still answers.
- Not tested: signing in and sending a request on the live address, a phone on a mobile network, the nightly backup, a restore, and a restart of the GS65.

Next: the owner checks from a phone on mobile data with [the QA steps](QA.md). Rehearse a restore there and choose a second place for backups before real records go in.

### Built, not on the GS65 yet: passkeys, recovery codes and changing the password

The owner asked for these after MakerHub went online, and approved SimpleWebAuthn and building without Supabase. The GS65 still runs the version before this; the owner updates it with `bash deploy/gs65.sh install`.

- Migration `017_passkeys_and_recovery.sql` adds `passkeys`, `recovery_codes` and `sessions.confirmed`, and raises the schema to 17. Earlier releases refuse an upgraded workspace. The deployment script backs up first and restores that backup if the update fails.
- `server/account-security.mjs` holds the rules. API: `POST session/passkey-options`, `session/passkey` and `session/recovery` without signing in; `GET security` and `POST security/confirm`, `passkey`, `password` and `recovery-codes` for a signed-in account, with `-options` calls before each passkey step, and `DELETE security/passkey/<id>`.
- A reply with `confirm: true` means the person must prove who they are first. `web/account-security.tsx` asks, then carries on with the change.
- The admin `password` command now also clears passkeys and recovery codes.
- Passkeys need a named address. `MAKERHUB_DEMO_HOST=localhost npm run demo` shows them; the usual demo at `127.0.0.1` explains why it cannot. `tests/fixtures/authenticator.mjs` is a software passkey device for server tests, and browser tests use Chrome's virtual one.
- Observed: lint, types, the build, 151 server tests and 68 browser tests pass. The last browser run was separate from the others, because other work was slowing the Mac and `npm run verify` timed out in places. A scripted walk with the real server behind a local HTTPS proxy passed 7 of 7 checks for passkeys, recovery and the password command. Every new screen was viewed at 1440 and 390 pixels, in light and dark.
- Browser tests now start a demo each. They used to share one per process, so a project added by one test could hide another's, and a demo left by a stopped test could answer the next one.
- Not tested: a real Face ID or Touch ID, iCloud Keychain, Safari, and anything on the live address. The review was done by the agent that wrote the code.

### Waiting for the owner's check: payments, photos and pictures (0.3.0)

Built from [the plan](plans/0.3.0.md). The owner added pictures to this version. [The QA checklist](QA.md) has a short check for them.

- Migration `016_payments_and_photos.sql` adds `request_payments`, rebuilds `files` with three more targets and raises the SQLite schema to 16. Earlier releases refuse to open an upgraded workspace, so **back up a real workspace first**.
- **Payments** (`server/payments.mjs`, `web/payments.tsx`): entries are kept in whole cents and the balance is worked out on every read. The browser makes the entry's ID once per form, so a retry records it once. Removing keeps the row. An unaccepted or missing price is never shown as owed. Dates use the server's local day, which matters if the GS65 runs in another time zone.
- API: `POST requests/:id/payment` and `POST requests/:id/remove-payment`, owner only. Request details carry `payments`, and the owner's request list carries `due`.
- **Finished print photos** (`server/photos.mjs`, `web/photos.tsx`): attachments with the target `photos` and the request's ID. The browser redraws each photo and the server then strips its metadata. Guests load them from `GET guest/photo?id=` with their key in a header, so the page's image policy now allows `blob:`.
- **Own pictures** (`web/picture-editor.tsx`, `web/picture-chooser.tsx`, `web/images.ts`): `coverFileId` now works on `inventory`, `bom` and component specifications as well as projects. `POST component-specs/:id/picture` sets one on a specification. `PartPicture` in `web/pictures.tsx` picks the needed part's picture, then the stock part's, then the drawing. A parts list shows pictures only once one of its rows has one.
- The demo has a finished, part-paid request called **Cable clips**.
- Observed: `npm run verify` passed with 100 server tests and 58 browser tests. The 17 steps in the QA checklist and the 19 older ones passed at 1440 and 390 pixels. Every changed screen was viewed at both sizes.
- Not tested: real phone photos, HEIC files, Safari and Firefox, and pasting from the real clipboard, which the tests imitate. A browser that cannot open a photo says so and asks for a JPEG or PNG.
- The final review was done by the agent that wrote the code, not by a separate reviewer.

**Changes from the owner's first look (committed after `fc690f9`)**

- **Several filaments per request** (`web/request-form.tsx`, `server/domain.mjs`): `filaments` holds 1 to 16 of `{ material, colour, grams }`, with `grams` null when unknown. The first one also fills `material` and `colour`, so older code and older requests keep working. No migration. Guests and signed-in friends use the same form.
- **Model links** (`shared/model-link.mjs`): the site and name come from the link's text. MakerWorld, Printables, Thingiverse, Cults and Thangs all answered a plain request with a bot check, so MakerHub does not open their pages.
- **Sliced files** (`shared/sliced-file.mjs`): the browser reads filaments and weights from `Metadata/slice_info.config` in a sliced 3MF. The layout is documented by the community and has not been tried with a real file.
- **Project pictures** (`web/drawings.ts`, `web/picture-editor.tsx`): cover photo, then the chosen `icon` (`drawing:<name>` or one emoji), then a drawing suggested by the name, then by the category, then a box.
- **Photo search** (`server/photo-search.mjs`, `web/photo-search.tsx`): owner only, through Openverse without a key, about ten searches a day. Google's image search API is closed to new customers.
- The request link already worked for every friend. The panel now says so.
- A print job still uses one spool. Its notes list every filament when a request has more than one.
- Observed: `npm run verify` passed with 112 server tests and 62 browser tests in 69 seconds. The 17 and 19 scripted steps passed at 1440 and 390 pixels, and the new screens were viewed in light and dark at both sizes. One live Openverse search worked, though 6 of its 18 pictures did not load. Pictures that fail are now left out.
- Not tested: a real sliced Bambu Studio file. The review was done by the agent that wrote the code.

Next: the owner's decision on releasing 0.2.1 and 0.3.0 together. After that comes 0.4.0, which needs approval because it uses the GS65 and real data.

### Built, not released: clean-up (0.2.1)

The owner found the app messy and could not find guest requests. Only the interface, its tests and documents changed. The API and database are the same.

- **Print requests** has the friend link at the top (`web/request-link.tsx`), with a preview, a note that it only opens on this computer, and confirmations for replacing it or turning it off. **Quick add** links to it, and the sign-in page tells friends they do not need an account.
- The menu groups are **Plan**, **Printing**, **Parts** and **Manage**. A project's tabs **Project context** and **BOM** are now **Plan** and **Parts**. Older sections below use the earlier names.
- Settings has three tabs: **General**, **Workspace and people**, and **Exports and backup**.
- Dialogs keep a fixed top position. A request shows its actions first. **Prepare quote** is the main button until there is a quote.
- Lists keep import and export in one menu, the whole row opens the record, and tasks sort by due date with finished ones last. Phone lists are shorter and hide empty values.
- The demo notice is a small label in the top bar.

The owner then asked for a cleaner look, with ideas from similar apps.

- Colours in `web/style.css` each have one job: orange is the main action, green is the current place and progress, and a tinted label means a problem. The menu is light and shadows are gone. Keep to this when adding screens.
- The overview has **Needs your attention**: new and approved requests, failed prints that have no reprint, overdue tasks and low stock. It follows the overview choices in Settings. Overdue tasks do not repeat under **Coming up**.
- `RequestSteps` (`web/requests.tsx`) shows Sent, Review, Approved, Printing and Ready to the owner, friends and guests. Drafts and stopped requests show no line.
- `colourOf` (`web/ui.tsx`) turns a recorded colour name or hex code into a colour. It is an approximation, and a name it cannot match is drawn grey.
- The ideas came from Linear (quieter menu and lines), Spoolman (colour squares and level bars), Shopify (what needs attention first) and order tracking pages.

The owner still found it bland and too full of text, so the third pass draws the records.

- `web/pictures.tsx` holds every drawing. They are plain SVG made from recorded data, with no image files or new packages. They are hidden from screen readers, and the same facts are in words beside them.
- `ProjectCover` shows the cover photo, or an object for the project's category made of 16 printed layers. The solid layers are the share of tasks done.
- `Spool` winds a reel by the share of filament left. Broken lines mean the full weight is not recorded. The last few grams show as a thin ring, slightly larger than scale, so they can be seen.
- `Meter` is a bar against a real limit: stock against its minimum, BOM cover, and project spend against budget. A part without a minimum has no bar.
- The overview has a row of project cards, **Coming up** (14 days, and pressing a day filters its tasks) and a **Filament** shelf. **Filament and low stock** in Settings controls that shelf.
- Inventory lists filament on a shelf and everything else in a table. The project budget bar counts only purchases linked to a project.
- `scripts/demo-data.mjs` has three more sample reels and uses local dates, because UTC dates were a day early before 08:00 in Singapore.
- The ideas came from Bambu Handy (reels in their own colour), Spoolstock (reels drawn by the amount left) and Nielsen Norman Group (pictures help when they are large enough to tell items apart).
- Observed on the final code: `npm run verify` passed with 72 server tests and 52 browser tests, and the walkthrough passed 19 of 19 steps at both sizes. Every page and the main dialogs were viewed at both sizes, in light and dark; some of those views came before the last change to the reels' edge and thin ring. None of 1,158 pieces of text measured on ten pages was below the 4.5:1 contrast limit (3:1 for large text). Long names, a cover photo and empty and nearly empty reels were also viewed at 1440 and 320 pixels, and an over-budget project at 1440.

### Completed: requirement to part to supplier

This finishes the next step named in the assembly planning checkpoint.

- An unfilled requirement in **Project context** has **Choose stock part**. It shows the quantity required, unreserved stock, the amount still to buy and the part's recorded specifications. The owner judges whether the part is suitable.
- Confirming creates and links the BOM line in one transaction. A repeat returns the same line. An unassigned BOM line for that part is reused only if its quantity already matches; MakerHub never changes an existing BOM quantity. Stock is not reserved or ordered.
- **Compare suppliers** then opens the part's offers against that BOM line. **Compare offers** prices all of them for one quantity, including pack rounding, minimums and price breaks, and sorts by whole-order SGD total.
- Offers without an exchange rate, or beyond the order limits, stay visible at the end. Totals exclude shipping. **Use this offer** carries the quantity and rate into the existing estimate and confirmation.
- API: `POST projects/:id/requirements` accepts `specId`, `itemId` and `quantity`. `POST inventory/:id/compare-offers` is owner-only and writes nothing. This part needed no schema change.

### Completed: one purchase shared between projects

- An open purchase of a stock part used by two or more projects has a **Project split** panel. The owner enters each project's quantity; the rest is shown as **General stock**, so the parts always equal the ordered quantity.
- Each BOM line counts only its share as selected, ordered or received. The project's Purchases tab lists the order with that project's share.
- Estimated and actual SGD costs are divided by quantity in whole cents, and the parts add up to the total. Costs not entered stay unknown. Shipping is not divided.
- Receiving still adds the full quantity to stock once. A split does not reserve stock.
- The split is fixed after receipt or cancellation. Clear it before changing the purchase's part, project or BOM line, and reduce it before lowering the quantity. Quoted purchases can be split; their quote stays fixed.
- Giving one project the whole order restores an ordinary linked purchase. Existing purchases are unchanged.
- API: `POST purchases/:id/shares` takes `updatedAt` and `shares` (`bomId`, `quantity`), is owner-only and can be retried safely.
- Migration `013_purchase_shares.sql` adds one table and raises the SQLite schema to 13. Earlier releases refuse to open an upgraded workspace, so back up before upgrading.

### Completed: guest print requests

- **Print requests** has one request link per workspace. The owner can copy, replace or turn it off. Requests already sent can still be followed.
- The guest form takes a name, optional contact details and budget, and the existing request fields. Signed-in requesters also get the budget field.
- After sending, the page becomes the tracking page: status, quote, messages, files and cancellation. If an upload fails, the request stays a draft the owner cannot see until a file is added and sent.
- The owner sees the guest's name and contact details with a **Guest** label, and can issue a new tracking link. Review, approval and conversion are unchanged.
- API: `guest/form`, `guest/requests`, `guest/request`, `guest/files`, `guest/message`, `guest/submit` and `guest/cancel` take an `X-Guest-Key` header. The owner uses `workspaces/:id/guest-link` and `requests/:id/guest-link`. Limits are in [the security notes](SECURITY.md).
- Migration `014_guest_requests.sql` adds two tables and an internal guest account, and raises the SQLite schema to 14.

### Completed: quotes

- **Prepare quote** on a request starts from production cost, a fixed price or free, with optional labour (hourly or flat) and a discount (amount or percentage). A discount cannot take the price below zero. **Check price** previews it without saving.
- Production cost uses the print-job calculation. Without a filament weight and price it is unknown, and a production-cost quote is refused. Other blank costs count as zero.
- Sending sets the request to **Quoted**. The friend or guest uses **Accept quote**, which moves it to **Approved**. The owner can use **Record acceptance** with a note. A quote with nothing to pay is approved straight away. The owner still adds the job to the queue.
- Each quote is a numbered version and earlier ones are kept. Acceptance names a version, so a changed price needs accepting again. An unaccepted quote blocks approval through **Update review**. A request without a quote can still be approved there.
- The price is fixed once a print job exists. The job starts with the quote's cost figures, and the request shows estimated cost, actual cost and price together.
- **Settings** stores the usual labour rate, electricity rate and printer power.
- API: `requests/:id/quote`, `requests/:id/quote-preview` (owner), `requests/:id/accept` and `guest/accept`. `requests/:id/review` no longer takes a price or the **Quoted** status. Settings updates keep any field left out.
- Migration `015_request_quotes.sql` raises the SQLite schema to 15. It turns each earlier quote into a fixed price, not marked as accepted because that was never recorded.

### Completed: QA fixes and faster checks

- The split editor now shows each project's own need and states unreserved stock once. It used to take the same spare stock off every project.
- Supplier offers, estimates and purchase details show prices with a currency and at least two decimals, keeping extra decimals such as S$1.075. The remaining fixes are listed in [the QA checklist](QA.md).
- The dialog scroll bar is narrower because the owner's screenshot showed it touching the content. The widened scroll bar could not be reproduced in automated Chrome, so this needs a look on the owner's Mac.
- `npm run verify` runs lint, types, server tests, the build and browser tests together. Every browser test process starts its own demo on ports 4200 and up, with its own database. Most journeys sign in through the API, and three still use the form. The app's sign-in limit is unchanged.
- Failure screenshots and traces are written to `makerhub-browser-results` in the system's temporary folder, because the external drive slowed them down.
- More than five browser processes was slower on this Mac. [Imbue measured the same limit](https://github.com/imbue-ai/offload) on similar hardware. Its Offload tool goes further by copying the project to rented cloud machines, so it was not used.

### Verification

Run locally on the clean-up branch, with synthetic data:

| Check | Result |
| --- | --- |
| Lint, TypeScript and production build | Passed |
| Node tests | 72 passed, 18 of them for quotes |
| Desktop and mobile Chrome checks | 52 passed, including the project drawings, coming days and reels |
| QA steps scripted in Chrome at 1440 and 390 pixels wide | 19 of 19 at each size |
| Every page and the main dialogs, both sizes and themes | Inspected from screenshots; no page scrolls sideways |

The quote tests cover exact cents, unknown costs, hidden costs, old and repeated acceptance, free prints, retries, price locking, requester denial and existing quotes. Three earlier tests now send and accept a quote, because a review can no longer set a price.

The guest tests cover repeated submission, isolation between guests and from signed-in accounts, replaced and disabled links, drafts, file and rate limits, separate workspaces, restart and backup restore.

The splitting tests cover excess, repeated, unknown and wrong-part shares, a stale version, retries, exact cent totals, restart, repeated receipt, quoted and cancelled purchases, CSV export and requester denial. The old-schema migration test now inserts its BOM row directly, because the current BOM view reads the new table; its assertions are unchanged.

The requirement tests cover simultaneous confirmation, a stale quantity, an already used part, a mismatched BOM quantity, requester denial, missing and zero exchange rates, and orders beyond the stock limit. No real workshop data, supplier listing, hosted service or hardware was used.

### Limitations

- Choosing a part does not check it against the specification automatically.
- To replace a chosen part, set the BOM line to None in **Edit project allocation**, then choose again. The earlier BOM line stays until the owner changes it.
- Exchange rates are typed for each comparison and are not saved.
- Splitting covers one purchase of one part. An order containing several parts is still recorded as several purchases.
- Guest links only work on this computer until a deployment is approved. Guest names are unverified, and nobody is notified of a new request or reply.
- Unsent guest drafts are kept and count towards the guest limits. There is no cleanup.
- CSV export includes the split, but CSV import cannot create one.

### Next

1. The owner does the short check at the top of [the QA checklist](QA.md). Fix what they find, then ask before releasing 0.2.1.
2. Before opening a real workspace with this version, back it up. The schema goes up to 15 and earlier versions cannot open it afterwards.
3. Get the owner's approval of [the 0.3.0 plan](plans/0.3.0.md), then build it on a new branch.

## MakerHub 0.1.0 checkpoint

### Delivered

| Area | Local behaviour |
| --- | --- |
| Dashboard | Stored counts, overdue tasks, active project progress, manual print queue, outstanding purchases, pending requests and recorded spending. Dashboard sections and branding are configurable. |
| Projects and tasks | Editable projects, linked image covers, light project templates, list/cards/board views, subtasks, scheduling, milestones, research and progress fields. |
| Inventory, BOM and shopping | Locations and individual filament balances, stock movements, atomic reservations, fulfilled and remaining BOM quantities, selected/ordered/received purchase tracking, original supplier currencies and repeat-safe receipts. |
| Printing and requests | Per-copy manual cost input, batches by label, print statuses and reprint references. A separate requester session submits a model URL or file. The owner reviews, clarifies, quotes, approves and explicitly converts a request into one queued job. |
| Attachments | Target-scoped permissions, bounded uploads, SHA-256 integrity, duplicate blob reuse, versions, raster previews and recoverable trash. |
| Data exchange and recovery | CSV mapping, selected-row import, bounded undo, CSV exports, versioned task JSON, SQLite snapshot and isolated file-integrity-checked restore. |

### Phase 1 verification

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

## Phase 2 checkpoint

The Phase 2 implementation starts from `e96c62b`. Fresh Phase 1 lint, type checking, production build and 17 Node tests passed before changes.

- Personal workshop opens the same SQLite database and attachment paths as Phase 1. A synthetic schema-3 workspace retained its project ID, requester identity and existing stock reservation after migration. Additional workspaces have separate databases and blob roots with membership checks before selection and again after uploads. The owner can switch, edit, manage memberships, archive and restore. Version 2 backups include the workspace catalogue and every workshop, including archived ones. Version 1 backups remain readable.
- Project Context has editable decisions, constraints, research links, wiring/datasheet references, project and subassembly relationships and reusable component specifications. A specification can exist without a product. Linking an existing BOM line shows the stock part, available stock, reservation and shortage. Linked quantities must agree.
- Supplier offers store variants, SKU, minimum packs, price breaks and listing currency. Fixed-point quotes show pack count, stock units, subtotal, SGD estimate and unit cost. The owner confirms the shopping record. A repeat confirmation returns the same purchase, and the existing receipt posts the converted stock units just once. Projects that use one physical stock pool should share one workshop.
- See the [feature matrix](FEATURE_MATRIX.md) and [reference research](REFERENCE_RESEARCH.md) for outstanding Phase 2 requirements and exact upstream revisions.

The next vertical slice is private Pinduoduo screenshot evidence, a bounded local OCR provider, a structured review with explicit source text and unknown fields, and a confirmed shopping-list write. Reuse the specification and deterministic quote boundaries from this checkpoint. Screen recordings, external worker qualification, measured OCR accuracy, direct XLSX and Docker host qualification are still pending.

Checkpoint verification: `npm run check` passed with lint, TypeScript and production build. Twenty-three Node tests passed, including phase-one migration, workspace permissions and backup restoration, project requirement reuse, supplier precision and purchase receipt. Twenty Chrome checks passed across desktop and mobile, including archive/restore, context entry and a confirmed S$1.075-per-unit pack purchase. The source audit verified upstream files at pinned commits. OCR, a physical printer, GS65/GS66 and Docker were not run. The Phase 2 goal remains active.

## Screenshot purchase review

The first purchasing slice adds workspace-scoped screenshot intake, evidence deduplication and retention, a cancellable OCR queue, transcript fallback, structured edits and explicit purchase approval. Project context and fixed-point price calculations are used during review. An approved purchase links back to its screenshot review. Context export and validated import preview support a manual ChatGPT workflow.

The OCR benchmark recovered 15 of 16 checks on four synthetic Chinese/English fixtures. The missed speaker impedance remained blank. Apple Vision failed inside the shell sandbox and automatic approval review could not clear an unsandboxed retry due to a usage limit. The benchmark used optional local Tesseract.js 6.0.1. [Setup and benchmark](SHOPPING_ASSISTANT.md)

The current lint, TypeScript and production build passed. All 28 Node tests and 22 desktop/mobile browser checks passed. The browser suite exercised screenshot upload, transcript extraction, context export, owner approval and reopening the source review from Purchases. The Node suite covers cancellation and retries, unknown ratings, duplicate and unauthorised images, and approval idempotency. A separate HTTP smoke passed with the actual Tesseract worker active. Next extend one workflow at a time, starting with bounded recording frames, an optional GS66 vision worker and comparison against representative captures. The Phase 2 goal remains active.

## Phase 2 recording evidence checkpoint

The Shopping assistant accepts a short recording and samples up to six distinct frames before upload. One original and timestamped frames are saved privately in the active workshop. Replaying the selection after an interrupted frame upload preserves the saved original and skips duplicate frames. Removing the original keeps the sampled screenshots available for review. The buyer still initiates analysis and explicitly approves any purchase.

Sampling runs in the browser to exercise the complete local workflow without installing a video runtime on the server. The API enforces the original's byte and storage limits and binds frame uploads to the exact recording. Video duration, decoding and frame selection are checked by the browser. The clip used for testing is a generated MP4 containing the speaker and push-button screenshot fixtures.

Lint, TypeScript, production build and all 29 Node tests passed. All 24 desktop/mobile Chrome checks passed, followed by a two-viewport check that also interrupted and resumed the frame upload. These checks used synthetic files and local storage. GS65 server-side extraction, physical iOS share and codec qualification, GS66 vision, PaddleOCR comparison and the remaining P2 work are open.

## Phase 2 optional vision checkpoint

The owner can explicitly send one selected screenshot or recording frame to a trusted Ollama listener on loopback. The adapter targets `qwen3.5:9b`, validates the structured response and uses the regular purchase review and deterministic quote. OCR remains independent. An offline probe leaves the job queued across restarts. Cancellation, a deadline, three total OCR or vision analysis attempts per review, and manual edits are supported.

Local native setup and the proposed restricted GS65-to-GS66 forward are in [Shopping assistant](SHOPPING_ASSISTANT.md). The production configuration remains disabled by default. The desktop/mobile test stub served the speaker fixture and the Node HTTP tests exercised offline restart and malformed or cancelled output. These tests did not run Qwen, use real listing evidence or change SSH configuration. Filament and model improvements are the next local product work. Physical qualification, authentication preparation, Docker execution and extended imports remain pending.

Final verification passed lint, TypeScript and the production build, 31 Node tests and 26 Playwright checks on desktop and mobile Chrome.


## Phase 2 OCR comparison and iPhone handoff

The repeatable local benchmark used the same four synthetic captures for Tesseract.js and PaddleOCR. Tesseract.js passed 15 of 16 at 364–448 ms per cold process. PP-OCRv5 mobile passed all 16, including the speaker impedance, at 1,918–2,356 ms per cold process. These are Apple Silicon measurements. MakerHub keeps its Tesseract runtime option and its manual flow. The Paddle dependencies and model files were isolated from the app. The PWA Share Target issue and iPhone Shortcuts capabilities were reviewed. The normal upload is available, and physical iPhone handoff remains unverified. [Benchmark and capture notes](SHOPPING_ASSISTANT.md)

The next local increment can add manufacturer, tare and purchase-cost metadata to existing gram-based stock and link measured print consumption to the transactional inventory ledger. Keep nominal grams, available grams and recorded usage distinct. Use explicit owner actions for weighing and consumption. Model catalogue tags, collections and bounded 3D previews follow as separate work.

## Phase 2 filament checkpoint

Spools use the existing gram-based inventory record. Optional manufacturer, nominal filament weight, empty spool weight and SGD purchase price preserve older parts. The stock page calculates cost per gram, and the print editor can apply that rate to its estimate. Scale readings subtract the empty spool weight and post a stock adjustment against the current record version. Remaining and unreserved grams appear separately.

An owner can record whole-gram usage for a completed or failed print with an assigned spool. That transaction updates actual job grams and links one existing stock ledger movement to the print. It preserves other reservations and returns the same receipt on retry. A later weight reconciliation remains a stock adjustment. Separate estimates continue to use their saved inputs. This increment has no multi-spool job or printer control.

Lint, TypeScript and production build passed. All 32 Node tests and 28 desktop/mobile Playwright checks passed. The initial browser fixture selected a required input by literal label and timed out. The textbox's accessible name worked in a two-viewport recheck and the final full run. The Node fixture covered an invalid scale reading, reserved grams, authorisation, concurrent retries, fixed usage and restart persistence. Both browser layouts showed the 430 g weighed balance and the 350 g balance after an 80 g print.

Continue with the model catalogue. Reuse the scoped file checksums, versions, download, raster thumbnails and backup protections. Existing attachment targets are enumerated in the SQLite schema; preserve existing file identifiers and memberships when adding a model target. Model tags, collections, source and licence, and a bounded preview for supported file formats are still open. The broader P2 work also includes prepared Supabase authentication, extended import/export and authorised Docker/host qualification. Keep external services and physical equipment untouched while working locally.


## Phase 2 model library checkpoint

The owner can add models with tags, collection labels, source, licence and a remix parent. Library filters use those labels. Existing attachment versions, checksums and recoverable trash also apply to model files. Identical geometry also attached to another model in this workshop is identified by SHA-256. Models link to existing print jobs or prefill a new job.

The interactive preview reads ASCII and binary STL in the browser. The preview accepts up to 4 MiB and 50,000 triangles and draws a sample of up to 5,000 in denser models. The original remains available for download. An owner can save the current camera view or choose an attached image as a thumbnail. 3MF, OBJ, STEP and design source files use the existing attachment workflow. The catalogue keeps remix ancestry acyclic and restricts selected thumbnails to images attached to the same model.

The migration copies existing files with their identifiers, target, version and trash state. A Phase 1 fixture with an existing attachment exercised the migration. New Node tests exercised scoped duplicate detection, requester denial, remix cycles, print links, thumbnail visibility and backup restoration. Desktop and mobile Chrome checks created a model, uploaded a synthetic STL, verified changed canvas pixels after rotation, saved a thumbnail, filtered the library and created a linked job. An intermediate browser run found an ambiguous version selector. The corrected run uses the attachment row text.

Qualification passed lint, TypeScript, the production build, 36 Node tests and 30 desktop/mobile Chrome checks. The P2S research records the supported local handoff through Bambu Studio. Continue with the approved local/test authentication preparation and preserve the local owner session and invitation-based requester defaults.

## Phase 2 requester authentication checkpoint

The owner creates email-bound requester invitations in Workspace access when the loopback Supabase adapter is configured. The signup, verification, email sign-in, recovery and profile screens use existing MakerHub form patterns. Provider readiness gates Google and optional Apple. A staged OAuth callback waits for same-origin confirmation before issuing a session, so an existing local owner session retains precedence. Confirmed provider subjects map to requester membership only. Password recovery revokes the requester's MakerHub sessions.

Verification passed lint, TypeScript and the production build, 38 Node tests and 34 desktop/mobile Chrome checks. The local Auth fixture exercised email verification, password recovery, profile updates, isolation, provider outage and a browser-bound Google PKCE exchange. The complete Google browser flow also used the fixture. An actual Supabase CLI stack, Mailpit delivery, real OAuth providers and public portal qualification remain open. Phase 2 continues with workbook import and extended export. [Local test procedure](CLOUD.md#requester-authentication-preparation)

## Phase 2 workbook import checkpoint

The workbook picker reads XLSX locally in a bounded browser worker and lets owners choose a worksheet and header row. Known planner layouts suggest labels and opening grams. The selected data enters the existing editable, mapped preview. Duplicate detection, selected-row import and transactional undo follow the regular CSV path. The synthetic fixture is a small two-sheet workbook. Model metadata CSV and spool and print export fields extend the existing export surfaces.

Lint, TypeScript, production build, 41 Node tests and 36 desktop/mobile Chrome checks passed. Both browser sizes opened the synthetic print worksheet, identified a duplicate, imported one row and undid it. The original private workbook was unavailable for a live migration trial. The Docker build context now includes the STL and workbook modules used by the front end. Container execution remains a separate qualification.

## Phase 2 Compose and recovery checkpoint

Both `96b137d` and `90ad365` built in an isolated Ubuntu 24.04 ARM64 guest. The Compose rehearsal restarted the prior image, backed up its stopped workspace, restored twice, trialled the candidate, upgraded the original named volume from SQLite schema 10 to 12, and started the prior image on the independent schema-10 restore. The accounts, workshop membership, project IDs, private file and reserved stock remained intact. Restored copies rejected the old session. The runtime checks verified health, UID 1000, loopback port, read-only root and dropped capabilities. The new workbook worker was present in the image. An initial fixture confused unreserved stock with shortage. The corrected run verified both the reservation and the zero shortage, which includes the part's available stock.

See the [deployment procedure](DEPLOYMENT.md). Qualification used synthetic data and a local guest. Native GS65 qualification and real workshop data migration remain separate.

## Phase 2 local Supabase Auth qualification

Desktop and mobile Chrome completed invite-based requester enrolment and password recovery against Supabase CLI 3.8.0 with GoTrue 2.200.0, PostgreSQL 17.12 and Mailpit 1.31.3. Both received real local email codes. The run verified rejection of the wrong code, restricted requester screens, profile editing, session revocation, old-password rejection and new-password sign-in. The template fallback during setup came from unreadable synthetic HTML files in Kong. Making only the two static templates readable fixed delivery. Stopping GoTrue also confirmed that local owner sign-in and inventory stayed available. See the [local Auth procedure](CLOUD.md#local-supabase-test-setup).

These checks used synthetic accounts. Real OAuth providers and a public requester portal remain separate. The previous 41 Node tests and 36 compiled browser checks exercised the same source before this documentation checkpoint.

## Phase 2 assembly material planning checkpoint

From a child project's **Edit context** form, link the parent and enter the copies per parent assembly. The parent's **Assembly material plan** groups nested BOM quantities by inventory part and accounts separately for actual issues, stock reserved within the assembly and unreserved stock. Existing stock and ledger movements each count once. Unselected specifications stay separate. Existing links default to one copy and still use one parent per child. The plan is an owner-only read within the selected workspace.

Lint, TypeScript, production build, 43 Node tests and 38 desktop/mobile Chrome checks passed. The Node fixture exercised a three-level assembly, a legacy quantity default, inside and outside reservations, issued stock, oversized quantities, workspace isolation and CSV import and undo. The early browser attempts hit a sandbox launch restriction and an incorrect test selector for project cards. The corrected two-viewport check and final full run passed. Both layouts were inspected. The SQLite schema remains 12.

Selecting a canonical inventory part from an unfilled requirement and comparing alternate suppliers still require separate steps. The next local work can connect those decisions to the existing stock and purchasing workflows. Real Qwen accuracy, iPhone handoff, the original workbook and physical or hosted integrations have their own qualification boundaries.
