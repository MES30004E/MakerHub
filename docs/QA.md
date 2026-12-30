# QA checklist: 0.3.0

This version adds payment records, photos of finished prints and your own pictures. The agent walked sections 1 to 3 on 31 December 2026, in Chrome at 1440 and 390 pixels wide with made-up records. All 17 scripted steps passed at both sizes, and so did the 19 steps from version 0.2.1. It also looked at every changed screen at both sizes, in light and dark on the phone and light on the desktop.

## Your short check

These are the parts only you can judge. They take a few minutes.

- [ ] Add a real photo from your phone or camera to a project and to a part. Does it look right in the cards and lists?
- [ ] Take a screenshot, open **Add picture** on something and paste it. Is it quicker than saving a file first?
- [ ] Open **Cable clips** in **Print requests**. Is it clear at a glance what is paid and what is still owed?
- [ ] Look at the same request as `friend`. Are you happy with everything they can see?
- [ ] Share a photo, then stop sharing it. Was it always clear who could see it?

## Start

```sh
npm run build
npm run demo
```

Open [http://127.0.0.1:4181](http://127.0.0.1:4181) and sign in as `owner` with the password shown in the terminal. The demo uses made-up records and never touches your workshop. Stopping it deletes everything entered, so finish a section before stopping. A demo that was already running must be restarted to get this version.

Use a private browser window for `friend`, so both stay signed in. Do each section again with a phone-sized window.

## 1. Payments

- [ ] As `owner`, open **Print requests**. **Cable clips** shows S$12.00 with S$7.00 to pay. Choose **Money owed** in the filter. Only **Cable clips** is listed.
- [ ] Open it and use **Record payment**. The amount starts at 7. Change it to 8, choose **Cash**, add a private note and save. The panel says **Overpaid by S$1.00**.
- [ ] Use **Record refund**. The amount starts at 1. Save it. The panel says **Paid in full**.
- [ ] Try to record a refund of S$100. It is refused.
- [ ] Remove the S$8.00 payment. MakerHub asks first and names the entry. It stays in the list, crossed out, and S$8.00 is to pay.
- [ ] Try to remove the S$5.00 payment. MakerHub asks you to remove the refund first.
- [ ] As `friend`, open the request. The balance, the payment and the refund are there. Your notes and the removed entry are not, and there is nothing to press.

## 2. Photos of a finished print

- [ ] As `owner`, in **Cable clips**, use **Add a photo** and choose one. You see a preview. As `friend`, refresh: the photo is not there yet.
- [ ] Use **Share photo**. As `friend`, refresh and open the request. The photo is there and grows when you press it.
- [ ] As `owner`, use **Stop sharing**. As `friend`, refresh. It is gone.
- [ ] Use **Update review** and choose **Collected**. A reminder says how much is still to pay. You can save anyway.
- [ ] Open **Headphone stand bracket**. It is not finished, so it has no photos or payments.

## 3. Your own pictures

- [ ] Open **Workshop storage wall** in **Projects** and use **Add picture**. After saving, it replaces the drawing in the project, on its card and on the overview.
- [ ] Open **M3 × 12 socket screw** in **Inventory** and add a picture. It also appears in **Bill of materials** and **Purchases**, because those use the same part.
- [ ] In **Bill of materials**, open **Digital temperature sensor** and add a picture. This one belongs to the needed part only.
- [ ] Open **Files**. Each picture is named after its record.
- [ ] Open the project again, then **Change picture** and **Remove picture**. The drawing returns and the file is still in **Files**.

## Found and fixed

| Problem | Level |
| --- | --- |
| On a phone, a file name was squeezed to one letter per line beside **Remove picture** | Normal |
| Every added picture was called picture.jpg, so **Files** could not tell them apart | Normal |
| With two picture panels open, a pasted screenshot went into both | Normal |
| Text pasted into a field could be ignored while a picture panel was open | Normal |
| On a phone, the buttons for removing a payment were split over two lines | Normal |

## Report

Copy this for each problem and send it to the agent. A screenshot helps.

```text
Section and step:
What I did:
What I expected:
What happened:
Level: Blocker, Normal or Idea
```

The [0.2.1](ROADMAP.md) screens are part of this version. Problems found in this check are fixed before 0.3.0 is released.
