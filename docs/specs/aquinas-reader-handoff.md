# From Ethiopian Bible Build 8 to Learn Thomas Aquinas

**15 December 2026 · Android reader handoff**

Start with the shared reader and player. The next Aquinas design pass should make narration easy to find, explain the unlock, and keep the student oriented in the Summa. The current Aquinas preparation branch contains the shared fixes and a new saved-article fix. It retains the existing Aquinas design, prices, free sample and courses.

Use [the phone test record](https://sentio.one/inbox/1982) for the distributed build, [the native redesign](https://sentio.one/inbox/736) for product work, and [Aquinas launch acceptance](https://sentio.one/inbox/731) for store readiness. A local preview, a phone-tested preview, and a production release are separate milestones.

## What changed during phone testing

| Milestone | Improvement | Aquinas application |
|---|---|---|
| December 13 baseline | One hierarchical Contents drawer, drill-down and back navigation, lazy loading, Home shortcuts and Continue. The player supports continuous listening, previous and next, 15-second back and 30-second forward, remaining time, artwork fallback and restoration. | Keep Today’s Devotional first, followed by Daily Learning, Continue, courses, Summa Parts and archives when available. Keep Part → Treatise → Question → Article. Preserve the shorter path through a one-question treatise. |
| Build 3 | Fixed repeated destinations after opening a summary. A new anchor inside an already open document must move the rendered page as well as the header. A manual turn during timing load suspends follow. Made the premium summary explanation full screen. | Check repeated article changes and paragraph jumps, including delayed timing. Keep readable text available when only audio is locked. |
| Builds 4–5 | Added Home and Courses to the drawer and a visible Home link beside the reader menu. Build 4 contained stale JavaScript, so Build 5 corrected Gradle’s workspace inputs and verified the packaged bundle. | Always provide an exit, including after reopening an article. Opening and closing a menu leaves playback alone. Verify the installed artifact for every preview. |
| Build 5 | Separated reading from listening, including selection highlights, position labels, persistence, follow controls and audio advancement. | Apply the interaction rules below to articles. Preserve existing progress synchronization. |
| Build 6 | Replaced subtle dimming with real filtering, removed empty groups and duplicate shortcuts, retained named additions and scrolled Browse shortcuts to the selected section. Explained fully filtered destinations and offered a way to reveal them. | Land on the requested Summa Part. Keep lesson lists and dated archives in context. Aquinas has no Bible filter switches. |
| Build 7 | Introduced an illustrated unlock, rounded catalogue statistics, explicit free and paid benefits, a one-time purchase action, restore, dismissal and a working free sample when checkout is unavailable. Added a prominent idle Listen invitation. | Use Aquinas artwork and verified facts. Give a concrete free listening destination even when checkout is unavailable. |
| Build 8 | Replaced the bottom invitation with one slim, pinned green strip below the title. Gold play icon, current destination and Free or Unlock state. Hide while playing, show Resume when paused here. Keep the mini player for existing audio. Offer the current book’s free opening from a locked chapter. | The pinned strip and redesigned offer are Bible-specific today. Adapt the pattern to Aquinas colors, article lengths and access rules in the next pass. |
| Shared service candidate | Open the first Scripture chapter, notes and timing in each narrated book. Keep Genesis Scripture free and every summary or guide premium. Stop at the next locked item. Move Sirach immediately before Josippon after the Prophets, retaining IDs and print order in Contents and playback. | Aquinas keeps its own free sample. Access is decided by the service. An APK cannot make a locked recording playable. |

The Bible checks cover 89 narrated openings and 90 summaries or guides. Tegsat opens at 25 and Te’ezaz at 49. Qalementos has a guide only. Count the first available chapter, not a guessed chapter number. Check the live service before promising free access. The production decision is tracked separately on [the original phone report](https://sentio.one/inbox/2204).

## Rules for the reader and audio player

The reader owns the displayed work, unit, logical anchor, heading and Contents selection. The player owns the recording, audio picker, track, clock, transport and listening label. A page number changes with layout. Keep the text anchor and audio timestamp independent.

| Action | Expected result |
|---|---|
| Follow narration | Use available word timing to highlight and turn pages only as needed. Advance into the next available item. Pause keeps both places. |
| Swipe or choose a destination in reader Contents | Browse independently. Leave narration at its existing location and transport state. Keep read-along enabled but detached. |
| Return manually to the same page | Stay detached until the reader explicitly reconnects. |
| Seek, skip or choose in the audio picker | Change audio. Preserve playing or paused state for an audio selection. Move text only when following. |
| Automatic audio advancement while browsing | Keep the reading location and Contents selection unchanged. |
| Back to Narration | Move text to the current spoken location and reconnect. Preserve the playing or paused state. |
| Play from Here | Start at the visible logical passage. Follow if enabled. Preserve a deliberate Sync off preference. |
| Turn read-along off, then on | Off stops highlighting and automatic movement. Enabling returns to the existing narration without starting paused audio. |
| Restore, reflow or receive a late response | Retain both places and the follow mode through the existing persistence system. Cold launch stays silent. Ignore stale results. |
| Reach locked or unavailable content | Stop before paid audio, explain the unlock or availability, and keep the prior place identifiable. A failed load must never label old audio as a new article. |

These rules supersede the original shared-position proposal and the suggestion that choosing a chapter in reader Contents should seek audio. See [the navigation specification](continuous-bible-navigation.md) for the earlier designs and regression history.

## Aquinas preparation and next pass

**Already prepared.** The original saved-article test opened a devotional. It now has an accurate name and two new tests restore an actual article. Previously a cold entry into I.2.3 could leave Contents at the root because the article list had never loaded. The preparation branch loads the parent question for a restored article and for a separate restored narration. It avoids selecting an unrelated article from the same edition while waiting. Use the full article identifier for document and audio requests. Many recordings share track zero.

**Next design work**

1. Use the existing cream, brown and dark-mode theme for an idle listening strip. Try “Listen to Article 3” with the full question and article in the accessible label. Preserve space for the text. A paused recording elsewhere should remain identifiable in the player.
2. Design the Aquinas unlock around the selected article or lesson. Show what remains readable, what the purchase adds, the store price when available, restore and a clear way back. Offer “Listen to Whether God exists?” using I.2.3 after checking its live access. Dismissal preserves the original article. Recheck access before resuming a purchased destination.
3. Keep the full Summa text free. Part I Questions 1–3 are the listening sample. How to Read the Summa is the free course. Check each devotional, Daily Learning item, lesson and note against its own access response. Preserve the daily archives and the contextual course menu. Avoid copying Bible statistics, annual-plan wording, summary rules or filters.
4. Restore context for the menu inside a course or dated reading. The active tree currently takes priority over the lesson and archive panels. Route the drawer to the current course or matching date list and keep a direct Summa jump. Label the audio picker for articles when studying the Summa.
5. Validate guest, signed-in free and paid access against [course acceptance](https://sentio.one/inbox/566). Check [the Aquinas launch scope](https://sentio.one/inbox/623) separately for Catholic Bible publication, daily content and course wording. Billing, purchase restoration, iPhone and Android store builds remain separate acceptance work.

## Phone walkthrough

1. Restore I.2.3, “Whether God exists?” Confirm silence, the correct heading, a visible Home link, and Article 3 selected in Question 2. Reach Courses and return Home without losing the place.
2. Play I.2.3. Open reader Contents and select I.2.1. Verify the header and text show Article 1 while the player remains on Article 3. Repeat paused. Back to Narration must preserve transport. Browse again and use Play from Here to start Article 1.
3. Try I.2.3 → I.2.1 → I.2.2 → I.2.3. Then cross questions, seek, pause, rotate, resize the type and reopen. Verify independent locations, including a detached automatic advance and a deliberately disabled read-along.
4. Check the free boundary from Part I Question 3 into Question 4. Read I.4.1 as a guest. Tapping locked audio should offer the unlock. Check dismissal, a free sample and an unavailable store. Confirm that paid access plays the selected article.
5. Open a dated devotional, Daily Learning and a course lesson. Check the matching archive or lessons, the Summa shortcut, Home, Courses, Listen and the player label. Test a small screen, large type and dark mode.
6. Rerun the Bible safeguards. Use Summary → 22 → 39 → 17 → 22 with entitled access, Genesis 43 → 22 both playing and paused, Enoch 1 → 2 as a guest and the Church Order shortcut with filtering enabled.

## Engineering evidence

- December 13 Android baseline `aae0584`. The Bible changes are `16ac3ae`, `1fcbe8e`, `297b0ef`, `7d58e1d`, `51e1dc9`, `f08b03b` and `4a18744`. Shared service candidate `ea6f1830`.
- Aquinas preparation branch `prep/aquinas-reader-dec15`, code `e11ad61`. Four package test runs passed with 194 shell, 118 reader, 90 player and 142 core tests. Type checks passed for these packages and the CTE host. The new playing and paused cases are in `packages/shell/src/__tests__/listenEverywhere.test.tsx`.
- Live guest catalogue probes returned free audio for I.2.1 through I.2.3 and locked audio for I.4.1 through I.4.3. I.2.1 and I.2.3 each returned their own single-track playlist. Automated coverage does not establish physical-device or store acceptance.
- Before distributing an APK, check preview identity, increasing version code, matching signing certificate, bundle bytes, release source map against the source files, and the remote Drive receipt. Move the prior preview to Archive only after verifying its replacement.

### Local Aquinas preview

Build 3 is a preparation build for Android arm64 and x86-64. The package is `com.cleartexteditions.aquinas.preview`, version `1.0-preview.3`, code 3. Its signing certificate matches the December 13 preview, code 2. The bundled JavaScript matched the Gradle output. Six source files including the navigator, route mapping, reader and playback controller matched the release source map. No device installation or store submission was performed.

Open the working folder in Windows File Explorer.

```text
D:\app-builds\aquinas-reader-prep-dec15
```

The APK is `aquinas-preview-3-e11ad61.apk`. Verify against the included `SHA256SUMS` before transferring it. The preparation build retains the previous Aquinas Listen controls and offer. The new presentation in “Next design work” remains proposed.
