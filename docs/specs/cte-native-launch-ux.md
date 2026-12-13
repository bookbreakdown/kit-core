# Ethiopian Bible and Learn Thomas Aquinas native launch experience

> **Navigation and Home superseded** where `consumer.navigator` is configured by `docs/specs/continuous-bible-navigation.md` (tree navigator, continuous play, `homeSections`).

**Status:** Android review gate reached 2026-12-09, kit `51b89e5`. Launch acceptance remains open. Nick approved the visual direction, requested Daily Learning immediately below the Daily Devotional, and made the native experience a go-live requirement on 2026-12-09.

## Overview

Give both native CTE apps an editorial Home and working routes into the existing catalogue, reader, player, and introductory courses. In Aquinas, the two daily pieces have separate titles, actions and reading destinations. The first implementation gate produces a reviewable Android Home in both app identities and a proven contract for the remaining native reading routes. The launch requirements below define the full release scope. Production promotion and store submission sit beyond this spec's gate.

## Launch experience

| Surface | Required behavior |
| --- | --- |
| Both native homes | First launch lands on Home. An incoming link opens its intended destination. Shared design uses real vertical artwork, a strong primary action, compact discovery cards and clear tab labels. Retain searchable catalogue, Courses and Account at predictable entry points. In the native app, expose actual reading and listening controls wherever the server supplies them. |
| Ethiopian Bible | Manuscript artwork, **Read Genesis**, and **Browse the canon**. Feature Genesis and Foundation, with a canon discovery row pointing to works such as Henok and Jubilees. Genesis opens the real edition and Foundation opens its actual course. Canon order, nested volumes, reading availability and access labels come from the content API. |
| Learn Thomas Aquinas | Portrait artwork, **Start the free course**, and **Explore the Summa**. Feature the Summa and How to Read the Summa. Place **Daily Devotional** and **Daily Learning**, in that order, in two separate stacked rows below the two feature cards. Use the returned titles. Long titles wrap and the rows remain separate at large text sizes. |
| Daily Devotional | A stand-alone, liturgical-calendar reflection that invites a spiritual response. Reading is free. Use the current devotional text, references, reader and existing audio or email eligibility. |
| Daily Learning | A stand-alone editorial explanation of an Aquinas question or distinction, paired by the same calendar entry but carrying its own title, source, document revision and audio. Open the server-provided preview for a guest or a free account and the full item for an entitled reader. Use the existing offer and return to the same Learning item after unlock. |
| Daily selection | Consume the shared Aquinas daily response once through the existing content client. Preserve the calendar's date and identity. Core output is keyed by entry identity and kind. A missing or legacy pair can still render its real devotional with an honest unavailable state for Learning. The release fixture and final release candidate must demonstrate both approved pieces for launch dates. |
| Reading and courses | Both introductory courses open a real first lesson. Real Genesis, Summa, both daily parts, and both lesson examples use the shared paged reader and player with applicable annotations and word-level follow. Route the parts independently so progress, playback, unlock return and links resolve to the exact item. |
| Pre-launch acceptance | Both app candidates on Android phone and tablet and on iPhone and iPad. Capture fresh native store screenshots from the verified builds and present an app/device contact sheet. Treat Apple device access as an execution dependency. Use a connected Mac/Xcode simulator, devices, or an authorized hosted simulator. Browser mockups serve as design reference. |

The paired editorial batch covers December 7, 2026 through March 31, 2027. It was accepted as text at aquinas-content commit `b6a100252a38697ee9575a9cb73acdfd0af19264`. Use the existing media and timing acceptance process for recordings. The prototype uses the accepted December 9 pair, **The one Paul names** and **Who lives the human life of Christ?**.

## Source and delivery evidence

- Native implementation baseline inspected at mobile-kit `d4c9af0`, integrated acceptance branch. `packages/shell/src/ShellApp.tsx` currently selects the editorial consumer surface on web only. `ConsumerHome.tsx` uses a DOM image. `screens.tsx` gates working course and daily document navigation behind the web reader. These are concrete integration points for a native presentation and routes.
- OpenShelf `b53452fc` adds `DailyPair`, the paired importer, independent reader paths and the guest/entitled tests. Portability work at `5b246438` includes media and narration alignment work. Resolve the current release inputs in preflight. The shared API supports `devotional`, `learning`, and optional `play_both` on the pair; the separate two-row launch UI needs the first two.
- Read-only production probes on 2026-12-09 returned HTTP 200 from `/api/aq/today?date=2026-12-09` and `/api/v1/content/daily?date=2026-12-09` and the following day. The legacy response included the devotional only, and the shared response had its single document fields with no `learning`. Capture the paired contract on the isolated release-stage backend. Keep production content activation in its existing authorized release lane.

