# CTE contextual navigation and listening

> **Superseded where `consumer.navigator` is configured** (Ethiopian Bible and Aquinas from 2026-12-13) by the tree navigator, `docs/specs/continuous-bible-navigation.md`. There: the fly-out is one table of contents fed by `GET /api/v1/content/toc` (`docs/contracts.md`, "Content tree"), not the server listening plan; Next, Previous and autoplay run across books in one sequence rather than per document or playlist; "Skip summaries" (and, for Ethiopian Bible, "Extended canon only") are switches at the top of the menu, and its tip is one tap above the bottom safe area; in Aquinas the fly-out covers the Summa only, with courses and the two Daily archives in the tabs and on Home. Apps without `consumer.navigator` keep the behaviour below.

**Status:** Android review complete. Go Live #736 remains in progress for iOS and signed release QA. Chapter headings stay with Post Go-Live #735.

Use one app menu across the CTE native Home, catalogue, reader, course, Daily and player surfaces. Canon and Summa are the primary catalogue. Open the matching course lessons or Daily archive in context. Selecting a valid leaf opens the corresponding existing reader route directly. The preview uses real staged catalogues and preserves existing access, playback and progress services.

The menu's Canon or Summa view remains one tap away while in the course and daily panels. Keep search, expansion and scroll position between uses. Aquinas Daily Devotional and Daily Learning get independently addressed archives with Today and progressively loaded past dates. Contents and the audio controls keep their current per-document and per-playlist scopes.

For Ethiopian Bible, use the server listening plan and shared player with the persistent Skip summaries preference. A directly chosen summary plays under either preference. Apply the preference only when choosing automatic recordings, and show the one-time nonblocking tip when the first eligible summary actually starts.

- [x] Shell integration tests cover direct Canon reading, re-opening the menu from the reader and existing deep links. Android playback review used the shared reader, menu and player.
- [x] Android Aquinas opened a course lesson, jumped to Summa I.2.3, opened both daily archives and opened the Learning text. The local pilot supplied the real titles and reader documents. Archive tests cover batched older days and distinct document references.
- [x] Android Ethiopian Bible played the default Genesis summary, showed the first-play tip and retained Skip summaries after relaunch. Playback tests confirm that manual summary playback leaves the preference intact and a subsequent automatic transition honors it.
- [x] Shell, player and CTE typechecks passed. All 72 shell tests and 56 player tests passed. The eight phone captures and two emulator APKs are in `D:\app-builds\cte-contextual-navigation-20261209`.
- [ ] Run the same reader, course, archive and playback flows on iPhone and iPad before producing the iOS store captures. Validate the signed Android candidates separately.

The final Android Gradle rebuilds took 17 seconds for Ethiopian Bible and 57 seconds for Aquinas. Device testing and capture time are separate. Both Expo configurations enable iPad support.
