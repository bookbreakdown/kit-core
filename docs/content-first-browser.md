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

## Run record

Opened December 2 at 00:55 ET. The stage uses the existing isolated Canon and
LOA data and a separate Aquinas SQLite and private media directory. The
browser build is shared by all three reading routes.

## Chunks

- [x] **Prove catalogue and access contracts** — server worker.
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

  **Observed December 2, 01:04 ET.** The Canon API returned 81 books in ten
  divisions and 90 distinct works. Genesis opens the canon, Samuel includes
  both volumes, and the last division contains all eight Church Order books.
  LOA and CTE served the same storage key and the same 616,413 bytes for
  1 Enoch Chapter 1. The whole-canon plans resolved 89 combined entries,
  86 summaries and three full-text audiobooks. Article, devotional and lesson
  records resolved to their existing media and access rules.
  [Content server evidence](/mnt/d/loa-enoch-acceptance/content-server-acceptance.log)

  The Aquinas importer attached 56 reviewed recordings. The public Philosopher
  note served 642,093 bytes with SHA-256
  `44be23579941c6a0ccbbe97fcb6efbed7b40ea495940d3e575bb3f5169f72721`.
  The licensed Problem of Evil note was locked and omitted its media URL for
  a guest. It served 727,725 verified bytes for a buyer. Unsigned and tampered
  requests to that recording returned 404. The related backend tests passed
  42 cases and 644 assertions.
  [Protected annotation evidence](/mnt/d/loa-enoch-acceptance/aquinas/note-audio-server.log)

- [x] **Exercise the Ethiopian Bible browser app** — browser worker.
  From the canon, open Samuel and re-enter the same collection after reload.
  Open 1 Enoch, play its narration, click the colored phrase and the adjacent
  note icon, and play an accessible annotation. Verify that closing note audio
  restores the audiobook paused at the same position. Verify Pause, speed and
  seek preserve the reader's follow choice. Turn a page manually and use Back
  to narration. Test all three listening modes through the canon and one
  selected book. Verify the summary-to-scripture transition with real audio
  through one player. Keep phone and desktop screenshots and a driven result
  log.

  **Observed December 2, 01:03 ET.** Samuel retained both volumes after
  reload. The 1 Enoch phrase and amber icon opened the same note at phone and
  desktop widths. Note audio reused the existing audio element and restored
  the book paused at its exact position. Pause, speed, pointer seek and keyboard
  seek preserved follow. The manual page stayed put through a further seek
  until Back to narration restored word highlighting. Chrome ran all three
  modes from the Canon and from Genesis. Mixed mode advanced from the real
  Genesis summary to scripture through one element.
  [Reader receipt](/mnt/d/loa-enoch-acceptance/cte/content-first-reader-receipt.log),
  [Listening receipt](/mnt/d/loa-enoch-acceptance/cte/content-first-listening-receipt.log),
  [Phone reader](/mnt/d/loa-enoch-acceptance/cte/content-first-reader-phone.png),
  [Desktop note](/mnt/d/loa-enoch-acceptance/cte/content-first-note-desktop.png).
  Shared seek and pagination fixes were committed in `9868c1a`. Both focused
  browser regression projects passed.
  [Playwright result](/mnt/d/loa-enoch-acceptance/cte/content-reader-seek-test.log)

- [x] **Exercise the Aquinas browser app** — browser worker.
  From Summa, open Part I, Question 2 and an annotated article. Verify
  word-level narration and the phrase-to-note interaction. Play a registered
  note if its recording has been bound. From Today open the devotional in the
  same reader. From Courses open an actual lesson, play its audio, then confirm
  a signed-out reader is refused a locked lesson. Verify refreshed article,
  devotional, and lesson URLs and the same reader and player modules across
  Ethiopian Bible, Aquinas, and LOA.

  **Observed December 2, 01:04 ET.** Summa opened Part I, Question 2,
  Article 1, rendered the heading and first paragraph on a phone, advanced
  the spoken word from Article to Whether, and opened the exact Philosopher
  phrase. Reload retained the article and restored focus after closing the
  note dialog. The licensed note stayed locked in a guest browser and played
  in a buyer browser. The public note played on phone and desktop with one
  audio element and restored narration paused. The expired-link case fetched
  a fresh capability and played the permitted audio. The Vite reader and
  player module names matched across all three apps.
  [Summa receipt](/mnt/d/loa-enoch-acceptance/aquinas/summa-browser-overnight.log),
  [Note playback](/mnt/d/loa-enoch-acceptance/aquinas/note-audio-browser.log),
  [Browser access](/mnt/d/loa-enoch-acceptance/aquinas/note-entitlement-browser.log),
  [Expiration check](/mnt/d/loa-enoch-acceptance/aquinas/note-expiry-browser.log).

  Today opened and refreshed the December 2 devotional with dynamic spoken
  words and styled scripture. Courses opened and refreshed the first free
  lesson with real audio in the shared player. The guest browser refused a
  locked lesson.
  [Today proof](/mnt/d/loa-enoch-acceptance/aquinas/daily-reader-overnight.log),
  [Courses proof](/mnt/d/loa-enoch-acceptance/aquinas/course-reader-overnight.log).

