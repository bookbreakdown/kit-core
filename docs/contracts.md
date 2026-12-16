# Contracts

Defined in `@libraryofages/kit-core` (`src/types.ts`). Any backend that feeds a kit package emits
these shapes; the Library of Ages API adopts them (URD SR-DL-01, SR-LIB-02). Fields are
camelCase in TypeScript; a JSON API may serve snake_case and the host adapter maps.
One-app G4: openshelf `/api/v1/content/*` (branch `onepl/g4-content-api`) serves Work, Edition, BookDocument, Annotation, Timing v2, Playlist/Track and BundleManifest in these camelCase shapes directly, so a one-app host needs no adapter for them.

## BookDocument
| Field | Meaning |
|---|---|
| `title` | Display title; also the single-chapter fallback title. |
| `chapters[]` | `{ index, title, markdown, wordCount, blocks? }` in reading order; `index` is 0-based and contiguous. `blocks[]` (structured text only, one-app G3a) = `{ markdown, path?, role?, hold? }`, the chapter's top-level blocks in render order (`role`, `hold`: G3b). |
| `finishChapterIndex` | Index of the last main-text chapter (back matter follows), or null when the host has not said. Drives "finished". |
| `revisionId?` | The edition revision the anchor paths belong to (`ec:<text_edition_version_id>`, `loa:<text_id>`, a registry id). |
| `toc?` | `TocNode[]` tree `{ id, title, chapterIndex, path?, children }` (Part › Question › Article). Absent: `bookToc()` builds parts › chapters. |

### Structural anchors (kit 0.1.0, one-app G3a; kit-core `anchors.ts`)
An anchor is `{ editionRevisionId, path }`. `path` is the block's structural address, born with the revision, never
computed from rendered text: `"1:26"` (chapter 1 verse 26), `"I.2.3.1"` (Part I, Q. 2, A. 3, paragraph 1); characters
`[A-Za-z0-9.:_-]`. The chapter Markdown carries the paths inline so a document travelling as Markdown keeps them:
`{#path}` at a block's start is a silent block anchor; `{v:path}` / `{v:path|label}` is a verse marker the reader draws
as a superscript number (`<sup class="v" data-anchor>`, colour `ornament`), label defaulting to the path's last segment.
A block's path is its leading `{#…}`, else its leading verse marker. Hosts build chapters with `chapterFromBlocks`;
`parseBook` keeps markers as `blocks`. Also: `findAnchor`, `chapterVerses`, `bookToc`, `flattenToc`, `stripAnchors`.
Plain text (LOA) has no markers and is unchanged.

Reader: `ref.goToAnchor(path) → boolean` (changes chapter if needed; held through relayout until the reader turns
away); the tap chrome's "Go to" picker (book › chapter › verse, shown when the text has verse markers or `goTo`);
the contents sheet is the tree; `verseNumbers={false}` hides the numbers, keeping the anchors; read-along's
`blockPaths` default to the document's anchors where it has them.

### Block roles and holds (kit 0.1.0, one-app G3b)
`ChapterBlock.role`: `scripture | prayer | reflection | quote`, written in the Markdown as a leading `{.role}` (before
the anchor marker; unknown roles are dropped, never shown) and drawn as `data-role` with theme-only styles (scripture:
serif inset; prayer: italic centred; reflection: muted with an `ornament` rule; quote: italic with a `border` rule).
`ChapterBlock.narrated = false`: the block is shown but never spoken (a lesson's sources list); it is JSON only (no
Markdown marker, not part of the text revision), read-along timing does not cover it, and the server's sync check
(openshelf `content:standards-check`) leaves it out of narrated coverage. Absent means narrated.
`ChapterBlock.hold = { from, to? }`: a range this edition does not carry; the block's text is the notice shown in its
place. Markdown `{hold:from~to}` / `{hold:from}`; the block's path is `from`, and both ends resolve with `findAnchor` and
`goToAnchor`. Drawn as `.hold` (surface panel, dashed `border`, muted sans text). `chapterFromBlocks` takes `role` and
`hold` on each `BlockSource`; `splitBlocks` / `blockAttributes` read them back from Markdown alone.
G3d adds `question` and `answer` (the Q&A reveal, below): a question is drawn bold and kept with the next block
(`break-after: avoid`); each run of `answer` blocks after it is covered by one `surface` box carrying the host's label
(`ReaderLabels.showAnswer`, passed as `revealLabel`) until the reader taps it or read-along reaches it.

