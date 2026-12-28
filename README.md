<div align="center">
  <img src="public/forwardscribe.png" alt="ForwardScribe" width="400">
</div>

# ForwardScribe

A private, encrypted binder for everything your family would need if something happened to you: who to call first, where the documents are, which accounts exist and how to reach them, and what to do in the first 24 hours.

ForwardScribe is a Mac app. Your binder is one encrypted file in a folder you choose, and the app makes no network calls. A printable PDF runbook is the backup plan if the app or your Mac is ever out of reach.

<p align="center">
  <img src="pics/demo.gif" alt="Creating a binder with demo data, browsing its sections, searching it, exporting the PDF runbook and locking it" width="800">
</p>

| | |
|---|---|
| ![The dashboard, with completeness for each section](pics/dashboard.png) | ![Contacts in the order they should be notified](pics/contacts.png) |
| ![Financial accounts, investments, insurance and more](pics/financial.png) | ![Export, with high-sensitivity items left out of the PDF by default](pics/export.png) |
| ![First launch: choose a synced folder for the vault](pics/vault-location.png) | ![The first page of the printable PDF runbook](pics/runbook.png) |

<sub>All screenshots use the app's built-in demo data.</sub>

## Download

Download the latest DMG from the [releases page](https://github.com/bravo-pixels/ForwardScribe/releases). It needs a Mac with Apple silicon (M1 or later) and macOS 11 Big Sur or later. Releases are signed and notarized by Apple, so the Mac opens them without workarounds.

[README-INSTALL.md](./README-INSTALL.md) walks through installing, choosing a vault folder and unlocking, written for someone who isn't technical. Windows and Linux versions are planned.

ForwardScribe never updates itself. **Settings → About → Check for Updates** opens the releases page so you can compare versions.

## What it does

- **An information vault:** contacts with a notification order, email and device access, phone, utility, membership and online accounts, subscriptions, document locations, home care and maintenance, physical security, account recovery, emergency plans, wills and estate details, finances (including crypto and residual income), and notes. An audit log records what changed and when. Documents can carry attached files, which can be exported together as one ZIP.
- **Search:** one search covers every section, including notes and the names of attached files. Text you mark as sensitive stays hidden in the results.
- **A crisis-ready runbook:** a PDF with a First 24 Hours checklist, who to notify before anything goes on social media, where to find access details, and which accounts bill automatically.
- **Sensitivity control:** every entry can be marked high-sensitivity. High-sensitivity content stays out of the PDF unless you include it, section by section, on the Export page.
- **Shared access through your own sync:** point ForwardScribe at a folder synced by iCloud Drive, Dropbox, Google Drive, OneDrive, Syncthing, a NAS or anything else, and the same vault opens on another Mac. Sharing that folder with a partner or executor is done in your sync provider's own app. ForwardScribe is built for one person editing at a time, and if two devices edit before syncing, it asks which version to keep instead of overwriting either.
- **Nothing is deleted behind your back:** replaced vault versions and rejected sync conflicts are moved to a `rejected` folder next to your vault, not deleted.
- **Encrypted backups and demo data:** export an encrypted backup file at any time, and explore the app with sample data before entering your own.

## Privacy and security

- **Encrypted at rest:** AES-256-GCM, with the key derived from your passphrase using PBKDF2-SHA256 at 600,000 rounds.
- **No network, no accounts, no telemetry:** nothing leaves your Mac except through the sync folder you chose, and that only ever holds the encrypted file (or an unencrypted one, if you chose to skip encryption).
- **Auto-lock:** the binder locks itself after 10 minutes of inactivity, or a timeout you choose in Settings.
- **Your passphrase can't be recovered.** Write it down and keep it somewhere safe, apart from your Mac.
- **PDF and attached-file exports aren't encrypted,** so store them like the paper documents they replace.

See [SECURITY.md](./SECURITY.md) for details and how to report a vulnerability.

## Building from source

You'll need Node.js, Rust and Xcode's command-line tools.

```bash
npm install
npm run tauri dev
```

`npm run dev` runs the frontend alone in a browser, which is handy for UI work but can't read or write a vault. [DEPLOYMENT.md](./DEPLOYMENT.md) covers release builds, which are signed and notarized with `scripts/release-macos.sh`.

### Tests

- `npm run test:unit`: Vitest and React Testing Library.
- `npm run test:e2e`: Playwright against the dev server, with the native side mocked so no real vault is touched.
- `cd src-tauri && cargo test`: the Rust vault, conflict and folder-detection code.

## Contributing

Issues and pull requests are welcome. ForwardScribe is meant to keep working for decades with little maintenance, so it favors durable, simple choices over clever ones: plain files over services, no new network access, and no heavy dependencies. Changes that touch encryption or the PDF export get extra scrutiny, because they're what people rely on in an emergency. Please include tests with user-facing changes.

## Support

Email **support@bravopixels.com**. For security issues, see [SECURITY.md](./SECURITY.md).

## Credits and license

ForwardScribe began as a fork of [Life Binder](https://github.com/w0rldart/lifebinder) by w0rldart and keeps its MIT License (see [LICENSE](./LICENSE)). Life Binder drew on Erik Dewey's "Big Book of Everything" and on [potatoqualitee/eol-dr](https://github.com/potatoqualitee/eol-dr), an end-of-life digital readiness checklist.

ForwardScribe ships with the [Inter](https://github.com/rsms/inter) typeface, used under the SIL Open Font License (see [public/fonts/LICENSE.txt](./public/fonts/LICENSE.txt)).