- [x] **Verify progress and prepare Expo** — shared app worker.
  Use two independent browser contexts with isolated stage users to prove
  reading and listening progress resume from the other context in each app.
  Check that LOA customer identities and progress remain scoped to LOA and
  that CTE applies its existing vertical rules. Repeat playback close and
  second-tab behavior through the shared player. Verify both vertical
  configurations produce distinct browser bundles from the same host and
  record the device work still needed in [workflow.md](workflow.md).
  No app-store submissions or production changes are required.

  **Observed December 2, 01:04 ET.** Fresh browser contexts restored saved
  reading and listening server records. Canon restored Chapter 2 and
  48 seconds. Aquinas restored article I.2.1 at page 8 and 160 seconds.
  LOA restored 1 Enoch Chapter 2 and 48 seconds. The same CTE session opened
  Ethiopian Bible and Aquinas with separate progress. LOA rejected the CTE
  token and CTE rejected the LOA token.
  [Canon sync](/mnt/d/loa-enoch-acceptance/cte/cloud-browser-overnight.log),
  [Aquinas sync](/mnt/d/loa-enoch-acceptance/aquinas/cloud-browser-final.log),
  [LOA sync](/mnt/d/loa-enoch-acceptance/loa-cloud-browser-overnight.log).

  The second tab could not play over the first in either CTE app or LOA.
  Closing the first released playback without starting the other tab. Close
  stopped playback after acquisition. LOA also passed sign-out, reload,
  sign-in, and the embedded iframe teardown check.
  [CTE tabs](/mnt/d/loa-enoch-acceptance/cte-tabs-overnight.log),
  [LOA tabs](/mnt/d/loa-enoch-acceptance/loa-tabs-overnight.log),
  [LOA embed](/mnt/d/loa-enoch-acceptance/loa-embed-overnight.log).

  Both Expo exports came from the same host and source, with distinct brand
  manifests and isolated API origins. Shell typecheck and all 30 shell tests
  passed. [Expo bundle proof](/mnt/d/loa-enoch-acceptance/expo-browser-rebuild/bundle-proof.log),
  [Shell tests](/mnt/d/loa-enoch-acceptance/expo-browser-rebuild/shell-regression.log),
  [Device handoff](workflow.md).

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

## Review links

- [Ethiopian Bible canon](http://127.0.0.1:18153/)
- [Ethiopian Bible listening modes](http://127.0.0.1:18153/listening)
- [1 Enoch annotation](http://127.0.0.1:18153/read/bk_henok-1-enoch/ed_v16-charles-1912?at=1%3A9)
- [Learn Thomas Aquinas](http://127.0.0.1:18157/)
- [Aquinas annotation with audio](http://127.0.0.1:18157/read/bk_summa-theologiae/ed_summa-theologiae-1920?unit=I.2.1&at=I.2.1.2)
- [Aquinas Today](http://127.0.0.1:18157/daily)
- [Aquinas Courses](http://127.0.0.1:18157/courses)

## Deviations

- The guest Canon staging catalogue contains audio for 86 summaries and
  three full-text books. The selector plays the recordings currently
  registered and applies the existing previews. The complete canon remains
  available for browsing, subject to each source's text rights and coverage.
- The Church Order division uses the existing app catalogue sequence.
  The print edition orders the same eight books differently. Existing book,
  volume and edition IDs were retained.
- One Aquinas annotation render remains held by its audio review. The note
  stays readable under its existing access rule. Aquinas course audio plays
  without the animated word mark where timing data is absent. The browser
  uses the existing temporary Aquinas app artwork. Device builds and native
  feature wiring are the next phase.

## Owner review build

The browser builds at 18153 and 18157 now serve the same shared shell
revision with separately configured branding.

- Both apps restore the exact browse scroll position and the Find query
  after Back or refresh. A fresh visit starts at the top. The Canon finds
  grouped volumes by title, and the Summa finds questions by reference or
  title. Chrome passed this at 390 and 1280 pixels.
  [Browse proof](/mnt/d/loa-enoch-acceptance/browse-refinement/final-browse-proof.log)
- The Summa has a Listen entry from its landing page and table of contents.
  The server lists existing recordings in canonical order. The shared player
  loads each authorized recording and keeps one audio element at the
  transition. Opening or closing Read along retains playback, and the
  reader view can be refreshed. The next article and its listening time
  restored at 16 seconds in a second browser context.
  [Summa listener](/mnt/d/loa-enoch-acceptance/aquinas/summa-listening-browser.log),
  [Queue cloud sync](/mnt/d/loa-enoch-acceptance/aquinas/summa-queue-cloud.log),
  [Canon queue reader](/mnt/d/loa-enoch-acceptance/cte/canon-queue-reader.log).
- The Article 2 preview opens the app's lifetime unlock offer automatically.
  The offer can be reopened. A signed-in buyer returns to the same article
  and gets the full recording. The 24-second guest cap is the existing
  authorizer's result. The offer displays the configured purchase price
  and staging checkout availability.
  [Aquinas offer proof](/mnt/d/loa-enoch-acceptance/aquinas/offer-return-browser.log),
  [Canon offer proof](/mnt/d/loa-enoch-acceptance/cte/canon-preview-offer.log)
- The phone player is 77 pixels high. At 390 × 664 while playing, the page
  has 482 pixels of reading area. It retains play, seek, speed, chapters
  and close. Desktop retains its existing controls and dimensions.
  [Player proof](/mnt/d/loa-enoch-acceptance/compact-player-browser.log),
  [Canon phone screenshot](/mnt/d/loa-enoch-acceptance/cte/compact-player-390.png).
- The previous 81-book, three-mode, word follow, note, devotional, course,
  cloud progress, account isolation, and single-stream journeys were
  replayed or directly rechecked against the current stages. No production
  purchases, submissions, or deployments took place.

### Current release gaps

Aquinas has 10 verified article recordings loaded in staging, including
seven additions from the previous narration integration. Its readable
corpus is 2,669 articles. The sorted queue shows its real coverage and
does not expose unaudited media. Several held renders and remaining
coverage need content QA. Browser checkout requires the configured
purchase path. Entitled accounts can play full recordings now.
[Reviewed-media proof](/mnt/d/loa-enoch-acceptance/aquinas/summa-reviewed-listening-proof.log)
