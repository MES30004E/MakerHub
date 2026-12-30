# QA checklist: 0.2.0

The agent worked through every step below on 30 December 2026, in Chrome at 1440 and 390 pixels wide, using made-up records. All steps now give the expected results. What it found and fixed is listed at the end.

## Your short check

These are the parts only you can judge. They take a few minutes.

- [ ] Compare two supplier offers for a part (section 1). Is it clear which one to buy, and does the scroll bar stay clear of the content?
- [ ] Prepare a quote for the headphone stand (section 2). Are these the costs you would really use?
- [ ] Open a guest link in a phone-sized window (section 3). Would a friend understand it without help?

## Start

```sh
npm run build
npm run demo
```

Open [http://127.0.0.1:4181](http://127.0.0.1:4181) and sign in as `owner` with the password shown in the terminal. The demo uses made-up records and never touches your workshop. Stopping it deletes everything entered, so finish a section before stopping.

Use a private browser window for the friend or guest, so both stay signed in. Do section 2 or 3 again with a phone-sized window.

## 1. Parts and purchases

- [ ] In **Projects**, open **Workshop storage wall**, then **Project context**, and add a **New specification** with quantity 1. Use **Choose stock part** on it and pick **Digital temperature sensor**. The part appears on the project's BOM and stock does not change.
- [ ] In the supplier panel that opens, add two supplier offers with different pack sizes, then use **Compare offers**. The cheapest whole order is listed first.
- [ ] Open **Sensor enclosure**, then **BOM**, and add **M3 × 12 socket screw** with 6 required.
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

- [ ] As `owner`, in **Settings**, use **Create request link**. Open the link in the private window.
- [ ] Send a request with a name, a budget and a model link. The tracking page opens.
- [ ] As `owner`, find the request, marked **Guest**. Send a **Fixed price** quote with some production costs filled in. The guest sees the price and none of the costs.
- [ ] Use **Record acceptance** with a note, as if the friend agreed in a chat. The request changes to **Approved**.
- [ ] Send a second guest request and quote it as **Free**. It is approved without the guest accepting.
- [ ] Use **New tracking link** on a guest request. The old link stops working and the new one opens the request.

## 4. Settings

- [ ] Save a usual labour rate, electricity rate and printer power. They are filled in when you prepare a first quote for a request.

## Found and fixed

| Problem | Level |
| --- | --- |
| The split editor took the same spare stock off every project's need, so the needs added up to too little | Normal |
| Supplier and purchase prices had no consistent format, such as "4" or "SGD 4" | Normal |
| Text said "1 units" and "1 packs" | Normal |
| Settings had two different fields called **Workspace name**. One is now **App name** | Normal |
| A record with no files said "No matching attachments" | Normal |
| The dialog scroll bar touched the content in the owner's screenshot. It is now narrower, which needs a look on the owner's Mac | Normal |
| Some buttons and headings were spaced unevenly | Normal |
| This checklist expected one stock figure of 28, but the app shows available and reserved separately | Checklist |

## Report

Copy this for each problem and send it to the agent. A screenshot helps.

```text
Section and step:
What I did:
What I expected:
What happened:
Level: Blocker, Normal or Idea
```

Version 0.2.0 was released locally on 30 December 2026. Problems found later go into the next version, or a 0.2.1 fix if they are blockers.
