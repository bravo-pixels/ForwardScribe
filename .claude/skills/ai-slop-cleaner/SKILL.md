---
name: ai-slop-cleaner
description: Clean AI-generated code slop with a regression-safe, deletion-first workflow. Use only when the user explicitly asks for a cleanup, deslop, or anti-slop pass — not spontaneously during feature work.
---

# AI Slop Cleaner

Bounded cleanup workflow for code that works but feels bloated, repetitive, weakly tested, or over-abstracted. Adapted for ForwardScribe from the oh-my-claudecode / ai-slop-cleaner skill.

## When to use

- The user says `deslop`, `anti-slop`, `AI slop`, or `cleanup pass`.
- The request is to clean up code that feels noisy, repetitive, or overly abstract.
- Follow-up implementation has left duplicate logic, dead code, wrapper layers, or weak regression coverage.
- The user wants a reviewer-only pass with `--review`.
- The goal is simplification, not new features.

## When NOT to use

- The task is a new feature build. Use `PLAN.md` phases for those.
- The user wants a broad redesign.
- The request is generic refactoring with no simplification intent.
- Behavior is too unclear to protect with tests or a concrete verification plan.
- **The user has not asked for cleanup.** Do NOT initiate cleanup passes unprompted, even if code looks sloppy during other work.

## Execution posture

- Preserve behavior unless the user explicitly asks for behavior changes.
- Lock behavior with focused regression tests before editing whenever practical.
- Write a cleanup plan before touching code and share it.
- Prefer deletion over addition.
- Reuse existing utilities and patterns; do not introduce new abstractions.
- No new dependencies unless the user asks.
- Small, reversible, smell-focused diffs.
- Stay concise and evidence-dense: inspect, edit, verify, report.

## ForwardScribe conventions to preserve

These are documented in `CLAUDE.md` (and, for the IndexedDB path, `PLAN.md` Phase 3) and must NOT be undone by a cleanup pass. Anything that looks like "unnecessary abstraction" but matches one of these is intentional:

- **Encryption layer is off-limits.** The AES-GCM + PBKDF2 code in `app/lib/crypto.ts` is the product's security guarantee. Do NOT touch it in a cleanup pass, even for dead-code or duplication reasons, without an explicit instruction.
- **PDF export is the catastrophic-failure fallback.** Do NOT touch `app/lib/pdf-generator.ts` or the Export page's PDF path without an explicit instruction. If a cleanup would affect PDF output even indirectly (shared types, demo data, helpers it imports), flag it before proceeding.
- **Single-file vault.** The whole vault serializes to one `vault.enc`. Do NOT split it, add a database, or restructure storage in the name of tidiness.
- **Safety belts are not redundancy.** The mtime-based stale-write check and the conflict-file detection (`ConflictGate`, `vault.rs`) can look like duplicated or defensive-only checks. They are deliberate; do NOT consolidate or remove them.
- **Testable-core / thin-command Rust split.** Every `#[tauri::command]` is a one-line wrapper around a plain `_at(path, ...)` function. Do NOT collapse the two layers into a single function during cleanup — the split exists so the core is testable with `tempfile`.
- **Never delete user files.** Superseded vaults, rejected conflicts, and any user-generated file being replaced move to `rejected/` with a timestamp suffix. Do NOT introduce direct `fs::remove_*` calls to "simplify" this logic.
- **English only, but i18n library retained.** The i18n library exists as a string-management layer. Do NOT remove it or inline strings on the grounds that it's overkill for a single locale.
- **Provider-agnostic architecture.** No cloud APIs, no OAuth, filesystem detection only (`src-tauri/src/providers.rs`). Do NOT "simplify" the provider-detection code by calling a provider's API, and do NOT remove the "Somewhere else" (custom folder) option from the provider picker.
- **Minimal Tauri capability grants.** Each permission in `src-tauri/capabilities/default.json` is the narrowest one that works. Do NOT swap several narrow grants for a broader bundle (`fs:default`, etc.) to shorten the file.
- **Rust command errors.** Tauri commands return `Result<T, String>` so errors reach the frontend cleanly. Do NOT change that shape during cleanup.
- **TypeScript strictness.** Do NOT loosen `tsconfig` settings or add `any`/`@ts-ignore` to make a cleanup compile.
- **Minimal diffs to upstream files.** Match the upstream style. Do NOT reformat, rename, or restructure files beyond the smells in scope.
- **IndexedDB rollback code path.** The IndexedDB storage layer (`app/lib/storage.ts`) was intentionally kept in the tree (unused-in-path) for rollback after Phase 3. Do NOT delete it unless the user explicitly asks — its presence is a documented Phase 3 decision.

