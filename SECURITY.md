# Security

ForwardScribe holds some of the most sensitive information a person has, so security reports are welcome and taken seriously.

## Reporting a vulnerability

Email **support@bravopixels.com** with "Security" in the subject line. Please don't open a public GitHub issue for a vulnerability.

Include what you found, the version (Settings → About), and steps to reproduce it if you can. You should get a reply within a week. Once a fix is released, you're welcome to be credited in its release notes if you'd like.

## Supported versions

Only the latest release on the [releases page](https://github.com/bravo-pixels/ForwardScribe/releases) gets security fixes. ForwardScribe never updates itself, so check that page (Settings → About → Check for Updates) from time to time.

## How ForwardScribe protects your data

- **Encryption:** unless you chose to skip encryption, the whole binder is saved as one file, `vault.enc`, encrypted with AES-256-GCM. The key is derived from your passphrase with PBKDF2-SHA256 at 600,000 rounds, with a random salt per vault and a fresh random IV on every save. Vaults made by versions before 1.3.0 use 100,000 rounds until you click **Upgrade Vault Security** in Settings.
- **No network:** the app makes no network calls. There's no telemetry, no crash reporting, no accounts and no automatic update check. **Check for Updates** only opens the releases page in your browser.
- **Your passphrase can't be recovered.** There's no reset and no back door. Anyone with your passphrase and a copy of `vault.enc` can read your binder.
- **Sync is up to you:** ForwardScribe only reads and writes `vault.enc` in the folder you pick. Whatever syncs that folder (iCloud Drive, Dropbox, Syncthing and so on) only ever sees that file, which is encrypted unless you skipped encryption.

## What it doesn't protect against

- **A binder you chose not to encrypt.** Its `vault.enc` is plain text, so anyone who gets the file, including through your sync service, can read it. You can add encryption at any time in Settings.
- **PDF exports and attached-file exports aren't encrypted.** Treat a printed or saved PDF, or a ZIP of attached files, like the paper documents it replaces.
- **Older copies keep their passphrase.** Copies in the `rejected` folder, and encrypted backups, still open with the passphrase they were saved with. If you change your passphrase because someone may know the old one, delete those copies on every device.
- **A compromised Mac.** Malware running as you while the binder is unlocked can read what's on screen and in memory.
