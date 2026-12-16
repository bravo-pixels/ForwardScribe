# Building & Releasing

ForwardScribe is a native macOS desktop app (Tauri 2), not a hosted web service. There is no server to deploy to, no Docker image, and no self-hosting story — "release" means building a signed, notarized DMG and handing it to the user.

## Technology stack

- **Shell:** Tauri 2 (Rust backend, native window)
- **Frontend:** React Router v7 (framework mode, `ssr: false` — static SPA output)
- **Language:** TypeScript
- **Styling:** Tailwind CSS
- **Storage:** a single encrypted file (`vault.enc`) in a folder the user chooses, read/written via Tauri commands — no browser storage, no server, no database
- **Encryption:** Web Crypto API (AES-GCM, PBKDF2-derived key)
- **PDF generation:** jsPDF

## Building a release DMG

```bash
npm install
scripts/release-macos.sh
```

This produces:

- `src-tauri/target/release/bundle/macos/ForwardScribe.app`
- `src-tauri/target/release/bundle/dmg/ForwardScribe_<version>_aarch64.dmg`

The script signs and notarizes both, staples the tickets, and stops with an error unless Gatekeeper accepts them. Don't use a plain `npm run tauri build` for a release: without the signing settings it produces a build that fails Gatekeeper, and with incomplete ones it skips notarization while still reporting success.

Run `scripts/release-macos.sh --preflight` to check the setup without building.

To install the build on the Mac that built it, quit ForwardScribe and run `scripts/install-local.sh`. It replaces the app in `/Applications` and moves the previous version to the Trash. Because the file wasn't downloaded, this skips Gatekeeper's first-launch check, so it doesn't replace the test below.

### Signing setup

This is needed once per Mac that builds releases. None of it goes in the repo.

1. A **Developer ID Application** certificate in the login keychain.
2. An App Store Connect **team key** with the Developer role (Users and Access → Integrations → Team Keys), with its `.p8` file in `~/.appstoreconnect/private_keys/`. Apple only lets you download it once, so keep a backup.
3. A keychain profile for that key:

   ```bash
   xcrun notarytool store-credentials forwardscribe-notary --key ~/.appstoreconnect/private_keys/AuthKey_KEYID.p8 --key-id KEYID --issuer ISSUER
   ```

4. A `.env.signing` file in the repo root, which is gitignored:

   ```bash
   export APPLE_SIGNING_IDENTITY="Developer ID Application: NAME (TEAMID)"
   export APPLE_API_ISSUER="ISSUER"
   export APPLE_API_KEY="KEYID"
   export APPLE_API_KEY_PATH="$HOME/.appstoreconnect/private_keys/AuthKey_KEYID.p8"
   ```

If Apple rejects a submission, the script prints the `notarytool log` command that shows why.

### Testing a release

The script can't test the installed app, and the e2e suite runs in a browser with a mocked backend, so it never runs under the hardened runtime. Before shipping a release:

1. Send the DMG to the test Mac by AirDrop or a browser download, so that macOS marks it as downloaded. Ideally use a Mac that has never run the app.
2. Install it. The only prompt should be the normal "downloaded from the Internet" one.
3. In the installed app, check each of these:
   - Unlock the vault.
   - Edit something, save, quit, reopen, and confirm the change is still there.
   - Add an attachment and download it again.
   - On a Mac or macOS user account with no real vault, or with the app's machine-local `settings.json` temporarily renamed so the app starts fresh, create a throwaway vault in an unsynced folder, add a file named like `vault.sync-conflict-test.enc`, reopen the app, and confirm the conflict screen appears. **Never do this in a real vault folder:** the app refuses to save while a conflict file exists, and sync would copy the file to other devices. Don't use Settings → Vault Location to set this up on a real install either: it's meant for moving a real vault, and an unlocked vault could end up saved in the throwaway folder.
   - **Export a PDF through the Save As dialog and open it.** This is the catastrophic-failure fallback, so a release that breaks it doesn't ship.
   - Export an encrypted backup and the audit log CSV through their Save As dialogs.
   - Delete a test entry: a native dialog must ask first, Cancel must keep the entry, and Ok must remove it. Browser-based tests can't check this, because the real app's webview handles dialogs differently.
   - In that same throwaway vault, restore a backup, and confirm the "Restore complete" dialog appears and a copy of the old vault is in `rejected/`.

## Versioning

Bump `version` in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `src-tauri/Cargo.lock` before building a release DMG.

## Distribution

There is no auto-update and no App Store listing. Ship the new DMG directly (AirDrop, USB, a shared folder) and have the user reinstall manually — see `README-INSTALL.md` for the install/upgrade steps they follow.

## Local development

```bash
npm install
npm run tauri dev
```

Opens the app in a native window with hot-reload against the Vite dev server.