If cleanup would touch anything that looks like it matches these patterns, stop and confirm before proceeding.

## Scoped invocation

Bound the pass to an explicit file list or directory. Do NOT silently expand the requested scope.

- `deslop app/routes/home.tsx`
- `deslop src-tauri/src/vault.rs src-tauri/src/config.rs`
- `deslop the ad hoc post-fs-v1.0 frontend work`

If a broader cleanup would help, say so and wait for confirmation.

## Review mode (`--review`)

`--review` is a reviewer-only pass on cleanup work already drafted, to preserve writer/reviewer separation.

- **Writer pass:** make the cleanup changes with behavior locked by tests.
- **Reviewer pass:** inspect the plan, changed files, and verification evidence.

The same session must not both write and self-approve high-impact cleanup without a separate review step.

In review mode:
1. Do NOT edit files first.
2. Review the cleanup plan, changed files, and regression coverage.
3. Check specifically for:
   - Leftover dead code or unused exports
   - Duplicate logic that should have been consolidated
   - Wrappers or abstractions that still blur boundaries
   - Missing tests or weak verification for preserved behavior
   - Cleanup that appears to have changed behavior without intent
   - Violations of the ForwardScribe conventions above
4. Produce a verdict with required follow-ups.
5. Hand needed changes back to a separate writer pass instead of fixing and approving in one step.

## Workflow

### 1. Protect current behavior

- Identify what must stay the same.
- Add or run the narrowest regression tests needed before editing.
- If tests can't come first, write down the verification plan explicitly before touching code.
- Confirm the full test suite is green as baseline: `cargo test`, `npm run test:unit`, `npm run test:e2e`, `npm run typecheck`, `npm run build`, `npm run tauri build`.

### 2. Write a cleanup plan before code

- Bound the pass to the requested files or feature area.
- List the concrete smells to remove.
- Order the work: safest deletion first, riskier consolidation last.
- Share the plan with the user before editing. Wait for approval.

### 3. Classify the slop

- **Duplication** — repeated logic, copy-paste branches, redundant helpers.
- **Dead code** — unused code, unreachable branches, stale flags, debug leftovers, orphaned i18n keys, dead frontend components superseded by newer versions.
- **Needless abstraction** — pass-through wrappers, speculative indirection, single-use helper layers. Excludes the testable-core/thin-command split, the i18n library, the safety belts, and the retained IndexedDB path — those are intentional.
- **Boundary violations** — hidden coupling, misplaced responsibilities, wrong-layer imports, frontend reaching into logic that belongs in the Rust backend or vice versa.
- **Missing tests** — behavior not locked, weak regression coverage, edge case gaps. Especially relevant for post-`fs-v1.0` frontend features (Home section, dark mode, reveal-password) which shipped with less test coverage than earlier phases.

### 4. One smell-focused pass at a time

- **Pass 1: Dead code deletion**
- **Pass 2: Duplicate removal**
- **Pass 3: Naming and error-handling cleanup**
- **Pass 4: Test reinforcement**

Re-run targeted verification after each pass. Do NOT bundle unrelated changes into a single edit set. Commit between passes so a bad pass can be reverted cleanly.

### 5. Quality gates

Every pass must leave these green before proceeding:
- `cargo test`, `cargo fmt --check`, `cargo clippy`
- `npm run test:unit`
- `npm run test:e2e` (or a targeted subset if the full suite is slow, plus a note about which cases were skipped)
- `npm run typecheck`, `npm run build`
- `npm run tauri build` — only for the final verification, since it's slow

If a gate fails: fix the issue or back out the risky cleanup. Do NOT force through.

### 6. Close with an evidence-dense report

Always report:
- **Changed files** — path list with per-file one-line summary.
- **Simplifications** — what got removed or consolidated, one line each.
- **Behavior lock / verification run** — which tests ran, what they cover, what they proved.
- **Remaining risks** — anything noticed but not touched, and why.
- **Suggested follow-ups** — items for a future cleanup pass or a PLAN.md phase.

## Good fits

- "deslop `app/routes/home.tsx`, too many wrappers and duplicated state"
- "cleanup the post-`fs-v1.0` frontend features and tighten boundaries without changing behavior"
- "review the dark-mode work for slop before I tag it" (invoke with `--review`)

## Bad fits

- "refactor storage to support cloud APIs" — feature request, belongs in `PLAN.md`.
- "clean up formatting" — run `cargo fmt` for Rust; the frontend has no formatter configured, and `CLAUDE.md` asks not to reformat upstream files.
- "make the UI look nicer" — this skill deliberately has no design opinion for ForwardScribe. UI improvements are a separate, explicit design phase.
