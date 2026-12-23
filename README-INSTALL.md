# Installing ForwardScribe

ForwardScribe is a private, encrypted notebook for the information a family member would need in an emergency — accounts, passwords, documents, and instructions. It runs entirely on your Mac; nothing is sent to the internet. Your data is protected by a passphrase that only you (and whoever you choose to share it with) know.

ForwardScribe is downloaded from its releases page on GitHub, <https://github.com/bravo-pixels/ForwardScribe/releases>, not from the App Store. It's signed by its developer and checked by Apple, so your Mac can confirm where it came from. It needs a Mac with Apple silicon (M1 or later) running macOS 11 Big Sur or later.

## How to install

1. **Double-click the DMG file** (it will be named something like `ForwardScribe_1.4.0_aarch64.dmg`).
2. A window will open showing the ForwardScribe icon and a shortcut to your Applications folder. **Drag ForwardScribe onto the Applications folder** to install it.
3. Open your **Applications** folder (in Finder, click "Applications" in the sidebar) and **double-click ForwardScribe**.
4. The first time, your Mac will say ForwardScribe was downloaded from the Internet and ask if you're sure you want to open it. **Click Open.** This is normal and only happens once.

### If you see a different warning

If your Mac says ForwardScribe is **damaged**, or that it **can't verify the developer**, click **Cancel** and don't try to get around the message. Contact support (see "If something goes wrong" below), because you'll need a new copy. Your information isn't affected: it's stored in your vault file, not in the app.

### If you're updating from an older version

Drag the new version into Applications and choose **Replace**. Your Mac may ask again for permission to use your vault folder; click **Allow**.

## How to set up your vault

The first time ForwardScribe opens, it walks you through a few screens before you can start entering information.

1. **"Where should ForwardScribe keep your vault?"** — you'll see a short list of storage options: iCloud Drive, Dropbox, Google Drive, OneDrive, and **Somewhere else**. ForwardScribe checks your Mac automatically and grays out any option it doesn't find set up — so if, say, Dropbox isn't installed on this Mac, that option will be dimmed and you won't be able to pick it.

   **If your devices sync through Syncthing — or anything else not in that list, like a NAS drive or another custom setup — choose "Somewhere else."** That opens an ordinary folder picker: navigate to the shared Syncthing folder (the one that syncs between your devices) and select it. If you're not sure which folder that is, ask whoever set up Syncthing on this Mac. ForwardScribe doesn't need to know anything about Syncthing itself — it just saves one encrypted file, `vault.enc`, into whichever folder you point it at, and lets Syncthing (or iCloud, Dropbox, etc.) take care of the rest.

2. **A one-time tip screen** appears next, confirming the folder you chose and, for the four named providers, explaining how to share that folder with someone else (for example, your partner or executor) using that provider's own sharing feature. If you picked "Somewhere else," this screen is skipped — sharing a custom folder is handled by whatever tool manages it (for Syncthing, that means adding the other person's device to the same Syncthing folder, outside of ForwardScribe).

3. **Create your binder** — give it a title, and choose a strong passphrase of at least 12 characters; four or more unrelated words work well. **Write this passphrase down somewhere safe and separate from this computer.** If you forget it, your data cannot be recovered — there is no "forgot password" option, by design, because that's what keeps it secure.

Once that's done, you can start filling in contacts, accounts, documents, and everything else. ForwardScribe saves automatically as you go.

**If you're reinstalling an updated version of ForwardScribe**, the app may treat this as a fresh install and walk you through the storage-location screens again — this is expected and does not affect your existing data. Choose the same option you used before (if your setup uses Syncthing, that's **"Somewhere else,"** pointing at the same shared folder); ForwardScribe will find your existing `vault.enc` there and unlock it normally.

### Unlocking it again later

Every time you open ForwardScribe after the first time, it will ask for your passphrase. Type it in and click Unlock.

## If something goes wrong

- **Your data lives in one file**, `vault.enc`, inside the folder you chose during setup. As long as that file exists (and you remember your passphrase), your information is safe — even if something happens to this specific installation of the app.
- **You can see or change which folder ForwardScribe is using** from inside the app: unlock it, then go to **Settings → Vault Location**.
- **The PDF export is your backup plan.** From inside the app, go to **Export** and click **Generate PDF**, then choose where to save it in the window that appears. This creates a printable, offline copy of your binder. The PDF isn't encrypted, so don't save it in a folder that syncs. ForwardScribe will remind you on the dashboard if it's been a while since your last export. Keep that PDF somewhere safe (a safe, a locked drawer, or with a trusted person) — it works even if this app or computer is unavailable. **Two things it leaves out.** First, entries you marked High Sensitivity: the whole entry is left out, including its location and the names of its attached files, unless you include that section on the Export page. Second, attached files: if you attach a file to a Document entry (e.g. a scanned deed or policy), the file itself is only stored inside the app's vault — the PDF export notes that an attachment exists and its filename, but does not include the file itself. To save the files themselves, click **Export Attached Files** on the same page. It puts them all in one ZIP file that any computer can open. Like the PDF, the ZIP has no password, so don't save it in a folder that syncs: keep it on an encrypted drive, or print the files that matter and keep them with the PDF.
- **Attaching files makes `vault.enc` bigger**, which can make it take longer to sync between your devices. This is normal; give it a little extra time after attaching something large before checking it on another device.
- **Restoring a backup replaces everything currently in your binder.** ForwardScribe asks first, and keeps a copy of what it replaces in the `rejected` folder next to your vault, named starting with `vault.enc.rejected-`. **Help → Older Vault Copies** explains how to go back to it.
- **The `rejected` folder keeps older versions of your vault** as a safety net, and ForwardScribe never deletes them. **Help → Older Vault Copies** explains how they work, how to clean them up safely, and how to go back to one, and it has a button that opens the folder. If you changed your passphrase because someone may know the old one, delete those older copies on every device, because they can still be opened with the old passphrase.
- **If you see "Incorrect passphrase or corrupted data"**, ForwardScribe can't tell which one it is, but a wrong passphrase is the more common cause. Click the eye icon to check what you typed. Below the message, **What does this mean, and what can I do?** explains the next steps. A damaged file can't be repaired, so you'd need another copy: from another device, the `rejected` folder, an encrypted backup, or your printed PDF. Don't delete the damaged file.
- **If you see a screen about a "Sync Conflict"** when opening the app, it means the same vault was edited on two devices before they could sync with each other. Nothing is lost — pick which version to keep, and the other is safely tucked away in a `rejected` folder next to your vault, never deleted.
- **If you're stuck or something looks wrong**, contact: **support@bravopixels.com**.

## Source code

This app's source code is kept at <https://github.com/bravo-pixels/ForwardScribe>. ForwardScribe never updates itself. To see whether there's a newer version, unlock the app and go to **Settings → About → Check for Updates**, which opens the releases page in your browser. To install a newer version, download its DMG from that page and follow the steps above again. Your vault stays where it is, so nothing in your binder is lost.