## Annotations and access (kit 0.1.0, one-app G3b; kit-core `annotations.ts`)
`Annotation = { id, anchor: { editionRevisionId, path }, words?: { start, end }, category, title, body, audioUrl, quote?, access }`.
`id` is server-born. `words` are counted as read-along counts them (whitespace-separated words of the anchored block,
or from a mid-block verse number to the next, verse numbers excluded), `end` inclusive. `quote` is display text only:
placement is by anchor and never by matching text. `placeAnnotations(doc, list)` returns `placed` (chapter, block, in
reading order) and `dropped` with a reason (`invalid`, `other-revision` when `doc.revisionId` differs, `no-anchor`,
`bad-words`, `duplicate`).
`Access = { state: free | preview | locked, freeUntilSeconds?, fadeSeconds?, commercial?, offerKey?, label? }` has one writer, the server's access
service; `parseAccess` reads it fail-closed (a missing or unknown state is `locked`) and a locked annotation keeps no
body or audio whatever arrived with it. The reader renders the state as given: free shows body and Listen; preview the
body it was given plus the offer slot; locked the server's `label` plus the offer slot.

Reader props: `annotations`, `annotationAudio` (`{ play(a), playingId }`; from `useAnnotationAudio()` in
`@libraryofages/player`, which plays a note in place of the narration and `returnToNarration()`s), `renderOffer(offerKey,
annotation)` (the host draws the server's offer block), `onAnnotationOpen`, `onAnnotationsDropped`; handle
`openAnnotation(id) → boolean`. Marks are a dotted `ornament` underline (`.an`, dashed `muted` when locked) that never
changes the layout; a tap on one opens the note sheet and never turns the page or toggles the chrome.

## Editions and parallel texts (kit 0.1.0, one-app G3c; kit-core `editions.ts`)
`Work = { id (bk_), title, editions: Edition[], defaultEditionId }`; `Edition = { id (ed_), label, kind: text | summary |
parallel, revisionId?, description?, parallelOf? }`. A summary is an edition of the work, never a separate title.
`parseWork` drops and reports an edition with no id, a repeated id, an unknown kind or no label, and a parallel edition
that does not name two other editions of the work; the default falls back to the first text edition.
Places carry across editions by anchor only (`correspondingAnchor(doc, path)`): the same path; else the nearest enclosing
path ("5:12" → "5", a summary section per chapter; "I.2.3.1" → "I.2.3"); else the first path inside it ("5" → "5:1");
else nothing (no text matching). A summary's sections therefore carry the path of the chapter they retell.
`parallelDocument(primary, secondary)` puts each secondary block at the same path under the primary's, with block role
`parallel` (themed: `muted`, `sans`, a dashed `border` rule); paths stay the primary's.
Reader props: `editions`, `editionId`, `onEditionChange(id, carry: { path, chapterIndex })`. With two or more editions
and a handler, the tap chrome shows "Editions". The host loads that edition's `document` (and its `annotations`: notes
belong to a revision); the reader opens it at the carried place in one page-host load and holds the carried path, so
switching back without moving returns to the exact verse. There is no "text only" mode: reading is the default and
audio is the player's Listen.

