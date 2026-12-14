# Continuous Bible navigation (Ethiopian Bible and Aquinas) — to gate at two sideloadable preview builds and an API release request

**Status:** candidate — plan agreed with the owner on 2026-12-13 (Sentio #736, notes 3097 and 3100: "The plan is correct"), with his additions relayed the same day (extended canon switch, "Beyond the 66", end-of-page Continue button, Aquinas one-to-one). Nothing is built until he answers the start Decision on #736 with "Start the build" (Sentio `mf_355`).

The bar, in the owner's words: "Imagine if I had gotten the Bible off of audible." And: "the Bible is a contiguous book even though we have it separated into different books... The navigation is both confusing and unintuitive."

Mockups (PNG, phone width): `docs/specs/continuous-bible-navigation-mockups/` (source `mockups.html`, rendered by `render.py`). Numbers in this spec like (M6) refer to them.

## Approved requirements

**Goal.** The Ethiopian Bible app reads and plays as one continuous Bible: one table of contents in a fly-out menu, one position shared by reading and listening, Next and autoplay running through all 81 books, and two switches (Skip summaries, Extended canon only) that grey out and skip what the listener does not want. The Learn Thomas Aquinas app gets the same navigator over the Summa. Both are built once in the shared mobile kit and driven by per-app configuration, so every other app using the kit keeps its current behaviour. In both apps a way to start audio is always visible on every reading surface and in the player area, whatever the user's entitlement or player state, because audio is the main entry to the paywall (owner, 2026-12-13): locked audio opens the purchase offer and, after purchase, plays from that spot; free audio plays directly.

**Done line.** Every chunk below is checked with its proof pasted; every North Star assertion has evidence; the shell, player, kit-core and API test suites are green on the closing commits; an Ethiopian Bible preview APK and an Aquinas preview APK are on Google Drive for the owner to sideload; and the additive API release is prepared with its release request filed. That is the gate: the owner's next steps are approving the API release and testing on his phone.

**Bounds.**

- Code: the mobile kit (`/var/www/vendor/mobile-kit`, packages `kit-core`, `player`, `reader`, `shell`, host `apps/cte`), the CTE content API (`/var/www/openshelf`, `app/Services/Content/*`), and canon data files in Brand Manager (`resources/data/ethiopiancanon/`). Nothing else.
- No production deploy, no store submission, no merge to `main` of any repo inside this spec. Production follows the release policy (`mf_279`) as its own Decision.
- No paid tools or services. Spend: $0. No new narration is recorded; where a text has no audio it is read-only and playback steps over it.
- Library of Ages (`/var/www/openshelf/mobile`) and the Seventh from Adam vertical are not changed and must not change behaviour.

**North Star assertions** are frozen in the last chunk (below). They are part of these requirements.

## Overview

The tested build (Mobile Kit `4daa8a2`, the owner's Android test on Dec 13) has a contextual side menu, a Canon tab, a separate Chapters list in the player, and a reader whose controls hide. The owner found the menu closes instead of expanding a book, Next does nothing at the end of a summary, the skip tip hides behind the Android nav bar, the skip buttons read as numbers, artwork is blank, titles repeat, and the two time-left figures disagree. This spec replaces all of that with one tree navigator and one continuous playback controller in the kit, fed by one content tree from the API. The gate is the owner holding two preview builds and a release request for the additive API change; anything after his test (store builds, iOS captures, production release) is a later spec.

Out of this gate: the print build reading the shared extended-canon file (it can cite it now; switching the print build is a one-line follow-up), new narration, per-book (as opposed to per-division) artwork, iOS device runs.

## The agreed behaviour (what the owner will see)

1. **One table of contents, in the fly-out.** An always-visible ☰ in the reader, the player and Home opens it (M1). Top level: the 81 books in the canon's order, grouped under the canon's divisions, each listed once ("Genesis"). It opens at the current position (M2: inside Genesis, chapter 6 marked "now") with a back arrow up a level.
2. **Tap a book, get one list: "Summary, 1, 2 … 50".** The summary is simply the first item (M2). Only drill where there are children; a book with one chapter and no summary opens directly. Books the Church counts as one but which we hold as several volumes (Samuel, Kings, Ezra and Nehemiah, Ezra (2nd) and Ezra Sutuel, II and III Meqabyan, the Jeremiah group) show their parts as one more level, each part with its own Summary first, because summaries exist per volume (90), not per book.
3. **Two switches fixed at the top of the menu** (M1–M5): "Skip summaries" (summaries on by default) and, directly under it, "Extended canon only" (off by default). When a switch is on, what it skips is greyed and skipped by Next and autoplay. A greyed item can still be tapped: it plays, then continuation resumes under the switches, and the switch stays on. Tapping never turns a switch off. Both can be on together.
4. **No other table of contents.** The player's Chapters button and the old contents views go, or open this same menu. App sections stay in the bottom tab bar (Ethiopian Bible: Home, Canon, Courses, Account). The Canon tab stays as the visual page about the 81 books and opens the same menu.
5. **One continuous Bible.** Next, Previous and autoplay run Summary → 1 … last → next book's Summary → 1 … across all 81 books, applying both switches. One position is shared by reading and listening. Reader and player are one screen: the text with an audio dock (M6); swiping the dock up shows bigger controls at the same place (M7). Opening the menu never stops audio.
6. **Moving forward without the menu.** At the end of each chapter a small "Next: Genesis 7" button (M8); paging on past the end also continues where the next chapter is in the same document. At the end of a book's last page, one plain button "Continue to Exodus" (M9), naming the next playable item under the switches (Exodus · Summary, or Exodus 1 with summaries skipped, or the next extended-canon text with that switch on). No card, no "You've finished", no "Listen instead". The reader's place is saved. Listeners already continue automatically; crossing into a new book shows a brief, non-blocking "Now playing Exodus" notice (M10).
7. **Fixes from the test, each an acceptance check:** Next at the end of a summary does nothing; the skip tip sits behind the Android nav bar and makes the user go to preferences (it becomes one tap, above the bottom safe area, M11); "-15"/"+15" bare text becomes the standard circular back-15 and forward-30 icons; blank artwork in the mini and full player becomes book art; repeated titles become "Genesis · Summary" and "Genesis 6"; the time-left mismatch (29:30 against "20 mins left in book") becomes one consistent figure; the "Back to narration" pill no longer covers text; closing the menu never leaves the screen with no visible way back.
8. **Extended canon only.** With the switch on, the 66 books shared with the Protestant Bible are greyed and skipped; the extended canon plays straight through as one listen (M4, M5, M10). Books that hold extra parts (2 Chronicles, Esther, Psalms, Daniel) stay ungreyed with a tag naming their extra part, and inside them only that part is playable. The player and reader show a small "Extended canon" label with a one-tap ×  that turns the switch off (M10).
9. **Ethiopian Bible Home** (M12): two hero buttons, "Start reading" (or "Continue Genesis 6") and "Explore the 81 books"; no separate Genesis card. Rows: Continue, Today's reading, Only in the Ethiopian Bible, a featured "Beyond the 66" card ("The books most Bibles leave out: Enoch, Jubilees, the Meqabyan books and more", button starts the extended-canon listen with the switch on, or resumes the user's extended-canon place), Listen, Courses, Browse (Old Testament, New Testament, Books of Church Order, Beyond the 66, with counts). The print edition of the extended canon is called "Beyond the 66"; the menu switch stays "Extended canon only" and the player label "Extended canon".
10. **Coming back finds you where you were (must-fix, both apps; owner phone test, Dec 13).** After about 30 minutes in the background the app reopened to Home, not his place, and the audio player had vanished from every screen. Required: the position (chapter and verse, or Summa article, plus the audio time) is saved continuously; after the app is backgrounded or its process is killed, it reopens on the same screen at the same position, with the mini player rebuilt and paused at the saved time; while audio plays in the background, the media notification and lock-screen controls keep working; the "% read" figure moves with the position, listening included.
11. **Audio is always one tap away; it is the paywall entry (owner rule, Dec 13, both apps, every screen).** In the owner's words: "Initially I should always see a way to start audio as that is our main paywall entry. They need to be able to click audio wherever they are so that they get hit with our offer." A Listen (or Play) control is visible on every reading surface: Home rows, a book, chapter or summary, course lessons, Summa articles, the devotional and Daily Learning. It shows whatever the entitlement or player state. For a free user on locked audio, tapping it opens the existing purchase offer, never nothing and never a hidden button, and after purchase playback starts at that spot. Free audio (for example the Foundation course and summaries, if free) plays directly. The mini player area is never blank or missing: with no session it shows a "Listen" entry for the current item. (A separate investigation into the Foundation course audio is running and will add its findings here.)
12. **Aquinas, one to one** (M13–M16). The same navigator over the Summa: Part → Treatise → Question → Article; a one-question treatise opens its articles directly. It opens at the current article, Next, autoplay and the end-of-page Continue button run article → question → treatise → part. One position for reading and listening. No switches for Aquinas (no per-question summaries exist; extended canon is off). The fly-out covers the Summa only; courses, the Daily Devotional and Daily Learning live in the tabs and on Home. Aquinas Home leads with Today's Devotional (dated, with the liturgical occasion, Listen and Read) and Today's Learning, then Continue, Courses with progress, The Summa (the Parts as tiles), and the archives. The same player fixes apply.

## Why the app forgot its place (cause found in the code at `4daa8a2`)

- **The screen is never saved.** On a phone the shell's route history is `memoryHistory('/')` (`packages/shell/src/ShellApp.tsx` line 91). Nothing writes the current route to device storage, so any fresh start of the JavaScript app (the OS reclaiming a backgrounded process, or Android recreating the activity) starts at `/`, which is Home.
- **The player saves a position but not which recording was playing.** `PlayerProvider` saves `{trackIndex, positionSeconds, rate}` keyed by playlist id (`packages/player/src/PlayerProvider.tsx` 79-95, on an interval while playing and when the app leaves the foreground), but no record says which playlist was current. On a fresh start nothing loads a playlist, and `MiniPlayer` renders nothing without one (`ui/MiniPlayer.tsx` line 15: `if (!p || !p.playlist || !p.loaded …) return null`). So the player vanishes from every screen.
- **The JavaScript player loses touch with the audio service.** The provider's cleanup (`PlayerProvider.tsx` line 97: `engine.current?.destroy()`) only removes the engine's listeners; the native service keeps running (`engine/TrackPlayerEngine.ts` 23-25, `ContinuePlayback`). That cleanup also runs whenever its dependencies change, which includes sign-in and progress-sync changes, not just when the screen goes away. After it runs, or after a fresh JavaScript start, the provider has no playlist and no listeners attached to the still-running service, so the app shows no player while the service may still hold audio (Sentio #736 note 3132). To be confirmed by the repro in Chunk 9b (`adb shell am kill`, and "Don't keep activities" on).
- **A failed first setup is cached forever.** `TrackPlayerEngine.ts` keeps the promise of its first `setupPlayer` call; if that first setup fails, every later Listen reuses the failure and nothing plays, with no message (note 3132).
- **"% read" follows page turns only.** The reader's footer figure is computed from the reader's own page position (`packages/reader/src/Reader.tsx` 455-465), so while listening it stays where the pages were (the test screenshot shows 0% during narration).

## Why Listen sometimes isn't there (found in the code at `4daa8a2`)

- The reader adds its Listen action only when the edition's playlist has tracks, or for canon playback (`packages/shell/src/ReaderScreen.tsx` 142-144). When audio is locked or not served, the playlist arrives with no tracks, Listen is not offered, and only an "Unlock audio" action appears (145-147). That action sits in the reader's top bar, which reading mode hides by default (`Reader.tsx` 121, 515), so a free user often sees no way to start audio at all.
- The mini player renders nothing without a loaded playlist (`MiniPlayer.tsx` line 15), so before the first play the player area is simply absent.
- The offer flow itself exists and is reused: `showOffer(offerKey)` and `OfferCard` (`ReaderScreen.tsx` 137-149, `Offer.tsx`), and canon playback already opens the offer when the first recording is locked (`NativeCanonPlayback.tsx` 66-71).

## What the content data supports today

Checked against the live API (`https://my.cleartexteditions.com/api/v1/content/*`, read-only GETs on 2026-12-13), the API code (`/var/www/openshelf` branch `main`), the canon data in Brand Manager and the kit at `4daa8a2`.

| Item | Today | Where | Must be added |
|---|---|---|---|
| 81 books in canon order, under 10 divisions | Yes. Live `/catalogue`: 90 works, 10 sections, 81 groups | `EcContentSource::catalogueSections`; `resources/data/ethiopiancanon/canon-divisions.json`, `volume-to-book-map.json` | Nothing for order. The testament band (Old Testament 46 books / New Testament 27 / Books of Church Order 8) exists in `volume-to-book-map.json` but is dropped from `/catalogue`; the tree carries it. |
| Book → volumes | Yes: each group lists 1–5 volume works | `/catalogue` `groups[].workIds` | Nothing. Six books have parts (see behaviour 2). |
| Summaries as items | Partly. A summary is an edition `ed_v<vol>-summary` (kind `summary`), one per volume, one audio file each | `EcContentSource.php` 355-358; phone pack | The tree lists it as item 0 of each volume. Some volumes have a "guide" instead of a summary; those count as the summary item. |
| Chapters 1…N | Partly. The text edition's document has one kit chapter per chapter; `work.units` is null | `/works/{id}/editions/{ed}/document` | The tree lists chapters per volume (count and titles) so the menu does not fetch 90 documents. |
| Chapter audio, continuous plan | Yes. One track per chapter; `/listening?mode=summaries|summary_then_book|books` runs volumes 1–90 and emits only `ready` items; the shell advances on `onEnded` across books | `EcContentSource::listeningPlan`, `NativeCanonPlayback.tsx` | Next/Previous must use the plan (today they stop at the playlist end). Many volumes have no narration yet (`app_status`); those are read-only and continuous play steps over them. |
| Durations | Per track only (`durationSeconds`, measured at pack time) | `PhonePack.php`, `TimedReadingService` | Per item and per volume totals in the tree, so one time-left figure can be computed. |
| Book art | No. The kit supports `artworkUrl`/`artworkFallbackUrl`; the API never sets them; `manifest.cover` is null | `kit-core/src/types.ts` 319-321; `ContentApi.php` 205 | Division art (10 square images, rendered from the print dividers' designs in `/var/www/ethiopian-bible/writable/bible-build/dividers/`, which cover all 10 divisions) served as `artworkUrl`; the app's manuscript art (`hero.jpg`) as the host fallback. Per-book art is a later content task. |
| "In the 66" / extended canon | No flag anywhere in the API | (print edition list only) | A shared data file, below. |
| "Only in the Ethiopian Bible" | No flag. `highlight: true` on four divisions in `canon-divisions.json` is dropped | `canon-divisions.json` | Comes from the same shared file (texts found only in the Ethiopian canon). |
| Today's reading (Ethiopian Bible) | No. `features.daily` is false: "The Ethiopian Bible app has no daily reading" | `vertical.json` | A server-computed reading plan (recommended: the canon in a year by calendar date). |
| Continue | Yes | progress sync (`docs/contracts.md`) | Nothing. |
| Courses | Yes | `/courses` | Nothing. |
| Aquinas Summa tree | Parts and questions in `work.units` (live: I 119 q., I-II 114, II-II 189, III 90, Supplement 99, plus two appendices of 2 and 1 q.); articles load per question (`?unit=I.2`); 3,125 articles in the listening plan, all of kind `article` | `AquinasContentSource.php` 285-309 | **Treatises do not exist in the data.** A treatise file (name and question range per Part, from the 1920 English Dominican edition's own treatise headings) is added; where a Part has no treatise headings the level is skipped. No per-question summaries exist, so the Aquinas summaries switch is hidden. |
| Aquinas daily | Yes. `/daily` returns the devotional with `dateLabel`, `occasion` (e.g. Advent), audio and its Summa source; Daily Learning and archives exist | `/api/v1/content/daily`, `/api/aq/archive` | A feast name where the calendar has one (`catholic_calendar.py` in Brand Manager, `mf_189`) in `occasion.label`; otherwise the season. |

### The extended canon: one shared definition

The print edition "Beyond the 66" already decided the list (Brand Manager `knowledge/projects/eth-extended-canon-large-print/research/plan.md` §2 and `decisions.md`, owner 2026-12-08 and 2026-12-12). The app plays exactly those **27 texts**, in the canon's order:

- **15 whole Old Testament texts:** Kufale (Jubilees), Henok (1 Enoch), 1 Esdras, Ezra Sutuel, Tobit, Judith, 1 Meqabyan, 2 Meqabyan, 3 Meqabyan, Wisdom of Solomon, Sirach, Baruch, Letter of Jeremiah, Rest of the Words of Baruch, the Josippon.
- **4 extracts:** the Prayer of Manasseh (after 2 Chronicles 36), Psalm 151, the Additions to Esther A–F only, the Additions to Daniel (3:24–90, Susanna, Bel and the Dragon).
- **The 8 Books of Church Order**, Qalementos exactly as the edition prints it.

Excluded: all 66 Protestant books, including Ezra and Nehemiah, and Tegsat (Proverbs 25–31; the owner may reverse this). Septuagint variant verses inside Protestant books (Job 42:17a–e and the like) stay out. By volume this is 23 whole volumes plus 4 extracts. Of the other 67 volumes (the 66 Protestant books plus Tegsat), 63 are greyed; 2 Chronicles, Esther, Psalms and Daniel stay ungreyed because they hold an extract, and inside them only the extract plays.

**One file, read by both.** Chunk 1 adds `resources/data/ethiopiancanon/extended-canon.json` in Brand Manager, next to `canon-divisions.json` (the API already reads that folder through `config/ethiopiancanon.php` paths). Each entry: canon number, volume, kind (`whole` or `extract`), label, `onlyInEthiopia` (true for Kufale, Henok, Ezra Sutuel, the Meqabyan books, Rest of the Words of Baruch, the Josippon and the Books of Church Order), and for extracts the ranges in the print edition's references plus, per served edition, the anchors that realise them. The print project's `plan.md` is updated to cite this file as the source of truth; moving the print build onto it is outside this gate.

**Order note (open question 3).** The app plays in the catalogue's canon order, which puts the Books of Church Order as Mashafa Kidan I, Mashafa Kidan II, Sirate Tsion, Te'ezaz, Gitzew, Abtilis, Didascalia, Qalementos. The print edition prints them with Didascalia last. The switch is a filter on the one continuous Bible, so it keeps the app's order; recommended to keep it that way.

### The four extracts in the served text and audio

The app serves public-domain editions (Brenton's Septuagint is the default Old Testament edition), not the print edition's text, so each extract is mapped onto the served edition's anchors:

| Extract | Served default edition today | Plays mid-chapter? | Must be added |
|---|---|---|---|
| Psalm 151 | Brenton Psalms has chapter 151 as a whole chapter | No need: it is a chapter | Nothing. |
| Additions to Esther A–F | Brenton Esther (10 chapters) holds the additions as sub-verse anchors: A `1:1:1–1:1:17`, B `3:13:1–3:13:7`, C `4:17:1–4:17:24`, D `5:1:1–5:2:2`, E `8:12:1–8:12:21`, F `10:3:1–10:3:11` | Yes, all six are inside chapters | Six ranges in the shared file; clip bounds for audio (below). |
| Additions to Daniel | Brenton Daniel 3 holds the Song of the Three at `3:24–3:90`. **Susanna and Bel and the Dragon are wrongly appended inside Brenton "Chapter 1"** as anchors `1:1:1…1:64:2` and `1:22:1…1:42:1` (a binding defect: overlapping, ambiguous anchors) | 3:24–90 yes; Susanna and Bel should be whole chapters | Re-bind the served Brenton Daniel so Susanna is chapter 13 and Bel and the Dragon chapter 14, as the print edition numbers them (defect fix, no owner decision: `mf_108`/`mf_110`). |
| Prayer of Manasseh | **Not present** in the served Brenton 2 Chronicles (36 chapters, ends at 36:23) | n/a | Bind a public-domain text of the Prayer (Brenton prints it in his appendix; the KJV Apocrypha also has it) to volume 14 as a final unit "Prayer of Manasseh" after chapter 36. Read-only until narrated. |

**Can audio start and stop mid-chapter today? No.** Audio is one track per chapter, and the player plays whole tracks. Read-along timing (word and verse times) exists only for narrated editions; the `/timing` endpoint returns 404 for these four volumes' default editions without an entitlement, and whether timing exists for them could not be checked without one (Chunk 1 measures it). What must be added: an optional `clip {startSeconds, endSeconds}` on a track, which the API fills from the edition's verse timing for an extract range, and which the player honours (start at, stop at, then continue). Where an extract has no narration or no timing, it is read-only: the reader opens at the range start and the end-of-range button continues; playback steps over it.

**Menu with Extended canon only on** (M4, M5): 2 Chronicles, Esther, Psalms and Daniel are not greyed and carry a tag ("Prayer of Manasseh", "Additions A–F", "Psalm 151", "Additions"). Inside, the extract entries come first and are playable ("Additions to Esther" lists A–F; "Additions to Daniel" lists the Prayer of Azariah and Song of the Three, Susanna, Bel and the Dragon); the book's summary and chapters are greyed below, still tappable. The Jeremiah group shows Jeremiah and Lamentations greyed and Baruch, the Letter of Jeremiah and the Rest of the Words of Baruch playable.

## Shared implementation

Shared code, independent apps (`mf_340`; Command Center `agent-basics.md`). Nothing here is built inside one app.

- **API (`/var/www/openshelf`, the one CTE content API):** a new `GET /api/v1/content/toc` returning the app's content tree, produced by each vertical's `ContentSource` (`EcContentSource`, `AquinasContentSource`) through one `ContentApi::toc` method. The tree is the single authority for order, grouping, item kinds, the flags that switches act on, durations, art and clip bounds. The kit renders it and never derives grouping, eligibility or order. Additive: no existing endpoint changes shape.
- **kit-core:** `ContentTree` types and pure functions over the tree: `pathTo(nodeId)`, `nextPlayable(tree, from, switches)`, `previousPlayable(...)`, `timeLeft(tree, position)`. One implementation, used by the menu, the player, the reader buttons and Home. (Arithmetic over values the API supplied; the rules of which items exist and what they are flagged come from the API.)
- **player:** additive, optional props only: host-supplied `onSkipNext`/`onSkipPrevious` (defaulting to today's in-playlist behaviour), clip bounds, `artworkFallbackUrl` from the host, standard back-15 / forward-30 icon buttons (the forward amount configurable, default 30), a boundary notice slot. Library of Ages vendors player 0.1.0 and is unaffected; when it upgrades, defaults keep its behaviour.
- **reader:** chapter-end and document-end action slots (the host fills "Next: …" and "Continue to …"), and the "Back to narration" pill placed in the bottom safe gap above the dock instead of over text.
- **shell:** `TreeNavigator` (the fly-out: levels, back arrow, opens at the current node, switches bar, greyed items, tap rules), `ContinuousPlayback` (replaces `NativeCanonPlayback` where enabled: one position, plan-driven Next/Previous/autoplay, boundary notice, extended label), the reader-player screen (reader with the docked player), and config-driven Home sections. `TreeNavigator` has no dependency on shell routing so another host can mount it later.
- **Per-app configuration (`vertical.json`, new optional `consumer.navigator` block, parsed by `parseConsumerConfig`):** `enabled`, `switches` (each `{id, label, skipsFlag, default}`: Ethiopian Bible `summaries` → flag `summary`, `extended` → flag `shared66`; Aquinas none), `continuousPlay`, `readerPlayer` (one screen), `homeSections` (ordered list from a fixed set: `continue`, `today`, `onlyIn`, `featuredExtended`, `listen`, `courses`, `browse`, `dailyDevotional`, `dailyLearning`, `summaParts`, `archives`). Absent block = today's behaviour exactly. The hard-coded `config.key === 'aquinas'` branch in `NativeNavigationLists.tsx` is replaced by this config for Aquinas once it opts in; it stays for any build without the block.
- **What each app supplies:** Ethiopian Bible and Aquinas: the `navigator` block, their art, copy. Seventh from Adam: nothing (no `consumer` block; unchanged). Library of Ages: nothing (does not use shell; unchanged).
- **Inherited tests that must stay green:** shell (72 at `4daa8a2`), player (56), kit-core queue tests, `verticals.test.ts` (validates every vertical folder), the API's content tests.

## Identity and state

No new tables. New data files, each with a born-with key:

- `extended-canon.json` (Brand Manager): keyed by canon number plus volume number (both fixed by the edition). Extract ranges keyed by edition key (`brenton`, …). One writer: hand-edited data, validated by a test (Chunk 1).
- `summa-treatises.json` (openshelf `resources/data/aquinas/` or alongside `config/aquinas.php`): keyed by Part path (`I`, `I-II`, …) and first question; names from the 1920 edition's headings. Validated: ranges are contiguous and cover each Part's questions with no overlap.
- Tree node ids: the existing ids, never labels: `canon-book-<n>` (books), `bk_<slug>` (volumes), `<editionId>` (summary item), `<editionId>#<chapter>` (chapter), `<editionId>#<range id>` (extract), Summa paths (`I`, `I.2`, `I.2.3`), treatise ids `I.t<first question>`.
- Device state: the two switches are stored per app (`${appKey}:listening:skip-summaries` exists; add `${appKey}:listening:extended-only`). One writer each: the switch control. The shared position is the existing progress record (`/api/sync/progress`) — reading and listening write the same record.

## What must keep working (impact assessment)

Additive: the `/toc` endpoint, data files, kit-core tree functions, `TreeNavigator`, `ContinuousPlayback`, Home sections, player props. Integrating, and therefore checked:

| Area | Risk | Guard |
|---|---|---|
| Player Next/Previous, skip buttons, artwork | Medium: Library of Ages and Aquinas use the same player | New props optional; defaults are today's behaviour; player tests for defaults stay green; a new test renders the player with no new props and asserts today's controls. |
| Shell menu, Canon tab, Home for builds without `navigator` | Medium | Gate everything on the config block; `ShellApp.test.tsx` and `NativeNavigationLists.test.tsx` pass unchanged; Seventh from Adam boot test. |
| Existing API endpoints (`/catalogue`, `/listening`, `/works`, `/daily`) | Medium: shipped apps read them | No shape change; existing content tests green; a contract test diffing their JSON before and after on fixtures. |
| Daniel Brenton re-bind | Low–medium: changes anchors in one served document | Saved reading places inside the old Susanna/Bel anchors are mapped to the new chapters (one-off mapping in the re-bind); read-along timing for Daniel, if any, is re-generated or verified unaffected. |
| Store builds in progress (`cte-store-builds`) | Low | This work is on its own branch; nothing merges inside the gate. |

## Execution plan

- **Time to gate:** about 26 hours of work, over the 4-hour guideline, so it runs as **two stages under one start approval**, each with its own goal prompt and its own proof list: Stage A (Chunks 0–7, data, API, kit-core, player: about 10.5 h) and Stage B (Chunks 8–16 including 9b and 9c, shell, restore, Listen everywhere, Home, devices, release request: about 15.5 h). No owner check-in sits between them. Long jobs: two Gradle APK builds (minutes each) and the emulator journeys, watched by the cheap tier. Hard stop: 30 hours total.
- **Orchestrator:** the current workhorse model (`mf_355`). Preflight, dispatch, verify each proof, diagnose failures, the North Star closing.
- **Workers:** the current workhorse model (`mf_355`), one chunk each, in worktrees.
- **Cheap tier:** searches, log summaries, watching builds and emulator runs.
- **Branches.** The menu, canon playback and native Home are not on the kit's `main` (27 commits ahead, at `4daa8a2` on `build/cte-native-ux-integrated-20261209`). The kit build branches from `4daa8a2` as `feature/continuous-bible-navigation`; openshelf from `main` as `feature/content-toc`; Brand Manager from its current main as `data/extended-canon-shared`. Nothing merges inside this spec.
- **Spend:** $0.

## Reference files

- Kit at `4daa8a2` (worktree `/var/www/worktrees/cte-native-ux-integrated-20261209`): `packages/shell/src/NativeNavigationMenu.tsx` (drawer; `choose` closes and navigates, 54-73), `NativeNavigationLists.tsx` (one-work group drawn as a leaf, 300; Aquinas branch, 267-270), `NativeCanonPlayback.tsx` (plan and `onEnded` advance, 74-149), `NativeListeningPreferences.tsx` (switch storage 41/76; tip 123-153, no `insets`), `ShellApp.tsx` (menu mount 227-236; tabs 279-288), `NativeConsumerHome.tsx`, `consumer.ts` (parser), `config.ts` (`parseVerticalConfig`), `content.ts` (endpoints 185-303).
- `packages/player/src/ui/FullPlayerSheet.tsx` (−15/+15 text 78/80; remaining time 38; titles 62/72), `MiniPlayer.tsx`, `ChapterList.tsx`, `Artwork.tsx`, `PlayerProvider.tsx` (`skipNext` 397-402; `goTo` returns silently at the end, 178).
- `packages/reader/src/Reader.tsx` (chrome toggle 121/396; minutes-left 455-465 is words over learned wpm, text-based), `chrome/BackToNarration.tsx`, `chrome/Footer.tsx`.
- `docs/specs/cte-contextual-navigation.md`, `docs/specs/cte-native-launch-ux.md` (what this replaces).
- openshelf `main`: `routes/api.php` 116-132, `app/Services/Content/ContentApi.php`, `EcContentSource.php`, `AquinasContentSource.php`, `EcPayloads.php`, `app/Console/Commands/EthiopianCanon/PhonePack.php`, `config/ethiopiancanon.php` 44-46.
- Brand Manager: `resources/data/ethiopiancanon/canon-divisions.json`, `volume-to-book-map.json`; `knowledge/projects/eth-extended-canon-large-print/research/plan.md` §2, `decisions.md`.
- Owner test: Sentio #736 notes 3085–3100; screenshots in the session uploads (`130d9f30`, `de8efc50`, `720154f5`, `2fb9a6d8`).

## Chunks

### Stage A: data, API, kit-core, player

- [x] **Chunk 0: Preflight** — Executor: orchestrator
  Create the three branches. Run the baseline: `npm test -w packages/shell`, `-w packages/player`, `-w packages/kit-core`, and openshelf's content tests. Record start time and counts in the Log below. If a baseline is red, diagnose it; fix drift in its own commit (`T-pre: …`); stop only if the North Star cannot be reached.
  _Proof: the four test summaries (counts) with timestamps._

- [x] **Chunk 1: Shared extended-canon file and coverage measurement** — Executor: worker
  Add `resources/data/ethiopiancanon/extended-canon.json` (Brand Manager) with the 27 texts exactly as listed above, each with canon number, volume, kind, label, `onlyInEthiopia`, and for the four extracts the print references and the Brenton anchor ranges from the table. Add a validation test (PHPUnit in Brand Manager) asserting 27 texts, 23 whole volumes + 4 extracts, Tegsat absent, no Protestant volume present as a whole (only the four extracts reach into volumes 14, 23, 28 and 42). Update `plan.md` §2 to name this file as the source of truth. Then, with an entitled dev account against a local API, record for volumes 14, 23, 28, 42 and every extended volume: narration ready (yes/no), timing present (yes/no). Save the table to the Log.
  _Proof: the test run (passes), and the coverage table pasted._

- [x] **Chunk 2: Content binding fixes** — Executor: worker
  In the edition binding that produces the served Brenton Daniel (`/var/www/ethiopian-bible/writable/bible-build/app-curation/` sources and the phone pack), make Susanna chapter 13 and Bel and the Dragon chapter 14, with a mapping for saved places in the old anchors. Bind a public-domain Prayer of Manasseh text to volume 14 as a final unit after chapter 36. Rebuild the local phone pack only.
  _Proof: the local API's Daniel document lists 14 chapters with chapter 13 starting "There dwelt a man in Babylon, called Joacim"; 2 Chronicles' last unit is the Prayer; the old-anchor mapping test passes._

- [x] **Chunk 3: Summa treatise data** — Executor: worker
  Add `summa-treatises.json` from the 1920 English Dominican edition's treatise headings (the edition's own contents pages; no invented names). Validation test: contiguous, covering, non-overlapping per Part; a Part with no headings has none (level skipped).
  _Proof: the test passing and the Part I list pasted (names and ranges)._

- [x] **Chunk 4: `/api/v1/content/toc` for both apps** (PARALLEL with Chunk 5 once the node shape is fixed in the first hour) — Executor: worker
  `ContentApi::toc` → `ContentSource::tocTree()`. Ethiopian Bible: band → division → book → (part →) items (summary first, then chapters, then extracts), node fields `id`, `kind` (`group|book|part|summary|chapter|extract|article|question|treatise`), `title`, `displayTitle` ("Genesis · Summary", "Genesis 6", "Additions to Esther · A"), `flags` (`summary`, `shared66`, `onlyInEthiopia`, `extendedTag` text for books holding an extract), `target` (work, edition, unit or anchor range), `durationSeconds`, `wordCount`, `playable` (narration ready), `artworkUrl`, `counts` on groups. Aquinas: Part → treatise → question → article from `units`, treatises from Chunk 3, questions loaded whole (614 questions, articles listed as counts, article nodes on demand through `?node=`). A CLI proof command `content:toc {vertical} --check` prints totals and exits non-zero on any failure: Ethiopian Bible 81 books, 90 volumes, 90 summary-or-guide items, 1,578 chapters if the served editions match the edition totals (record the served figure otherwise), 27 extended texts; Aquinas 7 parts, 614 questions, 3,125 articles. Contract test that `/catalogue`, `/listening`, `/works`, `/daily` responses are byte-identical before and after on fixtures.
  _Proof: `content:toc ethiopiancanon --check` and `content:toc aquinas --check` output; the API test run._

- [x] **Chunk 5: Durations, art, clips, today's reading** — Executor: worker
  Per-item `durationSeconds` and per-volume totals from the pack's measured durations. Division art: render 10 square PNGs from the print divider designs by code (Playwright), store with the app's media (generated binaries to `/mnt/d`, `mf_102`), serve as `artworkUrl` on every node under the division. Clips: for each extract range with timing, `clip {startSeconds, endSeconds}` from verse times. Today's reading (Ethiopian Bible): `/daily` for `ethiopiancanon` returns the day's reading from a "canon in a year" plan over the canon order (chapters split evenly by calendar day, summaries included as the first reading of each volume), with `features.daily` turned on for the vertical; tested with a frozen clock for Jan 1, Dec 13 and Dec 31. Aquinas `occasion.label` carries the feast from the Catholic calendar when there is one.
  _Proof: `content:toc ethiopiancanon --check` showing non-zero total seconds per volume and art on every node; clip values for Esther C pasted; the frozen-clock test output for three dates._

- [x] **Chunk 6: kit-core tree and sequence** — Executor: worker
  `ContentTree` types in `kit-core`, plus `pathTo`, `nextPlayable`, `previousPlayable`, `timeLeft` (current item remaining + later items in the same book, under the switches; audio seconds where `playable`, else words over the reader's speed, labelled as reading time). Unit tests: Genesis Summary → Genesis 1 (summaries on); Genesis 50 → Exodus Summary; with skip on → Exodus 1; tapping a greyed summary then continuing → chapter 1 with the switch unchanged; extended on: 2 Chronicles 36 is skipped and the Prayer of Manasseh plays, then Kufale; Esther additions A→F in order then 1 Meqabyan; Daniel extract 3:24–90 → Susanna → Bel → Josippon; both switches on together; Previous mirrors Next; Aquinas I.2.3 → I.3.1 and the last article of a treatise → the next treatise's first article; end of the tree returns none.
  _Proof: the kit-core test run with these named cases passing._

- [x] **Chunk 7: Player changes** — Executor: worker
  Optional `onSkipNext`/`onSkipPrevious` (default today's), clip bounds honoured, back-15 and forward-30 circular icons with accessible labels ("Back 15 seconds", "Forward 30 seconds") in mini and full player, artwork falls back to the host's `artworkFallbackUrl`, titles from the track's `displayTitle` (no joining in the player), a non-blocking notice slot. Tests: defaults unchanged (render with no new props, assert today's controls); Next at the end of a one-track playlist calls `onSkipNext`; a clipped track starts at `startSeconds` and fires ended at `endSeconds`; artwork never renders an empty box when a fallback exists.
  _Proof: player test run (all previous + new cases)._

### Stage B: shell, Home, devices, release request

- [x] **Chunk 8: `TreeNavigator` and config** — Executor: worker
  The fly-out from the tree: switches bar at the top (from config), levels with a back arrow and a breadcrumb, opens at `pathTo(current)` with the current item marked, grid for chapter numbers, greyed items for flags the switches skip (still tappable), only-drill-where-children, a one-child level opens directly. Tapping a book drills (never navigates); tapping an item navigates and closes, and audio keeps playing. `consumer.navigator` parsed and validated; absent = today's menu. The Canon tab page opens the navigator; the player's Chapters button is removed where the navigator is on. ☰ present in reader, player and Home.
  _Proof: shell tests: drill Genesis without navigating; opens at Genesis 6; greyed summary tap plays and leaves the switch on; Aquinas opens at I.2.3 inside question 2; a vertical without the block renders the old menu (snapshot of rows)._

- [x] **Chunk 9: Continuous playback and the reader-player screen** — Executor: worker
  `ContinuousPlayback` drives the player through `nextPlayable`/`previousPlayable` (Next, Previous, autoplay, end of clip), keeps one position with the reader (same progress record), shows "Now playing <book>" for about 3 seconds on crossing a book boundary, and an "Extended canon" label with × when that switch is on. The reader with the docked player is one screen; the dock expands to the full controls in place. Reader slots: "Next: Genesis 7" at chapter ends; "Continue to <next playable>" at the end of a volume's last page; paging past a chapter end continues when the next chapter is in the same document. The first-summary tip becomes one tap ("Skip summaries" turns the switch on, says "Summaries off. Change anytime in the menu", and jumps to chapter 1), and sits above `insets.bottom`. "Back to narration" sits in the safe gap above the dock. Closing the menu always leaves the app bar visible.
  _Proof: shell tests for each item in behaviour 6 and 7; a render test asserting the tip's bottom offset ≥ the inset._

- [x] **Chunk 9b: Restore after background and process death (both apps)** — Executor: worker
  Reproduce first on the emulator: play Genesis 6 (and an Aquinas article), background the app, `adb shell am kill <package>`, reopen; repeat with Developer options "Don't keep activities" on; record what happens. Then: (1) the shell persists the current route and scroll anchor to device storage on every route change and when the app leaves the foreground, and restores it at launch unless the launch carries a deep link; (2) the player persists a "now playing" record (tree node or playlist id, track index, seconds, rate, playing flag) with the position, saved every few seconds while playing and on backgrounding, and at launch rebuilds the mini player paused at that position (never auto-playing); (3) on mount, and after any cleanup caused by a dependency change (sign-in, progress sync), the provider re-attaches its listeners to the running native service and reads back its queue and position instead of starting empty or creating a second one; the cleanup is split so a sign-in or sync change never detaches the player; the notification and lock-screen controls stay in step with the app; (3b) a failed engine setup is not cached: the next Listen retries setup, and if it fails again the user sees a readable error ("Audio couldn't start. Tap to try again.") instead of silence; (4) the reader's "% read" reads the shared position, so it moves while listening. Tests for each; the repro re-run after the fix.
  _Proof: the before and after repro notes with captures for both apps (app reopens on the same screen and verse or article, mini player present and paused at the saved time; notification controls work with the activity destroyed); the new tests passing._

- [x] **Chunk 9c: Listen everywhere, the paywall entry (both apps)** — Executor: worker
  The tree and the daily, course and Home payloads carry a `listen` state for every item from the API: `free` (plays), `entitled` (plays), `locked` (with its `offerKey`), or `notNarrated` (with the nearest narrated item, for example the book's summary). One shared `ListenButton` in the shell is placed on every surface in behaviour 11 and is never hidden by reading mode or by entitlement. Its tap rules: free or entitled → play here; locked → `showOffer(offerKey)`, remembering the spot, and on a completed purchase (the existing unlock completion event) → load and play from that spot; not narrated → play the nearest narrated item and say so in one line. The dock (mini player area) always renders: with no session it shows "Listen" for the current item, using the same button.
  _Proof: shell tests for each state on each surface (signed out, free, entitled); a purchase-completion test that starts playback at the remembered spot; a test that the dock renders with empty storage and no session._

- [x] **Chunk 10: Home sections for both apps** (PARALLEL with Chunk 9) — Executor: worker
  Home renders `homeSections` from config with data from the API: Ethiopian Bible per behaviour 9 (hero "Continue <displayTitle>" when there is a place, else "Start reading"; "Beyond the 66" card turns the extended switch on and starts at the first extended text or resumes the extended place; Browse tiles with counts from the tree); Aquinas per behaviour 12 (Today's Devotional with Listen and Read and the occasion, Today's Learning, Continue, Courses with progress, Summa Parts tiles, archives). Vertical config for both apps updated; the Genesis card and duplicate Genesis call to action removed.
  _Proof: shell tests rendering both Homes from fixtures; `verticals.test.ts` green._

- [x] **Chunk 11: Per-app regression** — Executor: worker
  Full shell, player, reader, kit-core suites; Seventh from Adam boots with today's tabs; a build of `apps/cte` for each of the three verticals typechecks; Library of Ages: confirm it pins vendored 0.1.0 packages (no change), and run the player default-behaviour test.
  _Proof: the suite summaries and typecheck output._

- [x] **Chunk 12: Emulator journeys** — Executor: worker (orchestrator reviews the captures)
  Local Android emulator (headless, `-memory 2048`; close it after, `mf_105`), dev builds with `EXPO_PUBLIC_CTE_API_BASE` at the local API. Ethiopian Bible: every acceptance check below, captured. Aquinas: menu at Part, treatise, question levels; Next across a question boundary; Home with both dailies. Captures to `D:\app-builds\continuous-bible-navigation-<date>\`.
  _Proof: the capture list with one line per acceptance check (1–31), each naming its screenshot._

- [x] **Chunk 13: Preview APKs on Google Drive** — Executor: worker
  Local Gradle release-signed preview APKs (the same route as the Dec 10 preview) for `ethiopiancanon` and `aquinas`, pointing at the production API. The navigator turns on only when `/toc` answers; before the API release the builds behave as today, so they light up without a rebuild once the API is released. Copy to `G:\My Drive\App test builds\` as `Ethiopian Bible (Preview) <date> navigation.apk` and `Learn Aquinas (Preview) <date> navigation.apk`; binaries kept on `D:` (`mf_102`).
  _Proof: both files listed in the Drive folder with sizes and SHA-256; `aapt dump badging` package names `com.cleartexteditions.ethiopiancanon` and the Aquinas package._

- [x] **Chunk 14: API release request** — Executor: orchestrator
  Release notes for the additive openshelf change (the `/toc` endpoint, durations, art, clips, the EC daily plan, the Daniel re-bind, the Prayer of Manasseh binding) and the Brand Manager data files, with the before/after contract evidence. File the release request per `mf_279` and the release policy; do not deploy.
  _Proof: the release notes path and the Sentio Decision id._

- [x] **Chunk 15: Correct stale documentation** — Executor: worker
  `docs/specs/cte-contextual-navigation.md` (superseded where the navigator is on), `docs/contracts.md` (add the tree contract), kit README (navigator config), openshelf content API docs, the print project's `plan.md` pointer (Chunk 1). One line per file in the Log: stale claim → replacement, or "checked, current".
  _Proof: the list._

- [x] **Chunk 16: North Star assertions** (FROZEN at approval) — Executor: orchestrator
  Walked with the owner on 2026-12-13 by phone test and chat (#736 notes 3085–3100); plan confirmed: "The plan is correct"; additions relayed the same day. If this build has succeeded:
  - From anywhere in the Ethiopian Bible app, ☰ opens one table of contents at the current place, and every book, part, summary, chapter and extract is reachable from it in at most three taps without the menu closing on a book. — *protects: one table of contents, no dead ends (notes 3091, 3097).*
  - Playing from Genesis's summary with no further input, the app reaches Exodus's summary; Next from the end of any item goes to the next playable item; both obey the switches, and tapping a greyed item plays it without changing a switch. — *protects: one continuous Bible (note 3092, 3100).*
  - With Extended canon only on, playback and the reader's Continue button visit exactly the 27 texts of "Beyond the 66", in the app's canon order, and nothing else; the list comes from the one shared file. — *protects: the owner's extended canon and the print edition agree.*
  - Reading and listening share one place: stopping audio at a verse and opening the reader shows that verse, and the reverse. — *protects: reader and player are one screen.*
  - A reader never needs the menu to move forward: every chapter end offers the next chapter and every book end offers the next playable item. — *protects: owner's end-of-book rule.*
  - Every fix in behaviour 7 is visible on a phone screen capture: one-tap tip above the nav bar, icon skip buttons, book art in both players, non-repeating titles, one time-left figure in both places, the pill clear of text, menu close leaving the app bar. — *protects: the test findings are closed, not reworded.*
  - Leaving either app, even if Android kills it, and coming back finds the same screen, the same place and the player ready at the same time; background audio keeps its notification and lock-screen controls. — *protects: owner phone test, Dec 13 (app reopened to Home with the player gone).*
  - On every reading surface of both apps, a free user can see and tap a way to start audio; locked audio leads to the offer and, once bought, plays from that spot; free audio plays at once; the player area is never empty. — *protects: audio is the main paywall entry (owner, Dec 13).*
  - The Aquinas app navigates and plays the Summa the same way, Part to article and onward, and its Home shows today's devotional and today's learning near the top. — *protects: one-to-one Aquinas (owner).*
  - Library of Ages, Seventh from Adam, and any build without the navigator configuration behave exactly as before, and the existing API endpoints answer exactly as before. — *protects: shared code, independent apps (`mf_340`).*
  - The owner has two preview APKs in "App test builds" on Drive and a release request for the API change in front of him; nothing was deployed or merged. — *protects: release policy and the gate.*

## Acceptance checks (driven in Chunk 12)

1. ☰ visible in reader, player and Home; opens at the current position (Genesis, chapter 6 marked).
2. Tapping Genesis drills in; it never navigates or closes.
3. Back arrow returns to the 81 books at Genesis's scroll position.
4. Summary is the first item in every volume; a one-chapter book with no summary opens directly.
5. Skip summaries on: summaries greyed; Next and autoplay skip them; tapping a greyed summary plays it, then chapter 1, switch still on.
6. Extended canon only on: 63 volumes greyed, tags on 2 Chronicles, Esther, Psalms, Daniel (only their extracts play); playback visits the 27 texts in order; "Extended canon" label with × in player and reader; × turns the switch off.
7. Both switches on together behave as their union.
8. Next at the end of Genesis's summary plays Genesis 1.
9. Next and autoplay cross from Genesis 50 to Exodus (summary or chapter 1 per the switch); "Now playing Exodus" shows briefly and does not block.
10. Opening and closing the menu never pauses audio; after closing, the app bar is visible.
11. "Next: Genesis 7" at the end of Genesis 6; "Continue to Exodus" at the end of Genesis 50; place saved.
12. First-summary tip: one tap turns summaries off and jumps to chapter 1; the tip sits fully above the Android nav bar.
13. Mini and full player: circular back-15 and forward-30 icons with screen-reader labels; no "-15"/"+15" text.
14. Artwork never blank: division art, else the app art.
15. Titles: "Genesis · Summary", "Genesis 6"; no "Genesis · Genesis".
16. Time left: the dock, the expanded player and the reader show the same figure for the same position.
17. "Back to narration" never covers a line of text.
18. Home (Ethiopian Bible): two hero buttons, no Genesis card, rows as behaviour 9, "Beyond the 66" starts the extended listen with the switch on.
19. Aquinas: menu Part → treatise → question → article, opens at the current article; Next crosses question and treatise boundaries; Home leads with Today's Devotional (Listen works) and Today's Learning.
20. Seventh from Adam and a build without the navigator block: unchanged menu, tabs and player.
21. Both apps: background the app mid-chapter (or mid-article) while reading, kill the process (`adb shell am kill`), reopen: same screen, same verse or article.
22. Both apps: same while listening: the mini player is back on every screen, paused at the saved time (within 5 seconds), and play resumes there.
23. Both apps: with audio playing and "Don't keep activities" on, leave the app: the media notification and lock-screen controls keep working (pause, play, skip 15/30, next), and reopening shows the player in step with them.
24. Both apps: the "% read" figure advances while listening, and matches the reader's place after switching from listening to reading.
25. Both apps, signed out with a free account state: a Listen control is visible on Home rows, a book, a chapter, a summary, a course lesson, a Summa article, the devotional and Daily Learning (each captured), with reading mode on.
26. Both apps: tapping Listen on locked audio opens the purchase offer; completing a sandbox purchase then plays from that spot.
27. Both apps: tapping Listen on free audio (the Foundation course, a free summary) plays at once with no offer.
28. Both apps: after clearing app storage and relaunching, the dock shows a "Listen" entry for the current item; it is never blank or missing.
29. Clean install, signed out: open Foundation lesson 1 without touching the page. A Listen control is visible; the course page marks each narrated lesson with its length (from the API's `recordedLessons` / `audioMinutes`); one tap plays.
30. Both apps: force an engine setup failure (test hook), tap Listen: a readable error appears; tap Listen again: setup is retried and audio plays.
31. Both apps: sign in (or let progress sync change) while audio plays: the player stays attached, the mini player and the notification keep showing the same recording and position.

## Test plan

- **Unit and component:** kit-core sequence cases (Chunk 6), player defaults and new props (Chunk 7), shell navigator, playback and Home (Chunks 8–10), `verticals.test.ts` for all three verticals. Run per package: `npm test -w packages/<name>`; root `npm test` for the closing run.
- **API:** openshelf content tests, the `content:toc --check` command for both verticals (exits non-zero on failure), the frozen-clock daily test, contract tests proving the old endpoints are unchanged, the extended-canon and treatise data validation tests.
- **Driven:** the 20 acceptance checks on an Android emulator against the local API (Chunk 12), captures kept on `D:`.
- **Device preview for the owner:** two APKs on Google Drive, `G:\My Drive\App test builds\`, sideloaded from his phone (Chunk 13). They use the production API; the new navigation appears once the API release goes out. If he tests before that, he sees today's app, by design (defensive gating, not a second code path).

## Open questions (none block the build; each has a recommendation)

1. **Tegsat.** Excluded, following the print edition (it is Proverbs 25–31). The owner may reverse; it is one line in the shared file.
2. **Multi-volume books** (Samuel, Kings, Ezra and Nehemiah, Ezra (2nd) and Ezra Sutuel, II and III Meqabyan, the Jeremiah group) get one extra level of parts, because summaries are per volume. Alternative: one merged list per book ("1 Samuel · Summary, 1 Samuel 1 …"). Recommended: the parts level.
3. **Order of the Books of Church Order** under the extended switch: the app's canon order (Didascalia before Qalementos), not the print edition's (Didascalia last). Recommended: keep the app's one order.
4. **Today's reading plan:** a calendar-year "canon in a year" (everyone on the same reading each day). Alternative: a plan that starts when the user starts. Recommended: calendar-year.
5. **Browse tiles:** Old Testament (46), New Testament (27), Books of Church Order (8), Beyond the 66 (27). "Broader canon" from the original wording is a way of counting the 81 books on the website, not a set of books in the data; recommended to use these four tiles.
6. **Listen on an item with no narration yet:** recommended to play the nearest narrated item (usually the book's summary) and say so in one line, so the button never does nothing; the offer shows when that item is locked.
7. **Aquinas tabs:** today Summa, Daily, Courses, Account, plus Home. Unchanged by this spec.

## Goal prompts (use only after the owner answers "Start the build")

Stage A:

> Execute `docs/specs/continuous-bible-navigation.md` Stage A (Chunks 0–7) to completion, bottom-up, proof artifact pasted inline before each box flips. Stop only at the gate (the extended-canon and treatise data validated, `content:toc --check` passing for both apps, kit-core and player suites green with the named cases), total completion, a true blocker, or the time budget (10.5 h work; 12 h hard stop). Reality differing from an assertion's wording while its intent holds is not a blocker: record it under Deviations with evidence and continue. Any point that needs an owner decision (spend, a redo, accepting a gap) is the gate: record it under Deviations, present the question, and that is completion. The goal is never blocked waiting on the owner.

Stage B:

> Execute `docs/specs/continuous-bible-navigation.md` Stage B (Chunks 8–16) to completion, bottom-up, proof artifact pasted inline before each box flips. Stop only at the gate (all 31 acceptance checks captured on the emulator, both preview APKs in the Drive "App test builds" folder, and the API release request filed and presented to the owner), total completion, a true blocker, or the time budget (15.5 h work, APK builds and emulator runs watched; 18 h hard stop). Reaching the gate and waiting for the owner IS completion of this goal; do not take the owner's step or continue past it. Reality differing from an assertion's wording while its intent holds is not a blocker: record it under Deviations with evidence and continue. Any point that needs an owner decision (spend, a redo, accepting a gap) is the gate: record it under Deviations, present the question, and that is completion. The goal is never blocked waiting on the owner.

## Log

_Start time, proofs and deviations go here during the build._

- **Start:** 2026-12-13T15:51-05:00 (build approved in chat, Sentio #736 note 3136).
- **Chunk 0 (preflight), 2026-12-13 15:51–16:04 ET.** Branches: kit `feature/continuous-bible-navigation` from `4daa8a2` (worktree `/var/www/worktrees/cbn-kit`); openshelf `feature/content-toc` from `origin/main` 0ad9d9c1 (`/var/www/worktrees/cbn-openshelf`); Brand Manager `data/extended-canon-shared` from `origin/main` (`/var/www/worktrees/cbn-bm`). Baselines: shell `Tests: 74 passed, 74 total` (15:51:27; the spec's 72 was the count before two later commits on `4daa8a2`'s branch); player `56 passed, 56 total` (15:51:34); kit-core `116 passed, 116 total` (15:51:45); reader `112 passed, 112 total` (15:51:53); openshelf content set (`phpunit --filter='Content|Ec|Aquinas|EthiopianCanon|ApiContract'`) `OK (572 tests, 13781 assertions)` (15:58:16). Note: `php artisan test` prints a warning per test in a worktree with no `.env`; plain `vendor/bin/phpunit` is clean. Local API stage for the build: the worktree on `127.0.0.1:18620`, `APP_BUSINESS=cte`, a copy of the review SQLite database, the served pack `/mnt/d/loa-enoch-acceptance/cte/scripture-pack-20261202T2015`; catalogue answers 90 works, 10 sections, 81 groups.
- **Tree contract** fixed before Chunks 4–6: `docs/contracts.md`, section "Content tree" (commit d209120).
- **Stage A, Chunks 1–7, 2026-12-13 16:10–17:07 ET** (six workers in parallel from 16:10, integration 16:52–17:07). Branches: Brand Manager `data/extended-canon-shared` c2801d36; openshelf `feature/content-toc` 17dd835e (merges `feature/content-toc-treatises` 8a412b1a and `feature/content-binding-fixes` dcbdfcaf); kit `feature/continuous-bible-navigation` fc94c6d (merges `feature/cbn-kit-core` e7062a2 and `feature/cbn-player` cfc58cd).
  - **Chunk 1 proof:** `vendor/bin/phpunit tests/Unit/EthiopianCanon/ExtendedCanonDataTest.php` → `OK (6 tests, 386 assertions)`. Coverage (stage pack, entitled user; narration / timing): v14 2 Chronicles 36/36 / 36/36; v15 Kufale 50/50 / 50/50; v16 Henok 108/108 / 108/108; v19 1 Esdras 9/9 / 9/9; v20 Ezra Sutuel 14/14 / 14/14 (no summary); v21 Tobit 14/14; v22 Judith 16/16; v23 Esther 10/10 / 10/10; v24–26 Meqabyan guide only, narrated; v28 Psalms 151/151 / 151/151; v31 Wisdom 19/19; v34 Sirach 51/51; v38 Baruch 5/5; v39 Letter of Jeremiah 1/1; v40 Rest of the Words of Baruch 1/1 (no summary); v42 Daniel 12/12 / 12/12; v55 Josippon 0 in the Dec 2 stage pack (CORRECTED: the Josippon is narrated in the live pack 17d9d231; see Stage B, pack rebase); v83 Mashafa Kidan I text 0/74, summary narrated; v84 guide narrated; v85 Sirate Tsion 48/48; v86 Te'ezaz 24/24; v87 Gitzew 0/57, summary narrated; v88 Abtilis 0/78, summary narrated; v89 Didascalia 43/43; v90 Qalementos no edition. Raw rows: scratchpad `cov.out`.
  - **Chunk 2 proof:** local API on the re-bound pack `/mnt/d/loa-enoch-acceptance/cte/scripture-pack-20261213-cbn-rebind`: Daniel lists 14 chapters, 13 "Susanna" starting "There dwelt a man in Babylon, called Joacim" (13:1–13:64), 14 "Bel and the Dragon" (14:1–14:42); 2 Chronicles' last unit is 37 "Prayer of Manasseh" (15 verses, Brenton's appendix text from the same eBible archive); `EcEditionRebindTest` (old-anchor map: Susanna `1:v:1`/`1:v` → `13:v`, Bel `1:v:2`/`1:v:1` → `14:v`) passes; 529 EC/content tests pass. Timing: 2 Chronicles identical; Daniel 2–12 identical; Daniel 1 loses highlighting on the last four words of 1:21 until its timing is re-matched (recorded deviation).
  - **Chunk 3 proof:** `SummaTreatisesTest` `OK (4 tests, 198 assertions)`. Part I: I.t1 Sacred Doctrine 1; I.t2 The One God 2–26; I.t27 The Most Holy Trinity 27–43; I.t44 The Creation 44–49; I.t50 The Angels 50–64; I.t65 The Work of the Six Days 65–74; I.t75 Man 75–102; I.t103 The Conservation and Government of Creatures 103–119. Sources: Project Gutenberg 17611/17897/18755/19950 (headings restored from the Benziger printing), CCEL for Part I QQ 1–26. 25 treatises; the two Supplement appendices have none.
  - **Chunk 4 proof:** `content:toc ethiopiancanon --check` → `RESULT: pass` (81 books; bands 46/27/8; 90 volumes; 27 extended texts in the tree; duplicate ids 0; leaves without target 0). `content:toc aquinas --check` → `RESULT: pass` (7 parts, 25 treatises, 614 questions, 3,125 articles both by childCount and by `?node=` expansion). Contract: `ContentTocContractTest` replays 16 answers recorded from origin/main 0ad9d9c1 byte for byte; 380 live stage responses identical before and after. openshelf content set `OK` except the re-recorded `/toc` key contract (fixed in 17dd835e).
  - **Chunk 5 proof:** 355,836 narrated seconds over 88 volumes on the Dec 2 stage pack (superseded by the rebased-pack totals in Stage B). Esther C clip `{startSeconds: 143.782, endSeconds: 357.348}`. Division art: 10 PNGs 1024² in `D:\app-builds\continuous-bible-navigation-art\` (contact sheet checked), served from `art/ethiopiancanon/divisions/<key>/<sha256>.png` once the release publishes them. EC daily (frozen clock): 2026-01-01 "Genesis · Summary – Genesis 4"; 2026-12-13 "Abtilis · Canon 27 – Abtilis · Canon 31"; 2026-12-31 "Didascalia 38 – Didascalia 43". Aquinas feast in `occasion.label` already served by the calendar (2027-01-28 "Saint Thomas Aquinas, Priest and Doctor"; 2026-12-12 "Our Lady of Guadalupe"); daily output for every 2026 day unchanged.
  - **Chunk 6 proof:** kit-core `Tests: 142 passed, 142 total`; the 12 named cases pass (`tree.test.ts`, 26 tests).
  - **Chunk 7 proof:** player `Tests: 65 passed, 65 total` (56 existing unchanged + 9 new: defaults, onSkipNext at end, clips, artwork fallback, displayTitle, labels, notice); shell 74/74 after merge.

- **Stage B, Chunks 8–16, 2026-12-13 17:08–20:22 ET.** Kit `feature/continuous-bible-navigation` aae0584 (merges `feature/cbn-navigator` fec38b5, `feature/cbn-restore` a5bdf24, `feature/cbn-home` 86853ba, `feature/cbn-playback` 90590ce, `feature/cbn-listen` aae0584; docs 0109e87). openshelf `feature/content-toc` (toc flag fixes 46f7810d, release notes c53d3b4a/0bc1256e, rebind fix 760037a9, docs de6a803e).
  - **Chunk 8 proof:** `TreeNavigator.test.tsx` and `navigatorMount.test.tsx` (drill Genesis without navigating; opens at Genesis 6; greyed summary opens and the switch stays; Aquinas opens at I.2.3 inside question 2; a vertical without the block renders the old menu). A temporary kit-core walk over the real stage `/toc` found the API flagging the four extract-holding books `shared66` (extended switch skipped their extracts) and sole guides as summaries; fixed in EcToc (46f7810d): extended sequence Prayer of Manasseh → Kufale … Didascalia, 643 items (623 with Skip summaries).
  - **Chunk 9 proof:** `continuousPlayback.test.tsx` (17 tests named by acceptance check 5–12, 16, 17), player 90 (host decides at track end; clip end once), reader 117 (end slots, band, paging past a chapter end, pill inside the band).
  - **Chunk 9b proof:** `placeRestore.test.tsx` (route and verse saved and restored, deep link wins, Aquinas article reopens, player rebuilt paused from its record), player re-attach and setup-retry tests (checks 30, 31), reader "% read" follows narration (check 24). Before-repro on the Dec 10 preview in the software emulator: reader blank, reopen captures `before-ec-01-launch.png`, `before-ec-04-reopened.png`; the after-repro on a device is the owner's phone test (emulator gap below).
  - **Chunk 9c proof:** `listenEverywhere.test.tsx` 19 tests (every surface and state, purchase completion plays the remembered spot, dock with empty storage, Foundation lesson 1 signed out, setup error then retry). Listen fixes apply in both apps as soon as the build is installed (navigator block present), before `/toc` answers: a hidden Listen is a must-fix (owner rule Dec 13).
  - **Chunk 10 proof:** `navigatorHome.test.tsx` 10 tests; regression: the EC Home and old menu render byte-identical to the 4daa8a2 config with `/toc` and `/daily` 404 (EC `features.daily` was gated so today's Home does not change before the API release).
  - **Chunk 11 proof:** kit-core 142, player 90, reader 117, shell 171, apps/cte 3, all passing; `tsc --noEmit` clean for kit-core, player, reader, shell and apps/cte; `expo config` resolves for all three verticals. Seventh from Adam: its rendered tree and request list for `/`, `/catalogue`, `/account` are byte-identical at 4daa8a2 and aae0584 (`D:\app-builds\continuous-bible-navigation-20261213\chunk11\`). Library of Ages: `mobile/package.json` pins vendored kit tarballs (kit-core 0.1.4, player 0.1.4, reader 0.1.3, downloads 0.1.3; not 0.1.0 as the spec assumed), untouched by this build; the player default-behaviour tests pass.
  - **Chunk 12:** the 31 checks with their evidence: `D:\app-builds\continuous-bible-navigation-20261213\CHECKS.md`. **Device gap:** no KVM for the build user (the earlier sudo route was refused and not retried); the software emulator draws a frame every 11–34 s, its WebView reader stays blank and the guest-GPU run restarted the system UI. A stage APK against the local API (`stage-ec-e031152.apk`) installed and started (media session with the new back-15/forward-30 actions) but no journey could be captured. Every check is proven by component tests on the real shell, player and reader; device-only items (notification with the activity destroyed, a real Play sandbox purchase, timing of autoplay on TrackPlayer) are for the owner's phone test. Emulator closed (`adb emu kill`).
  - **Chunk 13 proof:** `G:\My Drive\App test builds\Ethiopian Bible (Preview) 2026-12-13 navigation.apk` (85,990,387 bytes, SHA-256 cdf5907b3b0616d9b0ed2258b607dd9d5771f4222d41f7700b9e950d039adf4f) and `Learn Aquinas (Preview) 2026-12-13 navigation.apk` (86,777,203 bytes, 8258a06e731f5d7257fe22f3b48ed35689495a7e83b4fac1424488604b4f2619), plus `SHA256SUMS 2026-12-13 navigation.txt`. `aapt dump badging`: `com.cleartexteditions.ethiopiancanon.preview` and `com.cleartexteditions.aquinas.preview`, versionCode 2, labels "… (Preview)"; signed with the Dec 10 preview key (same certificate digest fac61745…, so they install over the Dec 10 previews); API base `https://my.cleartexteditions.com`. Binaries on `D:\app-builds\continuous-bible-navigation-20261213\`.
  - **Pack rebase:** the Stage A stage pack was the older Dec 2 pack; the re-bind was rebuilt on the live pack 17d9d231 (`ec:served-pack-rebind` now links every folder of a combined pack, openshelf 760037a9) into `/mnt/d/loa-enoch-acceptance/cte/scripture-pack-20261213-cbn-rebind-17d9d231`, and the three new chapter recordings from `/mnt/d/agent-runs/app-narration-gaps-20261213` were bound with `ec:served-pack-add-chapter-audio` (d5f76ebd, 2 tests): Daniel 13 Susanna, 14 Bel and the Dragon, 2 Chronicles 37 Prayer of Manasseh; Daniel 1 keeps its original 160.9 s recording (the rc.3 joined recording is not applied). pack.php sha256 e8f13451… (after the Susanna and Bel study notes moved to 13:51 and 14:14 with `EcAnnotationRebind`, openshelf 11fdb173); nothing live lost (narrated chapters 2,076 → 2,079, +792 s; all 3,714 live audio entries identical); `audio:check-word-timing` ready for the three chapters (coverage 1.0 / 0.993 / 0.998). `content:toc ethiopiancanon --check` on it: pass, 81 books, 90 volumes, 90 summary-or-guide items, 1,991 chapters served, 424,903 narrated seconds over 90 volumes, 27 of 27 extended texts playable. Full `content:standards-check` coverage run is a release-time check on the server (stopped after 44 min on D:). Details: that folder's `INSTALL-RESULT.md`.
  - **Chunk 14:** release notes `knowledge/releases/2026-12-13-content-toc.md` (openshelf `feature/content-toc`); Decision 170 on Sentio #736 (open: approve merge, tag and release; nothing deployed or merged).
  - **Chunk 15:** `docs/specs/cte-contextual-navigation.md`: per-document menu, server plan, scoped audio, Skip preference → superseded note naming this spec where `consumer.navigator` is set; `docs/specs/cte-native-launch-ux.md`: navigation and Home → superseded note; `docs/contracts.md`: checked, three gaps fixed (unknown true flags kept, general `includesFlag`, `withLoadedNode`); `packages/shell/README.md`: no navigator config → `consumer.navigator` section; root `README.md`: kit-core row now names the tree; openshelf `knowledge/architecture.md`: `/toc` row added; openshelf `knowledge/api-contract.md`: checked, current; print `plan.md` (Brand Manager `data/extended-canon-shared`): checked, current (names `extended-canon.json`); the copy on `feature/extended-canon-build` gets the pointer at its merge.

  - **Chunk 16, North Star assertions (evidence):**
    1. One table of contents from anywhere, every item within three taps, no close on a book: TreeNavigator.test (drill, opens at Genesis 6, back), navigatorMount.test (☰ in Home, reader, player); the tree is book → (part →) item, so any item is book tap + item tap from the root list. **Met in tests; phone after release.**
    2. Genesis Summary → Exodus Summary with no input; Next everywhere; switches obeyed; greyed tap plays without changing a switch: continuousPlayback.test checks 5, 8, 9. **Met.**
    3. Extended only visits exactly the 27 texts in canon order from the one shared file: Brand Manager `extended-canon.json` (ExtendedCanonDataTest), `content:toc --check` on the live-based pack 27 of 27 playable, kit-core walk over the real tree (643 items in order), continuousPlayback.test check 6. **Met.**
    4. One place for reading and listening: continuousPlayback.test (menu opens the playing item at the paused verse), reader "% read" follows narration. Verse-level depends on `/timing` (falls back to chapter without it). **Met in tests; phone.**
    5. No menu needed to move forward: check 11 tests ("Next: Genesis 7", "Continue to Exodus"). **Met.**
    6. Behaviour 7 fixes visible: tests for each (tip above inset, icon skips, art fallback, titles, one time-left figure, pill in its band, app bar after close). Phone screen captures could not be taken here (emulator gap); **the owner's phone test is the capture.**
    7. Coming back after Android kills the app: placeRestore.test, player re-attach tests. **Met in tests; device repro is the phone test.**
    8. A free user can always start audio; locked → offer → plays after purchase; free plays; player area never empty: listenEverywhere.test (19). Applies as soon as the preview is installed. **Met in tests; real sandbox purchase on the phone.**
    9. Aquinas navigates Part → article and onward; Home leads with today's devotional and learning: TreeNavigator/navigatorMount Aquinas tests, navigatorHome Aquinas tests; `content:toc aquinas --check` pass. **Met in tests; article autoplay on the phone.**
    10. Library of Ages, Seventh from Adam, builds without the block, and existing endpoints unchanged: Seventh from Adam byte-identical at 4daa8a2 and aae0584; LOA pins vendored tarballs untouched; EC before-release Home identical to 4daa8a2; ContentTocContractTest replays the recorded old answers byte for byte; only the `/toc` contract file is new. **Met.**
    11. Two preview APKs in "App test builds" and a release request in front of the owner; nothing deployed or merged: Chunk 13 proof; Decision 170. **Met.**

### Time (owner's request: actual wall clock against the spec's estimate)

| Chunk | Spec estimate | Wall clock | Active agent time |
|---|---|---|---|
| 0 Preflight | (in Stage A 10.5 h) | 15:51–16:04, 13 min | 13 min |
| 1 Extended-canon file | | 16:10–16:30, 20 min | 20 min |
| 2 Binding fixes | | 16:10–16:38, 28 min | 28 min |
| 3 Treatises (+ division art) | | 16:10–16:18, 8 min | 8 min |
| 4+5 /toc, durations, clips, daily | | 16:10–16:53, 43 min | 43 min |
| 6 kit-core tree | | 16:10–16:15, 5 min | 5 min |
| 7 Player | | 16:10–16:17, 7 min | 7 min |
| Stage A integration | | 16:52–17:07, 15 min | 15 min |
| **Stage A total** | **10.5 h** | **1 h 16 min** (15:51–17:07) | about 2 h 19 min summed across parallel agents |
| 8 Navigator | (in Stage B 15.5 h) | 17:08–17:22, 14 min | 14 min |
| 9b Restore | | 17:08–17:22, 14 min | 14 min |
| Wave 1 integration | | 17:22–17:29, 7 min | 7 min |
| 9 Continuous playback | | 17:29–17:50, 21 min | 21 min |
| 10 Home | | 17:29–17:40, 11 min | 11 min |
| 15 Docs | | 17:44–17:46, 2 min | 2 min |
| 14 Release notes (first draft) | | 17:35–17:47, 12 min | 12 min |
| 9c Listen everywhere | | 17:53–18:07, 14 min | 14 min |
| 11 Regression + Seventh from Adam proof | | 17:52–18:10, 18 min | 18 min |
| 12 Emulator attempts + checks list | | 17:30–18:20 (interleaved), about 35 min | about 35 min |
| 13 Preview APKs to Drive | | 17:57–18:16, 19 min | 19 min |
| Pack rebase on the live pack + 3 recordings + notes (coordinator's correction) | | 18:18–20:12, 1 h 54 min (rebind 20 min and checks ~1 h were slow file reads on D:) | about 1 h 30 min |
| 14 Decision, 16 North Star, close-out | | 20:12–20:22, 10 min | 10 min |
| **Stage B total** | **15.5 h** | **3 h 14 min** (17:08–20:22; 1 h 12 min to the APKs on Drive at 18:20, the rest the pack correction) | about 4 h 27 min summed across parallel agents |
| **Whole build** | **26 h** | **4 h 31 min** (15:51–20:22) | about 6 h 46 min summed across parallel agents |


## Deviations

- **Counts (Chunk 4, corrected in Stage B):** on the live-based pack the served default editions hold 1,991 chapters, not 1,578 (the print edition totals); 90 summary-or-guide items; all 27 extended texts are playable in sequence. (The Stage A figures, 1,804 chapters, 87 summaries and Qalementos missing, came from the older Dec 2 stage pack.) (Corrected in Stage B: the stage pack used for Stage A was the older Dec 2 pack; the live pack 17d9d231 narrates the Josippon, 1 Samuel, 1–3 Meqabyan, both Covenant books, Gitzew, Abtilis and the summaries of volumes 20, 40, 55 and 90. The re-bind was rebuilt on the live pack.)
- **Numbering (Chunk 1):** `volume-to-book-map.json` was renumbered to the printed book on Nov 27 and no longer matches the app's served identities (Sirach, the Baruch group, Daniel, Church Order order). The shared file carries the app's identities (`canonNumber`, `volume`, `workId`) and the print numbers (`print`). Test checks app order against `canon-divisions.json`.
- **Esther A anchors:** served Brenton opens Addition A at `1:1`, and `1:1:17` is the Hebrew 1:1; A is `1:1`–`1:1:16`, not `1:1:1`–`1:1:17`.
- **Daniel 1 timing:** after the re-bind the last four words of 1:21 lose highlighting until chapter 1's timing is re-matched (audio unchanged).
- **Player forward skip** is 30 s (was 15 s) for every host, as the spec asks; the lock-screen jump was the engine's 15 s until Stage B, now back 15 / forward 30 like the buttons (9b).
- **plan.md** (print project) exists only on Brand Manager `feature/extended-canon-build`; it was brought onto `data/extended-canon-shared` with the new paragraph, so the two branches will need a one-file merge.
- **Aquinas article targets:** the existing document, audio and timing endpoints address an article as the unit (`I.2.3`); the kit opens an article with `target.path` as the unit.
- **Prayer of Manasseh** was read-only in Stage A; in Stage B it is narrated (the staged recording, 120.4 s, bound into the candidate pack), as are Susanna and Bel as Daniel 13 and 14.
- **Listen before the API release (9c):** the always-visible Listen, the slim app bar on reading surfaces and the dock apply in both apps as soon as the new build is installed (navigator block present), not only after `/toc` answers; the rest of the navigator waits for `/toc`. Owner rule Dec 13: a hidden Listen is a must-fix.
- **Course lesson lengths (9c):** the course payload carries only course totals, so a lesson shows "about N min" (average); exact per-lesson minutes need a small additive change to `EcCourseContent::lessonSummary` (the client already reads it).
- **Library of Ages pins** are kit-core 0.1.4, player 0.1.4, reader 0.1.3, downloads 0.1.3 (vendored tarballs), not 0.1.0; untouched.
- **Emulator:** no KVM; the journeys were proven by component tests and are left to the owner's phone test (Chunk 12 entry).