## Execution plan

- First implementation gate has approximately four active hours budgeted, with emulator build time tracked separately and checked every ten minutes. Preflight and contract proof take 45 minutes, shared native Home and routing take 125 minutes, Android review and evidence take 55 minutes, and documentation takes 15 minutes. Record any overrun or uncovered requirement for owner review.
- The orchestrator checks baselines, verifies hours and evidence, and closes the gate. A worker handles each bounded implementation chunk where delegation is available. Automate short build and evidence checks.
- The earlier delivery estimate was 3–5 engineering days for the two native homes and baseline device verification, plus 2–4 for course and daily routes and access journeys. That estimate assumes usable paired content and Apple capture access. The first implementation gate is a slice of that work. The full requirements remain open until the final native candidates meet them.
- Work in isolated kit and API review environments. Record the exact kit, backend and editorial revisions, Expo verticals and artifact hashes. Existing signed binaries remain available for comparison. Keep the docs-only plan and subsequent native changes separate from the current build checkout.

## Shared implementation and impact

| Integration | Work and proof |
| --- | --- |
| Shared mobile shell | Keep one configurable Home in `@libraryofages/shell`. Reuse the existing consumer home content and art configuration where portable. Use React Native primitives and the shared theme. Keep platform layout selection separate from web document routing. Both CTE verticals set their branded artwork, ordered cards and real destination references individually. |
| Existing Expo web routes and native navigation | Preserve current public Expo web URLs and native Canon, Summa, Today, Courses, and Account journeys. Reuse route and history modules. Add native support for the existing typed document targets and preserve native and web Back, cold-start links, and the selected catalogue filter. Retain access to the Today experience if it moves out of the primary tab set. |
| Backend daily, catalogue, entitlement | OpenShelf `AquinasLibrary::today` and `AquinasContentSource` own calendar selection, work identity, access and destinations. The shared client parses and forwards the response. Read both legacy and paired forms. No new storage or content migration is needed for the UX. The existing importer owns activation and immutable entry revisions. |
| Reader, player, progress, release | Reuse `@libraryofages/reader`, `player`, `downloads` and `auth`, including audio entitlement, read-along, notes, offline behavior, progress and store restore. Existing app identity, account scopes, and billing products carry through. Smoke-test Library of Ages if a consumed shared package changes. |

Follow `docs/workflow.md`, the One App Platform `STANDARDS.md` and `SHARED-READING.md`, and the existing full-release test gate for the final candidate. Inherit word-level read-along, exact revision and recording matching, annotation modals and source links, sticky player, durable positions, app-private audio, guest preview boundaries and native store restore. Formal citations belong in annotations and spoken Scripture references retain the authored delivery. Add no invented purchase copy or editorial content to a release build.

## Reference files

- Design reference is `D:\app-builds\cte-native-ux-review-20261209\contact-sheet.png` and the accompanying `prototype.html`. Their browser content is demonstrative.
- `apps/cte/verticals/{ethiopiancanon,aquinas}/vertical.json`, `apps/cte/app.config.ts`, `packages/shell/src/{ConsumerHome,ConsumerUI,ShellApp,screens,ReaderScreen}.tsx`, and `packages/shell/src/{config,content,route}.ts`.
- OpenShelf `tests/Feature/AquinasDailyPairsTest.php`, `AquinasCalendarTest.php`, `PremiumLinkExposureTest.php`, and `app/Services/Content/AquinasContentSource.php`.
- Aquinas editorial `daily/EDITORIAL-BRIEF.md` and `daily/launch-set.json`, Sentio `mf_359`, and the #692 citations and timing evidence.
- `/var/www/commandcenter/knowledge/topics/one-app-platform/{STANDARDS,SHARED-READING,CTE-BROWSER-BUILD,COMBINED-RELEASE}.md`.

