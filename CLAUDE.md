# CLAUDE.md

Context for Claude Code. Read this first in every session.

## Current status

Version 1.6.0 is the latest release; 1.3.0 was the first public one. Releases from 1.2.0 on are Developer ID signed and notarized, built with `scripts/release-macos.sh`; a plain `npm run tauri build` isn't a release. Phases 1 through 12 are done (see `PLAN.md`, and the `fs-` tags for each phase's end). Phase 12 was the public Mac release, 1.3.0 at `github.com/bravo-pixels/ForwardScribe`. 1.3.1 fixed the faults found in the December 2026 audit (see `PLAN.md`). 1.4.0 added exporting attached files as one ZIP. 1.5.0 added household accounts. 1.6.0 added app-wide search. **Phase 13, Windows and Linux, comes next and isn't started.** Distribution is direct, from GitHub Releases: no App Store, no auto-update. Settings → About → **Check for Updates** only opens the Releases page in the browser.

Things that are easy to get wrong: use `confirmAction()` and await it, never `confirm()` (1.2.1); vault saves reuse a session key and are re-applied on top of any save still in progress (`rebaseEdit` in `session-context.tsx`, 1.3.0); vaults can be format 1 (100,000 PBKDF2 rounds) or format 2 (iteration count stored, 600,000 after the opt-in upgrade).

## Durability principle

ForwardScribe is expected to work for decades with minimal maintenance. When choosing between a slicker UX and a more durable architecture, choose durability. Concretely: file-system operations over API calls, user-managed sharing over app-managed permissions, printed PDFs over any digital fallback, one language over four. If a feature would break when a third-party service changes its terms, that feature is the wrong shape for this app.

## What this project is

