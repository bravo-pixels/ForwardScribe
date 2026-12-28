# PLAN.md

Phased build plan. Read `CLAUDE.md` first. Complete phases in order. **Stop at the end of each phase, commit, and wait for human verification before starting the next.**

Each phase lists: **Goal**, **Tasks**, **Acceptance criteria**, **Git checkpoint**.

---

## Phase 1 — Tauri shell around the existing web app

**Goal:** the existing ForwardScribe web app runs unchanged inside a native macOS window via Tauri, with IndexedDB storage still intact. No behavior change, just a new container.

**Tasks:**
1. Add Tauri 2 to the existing Vite project. Preferred approach: `npm install --save-dev @tauri-apps/cli` then `npx tauri init`, answering prompts to point at the existing `dist/` build output and `npm run dev` dev server.
2. Configure `src-tauri/tauri.conf.json`:
   - `productName`: "ForwardScribe"
   - `identifier`: `com.YOURNAME.forwardscribe` (use the value from `CLAUDE.md`)
   - `bundle.targets`: `["dmg", "app"]`
   - Default window: 1200×800, resizable, with a reasonable minimum size (600×400).
3. Confirm `npm run tauri dev` opens the app in a native window and ForwardScribe loads and functions.
4. Confirm `npm run tauri build` produces an unsigned `.app` and `.dmg` under `src-tauri/target/release/bundle/`.
5. Add a placeholder icon set to `src-tauri/icons/` (Tauri's default is fine for now; real icon comes later).

**Acceptance criteria:**
- `npm run tauri dev` launches the app; the demo data loads; unlocking with the demo passphrase works; a change can be made and persists across app restart (still via IndexedDB at this stage).
- `npm run tauri build` completes without error and produces a DMG that installs and runs (Gatekeeper warning is expected and acceptable).

**Git checkpoint:** commit + tag `v0.1-tauri-shell`.

---

## Phase 2 — Rust file I/O commands and config

**Goal:** Tauri commands that read/write an encrypted blob at a user-configurable path, plus a small config system to remember that path.

**Tasks:**
1. Create `src-tauri/src/config.rs`:
   - `get_vault_dir() -> Result<Option<PathBuf>, String>` — reads `settings.json` from `path.appConfigDir()`, returns the stored vault directory or `None` if not yet configured.
   - `set_vault_dir(path: PathBuf) -> Result<(), String>` — writes the chosen path to `settings.json`. Creates the config dir if missing. Validates that the target directory exists and is writable.
2. Create `src-tauri/src/vault.rs` with these `#[tauri::command]` functions:
   - `read_vault() -> Result<Option<Vec<u8>>, String>` — reads `vault.enc` from the configured vault directory. Returns `Ok(None)` if the file doesn't exist yet, `Ok(Some(bytes))` if it does, `Err(message)` on real failures. Returns an error if no vault dir is configured yet.
   - `write_vault(bytes: Vec<u8>) -> Result<(), String>` — writes atomically (write to temp file in same directory, then rename) to avoid partial writes if the process dies mid-save.
   - `vault_mtime() -> Result<Option<u64>, String>` — returns the vault's mtime as unix seconds, or `None` if the file doesn't exist.
   - `list_conflicts() -> Result<Vec<ConflictFile>, String>` — scans the vault directory for files matching `vault.sync-conflict-*.enc`, returns each with its filename, mtime, and size.
   - `resolve_conflict(keep: String, reject: Vec<String>) -> Result<(), String>` — renames the "keep" file to `vault.enc` (replacing the current one), and moves rejected files to a `rejected/` subdirectory with `.rejected-<timestamp>` suffix. Never deletes.
3. Register all commands in `main.rs` via `.invoke_handler(tauri::generate_handler![...])`.
4. Add Rust unit tests using the `tempfile` crate:
   - Config: set then get round-trips correctly; get on empty config returns `None`.
   - Vault: read of non-existent vault returns `Ok(None)`; write+read returns identical bytes; atomic write leaves no temp file behind on success.
   - Conflicts: `list_conflicts` correctly identifies files matching the pattern and ignores others; `resolve_conflict` moves rejects into `rejected/` and never deletes.
5. Ensure `cargo fmt` and `cargo clippy` are clean.

**Acceptance criteria:**
- `cargo test` in `src-tauri/` passes.
- From the dev-tools console during `npm run tauri dev`:
  - `invoke('set_vault_dir', { path: '/tmp/forwardscribe-test' })` succeeds.
  - `invoke('write_vault', { bytes: [1,2,3] })` succeeds.
  - `invoke('read_vault')` returns `[1, 2, 3]`.
  - File exists at `/tmp/forwardscribe-test/vault.enc` on disk.

**Git checkpoint:** commit + tag `v0.2-file-io`.

---

## Phase 3 — Storage layer swap and folder picker

**Goal:** replace IndexedDB with the Tauri file backend. Add a first-launch folder picker so the user chooses their Syncthing vault directory. The AES-GCM encryption layer stays exactly as it was.

**Tasks:**
1. Locate the existing storage abstraction in the upstream React code. ForwardScribe should have a module that owns "load encrypted blob / save encrypted blob" — find it before touching anything else. If the abstraction is not cleanly separated, factor it out first as a preparatory refactor, then continue.
2. Add a new storage implementation that calls `invoke('read_vault')` and `invoke('write_vault')` via `@tauri-apps/api/core`.
3. Wire the new implementation in place of the IndexedDB one. Keep the IndexedDB code in the tree (do not delete) but stop calling it. Trivial rollback if needed.
4. **Do not touch the AES-GCM / PBKDF2 layer.** The bytes handed to `write_vault` must already be encrypted. The bytes read from `read_vault` are decrypted by the existing code path. Confirm this by tracing the call graph before making changes.
5. Add a debounce on writes: 500ms of quiet after the last change before persisting. Prevents thrashing on rapid edits.
6. **First-launch flow:**
   - On app launch, call `get_vault_dir`. If it returns `None`, show a setup screen: "Where should ForwardScribe store your encrypted vault? Choose a folder inside your Syncthing setup so it syncs to your other devices."
   - Provide a folder picker (Tauri `dialog.open` with `directory: true`).
   - Once the user picks a directory, call `set_vault_dir` and continue to the normal onboarding.
   - If `read_vault` returns `None` (dir configured but no vault yet), show the upstream "create a new vault" flow.
   - If `read_vault` returns `Some(bytes)`, show the passphrase unlock flow.
7. Add a settings screen entry to change the vault directory later (with a warning about needing to move the vault file manually).

**Acceptance criteria:**
- Launch the app on a fresh machine. Setup screen appears. Pick a folder. Onboarding appears. Create a vault, add a contact, close the app.
- Confirm `vault.enc` exists in the chosen folder and is non-empty binary (not JSON — must be encrypted).
- Confirm `settings.json` exists in `path.appConfigDir()` and points at the chosen folder.
- Relaunch the app. It goes straight to the passphrase unlock (no folder picker). Unlock. Contact is still there.
- Delete the app's IndexedDB in the WebKit inspector — vault data survives.

**Git checkpoint:** commit + tag `v0.3-file-storage`.

---

## Phase 4 — Safety belt: mtime check + Syncthing conflict detection

**Goal:** protect against the two failure modes Syncthing can produce: the vault changing under our feet (other machine wrote first), and unresolved sync conflicts.

**Tasks:**
1. **Mtime tracking:** when the app reads the vault, record the file's mtime in memory.
2. **On window focus** (`tauri::WindowEvent::Focused(true)`), re-check mtime via `invoke('vault_mtime')`. If it changed since the recorded value, reload the vault from disk and show a non-blocking banner: "Vault refreshed from Syncthing."
3. **Before every write**, re-check mtime. If it differs from the recorded value, block the write and show a modal: "The vault was changed on another device since you last loaded it. Reload before making changes?" Only "Reload and discard my changes" and "Cancel" are options. No silent overwrites.
4. **Conflict detection on launch and on focus:** call `invoke('list_conflicts')`. If the result is non-empty, show a blocking screen (before showing the vault UI) titled "Sync Conflict Detected" that lists each conflict file with:
   - Filename (containing timestamp)
   - File size
   - Last-modified time (formatted human-readably)
   - A radio button to select which version to keep as the canonical `vault.enc`
   - A note explaining: "Syncthing detected changes to your vault on two devices that couldn't be merged. Pick which version to keep. The others will be moved to a `rejected/` folder — nothing will be deleted."
5. On confirm, call `invoke('resolve_conflict', { keep, reject })`. Refuse to proceed past this screen until conflicts are resolved.
6. Add a settings-screen note: "If you see conflict files often, add `rejected/` to your Syncthing `.stignore` for this folder so rejected versions don't sync back."

**Acceptance criteria:**
- Simulate mtime race: open app, load vault, externally `touch` the vault file, focus the app window — banner appears; in-memory state reflects the new disk contents.
- Simulate stale write: open app, load vault, externally modify the vault, try to save a change — modal appears blocking the write.
- Simulate conflict: with the app closed, create a file named `vault.sync-conflict-20260101-120000-DEADBEE.enc` next to the real vault. Launch the app — conflict resolution screen appears. Pick a version. The chosen file becomes `vault.enc`, the other is in `rejected/vault.sync-conflict-...enc.rejected-<timestamp>`.

**Git checkpoint:** commit + tag `v0.4-safety-belt`.

---

## Phase 4b — PDF export reminder

**Goal:** because the PDF export is the catastrophic-failure fallback, nudge the user to keep it current.

**Tasks:**
1. Track "last successful PDF export" as a timestamp inside the vault (add a field to the vault schema — small change, must be handled carefully so old vaults still open).
2. On the dashboard, if `last_pdf_export` is missing OR more than 6 months ago, show a gentle banner: "It's been [N] months since your last PDF export. Update it?" with a button linking to the export screen.
3. When the user completes a PDF export, update the timestamp.
4. Do not make this modal or annoying. Banner-only, dismissible for the session but reappears next launch until the export happens.

**Acceptance criteria:**
- Fresh vault: banner appears from day one prompting for first export.
- After export: banner disappears.
- Manually set the timestamp to 7 months ago: banner reappears next launch.
- Old vaults from Phase 3 open without error even though they lack the field (treat missing as "never exported").

**Git checkpoint:** commit + tag `v0.4b-pdf-reminder`.

---

## Phase 5 — Build, package, and install documentation

**Goal:** produce a distributable unsigned DMG plus non-technical install instructions a non-technical user can follow with no help.

**Tasks:**
1. Replace the placeholder icon with the real `.icns` (the human will provide).
2. Set the final version in `tauri.conf.json` (`1.0.0`).
3. Run `npm run tauri build`. Confirm the DMG is produced under `src-tauri/target/release/bundle/dmg/`.
4. Create `README-INSTALL.md` at the repo root. **Assume the reader is non-technical.** Include:
   - What the app is and what it does (2–3 sentences).
   - "How to install" — step by step with numbered instructions:
     1. Double-click the DMG file.
     2. Drag ForwardScribe to the Applications folder.
     3. First-launch dialog: "Because this app isn't signed by Apple, macOS will refuse to open it the first time. This is normal."
     4. In Finder, go to Applications, right-click ForwardScribe, choose Open, then click Open Anyway when the dialog appears.
     5. After the first successful open, subsequent launches work normally.
     6. If Step 4 doesn't work on your macOS version, open Terminal and paste this command: `xattr -dr com.apple.quarantine /Applications/Life\ Binder.app` then press Enter.
   - "How to set up your vault" — walkthrough of the first-launch folder picker and passphrase creation.
   - "If something goes wrong" — where to find the vault file, how to open the PDF backup, who to contact for help.
5. Create `install.sh` at the repo root:
   ```bash
   #!/bin/bash
   set -e
   echo "Removing quarantine attribute from ForwardScribe..."
   xattr -dr com.apple.quarantine /Applications/Life\ Binder.app
   echo "Done. You can now launch ForwardScribe normally."
   ```
   Make it executable (`chmod +x install.sh`).
6. Assemble a distribution bundle: DMG + `README-INSTALL.md` + `install.sh`, ideally in a single zip or folder for handoff.

**Acceptance criteria:**
- DMG installs cleanly (with the expected Gatekeeper dance) on a Mac that has never seen the app before.
- A non-technical reviewer can follow `README-INSTALL.md` with no verbal help and end up with a working app.
- The `install.sh` script correctly clears the quarantine attribute.

**Git checkpoint:** commit + tag `v1.0-rc1`.

---

## Phase 6 — Two-machine test with Syncthing

**Goal:** verify end-to-end behavior with real Syncthing sync between two Macs and a third peer (a NAS).

**Tasks (mostly human-driven, Claude Code's role is fixing any bugs surfaced):**
1. Human installs DMG on Machine A, points at the pre-existing Syncthing folder, creates vault, adds test data.
2. Wait for Syncthing to propagate to the NAS and Machine B (typically < 1 minute).
3. Human installs DMG on Machine B, points at the same Syncthing folder path (or wherever Syncthing puts it on that machine), unlocks with passphrase.
4. Run the test matrix:
   - **Basic sync:** edit on A → wait 60s → open on B → change appears.
   - **Offline primary edits:** Machine A offline, Machine B edits, Machine A comes back online → change propagates through NAS peer, safety belt on A does not fire (single writer, no conflict).
   - **Focus-refresh:** edit on A, then focus B's app window → "Vault refreshed from Syncthing" banner appears, changes are visible.
   - **Stale-write block:** open both apps, edit on A, do not save on A yet, save on B → after some sync delay, A's save attempt hits the mtime check and blocks.
   - **Genuine conflict:** disconnect both Macs from the network. Edit different fields on each. Reconnect. Wait for Syncthing to declare a conflict. Open the app on either machine → conflict resolution screen appears → pick a version → confirm the rejected version is in `rejected/`, not deleted.
   - **PDF export:** generate a PDF on each machine, confirm both are valid and complete.
5. Fix any bugs surfaced.

**Common issues Claude Code should be prepared to diagnose:**
- Syncthing folder isn't at the same path on both machines — this is fine, the app stores its choice per-machine, but the human might get confused.
- Rejected files being resynced back from other peers (the human needs to add `rejected/` to `.stignore`).
- App can't find the vault folder because Syncthing hasn't finished the initial sync — show a clear error, not a crash.
- The `rejected/` directory being created inside the Syncthing folder generating its own sync noise — document this in `README-INSTALL.md` and in-app.

**Acceptance criteria:**
- All test matrix scenarios pass.
- No data loss in any scenario, including the genuine-conflict test.
- Error messages are clear and actionable when Syncthing is misconfigured or offline.
- PDF export works on both machines and produces identical output for the same vault state.

**Git checkpoint:** commit + tag `v1.0`.

**Status (retroactive — added in Phase 7):** This phase happened informally. There's no fork-owned tag for it — the `v1.0`/`v1.1`/`v1.2` tags in this repo's history are upstream's own version tags (dated Jan/Mar 2026, before this fork existed), not this fork's Phase 6 checkpoint. Real two-machine testing did happen, evidenced by bug fixes it surfaced: `883d659` (first-run check needed a refresh after resolving a sync conflict pre-unlock), `40bcc77` (first-run/vault-dir effects were re-triggering on their own state), `5a20998` (README-INSTALL corrected after testing the actual v1.0-rc1 DMG install end-to-end, including real Gatekeeper behavior), and `65389ba` (notes fields were autosaving per keystroke instead of requiring explicit Save — a rough edge found through real use). No dedicated record of which test-matrix scenarios were run, or their individual results, survives; git history is the source of truth for what shipped. Going forward, phase completions get a fork-prefixed tag (see the tag namespace convention in `CLAUDE.md`) — this phase is retroactively considered done as of `fs-v1.0`.

---

## Phase 6b — Ad hoc feature work (retroactive)

**Added in Phase 7** to close the process gap identified by a state-of-repo review (2026-07-27, not kept in the repository): five substantial features shipped between `v1.0-rc1` and `fs-v1.0` with no corresponding PLAN.md entry. This section is a historical record, not a task list — it describes what shipped and its acceptance in hindsight. Git history (commit range `v1.0-rc1..fs-v1.0`) is the source of truth for implementation detail.

### Rebrand: Life Binder → ForwardScribe

Renamed the app throughout (UI, config, docs) from "Life Binder" to "ForwardScribe," replaced the logo and icon set, and updated the in-app GitHub link and `README-INSTALL.md` to point at the new repo URL.

- **Shipped:** `9e3f91b`, `fcaac5d`, `1c6543c`.
- **Acceptance in hindsight:** app displays "ForwardScribe" everywhere a user can see it; new icon set is in place; outbound links resolve to the current repo.

### Reveal-password toggle and passphrase change

Added an eye-icon reveal toggle on password/passphrase fields, and a "change passphrase" flow in Settings for encrypted vaults.

- **Shipped:** `f88c59f`.
- **Acceptance in hindsight:** passphrase fields are revealable on demand; an encrypted vault's passphrase can be changed without losing data.

### Home Plan section

Added a new "Home" section for living-space care and maintenance details (a wholly new top-level `Plan` section, not present in the upstream app), wired it into the dashboard completeness calculation, and included it in the PDF export's First 24 Hours Runbook.

- **Shipped:** `790a92b`, `8835d32` (added the CLAUDE.md rule requiring an explicit PDF-inclusion decision for any future new section — a direct consequence of this feature), `1261873` (fixed Home's dashboard completeness weighting and trimmed its description), `2093aca` (fixed a pre-existing PDF field-name mismatch on security-recovery questions and a translation-interpolation bug in the dashboard checklist strings, both surfaced while finishing this feature).
- **Acceptance in hindsight:** Home appears in the dashboard completeness tracker and the PDF export; new-section PDF-inclusion is now a documented decision point rather than an implicit one.

### Dark / light / system theme

Added a theme toggle (icon to the right of the Lock button) offering Light, Dark, and System, persisted to `localStorage`, applied via a pre-paint script to avoid a flash of the wrong theme, with `dark:` variants added across every shared component and route.

- **Shipped:** `1220927`.
- **Acceptance in hindsight:** all pages render correctly in light and dark mode; explicit light/dark choices override the OS preference; "System" tracks OS preference changes live.

### Welcome-screen and Help copy audit

Corrected user-facing copy (Help page, first-run welcome screen, the persistent encryption-disabled banner) that still described the upstream browser/`localStorage`/Supabase storage model, replacing it with language describing the actual `vault.enc`-file-in-a-user-chosen-folder model, across all four locales in place at the time (en/de/fr/es).

- **Shipped:** `92167ca`.
- **Acceptance in hindsight:** no user-facing string claims data is stored "in your browser" or offers a "Supabase" option; copy is accurate to the current architecture.

---

## Phase 7 — Housekeeping and reconciliation

**Goal:** establish a clean baseline before Phase 9. A state-of-repo review (2026-07-27, not kept in the repository) identified process drift (informal Phase 6, five substantive features shipped without any phase — see Phase 6b), housekeeping debris (upstream web-deployment tooling, ambiguous tag namespace, unset minimum macOS, bundle-ID build warning), factual errors in `CLAUDE.md`, and undocumented conventions being followed by habit. Also: dropping i18n coverage from four locales to English only, to reduce long-horizon maintenance burden.

**Ordering principle:** documentation-only tasks first (safe, easy to review), then code changes. Stop for review between each numbered task unless it's a trivial pair.

### Task 1 — Establish fork-scoped tag namespace

**Problem:** the repo carries upstream tags `v1.0`–`v1.2` (predating this fork) alongside the fork's own `v0.1-tauri-shell` through `v1.0-rc1`. An unprefixed tag risks colliding with upstream's next release.

**Tasks:** adopt `fs-` as the fork's tag prefix going forward; tag current `main` as `fs-v1.0` (baseline: post-`v1.0-rc1` with all ad hoc features shipped); do not rename existing fork tags — document the convention change in `CLAUDE.md` instead.

**Status:** ✅ Done. `git tag --list 'fs-*'` shows `fs-v1.0`. Convention documented in `CLAUDE.md`'s Conventions section.

### Task 2 — Retroactive PLAN.md entry for post-`v1.0-rc1` work

**Problem:** five substantial features shipped between `v1.0-rc1` and now with no PLAN.md entry, and Phase 6 happened informally with no tag or entry.

**Tasks:** add a past-tense Phase 6 entry describing the informal two-machine Syncthing test; add a past-tense "Phase 6b" entry summarizing each of the five features with acceptance-in-hindsight bullets. Git history is the source of truth for exact detail, not an exhaustive reconstruction.

**Status:** ✅ Done — see Phase 6 and Phase 6b above.

### Task 3 — Remove upstream web-deployment tooling

**Problem:** `Dockerfile`, `docker-compose.yaml`, `nginx.conf`, `wrangler.toml`, Cloudflare-targeting `deploy`/`preview` npm scripts, and an empty `dist/` had no place in a native Mac app.

**Tasks:** delete the files; remove the dead scripts and the orphaned `wrangler` devDependency; fix any docs (`DEPLOYMENT.md`, `README.md`) left describing the old Docker/nginx/IndexedDB hosting model.

**Status:** ✅ Done (`c9b5851`, `7756164`). `DEPLOYMENT.md` rewritten as a native-build/release doc; `README.md`'s stale IndexedDB/self-hosting claims corrected. `npm run build`, `npm run tauri build`, `npm test`, `cargo test` all pass.

### Task 4 — Fix CLAUDE.md factual errors and codify conventions

**Problem:** the repository-layout diagram was missing `lib.rs` and referenced a nonexistent `CHECKLIST.md`; the frontend-testing constraint implied testing was out of scope when it isn't; several undocumented-but-followed conventions (testable-core/thin-command split, never-delete, tag namespace) needed codifying; no "Current status" section existed.

**Tasks:** the reference for "correct" was `CLAUDE-MD-UPDATES.md`'s 14 targeted edits. Applied:

| # | Edit | Status |
|---|---|---|
| 1 | Add "Current status" section | ✅ Done |
| 2 | Fix repo layout diagram (add `lib.rs`, remove `CHECKLIST.md`) | ✅ Done — diagram also corrected to `app/` not `src/`, matching the actual source layout |
| 3 | Rewrite "Why we're doing this" so Syncthing doesn't read as the primary/sole provider | ✅ Done, verbatim |
| 4 | Update the sync-provider-agnostic constraint | ✅ Done, with an intentional wording deviation: kept "Phase 9 adds..." phrasing rather than describing provider detection as already live, to avoid CLAUDE.md overclaiming before Phase 9 ships |
| 5 | Codify testable-core / thin-command split | ✅ Done |
| 6 | Codify "never delete" philosophy | ✅ Done |
| 7 | Fix frontend-testing scope | ✅ Done |
| 8 | English-only constraint | ✅ Done in "What NOT to do"; not duplicated into the numbered "Non-negotiable constraints" list as literally suggested — already covered there via the Durability principle's "one language over four" |
| 9 | Codify tag namespace convention | ✅ Done |
| 10 | Update bundle identifier in "Key facts" | ✅ Done |
| 11 | Add minimum macOS version to "Key facts" | ✅ Done |
| 12 | Broader "What NOT to do" additions (API integration, OAuth, provider-specific sharing, keep "Somewhere else", Docker/wrangler/nginx) | ✅ Done |
| 13 | Add Durability principle | ✅ Done, verbatim |
| 14 | Broaden the conflict-detection rule description | ✅ Done, with the same overclaiming caveat as Edit 4: CLAUDE.md documents today's Syncthing-only behavior *and* the planned Phase 9 broadening, explicitly labeled "not implemented yet," rather than silently replacing the text |

**Status:** ✅ Done (`6edf7d8`). Source reference (`CLAUDE-MD-UPDATES.md`) has been folded in here and removed from the repo root.

### Task 5 — Set minimum macOS version

**Problem:** `CLAUDE.md` claimed a minimum macOS of 11.0 but nothing in the build configured it.

**Tasks:** set `bundle.macOS.minimumSystemVersion` to `"11.0"` in `tauri.conf.json`; rebuild and confirm `Info.plist`'s `LSMinimumSystemVersion` reflects it.

**Status:** ✅ Done (`19d9da2`). Verified in a release build: `LSMinimumSystemVersion` = `11.0`.

### Task 6 — Resolve bundle identifier warning

**Problem:** `com.forwardscribe.app` triggered a Tauri build warning (`.app` suffix conflicts with the macOS bundle extension) on every build.

**Tasks:** change the identifier to `com.forwardscribe.desktop`; rebuild and confirm the warning is gone; update `CLAUDE.md`; note the impact on existing installs (next install is treated as a new app — vault untouched, but they re-select the vault folder on first launch) in `README-INSTALL.md`.

**Status:** ✅ Done (`19d9da2`). Verified: `CFBundleIdentifier` = `com.forwardscribe.desktop` in a release build, no warning in build output. `README-INSTALL.md` note added.

### Task 7 — Simplify i18n to English only

**Problem:** four inherited locale files (en/de/fr/es) were an ongoing maintenance burden for a small-audience, long-horizon app with no native-speaker review of translations. Decision: English only.

**Tasks:** delete `de`/`fr`/`es` locale files; register only `en` in the i18n init; remove the language-switcher UI and its tests; update `CLAUDE.md`'s "What NOT to do" list.

**Status:** ✅ Done. `de.json`/`es.json`/`fr.json`, the Settings language switcher, `i18next-browser-languagedetector`, and the language-switch e2e/unit tests are all removed. `README.md`'s stale "4-language support" bullet corrected. `npm run typecheck`, `npm run test:unit` (20/20), `npm run build`, `npm run tauri build` all pass. (`npm run test:e2e` has 5 pre-existing failures unrelated to this task — see note below.)

### Task 8 — Final commit and tag

**Tasks:** confirm `git status` clean; confirm `cargo test`, `cargo fmt --check`, `cargo clippy`, `npm run typecheck`, `npm run test:unit`, `npm run build`, `npm run tauri build` all pass; tag `fs-v1.1-housekeeping`; push.

**Status:** ✅ Done. Human-reviewed and re-verified 2026-07-29: `git status` clean, `cargo test` (31 passed), `cargo fmt --check`, `cargo clippy --all-targets` (clean), `npm run typecheck`, `npm run test:unit` (25 passed), `npm run build` all pass on current `master`. Tagged `fs-v1.1-housekeeping` (commit `a1e2121`), merged to `master` via PR #1 (`23bedb5`), pushed. Notarization is not a blocker for this task — signing/notarization (Phase 8) is listed under "Out of scope" and may or may not ever happen; Task 8's scope is the checklist above only.

**Note — pre-existing e2e breakage found during Phase 7, fixed 2026-07-29 (Phase 10 addendum):** all 5 Playwright specs in `tests/e2e/` were failing identically, stuck waiting for the passphrase input on the very first onboarding screen (corrected from an erroneous "6" in the original commit message and this note, found during the pre-launch review, 2026-09-17 — `git ls-tree` at the pre-fix commit confirms only 5 spec files existed; the 6th-spec count appears to have been a miscount, not a reference to a file removed elsewhere). Root cause turned out to be twofold:
1. The specs predated Phase 9's provider-selection screen ("Where should ForwardScribe keep your vault?"), which now appears before the create-binder form. They also predated the app running entirely on Tauri IPC (`window.__TAURI_INTERNALS__`) rather than IndexedDB — Playwright drives a plain Chromium tab against the Vite dev server with no real Tauri backend, so every `invoke()` call (custom commands and every plugin command) was failing outright with no mock in place.
2. `data_persistence.spec.ts` (titled "(IndexedDB)") tested a language switcher that no longer exists — removed in Phase 7 Task 7 (English-only).

Fixed by adding `tests/e2e/tauri-mock.ts`, a single mock of `window.__TAURI_INTERNALS__.invoke` covering every command the app calls (custom commands and `plugin:dialog|*`/`plugin:fs|*`), with state persisted in `localStorage` so it survives the `page.goto()` reloads some specs use to simulate closing and reopening the app. `helpers.ts`'s `onboardUser()` and `onboarding.spec.ts` now click through the provider-selection screen ("Somewhere else"). `lock_screen.spec.ts` was refactored to use `onboardUser()` instead of duplicating the same now-stale inline flow. `data_persistence.spec.ts` was rewritten to test the actual current persistence mechanism (add a contact, reload, unlock, confirm it survived) instead of the removed language feature, and renamed to "(vault.enc)".

This also surfaced a real (if narrow) data-safety gap unrelated to the tests themselves: `lock()` in `session-context.tsx` never flushed a pending debounced write (500ms) before locking, unlike the window-close handler which does — a user editing something and immediately clicking Lock could lose that edit. Fixed by calling `flushPendingVaultWrite()` at the start of `lock()`.

Verified: all 5 specs pass, confirmed stable across 3 consecutive full-suite runs at full parallelism.

**Process note (added retroactively, 2026-07-29):** Phase 9 (below) was implemented and merged to `master` via PR #2 (`40b59d4`, `3b99d25`, merge `751c161`, tagged `fs-v1.2-provider-picker`) from a separate session/chat *before* this Task 8 entry was marked done — i.e., before the phase-gate ("stop at the end of each phase... wait for human verification before starting the next," per `CLAUDE.md`) was satisfied on paper, even though the underlying checklist had in fact already passed. PLAN.md's status text was never updated to match, so it read "pending"/"not started" long after both phases were actually done and shipped. Verified independently on 2026-07-29 (see Phase 9 status below) and accepted as-is — no rework needed, the work is sound. Going forward: a phase's PR should not merge until the prior phase's final task is explicitly marked done in PLAN.md, not just passing in CI.

**Out of scope for this phase:** any Phase 9 or Phase 8 work; rewriting historical fork tags; reviewing/refactoring code not directly affected by the tasks above; fixing anything that surfaces during the review but isn't on this task list (note and mention it, don't fix it here).

---

## Phase 8 — Signing and notarization

**Status:** ✅ Done, tagged `fs-v1.5-notarized`. The 1.2.0 app and DMG built on 2026-11-02 are Developer ID signed and notarized, and Gatekeeper accepts both on the build Mac. The human confirmed 1.2.0 installs and opens. **Finding, changed in 1.2.1:** in the installed 1.2.0, Generate PDF saved to the Downloads folder with no prompt (human-reported, 2026-11-02). The file was written, but the human first saw this as the button doing nothing, and the PDF is unencrypted. With the human's approval, 1.2.1 moves the PDF, the encrypted backup, and the audit log CSV to the Save As route attachments adopted in Phase 10, through `app/lib/save-file.ts`, with no capability changes (`dialog:default` and `fs:allow-write-file` already cover it; the path only ever comes from the dialog). An export is now confirmed and recorded only after a file is written. The human confirmed all three exports and canceling in the installed 1.2.1.

**Serious bug found while testing 1.2.1 (2026-11-02), present since `tauri-plugin-dialog` was added in Phase 3:** in the real app, none of the 31 `confirm()` call sites ever asked. The plugin replaces `window.confirm` with an async function, so `!confirm(...)` tests a Promise, which is truthy, and the code carries on immediately. The plugin's replacement also calls a `confirm` command that `tauri-plugin-dialog` 2.7.3 doesn't have, so no window appears. Every delete and Import therefore ran unasked, and the e2e suite couldn't see it because Chromium has a real `confirm()`. A restore test ran for real on the human's vault this way; the data was unharmed because the backup was minutes old. Fixed in 1.2.1:
- `app/lib/confirm-action.ts` awaits the plugin's real `confirm()`, which uses the `message` command that `dialog:default` already allows, so there are no capability changes. `tests/unit/lib/confirm-action.test.ts` fails if a bare `confirm()` or an unawaited `confirmAction()` comes back.
- Import now keeps a copy of the current vault in `rejected/` before replacing it (`archive_vault`), per the "never delete user files" convention, and doesn't proceed if the copy fails.
- The missing `export.importSuccess` string is added, and a native "Restore complete" dialog appears once the restore has actually reached the disk. A failed write shows an error instead.
- Every passphrase entry field can now be revealed, and the backup dialog has a confirm field, since a typo there would make a backup unrestorable.

Also in 1.2.1: Help → Older Vault Copies explains `rejected/`, including what older passphrases mean for it, with guided cleanup and a button that opens the folder. Cleanup stays manual per the "never delete user files" convention. The button uses `/usr/bin/open` through the `open_rejected_folder` command, not a plugin, so there are no dependency or capability changes; its path only ever comes from the configured vault directory. Going back to an older copy uses the existing conflict screen. A Rust test covers that sequence, and the human ran it in the installed 1.2.1 against a throwaway vault (2026-11-02), by temporarily setting aside the machine-local `settings.json` so the real synced vault folder was never touched. The conflict screen appeared, and the older copy opened with its data intact.

Also in 1.2.1: the app icon now has a solid white rounded tile behind the feather. The previous transparent, thin-outline icon appeared blank with macOS's icon and widget style set to Dark (human-reported on a Mac mini, 2026-11-02). The human confirmed the new icon shows properly. The source is `src-tauri/icons/icon-source.png`. To regenerate the set, run `npx tauri icon src-tauri/icons/icon-source.png -o src-tauri/icons`, then delete the `android/`, `ios/`, and `64x64.png` it also creates, which this Mac-only app doesn't use.

**Lesson:** browser-based tests can't vouch for anything that depends on the webview itself. Dialogs, downloads, and file writes need checking in the installed app. Confirmed by the human on the installed app: unlocking, the PDF opens with the right contents, an edit survives quitting and reopening, and an attachment can be added and downloaded through Save As. The conflict screen wasn't tested in the installed 1.2.0, by the human's decision, but was tested in 1.2.1; see below. Builds before 1.2.0 are ad-hoc signed. No follow-ups are open.

**Goal:** a DMG that passes Gatekeeper on a Mac that has never seen the app, with no `install.sh` and no Terminal commands. "Accepted by Apple" here means Developer ID notarization, not App Store review, which stays out of scope because it would require App Sandbox.

**Tauri behavior this phase has to work around** (read from the bundler source, 2.11.x):
- If notarization credentials are missing or incomplete, Tauri logs "skipping app notarization" and the build still exits 0. A green build proves nothing.
- Tauri signs the DMG but doesn't notarize or staple it.

`scripts/release-macos.sh` handles both, and fails unless Gatekeeper reports `source=Notarized Developer ID` for the app and the DMG and the app inside the DMG has a stapled ticket.

### Tasks

1. ✅ Developer ID Application certificate in the keychain.
2. ✅ App Store Connect team key (Developer role), stored as the `forwardscribe-notary` keychain profile. Local settings are in the gitignored `.env.signing`.
3. ✅ `scripts/release-macos.sh`. Version bumped to 1.2.0, so the signed build is distinguishable from the ad-hoc 1.1.0 builds.
4. ✅ Docs: `CLAUDE.md`, this phase, `DEPLOYMENT.md`, `README-INSTALL.md`. `install.sh` retired; it's in git history if an ad-hoc build ever needs it again.
5. ✅ Build with the script (2026-11-02). Apple accepted the app on the first submission with no entitlements. This build came from an uncommitted working tree, so rebuild from the commit if the tree changes in anything beyond docs.
6. ✅ Install test on a real Mac (human-reported, 2026-11-02), except the conflict screen, which was deliberately skipped; see Status. Uses `DEPLOYMENT.md`'s "Testing a release" checklist. The e2e suite can't cover this: it runs in a browser with a mocked backend, so it never runs under the hardened runtime.
7. ✅ Fill in the contact in `README-INSTALL.md`'s "If something goes wrong" section (support@forwardscribe.com, human-supplied).
8. ✅ Update `CLAUDE.md`'s status, commit, and tag `fs-v1.5-notarized`.

**Entitlements:** none. Every in-app check that was run passed without any under the hardened runtime. If a later release needs one, add the narrowest and document why here.

**Capabilities:** no Tauri capability changes. PDF export code is untouched, but PDF export is on the task 6 checklist because the hardened runtime is new to it.

**Acceptance criteria:**
- `scripts/release-macos.sh` completes, which means Gatekeeper accepted both the app and the DMG.
- A DMG that macOS has marked as downloaded installs and opens with only the normal "downloaded from the Internet" prompt.
- Everything on the "Testing a release" checklist passes in the installed app, including PDF export. For 1.2.0, the human accepted this without the conflict screen check.

---

## Phase 9 — Provider-agnostic folder picker

**Prerequisite:** Phase 7 (`fs-v1.1-housekeeping`) must be complete and tagged before starting. Satisfied (see Phase 7 Task 8 above).

**Status:** ✅ Done. Implemented and merged to `master` (`40b59d4`, `3b99d25`, merge `751c161`), tagged `fs-v1.2-provider-picker`. Re-verified independently 2026-07-29: all `providers.rs` and broadened-`ConflictGate`-pattern Rust tests pass (part of the 31-test `cargo test` run above), `ProviderSelectionScreen` and related frontend unit tests pass (part of the 25-test run above), `npm run typecheck` and `npm run build` clean. `npm run test:e2e` not re-run for this phase specifically — see the pre-existing, unrelated e2e breakage noted under Phase 7 Task 8.

**Goal:** replace the plain folder picker (Phase 3) with a first-launch UI that detects and offers common cloud sync providers (iCloud Drive, Dropbox, Google Drive, OneDrive) as one-click options. The app remains provider-agnostic — it only writes to a local folder; the provider's own sync software handles everything else. Broaden the existing tested `ConflictGate` to handle non-Syncthing conflict-file conventions.

**Framing:** conflict handling is already implemented and tested (`ConflictGate`, `StaleWriteModal`, focus-refresh, `ConflictGate.test.tsx`). Task 7 below is a small refactor to that existing code, not a new feature — do not reinvent it.

### Tasks

**1. Provider detection utility.**

Create `src-tauri/src/providers.rs` following the existing testable-core / thin-command convention:

```rust
pub struct DetectedProvider {
    pub name: String,
    pub path: PathBuf,
    pub note: Option<String>,
}

// Testable core — takes an explicit home directory.
pub fn detect_providers_at(home: &Path) -> Vec<DetectedProvider> { ... }

// Thin command wrapper.
#[tauri::command]
pub fn detect_providers() -> Result<Vec<DetectedProvider>, String> {
    let home = dirs::home_dir().ok_or("cannot resolve home directory")?;
    Ok(detect_providers_at(&home))
}
```

Detection logic (all paths under `$HOME`):

| Provider | Detection |
|---|---|
| iCloud Drive | `Library/Mobile Documents/com~apple~CloudDocs/` exists and is readable |
| Dropbox | `Dropbox/` exists, OR `.dropbox/info.json` exists and contains a `personal.path` or `business.path` field (parse and use), OR `Library/CloudStorage/Dropbox/` exists |
| Google Drive | Any directory matching `Library/CloudStorage/GoogleDrive-*` (modern macOS). Extract the email suffix as the `note`. |
| OneDrive | Any directory matching `Library/CloudStorage/OneDrive-*`, OR legacy `OneDrive/`. Extract the account suffix as the `note`. |

Return providers in this preference order: iCloud Drive, Dropbox, Google Drive, OneDrive. Undetected providers are omitted (do not return them with `available: false`).

Add Rust unit tests using `tempfile`: fake home directories with each combination of providers present/absent. Follow the existing `_never_delete` / `_at` naming conventions where appropriate.

**2. First-launch provider selection UI.**

Before the existing folder picker screen, add a provider selection screen:

```
Where should ForwardScribe keep your vault?

ForwardScribe stores your data as a single encrypted file. Choose a location
that syncs to your other devices and to the people who need access.

○ iCloud Drive          [detected]
○ Dropbox               [detected]
○ Google Drive          [not detected — install Google Drive for Desktop to use]
○ OneDrive              [not detected — install OneDrive to use]
○ Somewhere else        [choose a folder manually]

[Continue]
```

Detected providers are selectable; undetected ones are grayed out with a hint, not selectable. "Somewhere else" is always available. Fetch the list via `invoke('detect_providers')` on screen mount, with a loading spinner (should be fast, but be defensive against slow filesystem cases). Add Vitest unit tests for the component.

**3. Auto-create the ForwardScribe subdirectory.**

When the user selects a detected provider: create `<provider_path>/ForwardScribe/` if missing, call `set_vault_dir` with that path, store the provider name in settings (task 4). "Somewhere else" falls through to the existing folder picker unchanged.

**4. Extend settings to store the provider name.**

```rust
pub struct Settings {
    pub vault_dir: Option<PathBuf>,
    #[serde(default)]
    pub provider_name: Option<String>,
    // ... any other existing fields
}
```

Add a getter command `get_provider_name() -> Result<Option<String>, String>`. **Backward compatibility:** old settings files without `provider_name` must still load (`#[serde(default)]`); add a test loading a settings JSON missing the field and asserting the default.

**5. Provider-specific tip screen after selection.**

One-time tip screen before onboarding, shown once per provider choice (flag in settings):

```
You've chosen [Provider Name].

ForwardScribe will store your encrypted vault at:
[/path/to/ForwardScribe/vault.enc]

To share this vault with another person (for example, your partner or
executor), so they can access it from their own Mac:

[Provider-specific instructions — see below]

[I understand — continue]
```

- **iCloud Drive:** "Open Finder, navigate to iCloud Drive, right-click the ForwardScribe folder, choose Share Folder, and invite the other person's Apple ID."
- **Dropbox:** "Open Finder, navigate to your Dropbox folder, right-click the ForwardScribe folder, choose 'Share this folder' or use the Dropbox web interface at dropbox.com to invite the other person."
- **Google Drive:** "Open Finder, navigate to your Google Drive folder, right-click the ForwardScribe folder, choose 'Share via Google Drive' or use the Google Drive web interface to invite the other person."
- **OneDrive:** "Open the OneDrive web interface at onedrive.live.com, navigate to the ForwardScribe folder, and use the Share button to invite the other person."
- **Somewhere else:** no tip — the user picked something custom.

**6. "Change vault location" in settings.**

Extend the existing settings screen: show current location and provider name; a prominent warning ("Before continuing, close ForwardScribe and manually copy your `vault.enc` file (and any `rejected/` folder) to the new location. If you skip this step, ForwardScribe will treat the new location as empty and prompt you to create a new vault."); require checking "I have moved the vault file" before enabling the change button; open the same provider selection screen from task 2 for re-selection.

**7. Broaden `ConflictGate` conflict detection (refactor, not new feature).**

Widen the existing Syncthing-only pattern (`vault.sync-conflict-*.enc`) to:

> Any file in the vault directory whose name starts with `vault` and is not exactly `vault.enc` is treated as a potential conflict.

This catches Syncthing (`vault.sync-conflict-20260315-142833-A1B2C3D.enc`), iCloud (`vault 2.enc`, `vault (Alice's Mac's conflicted copy).enc`), Dropbox (`vault (dropbox conflicted copy 2026-03-15).enc`), and OneDrive (`vault-Machine A.enc`). Update `ConflictGate.test.tsx` with cases for each pattern; ensure existing tests still pass unchanged. The resolution flow, the `rejected/` move-aside, and the "never delete" guarantee are all preserved untouched.

### Acceptance criteria

- `detect_providers` correctly identifies each installed provider on the developer's machine; returns an empty list on a machine with none installed. Rust tests pass.
- Fresh-install flow shows the provider selection screen; picking a detected provider creates the subdirectory and continues to onboarding. Vitest tests pass.
- Picking "Somewhere else" falls through to the existing folder picker with no regressions.
- Provider-specific tip screen shows once per selection.
- Settings screen shows current provider and vault location.
- "Change vault location" flow warns clearly, blocks until user confirms, and works correctly for both provider and custom-folder targets.
- Broadened `ConflictGate` catches iCloud, Dropbox, and Syncthing patterns with new test coverage. Existing conflict-resolution behavior unchanged.
- Old settings files (without `provider_name`) load without error.
- `cargo test`, `cargo fmt --check`, `cargo clippy`, `npm run test:unit`, `npm run test:e2e`, `npm run typecheck`, `npm run build`, `npm run tauri build` all clean.

**Git checkpoint:** commit + tag `fs-v1.2-provider-picker`.

**Out of scope for this phase:** direct API integration with any provider (no OAuth, no SDKs, no HTTP calls); automatically sharing folders with other users (done via the provider's native UI); migrating existing users off their current Syncthing location (a one-off outside this phase, using the "Change vault location" flow this phase builds); detecting providers on Windows or Linux (macOS only); adding locale files for anything other than English.

---

## Phase 9b — Ad hoc feature work (retroactive)

Two small features requested directly by the human outside the phase structure, shipped after `fs-v1.2-provider-picker` and before Phase 10 work began. This section is a historical record, not a task list — git history is the source of truth for implementation detail.

### Content-field display formatting (bold labels, spacing)

Bolded the label half of every "label: value" display shown for a saved item's fields (Access Instructions, Financial, Accounts, Physical Security, Security & Recovery, Emergency, Documents, Will & Testaments, Contacts) and added visible vertical spacing between each field row. Extracted a shared `app/components/DetailRow.tsx` (previously a local-only helper in `access.tsx`) and reused it everywhere the label:value shape already fit; hand-styled the handful of spots using hardcoded English labels or icon-based rows to match, without otherwise restructuring those files.

- **Shipped:** `b0a303f`.
- **Acceptance in hindsight:** every saved-item field display bolds its label and has visible spacing from its neighbors. `npm run typecheck` and the full Vitest suite (44 tests) pass. Manually verified in the running app against demo data (Access Instructions → Network Infrastructure / IoT & Smart Home Devices / Device Retention cards).

### "Switch or create a vault" launch-screen flow

Lets a user open a different `vault.enc` — or start a brand-new one — without leaving the launch/unlock screen, for the two-person-on-one-Mac case (e.g. a family member with their own separate binder). Adds a "Switch or create a vault…" link below the unlock/create form that opens the same provider-selection screen (iCloud Drive/Dropbox/Google Drive/OneDrive/Somewhere else) used at first launch and in Settings → Change Location, then a confirm step. Reuses the existing `chooseVaultDir` + first-run detection, so nothing needs to be pre-moved into place beforehand — an empty target folder falls straight through to "Create Your Binder," an occupied one to the unlock form. Confirming permanently repoints this Mac's default vault (writes `settings.json`), consistent with the existing "Change Location" flow, but does not require the "I've moved my vault file" pre-confirmation that flow has, since nothing needs to already be in place.

Two follow-up fixes landed in the same arc, both surfaced by human testing of the running app:
- The first version of the confirm step jumped straight to a raw native folder-picker dialog, bypassing the provider-selection screen used everywhere else in the app for this exact choice — restored it as the actual first step.
- Added a `vault_exists_at_path` Tauri command (thin wrapper over a tested `vault_exists_at` pure fn in `vault.rs`, following the existing testable-core convention) so the confirm step can tell the user upfront whether the folder they picked already has a `vault.enc` or is empty, instead of finding out only after committing. And if switching does land on "Create Your Binder" (the folder turned out to be empty), a banner now offers a one-click "Switch back" to whichever vault was active immediately before the switch, without needing to re-browse to it.

A third round of fixes landed after a `/code-review` pass over the feature, all in `app/routes/index.tsx` and `app/routes/settings.tsx`:
- Clicking Cancel/X/backdrop/Escape on the confirm modal while a switch was still in flight didn't stop `chooseVaultDir`/`setProviderName`/`refreshFirstRunStatus` from completing — the modal closed as if the switch had been aborted, but it silently landed anyway. Fixed by disabling the close paths (and the Cancel button) while the switch is pending.
- "Switch back" restored the previous vault directory but not its provider name, so Settings → Change Location could show the wrong provider label after switching back. Fixed by capturing and restoring `previousProviderName` alongside `previousVaultDir`.
- The one-click "Switch back" safety-net banner only rendered on the create-vault branch (empty target folder), never the unlock branch (occupied target folder) — even though a switch can land on either. Moved the banner out of the create-form-only branch so it shows on both.
- Factored the repeated try/busy/catch/finally shape used by every folder-picker and confirm flow (onboarding, switch-vault, and Settings → Change Location) into a shared `app/hooks/useAsyncAction.ts` hook, replacing five hand-rolled copies of the same boilerplate.

- **Shipped:** `a07569b` (initial flow), `2ce1f23` (provider-picker fix, existence check, switch-back safety net), `1455265` (code-review fixes: cancel-during-switch race, switch-back provider name, banner on unlock branch, picker-flow dedupe).
- **Acceptance in hindsight:** `cargo test` (33 tests, including 2 new for `vault_exists_at`), `cargo fmt`/`cargo clippy` clean, `npm run typecheck`, and the full Vitest suite all pass (47 tests as of `1455265`, including 3 new regression tests in `tests/unit/routes/index.test.tsx` for the three `1455265` bug fixes — each was verified to fail when its corresponding fix was temporarily reverted). Manually verified end-to-end in an isolated dev instance (separate bundle identifier and scratch folders, so as not to risk the real configured vault): an empty-folder switch lands on "Create Your Binder"; an occupied-folder switch lands on the unlock form; the proactive existing/empty note and the reactive "Switch back" link both render and work as intended.
- **Note on capability added:** none. `vault_exists_at_path` is a plain custom Tauri command, not an `fs:*` plugin permission — same pattern as the pre-existing `get_vault_dir`/`set_vault_dir` commands.
- **Note on testing method (worth knowing before repeating):** isolating a dev instance via `tauri dev --config '{"identifier":"..."}'` proved unreliable — it only takes effect when Cargo actually recompiles the Rust binary, and a cached build from an unrelated `tauri build` run silently reverted a later `tauri dev` launch back to the real `com.forwardscribe.desktop` identity mid-session. Caught before any interaction with the real vault (no passphrase entered, no confirm clicked), but future isolated testing should override `$HOME` for the child process instead, which doesn't depend on build caching.

### Help page module rename, reorder, and gap-fill

Fixed a drift between the Help page's modules and the app's actual page menu, flagged by human review of the running app: after the first two modules (What is ForwardScribe?, Getting Started), the remaining modules were inconsistently named relative to their corresponding pages, out of order relative to the left nav, and six pages (Home, Physical Security, Security & Recovery, Financial, Notes, Audit Log) had no module at all.

- Renamed modules to match their page names: `access` → Access Instructions Module, `emergency` → Emergency Info Module, `estate` → `will-testaments` (Will & Testaments Module).
- Reordered the 14 page-tied modules to exactly match the left nav (Dashboard → Contacts → Access Instructions → Accounts → Documents → Home → Physical Security → Security & Recovery → Will & Testaments → Financial → Emergency Info → Notes → Audit Log → Export), with the three general (non-page) topics — Security & Privacy, Best Practices, FAQ — moved to the end.
- Added six new modules (Home, Physical Security, Security & Recovery, Financial, Notes, Audit Log), each written around that page's actual fields rather than generic copy.
- Judgment call: the pre-existing "Security & Privacy" module covers app-wide encryption, not the Security & Recovery page's account-recovery security questions. Renaming it to that page would have mislabeled it, so it was kept as a general topic and a new, accurate Security & Recovery module was written instead.
- Also fixed in passing: the Access module was missing the Network Infrastructure/IoT/Device Retention fields the page actually has, and the Dashboard module's completeness list still said "Estate Planning" instead of "Will & Testaments."

- **Shipped:** `a58fade`.
- **Acceptance in hindsight:** `npm run typecheck` and the full Vitest suite pass (48 tests, including a new `tests/unit/routes/help.test.tsx` that renders the real (unmocked) English copy and asserts the module order matches the nav exactly, plus spot-checks the new modules' content).
- **Note on capability added:** none — content and copy changes only.

### Auto-lock timeout setting + Help page accuracy fixes

Fixed a Help page / actual-behavior mismatch flagged by human review of the running app: the Help page's Getting Started module claimed a 30-minute default auto-lock and a Settings control to change it, but the real default was 10 minutes and no such control existed. `plan.preferences.autoLockMinutes` was already present in the data model (set to 10 by `createEmptyPlan`) but never read anywhere — `session-context.tsx` used a hardcoded `AUTO_LOCK_TIMEOUT` constant instead. Also fixed the Contacts module's "Notification Order" section, which described a primary/secondary/tertiary tier system in the Access module that doesn't exist anywhere in the app; the real mechanism is simpler and already shipped — up/down arrows on each Contacts-page card set a priority order (`notificationPlan.orderedContactIds`), which Dashboard completeness already tracks.

- `session-context.tsx`: the auto-lock timer now derives its timeout from `plan.preferences.autoLockMinutes` (falling back to 10 minutes for vaults saved before this change), replacing the hardcoded constant.
- `settings.tsx`: added an Auto-Lock Timeout control to Preferences (5/10/15/30/60 min buttons), matching the existing Audit Log Retention button-group pattern.
- Help copy: corrected the default (10 minutes) and pointed at the real Settings location; rewrote the Contacts "Notification Order" section to describe the real up/down-arrow mechanism instead of the nonexistent tier system; fixed a matching stale "Estate Planning"-tier reference on the Dashboard module.

- **Shipped:** `ee79d0a`.
- **Acceptance in hindsight:** `npm run typecheck` and the full Vitest suite pass (51 tests, including 3 new: a real timer-driven test in `tests/unit/lib/session-context.autolock.test.tsx` confirming the app locks at the plan-configured timeout rather than a fixed default, a `tests/unit/routes/settings.test.tsx` test for the new control, and extended assertions in `tests/unit/routes/help.test.tsx` for the corrected copy). Each new test was verified to fail when its corresponding fix was temporarily reverted — catching two false-positive bugs in the auto-lock test itself along the way (`toHaveTextContent('locked')` matching the substring inside `'unlocked'`, and a pre-existing `setInterval` not responding to fake timers installed after it was created) before it was trustworthy.
- **Note on capability added:** none — no new Tauri commands or capability grants; this wires up a plan-preferences field that already existed in the data model.

### Audit log "Clear All Entries"

Lets a user permanently delete every audit log entry, requested directly by the human. Adds a red "Clear All Entries" button in two places: the Audit Log page (next to Export CSV) and Settings → Preferences → Audit Log Retention (after the retention options). Both are gated by a `confirm()` dialog and disabled when the log is already empty — proportionate to the existing "Delete Plan" flow in Settings' Danger Zone, which is guarded by a full custom modal (itemized warning list, not a native `confirm()`) since losing the entire vault is far more catastrophic than losing just the audit trail.

Rather than leaving a truly empty log, the clear action itself is logged as the one surviving entry ("Audit log cleared by user," with a dedicated trash icon) so there's a visible seam instead of an unexplained gap. Logging resumes normally on the very next save, since it was never gated on anything but `plan.auditLogs` being non-empty — clearing is just resetting that array, the same mechanism `savePlan()` already uses to append every other entry.

- **Shipped:** `523baf9`.
- **Acceptance in hindsight:** `npm run typecheck` and the full Vitest suite pass (55 tests, including 5 new across `tests/unit/components/AuditLogView.test.tsx` and `tests/unit/routes/settings.test.tsx` covering confirm/decline and disabled-when-empty for both button locations). Verified the new tests fail when the corresponding button/handler is temporarily removed.
- **Note on capability added:** none — routes through the existing `usePlanUpdater` → `savePlan` path, no new Tauri commands.

### App-wide pointer cursor + Settings layout fixes

Two small UI fixes requested directly by the human. First: hovering any button anywhere in the app didn't show a pointer cursor — browsers don't give `<button>` a pointer cursor by default (unlike `<a>`), and Tailwind's preflight doesn't set one either. Fixed with a single global rule in `app.css` (`button:not(:disabled) { cursor: pointer; }`) rather than touching every component individually, so it covers every button, present and future, app-wide; disabled buttons are excluded so they keep their existing `disabled:cursor-not-allowed` styling. Second: moved the Settings "Clear All Entries" button (added just above) into the same flex row as the four audit log retention buttons instead of stacking it on its own line below, per a screenshot from the human showing the desired one-row layout.

- **Shipped:** `6e18cb5`.
- **Acceptance in hindsight:** `npm run typecheck` and the full Vitest suite pass (55 tests, unchanged — layout-only change). Confirmed via `vite build` that the compiled CSS output actually contains `button:not(:disabled){cursor:pointer}`.
- **Note on capability added:** none — CSS and layout only.

### Rename the binder from Settings

Lets a user rename their ForwardScribe plan (`plan.title`, shown at the top of the Dashboard and the PDF export) from a new "Binder Name" card at the top of Settings, requested directly by the human from a screenshot of the Dashboard header. Pre-filled with the current title; Save is disabled until the field actually changes to something non-blank.

- **Shipped:** `c8781de`.
- **Acceptance in hindsight:** `npm run typecheck` and the full Vitest suite pass (58 tests, including 3 new in `tests/unit/routes/settings.test.tsx` covering the pre-filled value, Save staying disabled for an unchanged or blank/whitespace-only name, and a successful rename calling `updatePlan` with the trimmed title). Verified the new save-flow test fails when the handler is stubbed out.
- **Note on capability added:** none — routes through the existing `usePlanUpdater` → `savePlan` path, no new Tauri commands.

---

## Phase 10 — Document attachments (feasibility addendum)

**Status:** ✅ Done. This section originally recorded a feasibility analysis and proposed approach from a design conversation, not a committed task breakdown; it has since been implemented and verified (re-validation happened during implementation, not as a separate pre-step). Part A shipped `4b446cb`; Part B shipped `84e3770`, plus e2e-suite repair `b47b796` surfaced by Part B's testing. See the per-part status blocks below for verification detail. **Process gap (found in review, 2026-09-17):** unlike every other completed phase in this file, no `fs-v1.3-document-attachments` tag was ever cut — the "Git checkpoint" instruction below was never actioned even though the work landed and was verified. Recommend tagging current `master` (or the appropriate historical commit) retroactively before more work builds on top of this phase untagged.

**Prerequisite:** Phase 9 (`fs-v1.2-provider-picker`) complete and tagged.

**Goal:** let a Documents entry optionally carry an embedded copy of the actual file (PDF, image, Word doc, etc.) alongside its existing location/notes metadata, without weakening encryption or breaking the single-`vault.enc` model.

**Framing:** two independent pieces of work, in this order.

### Part A — vault I/O optimization (prerequisite, not attachment-specific)

`crypto.ts` and `vault-storage.ts` currently convert bytes to/from base64 using a naive char-by-char loop (`arrayBufferToBase64`/`base64ToArrayBuffer`), and `write_vault`'s IPC call serializes the payload as a JSON array of numbers rather than raw bytes. This already runs on every save today — invisible at current vault sizes — but becomes the dominant cost once attachments exist, since the *entire* vault re-encrypts and re-transfers on every single edit, attachment included.

Benchmarked against representative sizes (Node/V8 as a stand-in for the WKWebView's JavaScriptCore — different engine, but same algorithmic pattern, so the order of magnitude holds):

| Attachment size | Current (naive loop + JSON-array IPC) | Fixed (native base64 + raw-byte IPC) |
|---|---|---|
| 500 KB | ~35ms main-thread block | ~0.2ms |
| 5 MB | ~315ms | ~1.4ms |
| 25 MB | ~1,545ms | ~8ms |

Roughly a 190× improvement at the large end, because native/bulk operations replace interpreted per-byte loops and JSON serialization of a million-element array.

The fix is three isolated changes, **none touching AES-GCM/PBKDF2 itself** (do not treat this as license to modify the encryption path — it isn't):
1. Replace the char-by-char loops in `crypto.ts` with `Blob` + `FileReader` (native-code conversion instead of a JS loop).
2. Drop the redundant round-trip: `crypto.ts` base64-encodes the ciphertext into `EncryptedData.encrypted`, and `vault-storage.ts` immediately decodes it back to raw bytes to write to disk. That round-trip only exists for the encrypted export/import feature's benefit and isn't needed on the vault.enc save path — carry raw bytes straight through instead.
3. Replace `invoke('write_vault', { bytes: Array.from(bytesToWrite) })`'s JSON-array transfer with Tauri 2's raw-byte IPC (`tauri::ipc::Response` on the `read_vault` return side; the equivalent raw-request mechanism for `write_vault`'s argument — confirm the exact current API against Tauri 2 docs when implementing, not from memory).

This is decoupled from the attachment feature and independently valuable — every existing save gets marginally faster too, imperceptibly today but worth doing before it's load-bearing. Doing it first means the size caps in Part B can start more generous instead of needing a "raise the cap later" follow-up.

**Status:** ✅ Done (2026-07-29). Implemented as:
1. `crypto.ts`: `bytesToBase64`/`base64ToBytes` replace the char-by-char loops, using `Blob`+`FileReader` (encode) and `fetch()` on a `data:` URL (decode) — both native-code, no JS byte loop. Verified working under both the real WKWebView (manual round-trip below) and Vitest's jsdom environment.
2. Added `encryptPlanRaw`/`decryptPlanRaw` (return/accept `RawEncryptedData` — raw `Uint8Array` fields, no base64) alongside the existing base64 `encryptPlan`/`decryptPlan`, which now wrap the raw versions. `session-context.tsx` (the vault.enc save/load path) uses the raw versions; `export.tsx` (encrypted JSON export/import) is untouched and still uses the base64 versions, since that's the only feature that actually needs a string-embeddable format.
3. `vault.rs`: `read_vault` now returns `tauri::ipc::Response` (raw bytes; a missing vault and an empty vault both come back as zero bytes, matching existing frontend treatment of the two as equivalent). `write_vault` now takes `tauri::ipc::Request<'_>` and reads `InvokeBody::Raw` from it. `vault-storage.ts` calls `invoke('write_vault', bytesToWrite)` (passing the `Uint8Array` directly, not wrapped in `{ bytes: [...] }`), which Tauri 2 sends as `Content-Type: application/octet-stream` automatically. Confirmed against Tauri 2.11.5's actual source (`scripts/process-ipc-message-fn.js`, `scripts/ipc-protocol.js`, `src/ipc/protocol.rs`'s own parser test), not from memory, per the task's own instruction.

Verification: `cargo test` (31 passed), `cargo fmt --check`, `cargo clippy --all-targets` (clean), `npm run typecheck`, `npm run test:unit` (27 passed, `crypto.test.ts` extended to cover the raw path), `npm run build` all pass. Manually verified end-to-end in the real Tauri dev app (not just the test suite): unlocked an existing vault, edited data, confirmed the debounced save landed, relocked, relaunched, and confirmed the edit persisted through the new raw-byte `read_vault`/`write_vault` path.

### Part B — the attachment feature itself (after Part A lands)

**Tasks:**
1. Extend `Document` (`app/types/index.ts`) with an optional **array** of attachments (filename, MIME type, size, base64 data) — `attachments?: DocumentAttachment[]`, not a single attachment. Stored as ordinary JSON inside `Plan`, encrypted as part of the same single AES-GCM blob as everything else — no new encryption path, no new storage location. (Originally scoped as a single attachment per document; broadened to an array during implementation per explicit human direction after testing — see the implementation note below.)
2. Enforce size caps at upload time: reject files over the per-file cap with a clear message; warn as the running vault total approaches the total cap.
   - If Part A has shipped: ~15–20 MB per file, ~75–100 MB total. (Implemented as 20 MB / 100 MB in `app/lib/attachments.ts`.)
   - If Part A has not shipped: use the conservative pre-optimization caps instead — 5 MB per file, 25 MB total.
   - The per-file cap applies per file, not per document; a document with several attachments is checked against the running vault total on every new file added.
3. Render/preview: images and PDFs display inline via a `data:` URI directly from the decrypted in-memory attachment — no filesystem access needed.
4. Download: **implemented differently than originally scoped here** — see the implementation note below. Originally: decode the base64 to a `Blob`, `URL.createObjectURL()`, trigger via a hidden `<a download>` — standard web APIs, no new Tauri capability.
5. Update `README-INSTALL.md` / in-app copy if attachments meaningfully change the "what's in my vault" mental model for users. Done: added notes on the PDF export's digital-only exception and on `vault.enc` growing larger / syncing more slowly once attachments are added.

**PDF-inclusion decision (resolved 2026-07-29, per `CLAUDE.md`'s PDF-inclusion rule — asked, not assumed):** digital-only for v1. Attachments are viewable/downloadable in-app but are **not** embedded into the PDF export. The Runbook entry for a Document with an attachment notes that one is on file in the app (filename + size) rather than inlining the binary — keeps the catastrophic-failure-fallback PDF lightweight and `pdf-generator.ts` untouched by this feature.

**Implementation note — download mechanism changed from the original scope (resolved 2026-07-29, human-directed):** the originally-scoped `<a download>` approach was implemented first and had two problems found in manual testing:
1. It silently saved to the default Downloads folder with no prompt and no way to choose a destination — flagged as "not user friendly... will lead to confusion and potential misuse" (e.g. no visible confirmation a download happened, no way to avoid overwriting a same-named file).
2. A version that awaited an async base64 decode before clicking the link caused the download to silently no-op on WebKit, because Safari/WebKit only honors `<a download>` when the triggering click happens synchronously inside the user-gesture event handler — the `await` dropped it outside that window.

Fixed by replacing the browser-download trick with a native "Save As" dialog: `@tauri-apps/plugin-dialog`'s `save()` (already available — `dialog:default` was already granted) to pick a destination, then `@tauri-apps/plugin-fs`'s `writeFile()` to write the decrypted bytes there. This is a deliberate, explicit decision to add a new capability, made by the human after seeing the UX problem firsthand — not scope creep discovered independently.

**Capability change:** `src-tauri/capabilities/default.json` now includes `fs:allow-write-file` (added `tauri-plugin-fs` as a dependency and registered it in `src-tauri/src/lib.rs`). This is the narrowest permission bundle the plugin offers for writing — it does **not** include `create`, `copy_file`, `remove`, `rename`, `mkdir`, or any other fs command, unlike the broader `fs:write-files` or `fs:write-all` bundles.

**Guardrail to preserve (read before adding more fs usage):** `fs:allow-write-file` ships with an empty path scope, and the plugin refuses any path outside it; `save()` adds just the file the user picked (corrected 2026-12-16: this used to say Tauri didn't restrict paths). The same rule is also enforced in `app/lib/attachments.ts`'s `downloadAttachment`: it must only ever call `writeFile` with a path that came back from `save()` itself, never a path constructed from vault content, imported data, or any other untrusted source. Any future feature that needs filesystem access should get the same kind of deliberate, scoped review — do not widen this to `fs:default`, `fs:write-files`, or `fs:write-all` just because the plugin is already a dependency. This mirrors the reasoning already applied to the still-out-of-scope "open in native app" idea below, which needs *read* access and would be a broader, separate grant.

**Acceptance criteria:**
- Attachments round-trip correctly through encrypt/decrypt (upload → save → reload → matches original bytes). ✅ Verified manually in the running dev app (attach → save → lock → reopen → attachment still present).
- Multiple attachments per document work correctly, each individually removable and downloadable. ✅ Verified manually.
- Size caps enforced with clear user-facing messaging, both per-file and running total.
- Image/PDF attachments preview inline; all attachment types are downloadable via a native Save As dialog (not a silent background download). ✅ Verified manually — download dialog opens, chosen file is written correctly.
- If Part A shipped: a 15–20 MB attachment save stays well under ~100ms main-thread block (spot-check against the benchmark numbers above).
- No change to AES-GCM/PBKDF2 parameters or the encrypted export/import format.

**Migration note — legacy single-`attachment` field (found and fixed 2026-07-29):** while testing, a document saved under the original (pre-multiple-attachments) schema had its data orphaned under the old singular `attachment` key once `Document` was broadened to `attachments?: DocumentAttachment[]` — the field was still on disk, just no longer read by the UI. Since this interim schema was never shipped (dev-only, mid-session), no general migration tooling was needed; `app/lib/session-context.tsx`'s `ensurePlanStructure` now runs `migrateLegacyDocumentAttachment` on every loaded document, which lifts a legacy `attachment` into `attachments` (appended after any already-migrated entries) and drops the old key. Covered by `tests/unit/lib/session-context.test.ts`.

**Dev tooling note:** `tauri`'s `devtools` Cargo feature was enabled in `src-tauri/Cargo.toml` (previously `features = []`) after losing significant time this session to Vite dependency-reoptimization/HMR instability and, separately, to a stale `target/release/bundle` build being launched instead of the dev build — both far easier to diagnose with DevTools' Console/Network tabs available via Cmd+Option+I. Kept on going forward per human decision.

**Correction — devtools re-scoped to debug builds only (pre-launch review, 2026-09-17):** the explicit `devtools` feature was removed from `src-tauri/Cargo.toml`'s `tauri` dependency (back to `features = []`). This isn't a reversal of the reasoning above — the original debugging need was real and DevTools remain fully available under `npm run tauri dev`. What changed is the stakes: `devtools` was a Cargo feature, not a debug-only runtime toggle, so it applied to every build indiscriminately, including the release DMG users actually install — leaving the WebView Inspector reachable by anyone with brief local access to the machine, able to read a decrypted, unlocked vault's contents straight out of JS memory. That risk wasn't worth it once real end-of-life planning data is going in. Confirmed against `wry` 2.11.5's actual source (not from memory, per this project's own convention): `wry`/`tauri-runtime-wry` gate the inspector behind `cfg(any(debug_assertions, feature = "devtools"))`, so debug builds get it automatically with no feature flag needed, and only the explicit feature forces it on in release. Verified directly: a fresh `npm run tauri build` release binary's `strings` output has zero occurrences of the WKWebView `setInspectable:` selector — the inspector code path is compiled out entirely, not just runtime-disabled — while the `npm run tauri dev` debug binary still contains it. Full suite re-verified clean after the change: `cargo test` (33/33), `cargo fmt --check`, `cargo clippy --all-targets`, `npm run build`, `npm run tauri build`.

**Git checkpoint:** commit + tag `fs-v1.3-document-attachments`. If Part A is done as standalone prep work ahead of Part B, it may warrant its own earlier checkpoint (e.g. `fs-v1.2b-vault-io-perf`).

**Out of scope for this phase:**
- "Open in native app" (e.g. launching Word for a `.docx`) — requires writing decrypted bytes to a temp file and invoking the OS opener. `src-tauri/capabilities/default.json` now allows `core:default` + `dialog:default` + `fs:allow-write-file` (added in this phase for the Save-As download flow above) — but this feature would additionally need *read*-oriented fs permissions and the ability to invoke an external process, a broader and separate risk profile from a user-directed one-way write. Still the first point decrypted content would touch disk outside `vault.enc` in a way the app doesn't fully control (an external app now has it open). Worth a dedicated future phase with its own security review, not bundled here.
- Video or large media files — this is a document-location tracker, not general file storage; the size caps are deliberately sized to discourage that use.
- Any change to the AES-GCM/PBKDF2 encryption algorithm or parameters.
- API-based cloud storage integration of any kind (already prohibited generally per `CLAUDE.md`).

---

## Phase 11 — Universal export-sensitivity control

**Goal:** generalize the per-document sensitivity control that Documents already has (`Document.sensitivity`, excluded from PDF export by default) to every section in the app, so every piece of content is exportable-or-not at the user's discretion, consistently — plus render the PDF sections/fields the pre-launch review (2026-09-17) found missing entirely. Triggered by that review's finding that the PDF export — the catastrophic-failure-fallback Runbook — silently omits large parts of the schema (`willTestaments` entirely, most of Financial, chunks of Physical Security/Security & Recovery/Emergency/Accounts, the whole Notes page), which the human decided was the right moment to fix the underlying pattern, not just the missing content.

**Framing:** three sub-phases, each its own checkpoint, sequenced A → B → C because each depends on the last landing first (B is meaningless without A's data to persist; C is meaningless without B, since a real user's existing sensitive content needs to have been marked before PDF rendering starts respecting it):

- **Sub-phase A — data model + migration** (this entry's detailed scope; tagged `fs-v1.4a-sensitivity-model`).
- **Sub-phase B — shared UI component + section-by-section rollout** (task outline below; to be detailed further when reached).
- **Sub-phase C — missing-content rendering + export-screen generalization** (✅ done; tagged `fs-v1.4c-pdf-completeness`). **Phase 11 is complete.**

### Decisions made before implementation (recorded here per the PDF-inclusion-decision convention established in `8835d32`)

1. **Data model reuses `SensitivityLevel` (`'normal' | 'high'`) everywhere, not a new boolean type.** A boolean would need the same two user-facing labels anyway, so nothing is saved by introducing a second type, and `WillTestamentsInfo.sensitivity` already committed the codebase to this type for section-level use before this phase existed.
2. **Granularity is per-section, not uniform:** array-backed content (bank accounts, security questions, contacts, etc.) gets per-entry `sensitivity`; standalone free-text fields (`passwordManagerNotes`, `generalNotes`, etc.) get their own named `<field>Sensitivity` field instead of being forced into a list-item shape they don't have. See the field-by-field table in Sub-phase A below.
3. **Home is per-entry**, confirmed against the real code (`app/routes/home.tsx`, `HomeItem` in `app/types/index.ts`) before assuming the review proposal's categorization was correct — `home.tsx` builds `HomeItem` as a flat list (`id, title, notes, dateCreated, dateModified`), no nested categories, so it follows the same per-entry pattern as every other list-backed section.
4. **`PhysicalSecurityInfo.keys` vs `physicalKeys` bug — fixed in Sub-phase C, not here.** The live UI (`physical-security.tsx`) reads/writes `keys`; `pdf-generator.ts` and `dashboard.tsx`'s completeness calculation both read the separate, dead `physicalKeys` field (populated only by `demo-data.ts`). Real users' physical keys are invisible in both the PDF and the dashboard completeness tracker today. Bundled into Sub-phase C since that's the same code region as the rest of the missing-content rendering work.
5. **Contacts' `notifyBeforeSocial` and Accounts' `cloudServices.billingWarning` PDF-filtering behavior is retired.** Today, `pdf-generator.ts` only ever shows contacts flagged `notifyBeforeSocial` and cloud services flagged `billingWarning` — all other contacts and cloud services are invisible in the PDF regardless of sensitivity, an unrelated-flag-based filter rather than a deliberate content decision. Going forward, every contact and every cloud service appears in the PDF, gated only by sensitivity like everything else. This is a `pdf-generator.ts` change, so it belongs in Sub-phase C — recorded here so it's on the record before implementation starts, not decided ad hoc when C is reached.

### Sub-phase A — data model + migration

**Status:** ✅ Done.

**Tasks:**
1. Add `sensitivity?: SensitivityLevel` to every array-item type not already carrying it: `Contact`; Access's `PrimaryEmail`, `Device`, `NetworkInfrastructure`, `IoTDevice`; Accounts' `Subscription`, `CloudService`, `Domain`, `HostingAccount`, `SocialMediaAccount`; Emergency's `MeetingLocation`, `EmergencyContact`, `GrabListItem`; Will & Testaments' `EstateContact`, `Asset`; all 12 Financial arrays' item types (`BankAccount` … `TaxDocument`); Physical Security's `Safe`, `Cabinet`, `SecuritySystem`, `Key`; Security & Recovery's `SecurityQuestion`; `Note`; `HomeItem`. 34 types in total (the Step 1 proposal estimated ~33 — `SecurityQuestion` was missed in that estimate's arithmetic, not in its granularity table, which did call it out correctly).
2. Add the nine standalone `<field>Sensitivity: SensitivityLevel` fields (required, matching `WillTestamentsInfo.sensitivity`'s existing pattern) for section-level free-text fields: Access's `passwordManagerNotesSensitivity`, `twoFANotesSensitivity`; Emergency's `utilityShutoffNotesSensitivity`, `generalNotesSensitivity`; Will & Testaments' `funeralPreferencesSensitivity`, `specialInstructionsSensitivity`, `generalNotesSensitivity`; Security & Recovery's `backupCodesSensitivity`, `recoveryNotesSensitivity`.
3. `Document.sensitivity` confirmed already correct — no change needed there; the belt-and-suspenders fix is in `ensurePlanStructure` (task 4), which now backfills it too even though no real data currently needs it.
4. Extended `ensurePlanStructure` (`app/lib/session-context.tsx`) with a new exported helper, `withDefaultSensitivity`, applied via `.map()` to all 34 array-item types above (plus `Document`, which already had the field) — backfills a missing per-entry `sensitivity` as `'normal'`. This is the fix for the undefined-sensitivity bug found in Documents' own pre-existing filter logic during the pre-launch review (an entry with `sensitivity: undefined` matched neither `'normal'` nor `'high'`, silently vanishing from both the UI grouping and the PDF). The nine standalone fields are backfilled by the pre-existing per-section `{...defaults.section, ...plan.section}` merge pattern already in `ensurePlanStructure` — no new mechanism needed there, just adding the fields to `createEmptyPlan`'s defaults (all seeded `'normal'`).
5. **Optionality deviates from `Document.sensitivity`'s required field, deliberately.** `Document.sensitivity` is required (no `?`); the 34 new array-item fields are optional (`sensitivity?:`). Reason, found while implementing, not anticipated in the Step 1 proposal: several route files (`home.tsx`, `notes.tsx`, `financial.tsx`'s twelve handlers, `will-testaments.tsx`'s two handlers) construct their entry objects as explicitly-typed literals (`const item: BankAccount = {...}`) rather than via an `as Type` cast the way `documents.tsx`/`emergency.tsx`/`access.tsx`/etc. do — a required field would have failed to typecheck at every one of those construction sites, which is a UI-file change explicitly out of scope for this sub-phase. Optional fields, backfilled at load time by `ensurePlanStructure`, achieve the identical runtime guarantee (every entry has a resolved `sensitivity` by the time any UI ever sees a loaded `Plan`) without touching a single route file. Sub-phase B's UI rollout will have those route files write `sensitivity` explicitly going forward, at which point tightening these to required becomes a natural (optional) follow-up — not required for this sub-phase's correctness.
6. `demo-data.ts` updated to supply the nine now-required standalone fields (mechanical fix, forced by task 2 above making them required — not a UI change, a fixture-file type-contract fix with zero visible behavior change).
7. Will & Testaments' existing section-level `sensitivity` field is **not** wired as the seed default for new `estateContacts`/`assets` entries in this sub-phase — that touches form initial-state code and belongs in Sub-phase B. Left a comment on the field in `app/types/index.ts` marking where that hook-in point will be.

**Acceptance criteria:**
- Every field above exists on the correct type. `npm run typecheck` clean.
- `ensurePlanStructure` backfills every one of them correctly — verified, not just read: `tests/unit/lib/session-context.test.ts` adds a `withDefaultSensitivity` unit test (3 cases), a table-driven test over all 35 array-item types touched (missing → `'normal'`, existing `'high'` preserved — 70 cases), a table-driven test over all 9 standalone fields (missing → `'normal'`, existing `'high'` preserved — 18 cases), and a dedicated `Document.sensitivity` regression pair covering the exact bug found in review. 97 tests in this file (151 total in the suite, up from 58).
- No UI file changes (`app/routes/*.tsx`, `app/components/*.tsx` untouched). No changes to `pdf-generator.ts` or `export.tsx`. (`demo-data.ts` was touched — a data-fixture file, not a route or component, with zero visible behavior change; see task 6.)
- `cargo test` (33 passed, unaffected — no Rust touched), `cargo fmt --check`, `cargo clippy --all-targets`, `npm run typecheck`, `npm run test:unit` (151 passed), `npm run build` all clean.

**Git checkpoint:** commit + tag `fs-v1.4a-sensitivity-model`.

**Tag housekeeping done alongside this checkpoint:** `fs-v1.3-document-attachments` was never tagged when Phase 10 shipped (2026-07-29), found during the pre-launch review. Retroactively tagged at `b47b796` (the e2e-suite repair that closed out Phase 10's work, after Part A `4b446cb` and Part B `84e3770`) so the tag sequence stays meaningful before this sub-phase's own tag.

### Sub-phase B — shared UI component + section rollout

**Status:** ✅ Done (with 2 standalone fields explicitly deferred to Sub-phase C — see below). Tagged `fs-v1.4b-sensitivity-ui`.

Extracted Documents' existing `<Select>`-plus-conditional-note pattern into one shared component (`app/components/SensitivityControl.tsx`) with three exports: `SensitivitySelect` (the Select-plus-conditional-note control, for an entry's add/edit modal), `SensitivityBadge` (a small badge on flagged entries in the list itself — deliberately lighter than Documents' grouped-list treatment, given how often it repeats across Financial's 12 lists), and `IncludeInExportCheckbox` (the standalone-field variant: a plain "Include in PDF export" checkbox beneath a free-text field, checked = `'normal'`/unchecked = `'high'`). No fourth variant was needed anywhere in the full rollout.

**Reconciled scope (checked against the Sub-phase A audit and `app/types/index.ts` directly, not assumed):** 34 list-entry types across 10 route files, 9 standalone fields across 4 route files. Documents itself untouched throughout, as planned.

**Pilot batch** (commit `23e2097`): **Access** (all 4 list-entry types + both standalone fields, the latter wired into the existing local-draft-plus-explicit-Save pattern), **Contacts** (the single `Contact` type, in its card-grid layout), **Will & Testaments** (both list-entry types + all 3 standalone fields, plus wiring the section's existing `sensitivity` field as the seed default for new `estateContacts`/`assets` entries — deferred from Sub-phase A task 7).

**Remainder batch**, one commit per section (`0dbb1be` Accounts, `e0a2d3e` Physical Security, `35c6716` Emergency, `44bc151` Security & Recovery, `a7b3347` Notes + Home, `34c09de` Financial), covering the remaining 7 route files:
- **Accounts**: all 5 list-entry types (`subscriptions`, `cloudServices`, `domains`, `hosting`, `socialMedia`).
- **Physical Security**: all 4 list-entry types (`safes`, `cabinets`, `securitySystems`, `keys`). Wired onto the correctly-named `keys` field only — the pre-existing `keys`/`physicalKeys` field-name bug (`pdf-generator.ts`, `dashboard.tsx` read the dead `physicalKeys` field instead) was left untouched, confirmed scoped to Sub-phase C decision 4.
- **Emergency**: all 3 list-entry types (`meetingLocations`, `emergencyContacts`, `grabList`) plus both standalone fields (`utilityShutoffNotesSensitivity`, `generalNotesSensitivity`).
- **Security & Recovery**: the `securityQuestions` list-entry type only. **`backupCodesSensitivity`/`recoveryNotesSensitivity` deliberately NOT wired** — their underlying `backupCodes`/`recoveryNotes` fields have no UI anywhere in the app today (populated only in `demo-data.ts`, read once by `dashboard.tsx`'s completeness counter). Sub-phase C's outline already owns rendering these fields for the first time; a checkbox with no field to sit beneath it would be scope creep into that work. Confirmed with the human before proceeding rather than improvising a UI here. **Carry this into Sub-phase C's scope explicitly**, alongside the rest of Security & Recovery's missing content.
- **Notes** and **Home**: their single list-entry type each (`Note`, `HomeItem`). Both build their saved entry as an explicit typed literal rather than spreading `formData` (per Sub-phase A task 5's note about which route files do this), so `sensitivity` is set explicitly in that literal.
- **Financial**: all 12 list-entry types, via a single shared `SensitivityBadge` insertion in the common `renderCard()` renderer (Financial already unifies card rendering across categories) plus a `SensitivitySelect` in each of the 12 add/edit modals. Applied via a scripted regex transform over the 12 near-identical `useModalForm`/`handleSaveX`/modal blocks, verified by typecheck, build, and per-category occurrence counts before committing. **Found and documented (not fixed) a pre-existing, unrelated bug while here:** the "Add Financial Item" picker's category-selection `switch` has no case for `accountants`, `residual`, or `crypto` — 3 of the 12 categories can never be created via that picker (existing entries of those types can still be edited). Out of scope for this rollout; a test documents the current behavior so it doesn't regress silently, and it's flagged here for whoever picks it up.

**Bug found and fixed mid-rollout, its own commit (`bd4bcf0`):** manual e2e verification (below) with a deliberately long test string — the pilot's own screenshots only ever used short names ("Jane Doe", "test@example.com"), which never exercised this — showed `SensitivityBadge` winning a flex-shrink fight against a `truncate`d title in Financial's narrow 4-column card grid, collapsing an institution name to a single visible pixel while the badge itself wrapped to two lines. Fixed at the shared-component level (`SensitivityBadge` gets `flex-shrink-0 whitespace-nowrap`) plus `flex-wrap` added to all 22 title-row containers across every route touched by this phase (both pilot and remainder), so a badge that can't fit next to a long title now wraps to its own line instead of crushing the title. This is the one adjustment the shared component needed once tested at real scale with real-length data, beyond what the 3-section pilot surfaced.

- **Acceptance in hindsight:** `npm run typecheck` and the full Vitest suite pass (203 tests — 19 new since the pilot's 184: `accounts.test.tsx` (3), `physical-security.test.tsx` (2), `emergency.test.tsx` (4), `security-recovery.test.tsx` (2), `notes.test.tsx` (2), `home.test.tsx` (2), `financial.test.tsx` (4)). `npm run build` clean. Manual round-trip verification (create entry → mark High Sensitivity → Save → full page reload → re-unlock → confirm both the entry and its badge survived) done for **Financial** and **Physical Security** via a temporary Playwright spec (not committed) using the project's real `tests/e2e/tauri-mock.ts` and `helpers.ts` — not the native Tauri window, which was running against a real vault mid-pilot and was quit rather than risked. The temporary spec also caught the flex-shrink bug above (a long-title assertion failing with a literal `width: 0` bounding box) and confirmed the fix (title width 88px, badge on its own line) before being deleted.
- **Note on capability added:** none across the whole sub-phase — no new Tauri commands or capability grants; pure frontend, reusing the existing `usePlanUpdater` → `savePlan` path throughout.
- **Carried into Sub-phase C:** the 2 deferred Security & Recovery standalone fields (above), the `keys`/`physicalKeys` bug (already tracked, decision 4), and the Financial "Add Item" picker's missing 3 categories (newly found, not previously tracked anywhere).

### Sub-phase C — missing-content rendering + export-screen generalization

**Status:** ✅ Done — both parts. Tagged `fs-v1.4c-pdf-completeness`. This closes out Phase 11.

This is the sub-phase that makes the catastrophic-failure-fallback PDF actually complete; A and B were the foundation for it.

#### Part 1 — content completeness

1. **Schema-completeness harness written first** (`1269c07`, `tests/unit/lib/pdf-generator.completeness.test.ts`), committed ahead of the rendering it tests. It builds a fully populated synthetic `Plan` where **every object is typed `Required<T>`**. Adding a field to any type in `app/types/index.ts` therefore fails typecheck in this file until the fixture covers it, and once it does, the walker demands that the PDF render it. That's a structural guard against this bug class coming back. Every value is a unique token (`#N_…#` normal, `#H_…#` high; numbers 7xxxx/9xxxx), and high entries sit *first* in every list so "take the first entry" leaks are caught. It runs against two fixture variants (standalone fields normal / high) and asserts three things: every normal field renders by default, no high field renders by default, and every field renders when high content is included. Enum and boolean fields are asserted separately as readable labels ("Status: Cancel", "Wishes: Export data first, then close", …). A small helper (`tests/unit/lib/pdf-test-utils.ts`) extracts rendered text from jsPDF's uncompressed `(text) Tj` output. That required splitting `buildPDF` (returns the doc) out of `generatePDF` (saves it), done as its own commit (`9e36a86`).
   - **Baseline against the pre-change generator:** 154 normal fields missing and **61 high-sensitivity fields leaked by default**. Every section except Documents ignored sensitivity entirely, so Sub-phase B's markings had no PDF effect until this phase. With high content included, 278 of 410 fields were missing.
   - **Demo data vs synthetic (task 7):** demo data only has `'high'` examples in Documents, and it can't be forced to cover every field of every type, including the older fields below. So the harness uses synthetic data. Demo data gets a separate smoke/regression test (`tests/unit/lib/pdf-generator.test.ts`). The harness was mutation-checked: removing one `detail(...)` line fails it with the exact field paths, and forcing high content through fails the leak assertions.
2. **Rendering** (`4fc8a92`). `pdf-generator.ts` was rewritten around a handful of layout helpers (section, subheading, entry, labelled detail, paragraph, muted note), keeping the existing visual conventions. It now renders every user-enterable field:
   - Will & Testaments, entirely new: the key documents/people fields, estate contacts, assets (distribution shown by `inputMode`, as in the UI; beneficiaries resolved to names), and the three standalone fields.
   - All 12 Financial lists. `financialAdvisors` is folded into "Financial Professionals" alongside accountants, so the header matches its contents.
   - Cabinets and security systems, the grab list (sorted by priority), Emergency general notes, subscriptions, hosting, backup codes and recovery notes, the Notes page (pinned first), and `Document.notes`.
   - Fields previously skipped within entries that already rendered (e.g. primary-email notes, meeting-location notes, domain notes).

   Sensitivity now gates every list entry and standalone field, through one per-section `includeHigh(section)` function. Withheld list entries leave a count ("2 high-sensitivity entries not included in this printout."), and a withheld standalone field leaves "High-sensitivity: not included in this printout." That way the reader knows to look in the app rather than assuming nothing exists. This generalizes Documents' pre-existing "(high sensitivity excluded)" line. The **First 24 Hours checklist** is sensitivity-aware too: it previously leaked high contacts' names, the password-manager notes, and the first meeting location regardless of marking.
3. **`keys`/`physicalKeys`** (`929d76e`). `git log -S physicalKeys` back to the initial upstream release confirmed that only `demo-data.ts` ever wrote `physicalKeys`; no UI code path did. So this is a read-side fix with no migration. Changes:
   - `pdf-generator.ts` and `dashboard.tsx` read `keys`.
   - Demo data populates `keys` using the fields the live UI edits (`keyType`/`location`/`opensWhat`/`notes`).
   - The dead `physicalKeys` field is removed from `PhysicalSecurityInfo`, so nothing can read it again.
   - **Same bug class fixed on the same line:** the dashboard's Physical Security count also read a nonexistent `securityCabinets` field instead of `cabinets`.
   - Regression tests cover the PDF, demo data, and the dashboard counter (new `tests/unit/routes/dashboard.test.tsx`).
4. **Backup Codes / Recovery Notes UI** (`29a9d13`). There's a textarea card for each in `security-recovery.tsx`, using the same local-draft-plus-explicit-Save pattern as Access's standalone notes, with `IncludeInExportCheckbox` ids `backupCodesSensitivity`/`recoveryNotesSensitivity`. Both ids were grepped across the codebase first; they appear only as data-model field names, with no DOM id collisions. Both fields render in the PDF (part of `4fc8a92`).
5. **Curation filters retired** (part of `4fc8a92`), per decision 5. Every contact (sorted by `order`) and every cloud service renders, gated only by sensitivity. Both flags still print as labels ("Notify privately before any public announcement", "Billing risk: charges continue until cancelled"). They also still drive their own First 24 Hours checklist items, which is what those flags mean. The section is renamed from "Priority Contacts" to "Contacts", and "Critical Accounts" to "Accounts".
6. **Financial "Add Item" picker** (`2a9952d`): added the missing `accountants`/`residual`/`crypto` cases. The Sub-phase B test that documented the gap is replaced by a table test proving all 12 categories open their add modal (3 failed before the fix, as expected).
7. **Demo data audit:** see task 1 (synthetic data used for the high-sensitivity direction, and why). Beyond the `keys` fix, demo data was not otherwise changed.

**Found and fixed along the way (not in the original outline):**
- **Will & Testaments dropped `sensitivity` on save** (`4413003`). `handleSaveContact`/`handleSaveAsset` build their saved entry as an explicit typed literal and never copied `sensitivity` from the form. A High marking chosen in the modal was therefore silently lost on save and backfilled to `'normal'` on the next load. This was harmless while these lists were absent from the PDF, but would have become a leak the moment Part 1 rendered them, so it was fixed first. Sub-phase B's tests only checked the modal's seeded state, never the saved payload; the new regression tests check the payload and failed before the fix. Every other route's save path was re-audited: all either spread `formData` or set `sensitivity` explicitly.
- **Live-UI fields vs older fields.** `ResidualIncome`, `CryptoCurrency`, `Safe`, `Key` and `SecurityQuestion` each carry two sets of fields: the ones the live UI edits (e.g. crypto `currencyType`/`exchangeWalletProvider`/`accessInstructions`/`trustedContact`) and older ones only demo data populates (`type`/`platform`/`holdings`/`accessInfo`). The old PDF printed only the older set, so a real user's crypto entry rendered as `• undefined (undefined)`, the same class of bug as `keys`. The PDF now prints both sets when present, so nothing on record is lost.
- **Long fields ran off the page.** The old renderer checked for 30 units of space and then wrote a whole wrapped block, so a long note could run past the bottom of a page. Wrapped text is now written and page-broken line by line (regression test asserts every text line's y coordinate sits within the page).
- Every section now prints its heading, with "Nothing recorded in this section." when empty, instead of some sections vanishing and others printing placeholders.

**Decisions made during implementation (recorded per the PDF-inclusion-decision convention):**
- **`notificationPlan` is not rendered.** It has no UI anywhere in the app (only demo data populates it), so there's nothing a user could have entered. It's explicitly listed as skipped in the harness. If a UI for it is ever added, it needs a PDF decision.
- **Will & Testaments' key documents/people fields** (`willLocation`, `executor`, …) always print. They have no sensitivity control of their own, and the section-level `sensitivity` field is a seed default, not a PDF gate (unchanged from Sub-phase A's note on the type).
- **Beneficiary names print with their asset.** A beneficiary is part of the asset's distribution instructions, so the name prints whenever the asset does, even if that person's own estate-contact entry is High and withheld (their phone, email, address, and notes stay withheld). Covered by a test.
- **Assets print only their active distribution mode** (`simpleDistribution` or structured beneficiaries), matching the UI, so stale data from a mode the user switched away from can't mislead an executor.

#### Part 2 — export mechanism generalization

8. **`generatePDF(plan, inclusions)`** (`a010feb`). The single `includeHighSensitivity` boolean is replaced by `HighSensitivityInclusions`, a `Partial<Record<ExportSection, boolean>>` over the 11 top-level sections (`EXPORT_SECTIONS`). A section missing from the map keeps its high content excluded, preserving the old default. `countHighSensitivity(plan)` lives next to the renderer so the counts follow the same rules as what it withholds: list entries, plus standalone fields *with content*.
9. **`export.tsx`.** The Documents-only banner is replaced by one row per section that has high-sensitivity content: section name (from the existing `navigation.*` labels), count, "will be excluded/included", and an independent "Include anyway" checkbox (`include-high-<section>`, no id collisions), all unchecked by default. The "What's included" list was updated to describe the full PDF contents.
10. **Audit log.** `export_pdf` entries now use the app's existing structured-detail shape (`details` + `changes[]`, as rendered by the Audit page and its CSV export). For example: `details` = "Exported PDF document (high-sensitivity content included for 1 of 3 sections)", `changes` = ["Documents: 1 high-sensitivity item included", "Financial: 2 high-sensitivity items excluded", …]. It records "(no high-sensitivity content)" when there was nothing to decide.

**Tests:**
- Per-section isolation for all 11 sections: including only section X reveals exactly X's high content, and no normal content goes missing.
- `countHighSensitivity` is checked against counts derived independently from the completeness fixture (unique high entries/fields per section).
- `tests/unit/routes/export.test.tsx` (6 tests): one row per section with content, unchecked defaults, independence, the exact map passed to `generatePDF`, and the audit entry, both with and without high content.

#### Acceptance

- `npm run typecheck` clean. `npm run test:unit`: **279 passed** (28 files; up from 203 at the end of Sub-phase B). `npm run build` clean. No Rust touched, so `cargo test`/`fmt`/`clippy` are unaffected.
- **E2E:** new `tests/e2e/pdf_export.spec.ts` (`942dcef`; there was no PDF e2e coverage before). It runs on the Vite dev server with the project's `tauri-mock`, never the native window, which opens the maintainer's real vault. Full Playwright suite: **6/6 passed**. The spec:
  - Enters high backup codes and normal recovery notes via the new cards, a high crypto entry via the fixed picker, and a normal bank account.
  - Checks that the Export page shows exactly two unchecked section rows.
  - Generates the PDF by default and then with only Financial included, asserting on the downloaded file's text: the crypto entry is absent, then present; backup codes stay withheld; recovery notes and the bank are always present.
  - Checks that the audit log shows the per-section lines.
- **Manual verification, Part 1:** generated real PDFs from the full demo plan plus one High entry in each of six sections and two High standalone fields. Rasterized every page (17 pages default, 18 with everything included) and inspected them visually: every section present and readable, withheld entries replaced by their notices, long multi-line fields wrapping and flowing across pages. A per-page text scan confirmed that no High test string appeared in the default PDF and that all of them appeared with everything included.
- **Manual verification, Part 2:** screenshot of the Export page with Financial checked and Security & Recovery unchecked shows the per-section rows and their live excluded/included status. The e2e run above confirmed the downloaded PDF matched exactly that selection.
- **Note on capability added:** none. No new Tauri commands or capability grants; the PDF still downloads via jsPDF's existing `save()` path.

**Out of scope, noted for later** (both resolved after the phase was tagged, untagged):
- ~~The dashboard's "high-sensitivity documents will be excluded" warning (`dashboard.tsx` `getWarnings`) still counts Documents only.~~ Fixed in `0c06f1b`: it now sums every section via `countHighSensitivity`, matching the Export page.
- ~~Demo data still populates the older crypto/residual/safe/security-question fields rather than the ones the live UI edits.~~ Fixed in `d6cda6d`: demo data uses the current field names, and the older fields were removed from the types and the PDF.

---

## Phase 12 — Public release (1.3.0)

**Status:** ✅ Done (2026-12-15), tagged `fs-v1.6-public-release`. Decided by the human on 2026-12-11: ForwardScribe goes public as `github.com/bravo-pixels/ForwardScribe` with a fresh history (one initial commit), support at support@bravopixels.com, Apple Silicon Mac first, Windows and Linux in Phase 13. The maintainer's existing Developer ID certificate is used for public releases.

**Done before the tasks below:**
- `ba65a05`: removed `@react-router/serve`, an unused production web server that carried the critical `proxy-addr` advisory. `isbot` and `@react-router/node` stay: React Router's built-in server entry imports them at build time.
- `326cfc2`: dependencies updated within their current majors (React Router 7.18.7 security fix, Tauri 2.13 on both the JS and Rust sides). `npm audit` 16 → 1 (i18next, moderate, unreachable: only bundled resources are loaded); `cargo audit` clean.
- `1fc0dd2`: Inter 4.1 ships in `public/fonts` instead of loading from Google Fonts on every launch, which broke constraint 4.

### Tasks

1. **Opt-in vault security upgrade (PBKDF2 100,000 → 600,000).** Approved by the human, as an explicit instruction to change the PBKDF2 parameters (constraint 1, "What NOT to do"). AES-GCM, SHA-256, and salt/IV sizes are unchanged.
   - `vault.enc` format 2 records the iteration count; format 1 is read as 100,000. Encrypted backups get `"version": 2` with an `iterations` field; version 1 backups still import.
   - 1.3.0 reads both formats but keeps writing format 1 at 100,000 until the human clicks **Upgrade vault security** in Settings, so devices sharing a vault can update to 1.3.0 at different times. 1.2.1 can't open a format 2 vault. After the upgrade, the vault and new backups use 600,000.
   - Before the first format 2 write, the format 1 file is copied into `rejected/` (never delete user files).
   - Unknown format versions get a "made by a newer version" message, not "incorrect passphrase". Iteration counts below 100,000 or above a sane ceiling are rejected as damaged.
   - Tests: fixed format 1 vault and backup fixtures made by 1.2.1's code must keep opening; round-trips; rejection cases; the upgrade writes format 2 and leaves the copy.
   - **Key reuse (human-approved, 2026-12-11):** 1.2.1 derived a new key on every save. At 600,000 rounds that made each save about 50 ms slower, which widened an existing race: section cards build the next plan from the copy the page last rendered, so a second Save before the first finished overwrote it (the PDF e2e test caught this). The session now derives the key once (at unlock, on a vault another device rewrote, on passphrase change and on upgrade) and keeps it as a non-extractable `CryptoKey`; every save uses it with a fresh random IV and the vault's salt. Saves are faster than in 1.2.1. The passphrase is still held in memory as before, because re-reading a vault another device saved with a new salt needs it. The underlying stale-plan race (present since upstream, because `savePlan` first waits on the disk check) is fixed separately: each save is re-applied on top of any save still in progress (`rebaseEdit` in `session-context.tsx`), saves are written one at a time in order, and the audit entry is stamped before the next save can copy the binder. Concurrent edits to the same list still take the later list, which needs two dialogs open at once.
   - ✅ Done: `vault.enc` format 2, backup version 2, Settings → Encryption → **Upgrade Vault Security**, and 1.3.0's handling of vaults another device upgraded. Unit 357, e2e 10 (new `vault_security.spec.ts` upgrades a real 1.2.1 fixture vault through the UI).
2. **Check for updates.** Settings shows the installed version and a button that opens the GitHub Releases page in the default browser. The app makes no network call and nothing downloads or installs (no auto-update). Opening a URL needs either `tauri-plugin-opener` scoped to that one URL or a command like `open_rejected_folder`; ask the human before adding the plugin. ✅ Done: the human chose a command (2026-12-11). `open_releases_page` in `src-tauri/src/about.rs` opens only the fixed address with `/usr/bin/open`, so there are no new dependencies or capabilities; Phase 13 ports it with `open_rejected_folder`. The version shown comes from `tauri.conf.json` at build time (`__APP_VERSION__` in `vite.config.ts`), and the address is also shown as text in case the browser can't be opened.
3. **Public identity.** Repository address in Settings, `README-INSTALL.md` and tests → `github.com/bravo-pixels/ForwardScribe`; support email → support@bravopixels.com; `Cargo.toml` package metadata; README rewritten for this fork (upstream sponsor links removed, credit to Life Binder kept); `SECURITY.md`; a strict CSP in `tauri.conf.json`. ✅ Done (2026-12-11): addresses and support email switched in Settings and `README-INSTALL.md` (which now explains updating from the releases page); `Cargo.toml` metadata filled in (the crate name `app` is unchanged, since renaming it renames the linked library); README rewritten with Life Binder credited; `SECURITY.md` added. CSP: `default-src 'self'`, no `unsafe-inline` or `unsafe-eval`, no remote hosts, `connect-src` allows `ipc:`/`http://ipc.localhost` and `data:` (base64 decoding in `crypto.ts` fetches a `data:` URL). Verified by running the e2e suite against `build/client` served with the policy (inline scripts hashed as Tauri does): 10/10 passed, no violations reported. `tests/unit/csp.test.ts` keeps it strict. Checked in the installed 1.3.0 build by the human (2026-12-15): PDF export and saving PDF attachments both work. The old `pics/` screenshots are no longer referenced; task 5 replaces them.
4. **Docs pass.** Remove personal context from `CLAUDE.md` and `PLAN.md`; decide whether `PLAN.md`, `summary.md` and `.claude/` are published at all. Update `CLAUDE.md` for the update-check button and Phase 13. ✅ Done (2026-12-11): the human chose to publish `CLAUDE.md`, `PLAN.md` and `.claude/` (dev-server preview config, cleanup skill) so the public repository stays identical to `master`; `summary.md`, a stale July snapshot, is deleted (it stays in the private history). Personal references in both docs are made generic. `CLAUDE.md`'s status section is rewritten for Phase 12, gains the public address, platforms and Phase 13 porting list, and its conflict section is corrected: the broadened `vault*` rule has been implemented since Phase 9, though the file still called it unimplemented.
5. **Screenshots and demo GIF** for the README, from demo data only, captured with Playwright and the tauri-mock on the Vite dev server, never the native window. ✅ Done (2026-12-11): `npm run screenshots` (`playwright.screenshots.config.ts`, `tests/screenshots/`) captures five app screens at 2x and a walkthrough video; `tests/screenshots/README.md` covers turning the PDF's first page and the video into `pics/runbook.png` and `pics/demo.gif` (`qlmanage`, `ffmpeg`). The old upstream screenshots are removed, and the demo data's made-up contacts now use reserved `.example` domains instead of real companies' domains.
6. **Release build (human).** Bump to 1.3.0, build with `scripts/release-macos.sh` (Apple Silicon), install test on two Macs sharing a vault, including the upgrade button and Check for Updates. ✅ Two-Mac test passed, reported by the human (2026-12-15).
7. **Fresh repository (human pushes).** Claude prepares a new repository whose single initial commit is the current tree, authored with a GitHub no-reply address. The human creates `bravo-pixels/ForwardScribe`, pushes, attaches the DMG to a GitHub Release, and makes it public. The existing private repository stays as the full-history archive. ✅ Done (2026-12-15): the repository is public, and release `1.3.0` (public release tags are the plain version number) has the notarized DMG attached. GitHub's SHA-256 for it matches the local build.

## Release 1.3.1 — fixes from the December 2026 audit (before Phase 13)

**Status:** ✅ Done, released on 2026-12-16 as public release `1.3.1`. The human approved the findings and decisions on 2026-12-15, and the work went in batches. `tests/unit/lib/audit-regressions.test.tsx` holds one test per reproduced finding.

**Batch 1 (findings 1, 2 and 9):**
- **A vault that can't be read is never a first run.** `read_vault` returns a structured error (`VaultReadError` in `vault.rs`: folder missing, not downloaded, no permission, other) rather than the usual `Result<T, String>`, because the screen must tell these apart. It also runs off the main thread, since reading a cloud file can block until it downloads. `VaultReadProblemScreen` shows the reason, the folder, the error itself, a retry and a folder choice. A slow read keeps waiting.
- **Creating a binder can't replace one.** The new `create_vault` command refuses if `vault.enc` is non-empty, can't be checked, or is an undownloaded `.vault.enc.icloud`. A zero-length `vault.enc` still means "no plan". Saving no longer recreates a missing vault folder. No new capability was needed.
- **Encryption follows the open vault, not the plan's `isEncrypted`.** Restoring a backup never changes it, and nothing is written as plain text while the session holds a key. A restore into an unencrypted binder says it's still unencrypted.

**Batch 2, Part A (findings 3, 5, 8, 10 and 11, and a partner turning on encryption):**
- **One checked save path.** Every save, reload, unlock and deletion takes its turn in one queue (`queueVaultTask` in `vault-storage.ts`), with no debounce. Each save sends the SHA-256 of the vault it was based on in the `expected-vault` header, and `save_vault_at` compares it with the file just before replacing it. This replaces the Phase 4 mtime check, which compared whole seconds. Encryption, passphrase and key-strength changes use the same path, and the session keeps its old key until the file has been replaced. It needed `sha2` as a direct Rust dependency; it was already in the lockfile.
- **Locking can't lose or revive anything.** A queued save holds its own reference to the binder and key (`OpenVault` in `session-context.tsx`), so it finishes after a lock but never puts the binder back on screen.
- **A changed vault that won't open locks the session.** The start screen says why: another passphrase, a newer version, or encryption turned on or off. If `vault.enc` is missing, the binder stays open and unsaveable instead, because it may be the last copy.
- **An edit that can't be written is kept.** It stays in the open binder under a banner with a retry, and any later save includes it. Locking tries once more, then holds what would have gone to disk (encrypted, if the vault is) in memory until the next unlock, with a confirmed discard on the start screen. Quitting loses it. A reload on window focus asks first if it would drop such an edit, and a backup can't be restored over one.

**Batch 2, Part B (findings 4 and 12, and Delete All Data):**
- **The binder always follows the conflict version chosen.** Settling the conflict and reloading the open binder are one task in the save queue (`resolveVaultConflict` in `session-context.tsx`), so a save can't land in between. It locks only if the chosen version won't open. Unsaved edits stay if the current version is kept, with the usual banner to save them, and any other version asks before discarding them. While unlocked, the app is hidden behind the conflict screen rather than removed, so a half-filled form survives.
- **Unlocking doesn't write.** The unlock's audit entry stays in memory and goes to disk with the next real edit. A session that only looks around therefore leaves no trace in the audit log.
- **Delete All Data is recoverable.** `clear_vault` refuses if another device changed the vault since it was opened, copies it into `rejected/`, and only then leaves the empty `vault.enc`. The dialogs no longer say it can't be undone, and they say what to delete to erase the data for good. Reset Plan, on demo data, works the same way.
- **Locking by itself never leaves a blank window.** Found by the human in a test build: Settings and Audit Log drew nothing once the binder was gone, so auto-lock, or a changed vault that won't open, left an empty window. An e2e test now makes the app lock itself on every page.

**Batch 3 (findings 7 and 6, and two small bugs found in the Batch 2 manual tests):**
- **Closing works and saves first.** `CloseGuard.tsx` holds the window open until the save queue is empty and edits that failed earlier, open or held after a lock, have been tried once more (`prepareToClose` in `session-context.tsx`). If they still can't be written, a native dialog gives the reason and asks before losing them. If a change is refused while closing waits for it, for example because the vault changed elsewhere, the window stays open and the screen it came from says so.
- **Capability change:** `core:window:allow-destroy`, on the main window only. Once the frontend listens for `onCloseRequested`, Tauri leaves closing to it, and its handler ends by calling `destroy()`; without the permission the window never closed. It allows nothing else, and `core:window:allow-close` isn't needed.
- **Cmd+Q closes the window instead of ending the app.** macOS's standard Quit item ends the process without asking the window, so `menu.rs` replaces it in Tauri's default menu. Quit from the Dock icon, logging out and shutting down still end the app at once: Tauri has no hook for them. The vault file can't be damaged by that, because it is replaced in one step, but an edit not yet written is lost.
- **Escape closes forms again.** The session's activity listener re-rendered the form during the same key press, which removed the form's own listener before it ran. Only the form or warning opened last closes, and the conflict screen still blocks Escape.
- **Backup filenames use the local date** (`localDateStamp` in `local-date.ts`). They used the UTC date, so an evening backup was dated tomorrow.
- **The PDF prints Latin, Greek and Cyrillic names.** It embeds Inter Regular and Bold, TTF files from the official Inter 4.1 release in `public/fonts` (jsPDF can't read the WOFF2 files the app uses), which adds about 830 KB to the app. `pdf-fonts.ts` loads them, and falls back to jsPDF's Helvetica if that fails, so a PDF always comes out. jsPDF leaves out or garbles a character its font lacks, so each one prints as a box (`?` in Helvetica), and the user is told which ones and where before anything is saved. Text left out of the PDF isn't reported. Chinese, Japanese, Korean, Arabic, Hebrew and emoji aren't covered. A long binder title now wraps.
- **Checked by the human in a native test build on 2026-12-15:** the red button and Cmd+Q straight after an edit both saved it and quit. With the vault folder read-only, Cmd+Q gave the reason, and Cancel kept the edit; once the folder was writable again, Cmd+Q saved it and quit. The PDF showed Polish and Russian names correctly and warned about Chinese characters. Cmd+W, Escape, backup dates and closing with an edit held after a lock weren't checked by hand.
- **The PDF's filename uses the local date too**, approved by the human on 2026-12-16. The date printed inside the PDF already did.

**Batch 4 (findings 13, 14 and 15):**
- **New passphrases need 12 characters and can't be common ones.** `passphrase.ts` holds the rule and the strength score, and `PassphraseStrengthMeter` replaces four copies of the meter, two of which read the score on the wrong scale. Common means one or two well-known words with digits and symbols around them, a short list of others, sequences and repeats. Length counts most in the score. Only choosing a passphrase is checked, never unlocking or restoring, so existing shorter ones keep working.
- **The audit log records which fields changed, never their values.** Values logged by earlier versions are removed when a binder is opened or a backup restored, so they're gone from the screen and the CSV at once, and from `vault.enc` with the next save (unlocking alone still doesn't write). Copies in `rejected/`, older backups and CSV files already exported keep them.
- **Backups are completed before they're restored.** They go through `ensurePlanStructure`, without which an old one could crash the PDF export. One too damaged for that, or one with `estatePlanning` in place of `willTestaments`, is refused before anything is asked or changed. No known version wrote `estatePlanning`, so it isn't converted.
- **Backup passphrases follow the same rule**, decided by the human on 2026-12-16, except that the binder's own current passphrase is always accepted (`isCurrentPassphrase` in `session-context.tsx`), because it may be an older, shorter one.

**Batch 5 (low findings):**
- **Conflict files are named plainly or refused.** `resolve_conflict` takes only `vault*` filenames, with no folders in them, and checks every name before it moves anything.
- **Copies made in the same second are all kept.** `rejected_path` numbers a name that's taken instead of letting the second copy replace the first.
- **Accented passphrases open on any system.** The same letter can be typed as one character or as a letter plus an accent, which give different keys. Unlocking, restoring and changing the passphrase accept either form, and the vault keeps the form it was made with. New passphrases, backups included, always use the composed form (NFC), which is what a Mac keyboard types.
- **A vault swapped while the app was closed is noticed.** The machine-local `settings.json` remembers, per vault folder, whether the vault was encrypted when last open here. If that changed, the start screen says so before anything is opened, with the same wording as a change noticed while unlocked. Opening it anyway accepts the change.
- **Privacy wording.** `SECURITY.md`, the README, the start screen, setup, Help, Settings and the attachment help text no longer say data is encrypted when the user skipped encryption.
- **Housekeeping:** the format 1 test vault is now in git (it holds only the made-up plan next to it, which a test checks); the unused `storage.ts` and `idb` are gone; the release script refuses uncommitted changes; `DEPLOYMENT.md` says `npm ci`; the file-permission notes here and in `CLAUDE.md` are corrected.
- **Left out:** the `i18next` major upgrade, decided on 2026-12-15.
- **CI**, approved by the human on 2026-12-16: `.github/workflows/ci.yml` runs the type check, all the tests and the dependency audits on a push to `main` or a pull request, with read-only access and no secrets. It never builds a release. It runs once 1.3.1 reaches the public repository. `npm audit` fails only on high severity, because of the `i18next` advisory.
- **What the PDF leaves out is now stated.** Help and the Export page called the PDF comprehensive and complete. Found by the human on 2026-12-16: Help, the Export page, the document form and the install guide now say that attached files are never in it, and that High Sensitivity leaves out the whole entry. They also say that the PDF has no password, and how to handle it. A warning that it isn't encrypted was already written, but the Export page never showed it. The backup's description now says that it does include attached files and High Sensitivity entries, and is always encrypted. The PDF itself is unchanged.
- **Native checks on 2026-12-16 (human, test build):** passphrase rules, an accented passphrase pasted in its other form, the audit log without values, the attachment preview and download, the swapped-vault warning, and backup and restore with attachments all passed. A vault made by the Batch 3 build opened too. So did closing with the red button straight after an edit, on the rebuilt app. Two small fixes came out of it: results on the Export page now scroll into view, and the changed-vault notice no longer says another device did it.
- **Signed build, 2026-12-16:** 1.3.1 was built, signed and notarized from `5250266`. The human installed it on both Macs that share the real vault: here with `install-local.sh`, and on the second Mac from the DMG sent by AirDrop, with no unexpected warning. Unlocking, the PDF, the red button, the window position and saving a backup work here, and a note added on the second Mac reached this one. Resolving a conflict and Delete Plan were run in the test build on a throwaway vault, and `rejected/` held the expected copies. Not tried on two Macs: one person adding encryption while the other has the vault open.
- **The window reopens where it was left** (asked for by the human on 2026-12-16). `window.rs` keeps its size and position in `window.json`, next to `settings.json` and on that machine only. It's a separate file so that writing it at quit can't damage the one that says where the vault is. Full screen isn't remembered: the window comes back at its last ordinary size. If its monitor is gone, it opens on the main screen. No new dependency or permission. The human confirmed on 2026-12-16 that it comes back after the red button and after quitting from the Dock; a second monitor wasn't reported on. For Phase 13: Windows needs its own check for maximized windows and for monitors with different scaling.
- **PDF attachment preview: no change needed.** The audit expected the policy's `object-src 'none'` to block its `<embed>`. In a native build on 2026-12-16 it showed the PDF, so both the preview and the policy stay as they are. WebKit's current source explains it: `HTMLPlugInElement::canLoadPlugInContent` skips `object-src` for content its built-in PDF viewer handles. That's a WebKit choice, not part of the CSP standard, so **check the preview again in Phase 13**, because the Windows and Linux web views may block it. Downloading the attachment doesn't depend on it.

## Release 1.4.0 — export attached files (after 1.3.1)

**Status:** ✅ Done, released on 2026-12-22 as public release `1.4.0`. Planned on 2026-12-16 at the human's request. The human approved the single ZIP the same day, and decided that it comes before Phase 13.

**Why:** the PDF lists attached files by name only (Phase 10's decision, unchanged). If an attached scan is the only copy, it's lost with the passphrase or the app, so the catastrophic-failure fallback has a gap. Saving files one at a time from each document works today, but nobody will do that for a whole binder.

**What the user sees:** an **Export Attached Files** card on the Export page, under the PDF, shown only when the binder has attachments. It states how many files there are and their total size. One click opens the normal Save As window for a single file, `forwardscribe-attachments-<local date>.zip`.

### Decisions

1. **Treated like the PDF (the human's point, 2026-12-16).** Neither file is encrypted, and the PDF already holds equally private information. So the export gets the PDF's warning and no extra confirmation step.
   **Required by the human:** the app says in plain words that neither file has a password once it leaves the app, and how to handle it. The PDF's wording shipped in 1.3.1 (Export page and Help). The ZIP's card, its Help text and the `README.txt` inside it must say the same: no password, anyone who gets it can read it, don't sync or email it, keep it on an encrypted drive or print what matters, and delete old copies.
2. **The same High Sensitivity choice as the PDF.** Files from a document marked High Sensitivity are left out unless the Documents section is included in the Export page's existing list. One choice covers both exports, so the PDF and the ZIP always agree. The card says how many files are left out.
3. **One ZIP, not loose files in a folder (approved by the human, 2026-12-16).** macOS, Windows and Linux all open ZIPs without extra software. It's written once, to the path the save dialog returns, so it needs no new permission and can't be left half-finished across many files. Loose files would mean building paths from names stored in the vault, which the rule in `CLAUDE.md` forbids, and deciding what to do when a name is already taken.
4. **`fflate` writes the ZIP.** It's MIT-licensed, and `jspdf` already installs it. It becomes a direct dependency at the version in the lockfile. Files are stored without compression, because scans and photos barely shrink.
5. **The PDF's contents don't change.**

### Tasks

1. `app/lib/attachments.ts`: a pure function that turns the plan and the Documents choice into ZIP bytes, plus the counts. Each document gets a folder named after its title. Names are cleaned (no slashes, `..`, control characters, or names Windows reserves) and numbered when two match, because another person with access to the vault may have chosen them.
2. Include a short `README.txt` in the ZIP: the date, each document's title and location, which files belong to it, and how many entries were left out.
3. `app/routes/export.tsx`: the card, using `saveFileAs`. Cancel changes nothing. A failed save shows an error.
4. Audit log: record the export with counts only, never filenames.
5. Help, the document form and `README-INSTALL.md`: where these texts say to print attached files, also point to this export.
6. Tests: file bytes survive the round trip; High Sensitivity files are left out by default; hostile and duplicate names; cancel and failed saves; one e2e test. Each must fail without its part of the feature.

### Acceptance criteria

- In a native build, a binder with a PDF, an image and an accented filename exports to a ZIP that Finder opens, and all three files open.
- A binder at the 100 MB attachment limit exports without the app freezing for more than a moment. Measure it; move the work to a worker only if it's needed.
- The PDF export's output is the same as before.

### Built on 2026-12-22

- `selectAttachments` and `buildAttachmentsZip` in `attachments.ts`; the card is in `export.tsx`. No new capability, and no change to `pdf-generator.ts` or the PDF. `fflate` is a direct dependency at 0.8.4, the version already in the lockfile.
- **Names:** besides the characters in task 1, the marks that reverse text direction are replaced, leading dots are removed so that no file is hidden, names are shortened to 80 characters, and names that differ only in capitals are numbered.
- **The `README.txt` never names a document that was left out,** only how many files and documents. Text from the binder is kept to one line, so it can't imitate the README's own.
- **If a stored file can't be decoded, the export fails** rather than leave it out silently.
- **Measured in Chromium on 2026-12-22:** 100 MB in five files took about 1 second, and the longest freeze was about 0.2 seconds. That covers building the ZIP, not writing it to disk. No worker is needed.
- **Native check on 2026-12-22 (human, test build):** a PDF, an image and a PDF with an accented filename exported to a ZIP that Finder opened, and all three files opened. Canceling, including the High Sensitivity document, the PDF and the audit log entries were also right. A binder at the 100 MB limit wasn't tried natively.
- **Signed build, 2026-12-22:** 1.4.0 was built, signed and notarized from `c21b26e`. The human installed it on both Macs that share the real vault: here with `install-local.sh`, and on the second Mac from the DMG sent by AirDrop. The checks passed on both. The rest of the list in `DEPLOYMENT.md`, such as resolving a conflict, wasn't repeated, because that code hasn't changed since 1.3.1.

## Release 1.5.0 — household accounts (after 1.4.0)

**Status:** ✅ Done, released on 2026-12-28 as public release `1.5.0`. Built the same day at the human's request. The human checked it in a native test build the same day and reported that it all works. The signed build passed too.

**Why:** Accounts leaned toward hosting and cloud services, and had no place for the accounts most households have. Financial covers what someone owns, owes or is insured for. Accounts covers services that keep running until someone keeps, transfers or cancels them.

- **Four new groups in `accounts`:** `phoneInternet` (with a "Before Cancelling" field, because login codes are texted to the phone), `householdServices`, `memberships` and `onlineAccounts`. All four use `ServiceAccountsCard.tsx`, where one field list drives both the form and the details shown, so nothing can be entered but not shown.
- **In the PDF (approved by the human, 2026-12-28):** all four print in the Accounts section, under the usual High Sensitivity rules. The First 24 Hours checklist, in the PDF and on the dashboard, gained "Don't Cancel Phone or Internet Yet", which lists each "Before Cancelling" note (also approved by the human). A High Sensitivity entry stays out of the PDF's checklist unless Accounts is included.
- **Transfer is a status in the new groups only.** 1.4.0 has no label for it, so on an existing subscription its PDF would leave the status out.
- **Older versions:** 1.4.0 keeps the new entries when it opens, edits and saves a vault (checked against its code), but doesn't show or print them. Update every computer that shares the vault.
- **Domains and Hosting** share one "Websites & Domains" card. Their stored data is unchanged.
- **Demo data** now has two tiny attached files marked EXAMPLE (`demo-attachments.ts`): a PDF on a normal document and an image on a High Sensitivity one, so Export Attached Files can be tried from the demo.
- **Fixed:** a subscription's monthly fee had no form field; billing details and export instructions were hidden until an entry was edited; the dashboard marked Accounts complete only for subscriptions or cloud services.
- **Also fixed, found while testing natively:** Load Demo Data didn't compare the passphrase with its confirmation, so a typo locked the demo binder. Create Binder always did.
- **Signed build, 2026-12-28:** 1.5.0 was built, signed and notarized from `961033b`. The human installed it on both Macs that share the real vault, here with `install-local.sh` and on the second Mac from the DMG, and reported that both pass. DMG SHA-256: `f5f9815cba49365b8abdb87a1f86b74f05476ee2db8f0c188fd285cd42874528`.

## Release 1.6.0 — app-wide search (after 1.5.0)

**Status:** ✅ Done, released on 2026-12-28 as public release `1.6.0`. Built the same day at the human's request. The human checked it in a native test build the same day, including ⌘F and ⌘K, and reported that it all works. The signed build passed too.

One search window over the whole binder, opened from the header or with ⌘F or ⌘K. It scans the unlocked binder in memory each time, with no index, no new package, and no change to the vault, the encryption or the PDF.

- **`search-fields.ts` lists every field in the data model.** Its types need a label, or `null` to leave the field out, so a field added to `app/types` fails the type check until someone decides. Mark anything that works like a password as `secret`.
- **Matching (`search.ts`):** every word has to match somewhere in the entry, in any order. Names come first, then text, then the names of filled-in fields.
- **Hidden text:** results never show text from a High Sensitivity entry (its name still shows, as it does on its page) or from a `secret` field: security answers, backup codes, safe combinations, alarm codes, crypto access instructions and residual income access details.
- **The search is kept in memory only** (`search-context.tsx`) and cleared on lock. It isn't put in the address, the vault or the Audit Log.
- **Opening a result:** each entry has a `data-entry-id` on its page. A new list needs one too; `search-targets.test.tsx` fails if a demo entry can't be reached.
- **Left out:** text inside attached files, the Audit Log and Help (both have their own search), and the social media and private message drafts, which no page shows.
- The shortcut does nothing while a form is open, because going to another page would lose what's typed in it.
- **Signed build, 2026-12-28:** 1.6.0 was built, signed and notarized from `711e007`. The human installed it on both Macs that share the real vault, here with `install-local.sh` and on the second Mac from the DMG, and reported that both pass. DMG SHA-256: `bfe6dd7e9e08498e9f5a8ebecd42d1e4dee9731ba47bf056470aca6dc8f4704e`.

## Phase 13 — Windows and Linux (after 1.6.0)

Not started. Unsigned builds for now (the install guide explains Windows SmartScreen), built on GitHub Actions; the Mac build and notarization stay on the human's Mac. Needs per-OS sync-folder detection in `providers.rs`, cross-platform folder opening (today `/usr/bin/open`), Mac-specific wording in `en.json` and the install guide made per-platform, conflict-file and `rejected/` behavior tested on each OS, and bundle targets added.

---

## Out of scope (do not do)

- Windows or Linux builds before Phase 13.
- iOS or iPad companion app.
- App Sandbox and Mac App Store distribution. (Developer ID signing and notarization moved into scope as Phase 8.)
- Auto-update mechanism. The human will rebuild and reinstall manually when needed. (Phase 12's update check only opens the Releases page.)
- More than 2 users, or true concurrent editing.
- Direct Syncthing integration (calling Syncthing's API, showing sync status, etc.). Syncthing is external; the app treats its folder as a regular directory.
- Migration tooling from IndexedDB → file storage for users of the upstream web app. (Users can use the existing encrypted JSON export/import to migrate manually.)
- CI/CD for the Mac build. The human builds and notarizes locally. (Phase 13 builds Windows and Linux on GitHub Actions.)
