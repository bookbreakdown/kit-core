# Ethiopian Bible and Aquinas browser staging

**Status** — Aligned 2026-12-02 for browser testing and the Expo handoff.

Ethiopian Bible opens on the 81-book canon. Aquinas opens on the Summa. Both
use the existing shared reader, player, content API, and cloud progress.
The gate is a browser review of both apps and a runnable handoff for the
subsequent device pass.

## Execution

Allow up to three hours of active work. Use the existing worktrees and stage
data, beginning with the recorded browser evidence. Delegate independent server,
shared UI, and browser checks as needed. Neither production promotion nor a
device release is part of this gate.

- Shared browser host, reader, player, and staging server are in
  `/var/www/worktrees/openshelf-enoch-playback`.
- The app host, vertical JSON and theme, and shared shell are in
  `/var/www/worktrees/mobile-kit-follow-suspension`.
- The Content API and protected media rules are in
  `/var/www/worktrees/openshelf-ec-enoch`.
- The shared implementation decisions and older acceptance journeys are in
  [SHARED-READING.md](/var/www/commandcenter/knowledge/topics/one-app-platform/SHARED-READING.md).
  See [ENOCH-RUN.md](/var/www/commandcenter/knowledge/topics/one-app-platform/ENOCH-RUN.md)
  for stage paths and receipts. Assets and browser logs live under
  `/mnt/d/loa-enoch-acceptance`.

## Chunks

- [ ] **Prove catalogue and access contracts** — server worker.
  Keep existing work IDs, canonical book grouping, edition IDs, article units,
  and devotional and lesson references. Resolve authored summaries and
  scripture by their existing recordings. Check first and last canon sections,
  a grouped book, and guest and buyer responses. Register a real Aquinas note
  recording against its existing note identity if the protected media system
  can support it with a validated binding. Preserve the same note access rule
  for text and audio. Keep a receipt of the chosen note, file hash, guest and
  entitlement results, and one rejected unauthenticated request for a locked
  note. Existing course recordings may play without word highlighting where
  timing data is unavailable.

- [ ] **Exercise the Ethiopian Bible browser app** — browser worker.
  From the canon, open Samuel and re-enter the same collection after reload.
  Open 1 Enoch, play its narration, click the colored phrase and the adjacent
  note icon, and play an accessible annotation. Verify that closing note audio
  restores the audiobook paused at the same position. Verify Pause, speed and
  seek preserve the reader's follow choice. Turn a page manually and use Back
  to narration. Test all three listening modes through the canon and one
  selected book. Verify the summary-to-scripture transition with real audio
  through one player. Keep phone and desktop screenshots and a driven result
  log.

- [ ] **Exercise the Aquinas browser app** — browser worker.
  From Summa, open Part I, Question 2 and an annotated article. Verify
  word-level narration and the phrase-to-note interaction. Play a registered
  note if its recording has been bound. From Today open the devotional in the
  same reader. From Courses open an actual lesson, play its audio, then confirm
  a signed-out reader is refused a locked lesson. Verify refreshed article,
  devotional, and lesson URLs and the same reader and player modules across
  Ethiopian Bible, Aquinas, and LOA.

- [ ] **Verify progress and prepare Expo** — shared app worker.
  Use two independent browser contexts with isolated stage users to prove
  reading and listening progress resume from the other context in each app.
  Check that LOA customer identities and progress remain scoped to LOA and
  that CTE applies its existing vertical rules. Repeat playback close and
  second-tab behavior through the shared player. Verify both vertical
  configurations produce distinct browser bundles from the same host and
  record the device work still needed in [workflow.md](workflow.md).
  No app-store submissions or production changes are required.

## Browser review gate

- The 81 canonical books are the primary Ethiopian Bible navigation.
  Canonical grouping, summaries, and the three playback modes work through
  the shared components. *Protects the canon as the product's main content.*
- Readers can enter Aquinas through the Summa structure and open Today and
  Courses through the same content-focused shell and reader. *Protects the
  reusable vertical model.*
- Read-along, clickable annotations and available note audio work through the
  same player and reader, and the recording never loses its visible controls.
  *Protects the existing LOA interaction standard.*
- Existing access rules, signed-in cloud progress and account scopes continue
  to apply. *Protects reader data and audio rights.*
- The owner has local browser links, concise proof and known gaps. The
  Expo handoff names configuration, shared component wiring and device
  checks. *Protects continuity into the device phase.*