A fork of [w0rldart/lifebinder](https://github.com/w0rldart/lifebinder) being converted from a browser-based web app (React + Vite + TypeScript, storing data in IndexedDB) into a **native macOS desktop app** built with **Tauri 2**.

ForwardScribe (originally Life Binder) is a local-first, encrypted end-of-life planning tool. The upstream project runs as a static web bundle in a Docker container. This fork ships as a `.dmg` for macOS, distributed directly (not via the App Store). Releases are Developer ID signed and notarized by Apple (Phase 8).

## Why we're doing this

The binder is written for the people who'd need it if its owner were incapacitated or died, so they need shared access to the same encrypted vault: the owner fills it in on one computer, and a partner or executor can open and edit it on another. The app is **provider-agnostic**: it reads and writes a single encrypted file in a folder the user picks. That folder is typically synced by iCloud Drive, Dropbox, Google Drive, OneDrive, or Syncthing — but ForwardScribe knows nothing about the sync provider. It only writes to a local folder; the provider does the rest.

First launch offers the detected cloud-sync folders as one-click choices, plus "Somewhere else" for a plain folder picker, which covers Syncthing, a NAS mount and anything else (Phase 9).

## Non-negotiable constraints

1. **Preserve the existing AES-GCM + PBKDF2 encryption layer.** It's the security guarantee of the entire product. Do not replace it, weaken it, or route around it. The storage swap in Phase 3 changes *where* encrypted bytes go, not *how* they're encrypted.
2. **Sequential access model, not concurrent.** Users will not normally edit simultaneously. Optimize for correctness under this assumption; do not build CRDTs, operational transforms, or merge UIs. Do build the safety belt that refuses to overwrite a vault changed since it was opened (by content hash since 1.3.1, by mtime before) AND the conflict-file detection described in `PLAN.md` Phase 4 (broadened for multiple providers in Phase 9).
3. **Single file on disk.** The entire vault serializes to one encrypted blob (`vault.enc`). Do not split it into per-record files, do not use SQLite, do not introduce a database. Whatever syncs the user's chosen folder (Syncthing, iCloud Drive, Dropbox, etc.) syncs whole files, which is exactly the semantics we want.
4. **No telemetry, no network calls, no external services.** The upstream app is local-first and offline-only. Keep it that way. The only "network" involved is whatever sync provider the user's chosen folder happens to use, and that's a separate process/service this app never calls into. Filesystem detection of well-known folder paths (Phase 9) is not a network call and is the one exception — see "Sync-provider-agnostic" below.
5. **No App Store distribution. Developer ID signed and notarized releases.** We ship the DMG directly, built with `scripts/release-macos.sh` so that it passes Gatekeeper without a bypass. Notarization happens only at build time on the maintainer's Mac; the app itself still makes no network calls. Do NOT adopt App Sandbox, and add an entitlement only when a signed build demonstrably needs it, using the narrowest one and documenting why in `PLAN.md`. Signing credentials stay out of the repo: they live in the keychain, in `~/.appstoreconnect/`, and in the gitignored `.env.signing`.
6. **The PDF export feature is the catastrophic-failure fallback.** It must continue to work end-to-end. If a change might affect PDF export, flag it explicitly before proceeding. Whenever a new top-level `Plan` section is added, explicitly ask whether it belongs in the PDF (the First 24 Hours Runbook in `pdf-generator.ts`) before proceeding — never add it to, or omit it from, the PDF silently.
7. **Sync-provider-agnostic.** The vault directory is chosen by the user at first launch. First launch offers filesystem-detected cloud-sync folders (iCloud Drive, Dropbox, Google Drive, OneDrive) as one-click options, plus the custom-folder fallback (Phase 9). Do NOT add API integration with any provider. Do NOT add OAuth flows. Do NOT add provider-specific SDKs. The only allowed provider-aware code is filesystem detection of well-known folder paths, in `src-tauri/src/providers.rs` (Phase 9).

## Key facts to remember

- **Bundle identifier:** `com.forwardscribe.desktop` (set in `src-tauri/tauri.conf.json` during Phase 1; changed from `com.forwardscribe.app` in Phase 7 Task 6 to stop the Tauri warning about the `.app` suffix conflicting with the macOS bundle extension).
- **App display name:** ForwardScribe
- **Vault filename:** `vault.enc`
- **Vault directory:** user-configurable. On first launch, prompt the user with a folder picker. Save their choice in a small settings file at `path.appConfigDir()/settings.json` (Tauri's per-app config directory, NOT inside the synced vault folder — the config is machine-local). Do NOT hardcode a path.
- **Sync provider:** provider-agnostic. The app just reads/writes `vault.enc` in whatever folder is configured — it doesn't know or care what syncs that folder. First launch detects common cloud-sync folders as one-click choices (Phase 9).
- **Minimum macOS target:** 11.0 (Big Sur) unless a dependency forces higher. Enforced via `bundle.macOS.minimumSystemVersion` in `tauri.conf.json` as of Phase 7 Task 5.
- **Platforms:** Apple Silicon macOS today. Phase 13 adds Windows and Linux; the macOS-only pieces it has to port are `/usr/bin/open` in `vault.rs` (`open_rejected_folder`) and `about.rs` (`open_releases_page`), the folder paths in `providers.rs`, and `scripts/release-macos.sh`.
- **Public repository:** `github.com/bravo-pixels/ForwardScribe`; support email support@bravopixels.com. The address appears in `app/lib/releases.ts` and `src-tauri/src/about.rs` (a test keeps them in step).
- **Tauri version:** 2.x
- **Frontend stack (inherited from upstream):** Vite + React + TypeScript, via React Router 7 in framework mode with `ssr: false` (static SPA output). Build output is `build/client/` (not `dist/`), source lives in `app/` (not `src/`). Do not migrate to another framework.

## Vault conflict files — you must know about these

When the sync mechanism behind the user's chosen folder can't resolve concurrent edits automatically, it leaves sibling files next to `vault.enc` instead of overwriting either version. Each provider names them differently: Syncthing's `vault.sync-conflict-20260315-142833-A1B2C3D.enc`, iCloud's `vault 2.enc` or `vault (X's conflicted copy).enc`, Dropbox's names containing `conflicted copy`. So the rule (`is_conflict_filename` in `vault.rs`) is: **any file in the vault directory whose name starts with `vault` and isn't exactly `vault.enc` is a potential conflict.**

The app must:
- On launch and on window focus, scan the vault directory for such files.
- If any exist, refuse to write, and surface a resolution UI showing each conflict file's timestamp and size, letting the user pick which to keep.
- When resolving, move rejected versions to a `rejected/` subdirectory (rename with a `.rejected` suffix and a timestamp). Never delete — the provider might resurrect a deletion from another peer/device. Adding `rejected/` to the relevant sync tool's ignore list (e.g. Syncthing's `.stignore`) is the user's job.

Details are in `PLAN.md` Phase 4 and Phase 9.

## Repository layout

```
/
├── app/                    # React frontend (from upstream, mostly unchanged)
├── src-tauri/              # Rust backend, Tauri config
│   ├── src/
│   │   ├── main.rs
│   │   ├── lib.rs          # Tauri 2 mobile-entry-point split; not currently used but required
│   │   ├── vault.rs        # File I/O commands (added in Phase 2)
│   │   ├── config.rs       # User settings, vault dir path (added in Phase 2)
│   │   ├── providers.rs    # Cloud-sync folder detection (Phase 9)
│   │   ├── window.rs       # Remembers the window's size and position (1.3.1)
│   │   └── about.rs        # Opens the Releases page (Phase 12)
│   ├── icons/
│   ├── capabilities/
│   ├── Cargo.toml
│   └── tauri.conf.json
├── tests/
│   ├── unit/               # Vitest
│   └── e2e/                # Playwright
├── CLAUDE.md               # This file
├── PLAN.md                 # Phased build plan — follow strictly
├── README.md               # Public project page
├── README-INSTALL.md       # Non-technical install guide (created in Phase 5)
├── SECURITY.md             # Vulnerability reporting and the security model
├── DEPLOYMENT.md           # Building and releasing
├── scripts/
│   ├── release-macos.sh    # Signed, notarized release build (Phase 8)
│   └── install-local.sh    # Installs that build on the Mac that built it
└── package.json
```

## Conventions

- **Match the upstream style.** Don't reformat, rename, or restructure existing files unless the phase explicitly calls for it. Diffs should be minimal and reviewable.
- **Commit at the end of every completed phase.** Use conventional commits (`feat:`, `fix:`, `chore:`). Tag phase completions.
- **Fork tag namespace.** New tags use the `fs-` prefix (e.g. `fs-v1.0`, `fs-v1.1-housekeeping`, `fs-v1.2-provider-picker`) to avoid collision with upstream's version tags, which still live in this repo's tag namespace. Historical fork tags without the prefix (`v0.1-tauri-shell` through `v1.0-rc1`) are grandfathered — do not rename them.
- **Rust code:** idiomatic, `cargo fmt` clean, `cargo clippy` clean. Prefer `Result<T, String>` return types on Tauri commands so errors surface to the frontend cleanly.
- **Testable-core / thin-command split.** Every `#[tauri::command]` in `src-tauri/` is a one-line wrapper around a plain `_at(path, …)` function that takes an explicit path rather than resolving it from `AppHandle` internally. Example: `read_vault()` is a thin command; `read_vault_at(&path)` is the pure function that does the work. This makes the core testable with `tempfile` and keeps command bodies trivial. Follow this pattern for any new commands, including in `providers.rs`.
- **Never delete user files.** Superseded vaults, rejected conflict versions, and any user-generated file being replaced are moved to a `rejected/` subdirectory with a timestamp suffix. This applies beyond conflict resolution — anywhere a write would destroy prior state, move-aside instead. Deletion belongs to the user, done manually in Finder.
- **TypeScript:** follow tsconfig strictness the upstream repo uses. Do not loosen it.
- **Frontend tests are in scope.** Upstream provides Vitest unit tests under `tests/unit/` and Playwright e2e tests under `tests/e2e/`. New user-facing features ship with test coverage matching upstream conventions. If a feature is hard to test, say so — don't skip silently.
- **Tests:** add Rust unit tests for the vault I/O commands and the conflict detection logic. Use `tempfile` crate for filesystem tests.
- **No new heavy dependencies.** If a task looks like it needs a big crate or npm package, stop and ask the human first.
- **Minimal Tauri capability grants.** `src-tauri/capabilities/default.json` starts from `core:default` + `dialog:default`; each Phase 10 addendum feature that needed more (e.g. `fs:allow-write-file` for attachment downloads) added the single narrowest permission that satisfied the need — never the broader bundle (`fs:default`, `fs:write-files`, `fs:write-all`, etc.) just because it was more convenient or the plugin was already a dependency. The fs plugin refuses any path outside its scope, which is empty here; a native save dialog adds just the file the user picked, until the app quits. Still only ever write to a path that came back from a native save dialog, never one built from vault content or other untrusted input. When adding a new capability, document why in `PLAN.md` next to the feature that needed it, the same way Phase 10's `fs:allow-write-file` addition is documented.

## Cleanup work

For cleanup, refactoring, or code-quality passes, invoke the ai-slop-cleaner skill (at `.claude/skills/ai-slop-cleaner/SKILL.md`) with an explicit scope: `deslop <target>`. Do NOT initiate cleanup passes unprompted during feature work, even if code looks sloppy — cleanup is always an explicit ask. The skill's convention-protection list must stay in sync with this file; if a convention is added or removed here, update the skill too.

## What NOT to do

- Do not add App Sandbox, Mac App Store distribution, or entitlements a signed build hasn't demonstrably needed.
- Do not commit signing credentials, or ask a user to bypass Gatekeeper for a notarized release.
- Do not add user authentication, accounts, or login flows. The passphrase is the only auth.
- Do not add a menu bar item, tray icon, background daemon, or launch-at-login behavior unless explicitly asked.
- Do not add auto-update or an automatic update check. Users download new releases themselves; **Check for Updates** only opens the Releases page, and the app never contacts it.
- Do not add analytics, crash reporting, or "phone home" behavior of any kind.
- Do not migrate the frontend to Next.js, Remix, Solid, Svelte, or anything else.
- Do not touch the AES-GCM encryption code without an explicit instruction to do so.
- Do not touch the PDF export code paths without explicit instruction. It's the catastrophic-failure fallback and must keep working.
- Do not add API integration with Apple/CloudKit, Google Drive API, Dropbox API, or Microsoft Graph. Filesystem detection only.
- Do not add OAuth flows for any service.
- Do not add provider-specific sharing logic. Sharing is done by the user through their provider's native UI.
- Do not remove the "Somewhere else" (custom folder) option from the provider picker (Phase 9). Users may use Syncthing, a NAS mount, or other unusual setups.
- Do not reintroduce Docker, wrangler, nginx, or any web-deployment tooling. Those were removed in Phase 7.
- English only. Do not add locale files for other languages. Keep the i18n library (`i18next`/`react-i18next`) as a string-management layer, but the app ships in English. (Removed in Phase 7 Task 7: `de`/`es`/`fr` locale files, the language switcher, and `i18next-browser-languagedetector`.)

## Working with the human

"The human" is the project's maintainer.

- The human is technical but prefers Claude Code to do the mechanical work and surface decisions. When a real decision comes up (e.g. dependency choice, API design, breaking-change tradeoff), pause and ask rather than guessing.
- Read `PLAN.md` for the current phase. Do not skip ahead. If you finish a phase, stop and let the human verify before starting the next.
- If something in `PLAN.md` seems wrong or a phase's acceptance criteria can't be met, raise it explicitly rather than working around it.