## Chunks to the first implementation gate

- [x] **Confirm real inputs and route contracts.** Executor: orchestrator. On an isolated stage or test fixture built from the accepted pair, freeze December 9 and a second liturgical date. Read the two titles, exact document refs, revisions and server access states for guest and owner. Locate the real book and course IDs through existing endpoints for both verticals. Record the current Android and Apple build environment.

  _Observed Dec 9 at 22:34 Eastern. Isolated portability backend `5b246438` served real Dec 8 and Dec 9 paired records from the retained pilot database. Guest devotional read was free, Learning was a preview, and the entitled account received two different full documents and track lists. Four signed media GETs matched recorded hashes and word-timing revisions. `AquinasDailyPairsTest` passed 7 tests and 160 assertions on in-memory SQLite. Evidence is in `D:\app-builds\cte-native-launch-ux-20261209\daily-stage\paired-access-proof.json` and `paired-media-proof.json`. The API also resolved both actual introductory lessons and Genesis's Brenton edition. Android emulator and SDK were available. Apple simulator access remains unverified for this branch._

- [x] **Prove the shared Home surface and route plumbing.** Executor: worker. Use configuration for content and artwork and the existing Expo host. Add native Home without switching the web reader flag. Develop reusable card and row components in the shared shell. Implement the two ordered Aquinas rows using the returned daily data. Implement or bind typed route targets for the first working catalogue and text destinations. During this gate, visibly identify any destination not yet integrated in the review build as under development. Restrict review scaffolding to the development configuration.

  _Observed Dec 9 at 22:37 Eastern. Shared shell and CTE host typechecked. The shell passed 61 tests in eight suites, including both Home identities, the distinct daily routes, legacy payload handling, incoming catalogue links, document preview and locked access. Kit source `51b89e5`. Both web exports served their existing Home and catalogue through a driven click and direct reload, with zero uncaught JavaScript errors. Root evidence is `D:\app-builds\cte-native-launch-ux-20261209\work\full-shell-tests.log` and `web-smoke.log`._

- [x] **Drive both Android review builds.** Executor: worker. Capture both Home screens and their first working navigation in a narrow phone and a tablet layout. Exercise enlarged text, offline or failed daily fetch, back navigation, browse filters, and an unchanged deep link. Show separate Daily rows from the isolated API. Mark device/platform, exact build and all still-unintegrated destinations on the review sheet.

  _Observed Dec 9 at 22:42 Eastern. Both Android drives completed on the API 35 emulator at phone and tablet densities. Ethiopian Bible Home, Genesis, Canon, Back and cold-start Genesis opened. Aquinas Home displayed the Dec 9 pair in order, opened each reading and the first course lesson, returned to the course, and recovered from stage unavailability after retry. At 140% text, the full Learning title remained readable. The 21-frame native sheet and both APK hashes were independently verified. Evidence is `D:\app-builds\cte-native-launch-ux-20261209\contact-sheet.png`, `android-review.md` and `captures\review-evidence.json`._

- [x] **Correct the touched handoff.** Executor: worker. Update `docs/workflow.md` device verification to name the native Home, paired daily routes and exact expected gate. Preserve the release checklists and link the candidate evidence at the review.

  _Observed Dec 9 at 22:42 Eastern. `docs/workflow.md` now includes the Home and separate Daily verification. All four prior signed Android and iOS binaries match their manifest SHA-256s. `D:\app-builds\cte-native-launch-ux-20261209\REVIEW.md` carries the package, stage and remaining launch notes._

- [x] **North Star at the Android review gate.** Executor: orchestrator. The device and application evidence above covers all four assertions. The native contact sheet is presented for owner review. Apple builds, production pair activation and full release acceptance remain open.
  - Both CTE identities have a recognizable, publisher-quality native Home with a clear first reading or study action. *Protects discovery and brand identity.*
  - Aquinas shows the approved Devotional and Learning as separate rows in order using the two authoritative titles. Each receives its own document and access state from the server contract. *Protects the distinct daily habits and editorial rights.*
  - Existing catalogue routes, Account access and browser journeys still resolve with the same scope and behavior. *Protects existing readers and links.*
  - The owner receives the native Android comparison and an evidence-backed list of what still separates the review build from the launch requirements. *Protects the launch decision.*
