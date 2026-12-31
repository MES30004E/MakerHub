# QA checklist: 0.3.0

This version adds payment records, photos of finished prints, your own pictures, requests with several filaments and a picture for every project. The agent walked it on 31 December 2026 in Chrome at 1440 and 390 pixels wide, with made-up records, in light and dark. The steps below and the 19 older steps from version 0.2.1 are scripted.

The owner asked the agent to do the short check too. What it could not judge or reach is listed under **Not checked** at the end.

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

## Requests with several filaments

1. As `owner`, open **Print requests**. The panel says one link works for all your friends. Create the link and open it in a private window.
2. Paste `https://makerworld.com/en/models/40146-articulated-dragon` in **Model URL**. **Request name** becomes "Articulated dragon". Type your own name, then change the link. Your name stays.
3. Press **Add another filament**, set a material, colour and weight for each, then remove one. Weight can be left blank.
4. Attach a 3MF that has been sliced in Bambu Studio. The filaments and weights fill in. If you had already typed some, it asks before replacing them.
5. Send it, then open it as `owner`. Every filament is listed with its weight, and the total when all weights are known. **Prepare quote** starts with that total.

## A picture for every project

1. Add a project called "Robot arm" with no picture. It shows a robot. A name with no match shows its category's drawing, or a box.
2. Open it and choose **Add picture**, then **Icons**. Choose a drawing, then an emoji. **Automatic** goes back to the suggestion.
3. Choose **Find a photo**. Nothing is sent until **Search**. Choose a result, then **Save picture**. **Files** keeps its title, creator and licence in the file name.

## Not checked

- A real sliced file from Bambu Studio. The tests use a small file made to the published layout.
- Real phone photos, HEIC files, Safari, Firefox and the real clipboard.

## Online from the GS65 (0.4.0)

After `bash deploy/gs65.sh open`, on a phone with Wi-Fi and Tailscale off:

- [ ] Open the web address. The sign-in page shows without a certificate warning.
- [ ] Sign in as `owner`, close the browser and open it again. You are still signed in.
- [ ] Create the request link in **Print requests** and open it in a private window. The request form shows without signing in. Send a request. It appears for the owner.
- [ ] Open the map guide's address. It still works.

Passkeys and recovery, after running `install` again. These need real devices:

- [ ] In **Settings**, open **Sign-in** and choose **Add a passkey**. Your device asks for Face ID, a fingerprint or a PIN, and the passkey appears in the list.
- [ ] Choose **Make recovery codes** and save them in your password manager.
- [ ] Sign out and choose **Sign in with a passkey**. You are back in without typing a password.
- [ ] On another device that shares your passwords, choose **Sign in with a passkey**. It works there too.
