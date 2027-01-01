# MakerHub QA checklist

## Notifications and home screen (0.6.0)

The demo has no delivery service, so the browser journeys use a stand-in for it. Real delivery is checked on the GS65, which has HTTPS.

| Step | Expected result |
| --- | --- |
| As the owner, open **Settings → Notifications** and choose **Turn on notifications**. | The browser asks for permission. After allowing it, the page says notifications are on for this device. |
| Choose **Send a test**. | A notification from MakerHub appears. It asks to stay until it is closed, but the computer's own setting for the browser decides. A Focus mode, or recording or sharing the screen, keeps it out of sight, and it waits in the notification list. |
| From another browser, send a print request through the request link. | The notification names the friend and the request. Choosing it opens **Print requests** with the new request listed. |
| Reply to that request as the friend, and accept a price. | Each one sends a notification, with no message text or amount in it. |
| Sign out, then send another request. | This device shows nothing. Signing in again turns its notifications back on. |
| On an iPhone, open **Settings → Notifications** in Safari. | It explains how to add MakerHub to the home screen first. Opened from the icon, the page offers the switch. |
| Add `/request` to a phone's home screen as a friend. | The icon opens **My requests**, not the workshop's sign-in. On an iPhone it asks for the name and PIN once, because home screen icons keep their own storage. |

### Notifications for friends

| Step | Expected result |
| --- | --- |
| As a friend, send a request. | The next page offers **Turn on notifications**. Nothing is sent to friends who ignore it. |
| Turn them on, then as the owner ask a question, send a price, and complete the print job. | The friend gets **The workshop has a question**, **Price ready** and **Ready to collect**, each with the request's name. Other steps stay quiet. |
| Choose one of them. | That request opens in the friend's list with the news in it. |
| Open **My requests** on an iPhone in Safari. | It explains the PIN and home screen steps in place of the button. |
| In a browser that has the owner's notifications on, turn a friend's on and off again. | The owner's still work. |
| Choose **Forget on this device**. | That device hears nothing more. |

### Short owner check for notifications

Turn them on, send a test, then ask a friend to send a request. Turn off any Focus and do not record the screen while testing. On a Mac, if they disappear too soon, open **System Settings → Notifications** and set the alerts to stay on screen. Chrome can be listed twice, and the entry with **Alerts** in its name is the one MakerHub uses.

## Welcome tour (0.6.0)

Run the demo on a spare port. Its `visitor` account has never had the tour. `owner` and `friend` have.

| Step | Expected result |
| --- | --- |
| Sign in as `visitor`. | A card in the corner, or along the bottom of a phone, says **Step 1 of 3**. The page behind it still works. |
| Choose **Next**, reload, then choose **Skip tour**. | Reloading starts the tour again. Skipping closes it, and it does not come back on reload or on another device. |
| Sign in as `owner` and choose **Take the tour** in the menu. | Each step opens the page it describes: Overview, Projects, Inventory, Print requests, Print queue and Settings. A server with FreeCAD and Bambu Studio has an **Applications** step too. |
| Use **Back**, then go on to **Finish**. | **Back** returns to the page before. **Finish** closes the card and opens the overview. |
| Go through it with the keyboard only. | Each step's heading takes the focus, and Escape skips the tour. |

## Account recovery email (0.6.0)

Use a local synthetic inbox and two browser sessions. The automated Chrome journey supplies an isolated inbox per test.

| Step | Expected result |
| --- | --- |
| Sign in and open **Settings → Sign-in → Add recovery email**. Enter an address. | The inbox gets a verification code. The address is linked only after the correct code is entered. |
| Open **Forgot your username or password?** from a fresh browser. Try an unlinked address and then the verified address. | The page gives the same reply both times. Only the verified address receives a message with the username and a reset link. |
| Ask for another email within ten minutes, before using the link. | The page gives the same reply, and no second message arrives. |
| Open the reset link and submit a new password. | The page shows the username and returns to sign-in. The old password and sessions stop working. The link can be used once. |
| Open **Forgot your username or password? → Use a recovery code**. | The saved recovery-code route is still available. |
| Remove the recovery email in Settings. | The address disappears and previously issued reset links stop working. |