## Courses (kit 0.1.0, one-app G3d; kit-core `courses.ts`)
`CourseDocument = { id (bk_ or the server's course key), title, summary?, revisionId?, access, lessons: Lesson[] }`.
`Lesson = { id ("L4", the prefix of every path in it), n, title, goal?, minutes?, access, blocks: LessonBlock[], sources:
{ label, items: { path, markdown }[] } | null, readings: { label, items: LessonReading[] } | null, audio: ContentAudio | null }`.
`LessonBlock = { path ("L4.2"), kind: heading | paragraph | item | qa, markdown (inline only), level?, marker?, role?,
answer?: { path, markdown }[] }`. `LessonReading = { path, title, reference, target: { workId (bk_ or null), path ("I.50.1") } | null }`.
`ContentAudio = { url, durationSeconds, access?, timing? }` (timing v2 on the lesson's own paths).
Paths are born with the lesson from the server's block ids, never from text. Access is the server's: a preview lesson
carries only the blocks the viewer may read and its `access.label` ("17 more paragraphs in the full lesson"); a locked
lesson carries none. `courseBookDocument(course)` gives the reader a `BookDocument`: one chapter per lesson; headings,
paragraphs and items at their paths (an item's marker is text, not a Markdown list, so each item keeps its anchor); a
`qa` block as a `question` block followed by one `answer` block per paragraph; the access label (when not free) as a
hold at `<lesson>.rest`; then the sources (`<lesson>.sources`, `.srcN`) and readings (`<lesson>.readings`, `.rdN`).
Its TOC is lesson › level-2 sections. `coursePlaylist(course)` gives one track per recorded lesson, carrying the
recording's access (else the lesson's). `parseCourse(raw)` checks a course as received: one path space per course
(every path starts with its lesson id; `.sources`, `.readings`, `.rest` are reserved); a block with a bad or repeated
path, an unknown kind or a Q&A without an answer is dropped and reported (a refused Q&A takes none of its paths); every
Markdown string goes through `inlineMarkdown` (one inline block: line breaks flattened, braces as entities so no marker
can come from the text, leading block syntax escaped); access fails closed. `escapeInline(text)`
writes server text as inline Markdown that renders as written (no emphasis, marker or block syntax from the text);
`inlineText` undoes it. Reader: `onReveal(path, user)` (page message `reveal`); `ReaderHandle.revealAnswer(path)` restores
a reveal on the page shown.

## Daily content (kit 0.1.0, one-app G3d; kit-core `daily.ts`)
`DailyItem = { date ("YYYY-MM-DD"), key (the entry, e.g. "advent-03"), title, dateLabel?, eyebrow?, occasion?: { key,
label }, document: DocumentRef, audio: ContentAudio | null, source?: { reference, target } }`;
`DocumentRef = { kind ("devotional", "lesson", "chapter", "article"), id, path?, revisionId? }`. The server picks the
item for a day (season, feast, day of the year); the client asks for its reader's own calendar day,
`dailyDateKey(now, timeZone?)`, and shows what comes back. `parseDailyItem` refuses an item without a real date, key
or document, drops a bad recording, and closes (`locked`) a recording sent without an access verdict; `dailyFor(items, date)` reads a held list; `dailyTrack(item)` is the player track
(`daily:<date>:<key>`). The shell's "Today" section (G5) renders it.

## Playlist
`Track.blocked?: boolean` (kit-core 0.0.3): the host lists a track it will not allow (a locked chapter); the player shows it with a lock, refuses to play it and calls `onTrackBlocked(index)`.

`Track.access?: Access` (one-app G3c; the server's verdict for the recording). The player honours it and derives nothing
(`preview.ts`):
- `locked`: never plays; `onOfferRequired(offerKey, { trackId, reason: 'locked' })`.
- `preview` with `freeUntilSeconds`: plays to the cut. The fade runs over `fadeSeconds` and ends exactly at the cut; its
  progress is the furthest of wall clock and engine position, so a late timer only shortens it. At the cut the engine
  pauses there (seeking back if it ran past). Then `commercial` (`{ id, url, durationSeconds, label }`) plays,
  `commercialPolicy` `once-per-session` (default; per JS process), `every-preview` or `never`. Then
  `onOfferRequired(offerKey, { reason: 'preview-ended' })` with the narration put back at the cut, paused.
- A preview clip that ends before the cut (a file holding only the free share) leads to the same commercial and offer.
  A preview track never auto-advances.
- After the cut, Play asks for the offer again and seeks are held at the cut. Audio started outside the player past the cut
  (a lock-screen or headset command reaching the engine) is stopped there and the offer asked for again.
- The commercial plays at normal speed, saves no progress, never ends a playlist or uses up a sleep timer, and the
  listener's speed returns with the narration. A host `load`/`close`, or Skip, while the spot is still loading wins: the
  spot never starts afterwards.
- State: `usePlayer().preview = { phase: fading | commercial | offer, reason, trackId, cutSeconds, offerKey, commercial }`.
- API: `skipCommercial()`, `dismissOffer()`, `continueAfterUnlock(playlist)` (resumes at the cut), and `onEnded(listener)`,
  which fires for a genuine end only (never the cut or the commercial).

Listening queues (kit-core `queue.ts`): `buildQueue(rule, works)` with `rule` = `summary-then-book` | `book-only` |
`summary-only` and `works = [{ workId, summary?, book? }]`. Each entry is `{ editionId, title, status: ready |
coming_soon, stub? }`. Items have the key `<workId>:<kind>`. `nextQueueItem` skips what cannot sound. `stubPlaylist`
plays a coming-soon stub. The player's `useListeningQueue({ items, playlistFor })` plays the queue and advances only on
`onEnded`.

| Field | Meaning |
|---|---|
| `id`, `title` | Stable id (the host's book id) and display title. |
| `tracks[]` | `{ id, index, title, source, durationSeconds, artworkUrl?, backMatter }`; `source` is `{kind:'url',url}` or `{kind:'file',path}`. The host passes exactly the tracks the user may play. |
| `finishTrackIndex` | Index of the last main-text track, or null. |

## Player track recovery (`@libraryofages/player` 0.0.3)

Optional `PlayerProvider.onTrackError(ctx)` receives `{ track, index, positionMs, message }`
and returns `Promise<Track[] | null>`. On an engine error it is called once per failing source
URL. Return the complete refreshed playlist in the same order: the provider applies local
source resolution, reloads at the same index and exact position, preserves rate, and resumes
only if playback was requested. Duplicate errors while refreshing share the attempt. A null
result, thrown failure, or another error from the replacement stops recovery and exposes the
message as `usePlayer().error` and in the full player. A new load or close invalidates pending
work. Without this prop the prior engine error behavior and state shape are unchanged.

## BundleManifest
| Field | Meaning |
|---|---|
| `id`, `title` | Book id and title. |
| `content` | `{ url, byteSize, sha256, wordCount }` for the Markdown text, or `null` for an audio-only title. `sha256` is `string \| null`: null when the server could not hash the object; `byteSize` still verifies. |
| `cover` | `{ url, byteSize, sha256 \| null }` or null. |
| `voices[]` | `{ voice, label, chapters[] }`; each chapter `{ chapterNumber, title, url, byteSize, sha256 \| null, durationSeconds, backMatter }`. Only voices and chapters the caller may download are present. |
| `gated` | True when any part of this bundle needs an entitlement (subscription or catalogue ownership). |
| `offlineValidUntil` | ISO instant after which gated content needs an online check, or null when it never expires. |
| `finishChapterIndex` | As in BookDocument. |

## Stores and policies (host adapters)
| Interface | Contract |
|---|---|
| `PositionStore` | `load(bookId) → ReadingPosition \| null`, `save(bookId, position)`. `ReadingPosition = { chapterIndex, offsetPct (0–100), pageIndex \| null, anchor? }`; `offsetPct` is canonical across devices. `anchor` (structured text) is the anchor the page is in (while a jump is held, the verse jumped to); the reader restores it first when its `editionRevisionId` matches the document's revision. |
| `ProgressStore` | `load(playlistId) → ListeningPosition \| null`, `save(playlistId, position)`. `ListeningPosition = { trackIndex, positionSeconds, rate }`. |
| `ValidityPolicy` | `isPlayable(manifest, now) → { ok: true } \| { ok: false, reason: 'expired' \| 'lapsed' \| 'locked' }`. The host decides; the package renders. |

## Progress sync (OA-SYNC, 2026-12-01; kit-core `progress-sync.ts`)
Reading places, listening places, library membership and course module progress, kept on the device first and synced to the account server when
the reader is signed in. One contract for every app; the app only turns it on.

- **Records:** `{ kind: 'reading' | 'listening' | 'library' | 'course', key, value, updatedAt }`. `reading` is keyed by the reader's
  `bookId` and holds a `ReadingPosition` (anchor included); `listening` by playlist id, a `ListeningPosition`; `library`
  by work id, `{ addedAt }`. `course` holds `{ completed: boolean }` keyed by the lesson document ID (`course-slug.1`).
  `value: null` removes a record where supported. Keys match
  `[A-Za-z0-9][A-Za-z0-9._:~/-]*`, at most 160 characters. Every value is validated on the way in, from storage and from
  the server; an invalid one is dropped.
- **Rule:** last write wins by `updatedAt` (ms, the writer's clock; ties keep what is stored). Saving the value a record
  already holds is a no-op, so a reader re-reporting the place it just restored never re-stamps a stale place.
- **Courses:** opening fully available text registers a visit. Readers offer an explicit completion action at the end
  of the module, and a completion from either device survives subsequent visits. The server validates the module and
  the account's entitlement. Lesson positions use the `reading` record at `lesson:<document ID>` and remain independent
  of narration places. Continue returns to the most recently active unfinished module or the first unfinished module
  in catalogue order. Cards use the ordered `moduleIds` and the viewer's `openModuleIds` from the course list.
- **Local first:** `set` lands in the host's key-value store (`SyncKeyValue`, the shape of the reader's `SettingsStore`)
  at once and marks the record unsent; a push follows after `pushDelayMs` (1.5 s). `sync()` pushes the unsent records,
  then pulls what changed since its cursor. Network calls never hold up a write. A record rewritten while its older copy
  was in flight stays unsent. A refused record is reported through `onError`. Module records with pending server
  support or entitlement stay queued for the next sync.
- **Offline:** unsent records survive restarts and go on the next `sync()`. The host calls `sync()` on reconnect and app
  foreground; every `load` calls it, waiting at most `loadTimeoutMs` (2.5 s) before answering from the device.
- **Signed out:** records live under the device. On sign-in they move into the account and are sent. Imported guest
  course visits, completions and reading places stay with that account.
- **Transport:** `ProgressSyncTransport { account(), pull(cursor), push(records) }`. `httpProgressTransport({ baseUrl,
  appKey, session })` speaks the account server's `GET|PUT /api/sync/progress` (bearer token, `X-App: <vertical key>`,
  snake_case `updated_at`). The server applies the same rule (openshelf `SyncProgressService`), scopes records to the
  account and the app, and treats a clock more than 5 minutes ahead as now.
- **The flag:** the reader's and the player's `progressSync` prop. Given, the reader keeps its place through
  `sync.positionStore()` and the player through `sync.listeningStore()`; unsent places are pushed when the app goes to the
  background or the view unmounts. Absent (the default), both use the host's `positionStore` / `progressStore` exactly
  as before. Library of Ages leaves it off: its app already syncs places through its own server endpoints.
- **Library:** `library()` (work ids, newest first), `addToLibrary(id)`, `removeFromLibrary(id)`; `subscribe(listener)`
  reports records that changed because of another device.
- **Proof:** `apps/playground/e2e/sync.spec.mjs` (two browsers on one dev account: Genesis 5:12 and the narration place).

## Theme
`{ name, colors: { background, text, muted, accent, surface, border }, fonts: { serif, sans } }`.
Packages contain no colour values; every colour comes from the host's theme (G3b: the reader's page document has none
either: read-along fallbacks use `surface`, brightness dims through a filter, and a test checks every non-test source).
The page receives `--surface`, `--border`, `--serif` and `--sans` besides the earlier variables.
Optional colour tokens (kit 0.1.0): `highlight`, `onHighlight`, `onAccent`, `ornament`, `raised`, `selected`,
`danger`, `scrim`. A component that uses one falls back to a base token when it is absent (see `ThemeColors`),
so a six-token theme stays valid. The deprecated EC readers (`VerseReader`, `BookSyncReader`) take a required
`theme: Theme` prop.

## Page engine bridge (reader document ↔ host)
The reader's page document (`@libraryofages/reader` `buildReaderDocument`) embeds kit-core's
`page-engine/engine.js` and talks to its host as JSON strings over `window.ReactNativeWebView.postMessage`
(WebView) or `parent.postMessage` (iframe). Commands arrive as `message` events (iframe) or
through `window.__apply(cmd)` (WebView `injectJavaScript`).

| Message (page → host) | Fields | When |
|---|---|---|
| `ready` | — | After the first layout. |
| `page` | `page`, `count`, `offsetPct`, `user`, `anchor?` | After every page or count change. `user: true` when the reader's own touch, click or key turned it; `false` for restores and read-along turns. `anchor`: structured text only, the first anchor starting on the page (else the one running into it). |
| `tap` | `zone: left \| center \| right` | A tap without drag, by thirds of the width (left/right already turned the page). |
| `edge` | `direction: next \| prev` | A turn (tap, swipe, key or API) had no page to move to. |
| `key` | `key: ArrowLeft \| ArrowRight` | Keyboard inside the page; the host decides. |
| `selection` | `action: copy \| share \| define`, `text` | WebView custom menu (device only). |
| `note` | `id` | A tap on a note mark (G3b); the tap is not also reported as `tap`. |
| `reveal` | `path`, `user` | An answer was uncovered (G3d): by a tap on its cover (`user: true`; not also reported as `tap`, and the answer stays on screen through the relayout) or because `follow` reached it (`user: false`). |
| `error` | `message` | Engine failed to start, or `goToAnchor` named an anchor the chapter does not have. |

| Command (host → page) | Fields | Effect |
|---|---|---|
| `next`, `prev` | — | Turn a page; `edge` if none. |
| `goTo` | `page` | Clamped page index. |
| `goToPct` | `pct` | Page nearest that percent of the chapter. |
| `relayout` | — | Re-measure, keeping the visible text. |
| `setSettings` | `vars` (CSS variable string from `themeVariables`) | Applies theme and typography in place, keeping the visible text. |
| `setBody` | `bodyHtml` | Swaps the chapter and lays out from page 0. |
| `follow` | `block` (null clears), `frac?`, `word?` | Read-along: marks top-level block `block` (or, with `word`, only that word of it, `.ra-w`) and turns to the page holding it. |
| `goToAnchor` | `path` | Turns to the page holding the block (`[data-path]`) or verse (`sup[data-anchor]`); that page is re-found after every relayout until the reader's own input or a read-along move. A hold's `data-hold-to` also resolves. |
| `marks` | `marks: { id, path, start, end, state }[]` | Draws note marks over words `start`…`end` of the anchor (`null`: the whole anchored text), replacing any drawn before; the spoken read-along word survives a redraw. |
| `reveal` | `path` | Uncovers the answer at `path` (with the rest of its run), e.g. to restore what was revealed (G3d). |

Position keeping: on every navigation the engine records the first visible text position; a relayout
(font, theme, resize) puts the page containing that text on screen. CSS columns cannot begin a page at an
arbitrary character, so the top line may sit up to a page earlier than before; consecutive relayouts keep
the same anchor so a stepper does not drift.

## Read-along (timing contract v2, kit 0.1.0, one-app G2)
One feature, every app: the reader follows the narration by itself. kit-core `timing.ts`:
`Timing = { v: 2, granularity: 'block' | 'word', revisionId, audioSha256, cues | tokens }`, one per (edition revision,
audio object). Block cues are `[start, end, path]`; word tokens `[word, start, end, path, wordIdx]`. `path` is the
block's structural address in the revision: an EC verse `"1:3"` or chapter heading `"1"`, or, for a book without
structure, the LOA paragraph key (`paragraphKey()` of the block's Markdown source). Adapters (pure, servers unchanged):
`fromLoaAlignment` (LOA alignment v1 → block, revision `loa:<text_id>`), `fromEcTimings` (EC `timings` → word,
revision `ec:<text_edition_version_id>`), `parseTiming` (any of the three). `timingTokens(timing, blockPaths)` places it
on the reader's blocks (exact lookup; under `READ_ALONG_MIN_MATCH` placed it is another edition and returns `[]`).

- Player: `usePlaybackClock()` → `{ positionSeconds, playing, rate, trackIndex, playlistId } | null`.
- Reader: `readAlong={{ timing, clock, enabled?, blockPaths? }}`. `blockPaths[chapter][block]` defaults to
  `documentBlockPaths`: each block's anchor path where the chapter carries anchors (G3a), else the paragraph keys of its
  Markdown (`documentBlockKeys`). The reader marks the word
  (word timing) or block (block timing), turns the page when the spoken word passes the page end, follows into the next
  chapter, and on a page turn of the reader's own pauses and shows "Back to narration" (`labels.backToNarration`,
  testID `reader-back-to-narration`); the button or Play resumes. The older host-driven `follow` / `onUserNavigate`
  props still work and are overridden by `readAlong`.
- The host's only part: pick the timing of the track the clock measures, and its block paths if not paragraph keys.

## Downloads storage and records (`@libraryofages/downloads`)
| Thing | Shape |
|---|---|
| Record keys | `text:{id}`, `audio:{id}:{voice}` |
| File keys | `{recordKey}:content`, `{recordKey}:cover`, `{recordKey}:ch{chapterNumber}` |
| `DownloadRecord` (persisted as `item:{key}`) | `{ key, id, title, kind: 'text'\|'audio', voice, files: [{ key, url, bytes, sha256, done, label }], state, error, lockedReason, gated, validUntil, manifestHash, manifest, createdAt, held }` |
| States | `queued`, `downloading`, `paused`, `ready`, `update-available`, `locked` (+ `lockedReason: expired \| lapsed \| locked`), `failed` (+ `error`) |
| Settings (`settings`) | `{ wifiOnly: true, autoDownloadNext: false }` |
| `BundleStorage` | `writeStream(key, body, expectedBytes, onProgress?, signal?) → { bytes, sha256 \| null }`, `exists`, `size`, `delete`, `deletePrefix`, `localSource(key) → TrackSource`, `readText`, `totalBytes`, `freeBytes`, `getJson/putJson/deleteJson/listJson` |
| `Connectivity` | `current() → { online, type: wifi \| cellular \| ethernet \| other \| none \| unknown }`, `subscribe(handler) → unsubscribe`. Wi-Fi-only blocks only `cellular`. |

Request headers (one-app G5): `DownloadsProviderProps.requestHeaders?(url) → Record<string,string> | null` adds headers to each file fetch (the shell sends `X-App` and the bearer token to the content API). Absent, fetches are unchanged (LOA).

Integrity: byte size is always checked against the manifest; sha256 when the manifest carries one
and the platform hashed the file (web ≤ 64 MB, Android ≤ 16 MB). A mismatch deletes the file and
marks the item `failed` with the reason.

### Audio-only download manifests (gate 2)

`BundleManifest.content` may be `null` for an audiobook-only title. Audio downloads enqueue only the selected voice’s chapter files; their identity, hashing, local resolution and validity rules are unchanged. `downloadText()` rejects a null-content manifest with a readable audiobook-only explanation before creating a download record. The host must offer no Read action for these titles; it must never invent an empty text URL or body. Existing nonnull manifests retain their download behavior.

`DownloadsApi.resolveAudioSource(id, voice, chapterNumber)` resolves a completed chapter by its stable manifest identity, returning a local source or null. Hosts use it before URL matching so URL rotation never turns a downloaded chapter back into a network stream.

## Auth (`@libraryofages/auth` 0.1.0, CTE apps only)
`AuthConfig = { apiBase, app, brand: { name, accountName }, providers: { password, magicLink, google: { webClientId, iosClientId } | null,
apple: { serviceId } | null }, twoFactor: { rememberDevice }, labels? }`. `app` is the vertical key sent as `X-App`. A provider is off when
null or incomplete (`enabledProviders`); config is validated fail-fast (`validateAuthConfig`). Every auth answer is one `AuthResult`:
`session` (token, user, trustedDevice), `challenge` (the second step: default method, the API's method list) or `deleted` (restore token).
A sign-up on an existing email is `returning` ("welcome back"): the server's `REGISTER_REFUSED` 422 is the contract. The package holds
no brand copy and no colours. LOA does not consume it (own auth, Sentio `loa-own-auth-space`).
Screens (0.1.x, G1b): mount `AuthUiProvider { client, theme: Theme, platform, copy?, googleNative?, appleNative?, renderQr?, copyText? }`
inside `AuthProvider`, then `SignInFlow` (providers, email link or password, "welcome back", second step, restore), `TwoFactorScreen`,
`MagicLinkLanding { token }`, `PasswordSetupScreen { email, token }`, `ManageAccount` (methods, Extra security, `entitlement.owned_products`
as sent, deletion). A provider button shows only when its config is complete AND the platform can run it: on the web Google is Google
Identity Services and Apple is the Apple JS SDK (the package loads them); native SDKs stay in the host as adapters (no native dependency).
Apple exchanges at `POST /api/auth/apple/token`; the server's `code: register_refused` is "welcome back" first, the sentence second.
Every word is `AuthCopy` (brand-neutral defaults, overridable); colours are the host's theme tokens.

## Shell and VerticalConfig (`@libraryofages/shell` 0.1.0, one-app G5)
A CTE app is a vertical folder, not code: `apps/cte/verticals/<key>/` holds `vertical.json` (identity, features, shell, content,
auth, store, legal, copy), `theme.json` (light/dark/optional sepia colour tokens, fonts, art file names) and the art. `key` is the
`X-App` value, the server's `config/<key>.php` name and the folder name. `parseVerticalConfig` / `verticalFromFiles` validate
fail-fast and list every problem at once: unknown features, a tab or home section whose feature is off (`daily`, `courses`), no
sign-in method, a missing required key. Tabs: `home | library | listen | daily | courses | account`; home sections:
`listenHero | library | daily | courses | account`. Features: `verseNumbers, treeToc, annotations, editions, readAlong, downloads,
courses, daily, progressSync`, every one stated (progressSync no longer defaults on, 2026-12-05). Product standards
(commandcenter STANDARDS.md): `vertical.json` also names its `scopes` (`accountScope`, `progressStore`: `cte` unless agreed) and
gives a `notApplicable` reason for each content-shaped feature it turns off (`verseNumbers`, `editions`, `courses`, `daily`);
`checkAgreedConfiguration(vertical)` (src/standards.ts, register src/standards.json mirroring openshelf `config/standards.php`)
lists every unagreed "off" or scope, and the verticals test fails on any problem beyond its pinned known defects. `readerThemes(cfg)` builds the reader's themes from the tokens (the shell
holds no colour literals); `authConfig(cfg)` builds the auth package's config (a null Google `webClientId` is no Google button).
`ShellApp { config, host }` wires auth, reader, player (+ MiniPlayer and full sheet), downloads, progress sync and offers once.
The content client (`createContentClient`) reads `/api/v1/content/*` with `X-App`; offers render from the server's offer block
as sent (`OfferCard`), with a buy button only when the host gives a purchase step. Routes are deep-linkable paths: `/<tab>`,
`/works/<bk_>`, `/read/<bk_>/<ed_>?at=<anchor>`, `/auth/magic-link/<token>`, `/auth/setup-password/<token>`. The host
(`apps/cte`) picks the vertical at build with `APP_VERTICAL=<key>` and embeds both files as JSON text (Expo's config processing
turns `null` into `{}`); the app validates again at boot.

## Media link recovery (kit-core `link-recovery.ts`, kit 0.1.4; Sentio 505)

One implementation for every player (owner 2026-12-05, mf_340). `LinkRecovery` owns the renewal budget
(`LINK_RECOVERY_POLICY`: one renewal until 2 s of real playback past the renewed place, or 60 s, proves the link),
the stale-result guard (tickets), and the resume rule (`resumePlace`: the place and speed read after the renewal; a
preview cut holds the offer). `renewedRecording` decides identity by digest, never by link; `isAccessRefusal` turns a
401/403/editorial lock into the unlock offer, never an error. A player supplies only its engine calls and the app's
renewal request: the kit `PlayerProvider` (native and Expo web, through `onTrackError`) and the browser hosts'
player (openshelf `AudioPlayerContext.jsx`). openshelf's `ArchitectureCheck` fails if a host defines its own budget.

## Content tree (`GET /api/v1/content/toc`, continuous Bible navigation; kit-core `tree.ts`)

Spec: `docs/specs/continuous-bible-navigation.md`. The tree is the one authority for order, grouping, item kinds, the flags
the switches act on, durations, art, clip bounds and listen state. The kit renders it and computes sequences over it; it
never derives grouping, eligibility or order itself. Additive: no other endpoint changes shape.

Request: `GET /api/v1/content/toc` with `X-App: <vertical>` (and the viewer's bearer when signed in; `listen` is per
viewer). `GET /api/v1/content/toc?node=<id>` returns `{ node: TreeNode }` with that node's children filled in (Aquinas
questions load their articles this way). A vertical without a tree answers 404; the app then behaves as before.

