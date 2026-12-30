# QA checklist: 0.2.1

This version tidies the screens and draws the workshop from its records: projects, filament, stock and the coming days. The agent walked sections 1 to 4 on 31 December 2026, in Chrome at 1440 and 390 pixels wide with made-up records, and all 19 scripted steps passed at both sizes. It also looked at every page and the main dialogs in the light and dark themes.

## Your short check

These are the parts only you can judge. They take a few minutes.

- [ ] Open **Print requests** and use **Create request link**, then **See what friends see**. Is it easy to find, and would a friend understand the form?
- [ ] Look at the **Overview**. Does it still feel like a wall of text? Does **Needs your attention** list the right things first?
- [ ] Look at the project drawings. Is it clear that they fill up from the bottom as tasks are finished? A cover photo replaces the drawing.
- [ ] In **Coming up**, press a marked day. Only that day's tasks are listed. Press it again to see them all.
- [ ] Go through the menu. Is everything in the group where you would look for it?
- [ ] Open a project and switch between its tabs, then open a request. Does anything still jump, feel crowded or look out of place?
- [ ] Follow a request as a friend. Does the line from **Sent** to **Ready** make its progress clear?
- [ ] In **Inventory** and **Print queue**, do the reel colours look close enough to your real filament? A reel drawn with broken lines has no full weight recorded, so MakerHub does not guess how much is left.

## Start

```sh
npm run build
npm run demo
```

Open [http://127.0.0.1:4181](http://127.0.0.1:4181) and sign in as `owner` with the password shown in the terminal. The demo uses made-up records and never touches your workshop. Stopping it deletes everything entered, so finish a section before stopping.

Use a private browser window for the friend or guest, so both stay signed in. Do section 2 or 3 again with a phone-sized window.

## 1. Parts and purchases

- [ ] In **Projects**, open **Workshop storage wall**, then **Plan**, and add a **New specification** with quantity 1. Use **Choose stock part** on it and pick **Digital temperature sensor**. The part appears on the project's BOM and stock does not change.
- [ ] In the supplier panel that opens, add two supplier offers with different pack sizes, then use **Compare offers**. The cheapest whole order is listed first.
- [ ] Open **Sensor enclosure**, then **Parts**, and add **M3 × 12 socket screw** with 6 required.
- [ ] In **Purchases**, open **M3 fastener refill** and use **Split between projects**: 14 for the storage wall and 6 for the enclosure. The editor says 13 and 6 screws are still needed and that 3 unreserved screws can cover part of that. The estimates show S$2.87 and S$1.23.
- [ ] Use **Mark received**. **Inventory** shows 23 screws available and 5 reserved, 28 in total, and the split can no longer be edited.

## 2. A friend with an account

- [ ] As `owner`, open **Print requests**, then **Headphone stand bracket** (2 copies), and use **Prepare quote** with:

  | Field | Value |
  | --- | --- |
  | Starting price | Production cost |
  | Filament per copy | 60 g |
  | Filament price | S$20 per kg |
  | Consumables | S$0.60 |
  | Labour or design | Hourly, 1 hour at S$10 |
  | Discount | Amount, S$3 |

- [ ] **Check price** shows a total of S$10.00 and an estimated production cost of S$3.00. Send it. The request changes to **Quoted** and cannot be added to the print queue yet.
- [ ] As `friend`, in the private window, open the request. The total and the lines behind it are clear, and **Accept quote** is there. Do not accept yet.
- [ ] As `owner`, use **Change quote** to send a different price. As `friend`, without refreshing, use **Accept quote**. It is refused, and the new price appears.
- [ ] As `friend`, accept the new price. As `owner`, reopen the request. It is **Approved** and can be added to the print queue.
- [ ] Add it to the queue, then reopen the request. **Cost and price** is shown and the quote can no longer be changed.

## 3. A guest without an account

- [ ] As `owner`, in **Print requests**, use **Create request link**. Open the link in the private window.
- [ ] Send a request with a name, a budget and a model link. The tracking page opens.
- [ ] As `owner`, find the request, marked **Guest**. Send a **Fixed price** quote with some production costs filled in. The guest sees the price and none of the costs.
- [ ] Use **Record acceptance** with a note, as if the friend agreed in a chat. The request changes to **Approved**.
- [ ] Send a second guest request and quote it as **Free**. It is approved without the guest accepting.
- [ ] Use **New tracking link** on a guest request. The old link stops working and the new one opens the request.

## 4. Settings

- [ ] Save a usual labour rate, electricity rate and printer power. They are filled in when you prepare a first quote for a request.
- [ ] Members and invitations are under **Workspace and people**. Downloads are under **Exports and backup**.

## Found and fixed

| Problem | Level |
| --- | --- |
| The friend request link was at the bottom of Settings, and Print requests did not mention it | Normal |
| The menu had twelve items in groups called Workspace and Workshop | Normal |
| Dialogs were centred, so they jumped when a tab changed their height | Normal |
| The overview counted low stock twice and showed a printer box with no information | Normal |
| Import and export buttons competed with the main button on every list | Normal |
| Settings was one long page with several save buttons | Normal |
| On a phone, the project filters shrank to one letter | Normal |
| Much of the text was 10 to 12 pixels high | Normal |

The second pass, on 31 December 2026, changed the look:

| Problem | Level |
| --- | --- |
| The dark menu was the strongest thing on every page | Normal |
| Orange marked links, progress and buttons, so the main action did not stand out | Normal |
| Every status had a coloured box, so real problems did not stand out | Normal |
| Overdue tasks, new requests and low stock were spread over three places on the overview | Normal |
| Friends saw a status word but not how far their request had come | Normal |

The third pass, on 31 December 2026, replaced text with pictures:

| Problem | Level |
| --- | --- |
| The screens were still mostly text, with nothing to tell projects or filament apart at a glance | Normal |
| Stock, budgets and parts needed were numbers with no sense of how close they were to a limit | Normal |
| A nearly empty reel looked completely empty | Normal |
| White filament could not be seen on the light reel, or grey on the dark one | Normal |
| Between midnight and 08:00 in Singapore, the demo's sample deadlines were a day early | Normal |
| The browser tab had no icon | Normal |

## Report

Copy this for each problem and send it to the agent. A screenshot helps.

```text
Section and step:
What I did:
What I expected:
What happened:
Level: Blocker, Normal or Idea
```

Version 0.2.0 was released locally on 30 December 2026. Problems found in this check are fixed before 0.2.1 is released.