### Short owner check for recovery email

After SMTP is configured and the update is installed, verify your own recovery email in Settings, then request an email from a private window and confirm it arrives with your username and reset link.

## Clearing requests and My requests (0.6.0 and 0.7.0)

Run the demo on a spare port and use two browsers, or a normal and a private window, as two friends' devices.

| Step | Expected result |
| --- | --- |
| As the owner, open **Print requests** and right-click a rejected request, or choose its **•••** button. | The menu has **Open request**, **Clear into History** and **Delete request**. |
| Open the menu on a request that is still open. | It only offers **Open request** and says to reject or finish it first. |
| Choose **Clear into History**, then pick **History** in the filter. | The request leaves the list and is in History with everything it held. Its tracking link still works. |
| Choose **Move back to the list**. | It is back among the current requests. |
| Choose **Clear finished**. | Every collected, rejected or cancelled request moves to History. Money still owed stays under **Money owed**. |
| Choose **Delete request**. | The warning names the request, and **Keep request** is already selected. After confirming, its tracking link no longer opens. |
| Try to delete a request that has a payment recorded. | MakerHub refuses, says why, and the request can still be cleared. |
| Open the workshop’s request form in a desktop and a phone browser. | **My requests** sits beside the theme toggle, above the print preview. It opens the workshop’s **My requests** page. |
| As a friend, send two requests from the same browser, then choose **View all my requests** in the tracker. | The action is visible after each submission. Both prints show their status and progress. A request the workshop asked about goes first under **Needs you**. |
| Choose **Choose a PIN** near the top, enter a username and `123456`. | It asks for a PIN that is harder to guess. Once a valid PIN is saved, the page shows the address and username to use on another device. |
| Open `/request` in a private window. Try an incorrect PIN, then the correct username and PIN. | The first visit asks for the username and PIN. The correct credentials open the same list. Reloading `/request` opens the list again. |
| Choose **Add an older request**, then paste a tracking link for a different print from this workshop. | It joins the same list. Refresh on the other device to see it there. |
| On a device with a temporary list, choose **Link to an existing PIN** and sign in. | Its requests join the PIN-protected list after sign-in. |
| Choose **Forget on this device** and confirm. | The list is gone from that browser and stays on the other one. |
| Open an older tracking link and choose **Save to My requests**. | That request joins the list on this device. |

### Short owner check for tracking

From the workshop’s request form, open **My requests** beside the theme toggle. In a private window, open `/request` and enter the username and PIN you chose for the list. Reopen `/request` there and check that the list appears. Add an older tracking link and confirm the print appears in both windows.

## Backup copy on the Mac and practice restore (0.4.0)

| Step | Expected result |
| --- | --- |
| Run `bash deploy/gs65.sh rehearse`. | It restores the newest backup, starts a separate MakerHub, says what the backup holds, and ends with **Practice restore passed**. The live site stays up throughout. |
| On the Mac, run `bash deploy/gs65.sh fetch`. | It asks for the server password, then says when the newest backup was made, that it can be restored, and what it holds. |
| Compare the counts with MakerHub. | They match what was there when the backup was made. |
| Open the folder it names. | There is a folder for that backup. Running the command again does not add a second one. |

## Applications inside MakerHub and deleting projects (0.5.0)

The browser journeys use a stand-in for FreeCAD. The real one runs only on the GS65, after an update there.

