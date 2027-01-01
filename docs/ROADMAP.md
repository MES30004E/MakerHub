# MakerHub roadmap

Every planned feature, sorted into versions. The first version not yet released is the current one. [The feature matrix](FEATURE_MATRIX.md) records detailed status and evidence.

## How each version works

1. **Choose.** The owner and the agent confirm the features for the version and settle open questions. Nothing is added after building starts, except fixes.
2. **Build.** The agent builds and tests those features and updates the documents.
3. **Automated checks.** Every check in [AGENTS.md](../AGENTS.md) passes.
4. **QA.** The agent works through [the QA checklist](QA.md) in a real browser at desktop and phone sizes, looks at every screen and fixes what it finds. The owner then does the short check at the top of the checklist and reports problems.
5. **Fix and repeat.** The agent fixes what QA found, commits and pushes each verified checkpoint on the working branch, and leaves the owner a short check.
6. **Release.** With the owner's go-ahead, the version number is raised, the work is committed, merged into `main` and tagged.
7. **Discuss.** New ideas go into this file, the order is reviewed and the next version starts.

QA problems are sorted like this:

| Level | Meaning | When it is fixed |
| --- | --- | --- |
| Blocker | Wrong money or stock, lost data, someone sees what they should not, or a main task cannot be finished | Before release |
| Normal | Something is wrong or confusing, but there is a way round it | Before release if small, otherwise the next version |
| Idea | Works as designed, but could be better | Discussed when choosing the next version |

## Versions

The order puts work first if it finishes something already started, is needed by later versions, or carries the most risk. The owner can reorder it at any **Choose** step.

| Version | Goal | Status |
| --- | --- | --- |
| 0.2.0 | Buy parts for projects, and take and price requests from friends | Released on 30 December 2026 |
| 0.2.1 | Tidier, easier to use screens | Released in 0.6.0 |
| 0.3.0 | Finish a friend's order, and add your own pictures | Released in 0.6.0 |
| 0.4.0 | Run MakerHub on the GS65, online, with real data | Released in 0.6.0. Online since 31 December 2026. The owner tested a passkey and a guest request. Real data and a second backup place are pending. |
| 0.5.0 | Open the design and slicing tools from MakerHub | Released in 0.6.0. The owner has FreeCAD and Bambu Studio working inside the page. Files move between them and MakerHub. NAS access and the P2S connection are pending. |
| 0.6.0 | Let friends reach it from their own devices | Released on 2 January 2027, with everything built since 0.2.0. Recovery email needs a sender. Friends without IPv6 and friends' own accounts are left for a later version. |
| 0.7.0 | Deeper stock and project tracking | Planned |

### 0.2.0: Parts, requests and quotes

1. Choose a stock part for a project requirement and compare its suppliers.
2. Split one purchase between projects.
3. Guest print requests without an account.
4. Quotes with optional labour, discounts, free prints and acceptance.

### 0.2.1: Tidier screens

No database change. The friend request link moved from the bottom of Settings to the top of Print requests, the menu is grouped by job, and crowded screens were simplified. The overview shows what needs attention and the next 14 days. Projects are drawn as objects that fill up as tasks are finished, filament as reels in its colour with the amount left, and stock and budgets as bars against their limits.

### 0.3.0: Payment, handover and pictures

Built and tested locally. [The plan](plans/0.3.0.md) has the design.

1. **Manual payment records.** Record PayNow or cash payments, deposits, refunds and outstanding balances. Friends see their own balance. MakerHub does not take payments.
2. **Completion photos.** The owner chooses which photos of a finished print the friend can see.
3. **Your own pictures.** Add a photo or paste a screenshot for a project, a stock part, a part a project needs and a component specification. They show in lists, cards and details instead of the drawing. Added by the owner before building started.

The owner chose visible balances and refunds. Ideas left for later: PayNow details in Settings, and friends marking a payment as sent.

### 0.4.0: Real use on the GS65

MakerHub is online on the GS65. The owner fetched a first backup copy to the Mac on 1 January 2027, and it restored there. `gs65.sh rehearse` practised a restore on the GS65 on 2 January 2027 and passed, with an empty workshop. Run it again once real records are in. An automatic off-server copy is still pending.