```ts
interface ContentTreeAnswer {
  vertical: string;
  revision: string;              // changes whenever the tree changes (sha of the tree without per-viewer fields)
  artworkFallbackUrl: string | null;
  root: TreeNode;                // kind 'group', id 'root'
}

type TreeNodeKind = 'group' | 'book' | 'part' | 'summary' | 'chapter' | 'extract'
  | 'treatise' | 'question' | 'article';

interface TreeNode {
  id: string;                    // born-with ids, never labels (spec "Identity and state")
  kind: TreeNodeKind;
  title: string;                 // the label in its list: "Genesis", "Summary", "6", "A", "Article 3"
  displayTitle: string;          // the label anywhere else: "Genesis · Summary", "Genesis 6", "Additions to Esther · A"
  flags?: {                      // only true values are sent
    summary?: true;              // a summary or guide item; the "Skip summaries" switch skips it (a guide that is a
                                 //   volume's only reading is item 0 without this flag)
    shared66?: true;             // one of the 66 books shared with the Protestant Bible (set on books, parts and leaves)
    onlyInEthiopia?: true;       // texts found only in the Ethiopian canon
    extendedOnly?: true;         // a duplicate of text inside a chapter (Esther A–F, Daniel 3:24–90): in sequence only
                                 //   while the "Extended canon only" switch is ON
  };                             // kit-core keeps any other true flag too, so a switch may name a new flag
                                 //   (TreeFlags = known flags & Record<string, true | undefined>)
  extendedTag?: string;          // on a book (or part) that holds an extract: "Prayer of Manasseh", "Additions A–F", …;
                                 //   such a book carries no shared66 itself (its summary and Protestant chapters do)
  refId?: string;                // a menu shortcut to another node (never in the play sequence; tap opens refId)
  target?: {                     // leaves only: where to read and what to play
    workId: string;
    editionId: string | null;
    unit?: string | null;        // Aquinas question unit ("I.2")
    chapterIndex?: number | null;// the kit chapter index inside the edition's document
    path?: string | null;        // anchor where the item starts ("3:24", "1:1:1", "I.2.3")
    endPath?: string | null;     // anchor where an extract ends (inclusive)
    trackIndex?: number | null;  // the edition playlist track that narrates it
  };
  playable?: boolean;            // leaves: narration exists (ready) for this item
  clip?: { startSeconds: number; endSeconds: number } | null;   // extracts inside a recording
  durationSeconds?: number | null;   // leaf: its audio seconds (clip length for a clip); container: sum of playable leaves
  wordCount?: number | null;
  artworkUrl?: string | null;
  listen?: {                     // per viewer (Chunk 9c)
    state: 'free' | 'entitled' | 'locked' | 'notNarrated';
    offerKey?: string;           // locked
    nearestId?: string;          // notNarrated: the nearest narrated item (usually the volume's summary)
  };
  counts?: Record<string, number>;   // groups: { books: 46 }, extended totals, …
  childCount?: number;           // when children are not sent (Aquinas questions)
  children?: TreeNode[];         // omitted on leaves and on unloaded containers
}
```

Sequence rules (kit-core `nextPlayable` / `previousPlayable`): the play sequence is the depth-first order of leaves
(`summary`, `chapter`, `extract`, `article`) without `refId`. A switch `{ id, skipsFlag, includesFlag? }` that is on skips
leaves carrying `skipsFlag` (on the leaf or any ancestor); a leaf carrying `extendedOnly` is in sequence only while the
switch whose `includesFlag` is `extendedOnly` is on (generally: a leaf carrying any switch's `includesFlag` is in sequence only
while that switch is on). Leaves with `playable: false` are skipped by playback (autoplay and
Next in the player) and still visited by the reader's Next / Continue buttons. Tapping a skipped item opens it; continuing
from it resumes under the switches, which tapping never changes. A container with unloaded children makes the function
return `{ pending: node }`; the host loads `?node=`, merges it with `withLoadedNode` (a new tree; trees are immutable) and
asks again. Other kit-core functions over the tree: `parseContentTree`, `parseTreeNodeAnswer`, `findNode`, `pathTo`,
`firstPlayable`, `isSkipped`, `isGreyed`, `timeLeft`.