| Step | Expected result |
| --- | --- |
| As the owner, open **Applications** and choose **Open FreeCAD**. | MakerHub says it is starting. FreeCAD then fills the window under a bar with **MakerHub**, **Full screen** and **Stop**. No password or certificate warning appears. |
| In FreeCAD, look for a way to close or shrink the window, then try **File → Exit**. | The window has no title bar, so there is nothing to close or shrink it with. FreeCAD comes back after it exits. |
| Open **File → Open** and the **Files** sidebar. | The file picker opens at its normal size and can be cancelled. Files can be uploaded to and downloaded from `/config/shared`. |
| Go back to MakerHub, then open FreeCAD again. | The same work is still there. |
| Copy the FreeCAD address into a private window. | It asks you to sign in to MakerHub. |
| Sign out in one tab while FreeCAD is open in another. | The stream ends within a few seconds. |
| Choose **Stop** and confirm. | The warning says unsaved work will be lost. FreeCAD shows as **Not running**. |
| Open Bambu Studio and open a file FreeCAD saved in `/config/shared`. | It opens at its own address, with the same bar. |
| In a project's **Files** tab, upload an STL and choose the send button next to it. Open Bambu Studio from the message. | The message says where the file is. Bambu Studio finds it in `/config/shared`. |
| Slice it, export the sliced 3MF to `/config/shared`, then start a print job and choose **Import sliced 3MF → Get from Bambu Studio**. | The file is listed with the time it was saved. Its print time and filament fill in without a download. |
| Save a design in FreeCAD to `/config/shared`, then choose **Get from FreeCAD or Bambu Studio** in the project's **Files** tab. | It is attached. Adding it again after another save makes version 2. |
| After an update, stop and open Bambu Studio. Choose **Create new project**, then the add-model button. | The tip window has a close button. The file window shows its **Open** and **Cancel** buttons and lists **MakerHub files**. |
| Follow a link inside Bambu Studio, then choose **Close web page** in the bar. | Firefox closes and Bambu Studio is back as you left it. |
| In **Projects**, open a project's options and choose **Delete project**. | The warning lists what goes and what stays. **Keep project** is already selected. |
| Confirm. | The project, its tasks and its parts list are gone. Its purchases, print jobs and stock history are still there, and reserved stock is available again. |

### Short owner check for applications

Send a small STL from a project to Bambu Studio, slice it, export the sliced 3MF to `/config/shared`, and use it to fill in a print job.

## Slicer estimates for print jobs and quotes (0.5.0)

Run the demo on a spare port and sign in as `owner`. The browser journey **owner previews sliced 3MF estimates** makes a test file and exercises both forms at desktop and phone sizes.

| Step | Expected result |
| --- | --- |
| Open **Print queue → New print job → Import sliced 3MF**. Select an ordinary unsliced project file. | The import asks for a sliced export. Existing form entries stay in place. |
| Choose a sliced file with several plates and select one plate or all sliced plates. | The preview lists the selected time and weight. Missing figures appear as **Unknown**. |
| Enter how many finished copies the plates produce. | The preview divides the totals into minutes and grams per copy. |
| Choose **Use slicer estimates** and save the print job. | The estimates appear in the existing fields and the job is marked **Slicer**. A missing figure leaves its field alone. |
| Open a submitted print request and select **Prepare quote**. Import a sliced file, review the figures and use them. | **Check price** uses the imported estimates and the price per kilogram you enter. |
| Send and accept the quote, then add the request to the print queue. | The queued job starts with the quoted estimates and the **Slicer** source. |

### Short owner check for slicer estimates

Export a sliced 3MF from Bambu Studio and try it on a draft print job. Compare the total time and filament weight in the preview to Bambu Studio. Enter the number of copies on the selected plate or plates and check the per-copy values before saving.

## Request page and Applications (0.4.0 and 0.5.0)

Use the demo below. Repeat the steps at desktop and phone widths, in light and dark.