1. Put MakerHub online from the GS65 over IPv6 with HTTPS, sharing the web server already there. The owner chose on 31 December 2026 to put their own sign-in online too. The app changes and [scripts](DEPLOYMENT.md#online-from-the-gs65) are built, and the owner ran them on 31 December 2026. [The practice restore](DEPLOYMENT.md#practise-a-restore-on-the-gs65) passed there on 2 January 2027.
   - Passkeys, recovery codes and the change-password form are in the GS65 build. The owner confirmed passkey sign-in. The owner also sent a test request, rejected it from the workshop and saw **Rejected** on the tracker.
   - Owner-only Google sign-in is configured on the GS65. Linking and signing in again succeeded against Google's Personal mode in desktop Chrome. A mobile-data check is pending. [Setup guide](DEPLOYMENT.md#owner-google-sign-in)
2. Import the original private workbook. **Needs the owner's file.**
3. Move real workshop data. **Needs approval.** The importer was tried on the GS65 on 2 January 2027 with the starter projects, which were then removed. The owner is still testing.
4. A second copy of the backups away from the GS65, on the Synology NAS once it can be reached. The daily backup is part of the scripts, but it stays on the same disk. The owner confirmed on 1 January 2027 that the NAS is on the same network. Until then the owner can [fetch the newest backup to the Mac](DEPLOYMENT.md#a-copy-of-the-newest-backup-on-the-mac), which also practises a restore. [The NAS plan](plans/nas-backup.md) is on hold until someone with administrator access to the NAS, believed to be a DS223j, can prepare it. **Needs approval.**
5. Show server storage and backup age on the dashboard, using real readings only. Installed on the GS65. The owner's check of the values is pending.
6. Fix the default Projects view so archived projects stay out of the way. Make project actions available by right-click and from a visible options button that works by touch and keyboard. Installed on the GS65.
7. **Refurbish the friends' request page.** Make the form and the tracking page more visual and easier to fill in. Installed on the GS65. The request is drawn in its own colours as the friend fills it in, optional questions are folded away, and messages read like a chat.

To settle before real data goes in: where the second copy of the backups is kept.

### 0.5.0: Workshop applications

1. **Applications page.** Installed on the GS65. Onshape opens its own site. The Blender card points to the app on the Mac and MakerHub's model library.
2. **Onshape links.** Attach up to 20 Onshape document links to a project. Installed on the GS65. Onshape opens in a separate tab because it refuses to be framed.
3. **Streaming.** FreeCAD and Bambu Studio open [inside MakerHub](DEPLOYMENT.md#freecad-and-bambu-studio-inside-makerhub), each at its own address in front of the DuckDNS name, guarded by the MakerHub sign-in. The owner asked for this on 1 January 2027 in place of the SSH tunnel, and for a FreeCAD window that cannot be closed or minimised. They use pinned [LinuxServer Bambu Studio](https://docs.linuxserver.io/images/docker-bambustudio/) and [FreeCAD](https://docs.linuxserver.io/images/docker-freecad/) images. Installed on the GS65 on 1 January 2027, and the owner confirmed both applications work there. **Close web page**, which returns from a link Bambu Studio opened, and the window lock were checked there too. P2S connectivity waits until the owner has set up the printer, a P2S Combo.
4. **Shared folder.** MakerHub, FreeCAD and Bambu Studio share one restricted folder. The owner sends an attachment to it, and brings a saved design or sliced file back, without downloading. Installed on the GS65 and checked there with a real slice. A direct connection to NAS storage is pending. **Needs approval.**
5. **Slicer results.** Preview time and filament weight from a Bambu Studio sliced 3MF in the print-job and quote forms. Choose one plate or all sliced plates and enter the number of copies they produce. Confirm the per-copy figures before applying them. A queued job starts with the quote's estimates and source. Checked on the GS65 with a real Bambu Studio export.

### 0.6.0: Friends online

Version 0.4.0 lets friends with IPv6 reach the request form on the GS65. This version is for friends without IPv6 and friends who want an account. [The portal notes](CLOUD.md) describe what guests change there.

Version 0.6.0 was released on 2 January 2027 with items 4 to 8. Items 1 to 3 are still to be built.

1. **A way in for friends without IPv6, at the same address.** The owner's home connection has no public IPv4 address, and the owner wants to keep the DuckDNS names. That rules out Tailscale Funnel, which [only uses `ts.net` names](https://tailscale.com/docs/features/tailscale-funnel). The choice is a small server with a public IPv4 address that passes port 443 to the GS65 over Tailscale. HTTPS stays on the GS65, so the relay cannot read traffic, and IPv6 visitors still connect directly. It can serve every site on the GS65. **Needs approval, and an account the owner creates.**
   - First candidate: [Oracle Cloud's Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) server. It includes one public IPv4 address, up to 50 Mbps on the small shape and 10 TB out a month. It must be made in the account's home region, so choose Singapore at sign-up. Capacity can run out.
   - Main risk: Oracle may take back free servers it counts as idle, and a quiet relay fits that description. Settle this before relying on it, and compare a cheap paid server.
   - The relay must pass on each visitor's real address with the PROXY protocol, and Caddy must accept it only from the relay. Otherwise everyone on IPv4 shares one sign-in lock and one request limit.
   - The GS65's DuckDNS job clears the IPv4 address on its first run. It must set the relay's address instead, for each name.
   - The public request portal with hosted Supabase stays a later option, for when the GS65 is off.
2. Real Google or Apple sign-in for friends who want an account. **Needs approval.**
3. **Named accounts and existing requests.** Give the owner a named identity while preserving workshop access. Let friends attach an existing guest request to their own signed-in account using evidence they control that request, such as its current tracking link. Keep its quote, messages and status history. Agree the transfer rules before moving real requests.
4. **My requests.** Installed on the GS65 on 1 January 2027. **My requests** sits beside the theme toggle on the request form. Friends can sign in at `/request` with their username and six-digit PIN from another device, add an older print from its tracking link, or link a temporary list to their existing PIN. The live sign-in form was checked in Chrome. Item 3 can later attach this list to an account.
5. **Welcome tour.** Installed on the GS65 on 2 January 2027. A card walks through the real pages on an account's first sign-in, with different steps for owners and friends. It can be skipped, and **Take the tour** in the menu starts it again. Accounts that existed before the update are offered it once too.
6. **Notifications.** Installed on the GS65 on 2 January 2027, for the owner. The owner confirmed a test pop-up from the live site on their Mac. Each device is switched on in **Settings → Notifications** and hears about a new request, a friend's reply or an accepted price. Friends can turn on their own, for a question or message, a price, and a finished print. Installed on the GS65 on 2 January 2027. A question reached the friend's side in a live test that day. A friend's own phone is still to be tried.
7. **Home screen.** Installed on the GS65 on 2 January 2027. MakerHub can be added to a phone's home screen and opens full screen. It is the same website, not a separate app. A friend's page opens **My requests**. iPhones and iPads only allow notifications this way.
8. **Recovery email.** Local username/password accounts can verify a recovery address and receive their username and a one-use password reset link. Standard SMTP lets the workshop choose its sender. Installed on the GS65. Live delivery needs the owner to set up a sender.

The owner has authorised Git pushes for verified checkpoints. Deployments, paid services and new public endpoints need approval. If MakerHub takes paid orders, check GitHub Pages' limits on commercial sites before hosting the portal there.

### 0.7.0: Stock and projects

Can be built and tested locally. Any item can move earlier if it becomes useful sooner.

1. Compare a supplier's current offer with earlier purchase prices.
2. Suggest stock parts that match a requirement, using recorded values only and leaving the choice to the owner.
3. Extend inventory with hierarchical locations, lots, QR or barcode labels and scanning, and bulk edits.
4. Reuse one subassembly under several parent projects.
5. Add milestone templates and fuller project activity and expense tracking.
6. Show how many copies of a project the current stock can build, as Part-DB and InvenTree do.
7. Search parts by specification, such as voltage or size.
8. Reserve an approved alternative when the first-choice part is short.
9. Group compatible print requests into one batch.
10. Show spools grouped by where they are stored, as Spoolman does.
11. Use several spools in one print job, with stock taken from each.
12. Register a free Openverse key for more photo searches a day. It needs an account.
13. Make project pictures with an image generator. It needs a paid service, so the owner decides first.
14. **Project removal and request history.** Deleting a project is built, brought forward from this version at the owner's request. Clearing requests into History, moving them back and deleting them is built too, and installed on the GS65. A cleared request keeps its messages, quotes, payments and tracking link. A request with payment records can be cleared but not deleted.
15. **Record options.** Print requests now have the same right-click menu and options button as projects (`web/record-menu.tsx`). Extend it to the other lists.

## Not in a version yet

These wait for a decision or a device. Review them when choosing a version.

**Undecided**

- **Project requests.** Friends ask for CAD, electronics or repair work, which can become a project. The owner has not decided whether to include this.
- A rough price shown to friends before they send a request. It would need the owner's rules, because the weight is unknown until the model is sliced.
- Sharing one stock balance between workspaces.
- Alerts when a print finishes or fails.
- Automatic print history, matched to the print queue and friends' requests.
- Automatic filament deduction where the printer's data is reliable. Stock changes currently need an explicit owner action, so this would need a rule change.
- A printer maintenance and usage log. Manual entry would not need printer access.
- Print failure detection with local AI on the GS66.

The printer items, apart from a manual log, need MakerHub to read data from the P2S. Streaming Bambu Studio does not provide that by itself, so printer access must be approved and tested first.

**Needs the owner or a device**

- Check iPhone screenshot sharing and recording formats.
- Measure Qwen vision accuracy on representative captures.
- The GS66 vision worker connection. It also needs approval.

**Only if needed later**

- Stripe-hosted Checkout, if manual payment records stop being enough. MakerHub must never handle card details, and only a verified webhook may mark a payment as received. Check Stripe's current age rules first: an owner under 18 may need a guardian involved. Needs approval.
- Live Notionary synchronisation. Needs approval.

## Decided against

- **A MakerHub printer dashboard.** Bambu Studio will handle printer monitoring and control.
- **A built-in CAD editor.** Use FreeCAD, or link to Onshape documents from a project. Onshape's Free plan makes documents public, and its [Student plan](https://www.onshape.com/en/education/plans) is for educational purposes only, so check the terms before using it for paid work.