| Step | Expected result |
| --- | --- |
| In **Print requests**, create the request link and open it in a private window. | The form opens with a picture of the print beside it, or above it on a phone. |
| Paste `https://makerworld.com/en/models/40146-robot-arm` in **Model URL**. | The name becomes "Robot arm", the picture becomes a robot and gains layers. |
| Choose a colour button, add another filament and give it a second colour. | The picture is printed in both colours, and the list under it matches. |
| Send the form without **Your name** or a model. | You are taken to what is missing. Nothing you typed is lost. |
| Fill it in, open **Add a deadline, budget or notes**, then send it. | The tracking page shows the same picture, your progress and the link to keep. |
| Send a message, then answer it as the owner. | Your own messages are on the right and the workshop's are on the left. The owner sees the reverse. |
| Open a project's **Plan** tab and choose **Link a document** under **Onshape documents**. Try another site's address, then an Onshape one. | The first is refused with a reason. The second is listed here and on the **Applications** page. |

## Project options and server readings (0.4.0)

```sh
npm run build
MAKERHUB_DEMO_PORT=4187 MAKERHUB_DEMO_BACKUP=1 npm run demo
```

Open [the demo on port 4187](http://127.0.0.1:4187) and sign in as `owner` with the demo password printed in the terminal. Run the steps at desktop and phone widths. The demo makes one real backup of its synthetic workspace.

| Step | Expected result |
| --- | --- |
| Open **Projects**. Right-click **Sensor enclosure** on desktop, or tap its **Options** button on a phone. | The menu offers **Open project**, **Edit project** and **Archive project**. It fits within the window. |
| With the menu open, use the arrow keys, then Escape. | Focus moves between actions, and Escape returns focus to the options button. |
| Choose **Archive project**. | The card leaves **Current projects** and MakerHub confirms that it moved to Archived. |
| Choose **Archived** in the filter. Switch between **Cards**, **List** and **Board**. | The project is visible in each view and its options still open. |
| Choose **Edit project** and set **Status** to **Testing**. Save, close the detail and return to **Current projects**. | **Sensor enclosure** is back. Its tasks and details are still present. |
| Open **Overview** and find **Storage and backups**. | Available storage is measured on the demo's disk, and the latest backup has a time and age. |
| Repeat without `MAKERHUB_DEMO_BACKUP`. Sign in as `friend` in a private window. | The owner's demo says the backup folder is unconfigured. The friend sees their own requests. |

### Short owner check after installation

Use the options button on your archived test project to open it from the **Archived** filter. Set the filter back to **Current projects** to put it out of view. On **Overview**, check that **Storage and backups** shows a disk reading and a recent backup after installation.

## Owner Google sign-in (0.4.0)

For local QA, run `npm run build` and then `MAKERHUB_GOOGLE_QA=1 MAKERHUB_PLAYWRIGHT_CHANNEL=chrome npx playwright test -g 'the owner connects Google'`. Each browser starts its own demo on a spare port with a synthetic Google account. The test saves screenshots in the temporary browser results folder. It uses the Google account chooser's address and a simulated provider response.

| Step | Expected result |
| --- | --- |
| Open the sign-in page before linking Google. | The workshop password form is available. |
| Sign in as owner, then open **Settings → Sign-in → Connect Google**. Cancel at Google. | You return to the Sign-in tab with a message and can try again. |
| Choose **Connect Google** again and complete the chooser. | The Sign-in tab confirms the connection and displays the email address. |
| Sign out and choose **Continue with Google**, then choose an unconnected account. | The login page explains why you are still signed out. |
| Untick **Keep me signed in on this device** and continue with the connected account. | The workshop opens with a 12-hour session. With the box ticked, the session lasts 30 days. |
| Return to **Settings → Sign-in → Disconnect Google** and confirm. Sign out. | The Google button disappears. The password form is available. |

### Short owner check for Google

Google was connected and checked on the GS65 in desktop Chrome. On a phone over mobile data, check that **Continue with Google** shows the coloured G, then choose it and confirm that your workshop opens.

## Payments, photos and pictures (0.3.0)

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
