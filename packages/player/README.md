# @libraryofages/player

The listening experience, built to feel like the Audible app. Library of Ages is the first
consumer; any app with chaptered audio can use it.

## Owns
Queue position, play/pause, seek, ±15 s (past the end → next track), the six speeds, the
chapter list with locked tracks, the sleep timer (5/10/15/30/45/60 min with a 5 s fade, or end of
chapter), local-file-first sources through the host's `resolveSource`, progress through a
`ProgressStore` (every 5 s while playing, on pause, on track change, on rate change, on
background, on unmount), a narrator switch that keeps the chapter and rewinds 15 s, and the
mini and full players.

## How it is built
Everything above sits on an `AudioEngine`: `HtmlAudioEngine` (one media element; web and
Jest) and `TrackPlayerEngine` (react-native-track-player 4.1.2: notification and lock-screen
controls, background playback, rate). Metro picks `createEngine.web.ts` on web and
`createEngine.ts` (native) elsewhere. The player logic is proven once on the HTML engine and
again in the playground journey (`apps/playground/e2e/player.spec.mjs`).

## Public surface
`<PlayerProvider theme progressStore resolveSource engineFactory voices onSwitchVoice
onTrackBlocked onPlaylistEnd saveIntervalMs />`, `usePlayer()` → state
(`playlist, index, positionSeconds, durationSeconds, playing, rate, sleepTimer, blockedIndex,
loaded, expanded, fading`) and `load(playlist, start?)`, `play`, `pause`, `toggle`, `seek`,
`jump(±s)`, `setRate`, `cycleRate`, `skipNext`, `skipPrev`, `goTo`, `setSleepTimer`,
`switchPlaylist`, `switchVoice`, `setExpanded`, `close`; `<MiniPlayer theme />`,
`<FullPlayerSheet theme />`, `<ChapterList theme />`; `registerPlaybackService()` for the host's
entry file. `Track.blocked` (kit-core 0.0.3) marks a listed track the player must refuse: it
calls `onTrackBlocked(index)` and never plays it. `onPlaylistEnd` fires once per playlist when
the last track ends (or the last track's clip ends); the host decides what that means.

Optional host controls (all absent = the behaviour above): `onSkipNext(ctx)` / `onSkipPrevious(ctx)` let
the host decide what Next and Previous play (button, lock screen, and a forward skip past the end; Previous
still restarts a track more than 3 s in); autoplay's natural end stays `onPlaylistEnd` / `onEnded`.
`Track.clip {startSeconds, endSeconds}` plays part of a recording (starts at the clip, its end runs the
normal end path, times shown relative to it). `Track.displayTitle` is shown whole, never joined with the
playlist title. `artworkFallbackUrl` is the art used when a track's own art is missing or fails.
`skipForwardSeconds` (default 30) sets the forward icon button; back is 15. `remainingLabel(ctx)` supplies
one remaining-time figure for both players. `notice` floats a host element above the controls without
taking touches around it. `<MiniPlayer showSkipForward />` adds the forward button to the strip.

Coming back after a restart (optional; absent = no record): `nowPlayingStore` (e.g.
`kvNowPlayingStore(kv, '<appKey>:player:now-playing')`) keeps a "now playing" record (`Playlist.ref`, playlist
id, track, seconds, rate, playing) with every listening save. At launch the provider first re-attaches to a
running audio service (`AudioEngine.attach`, reading back its queue and place), else asks `restore(record)`
for the playlist and shows it paused at the saved time; it never plays by itself. A record that cannot be
restored is discarded. A failed engine setup is never cached: the player shows `AUDIO_START_ERROR`
("Audio couldn't start. Tap to try again.") and `retry()` (or Play) sets it up again;
`forceEngineSetupFailures(n)` is a test hook, inert outside development builds and Jest. The engine lives as
long as the provider: a sign-in or progress-sync change never detaches it. Lock-screen jumps are back 15,
forward 30.

## Must never contain
Fetching chapters, sample logic, upsell copy, colours. The host passes exactly the tracks the
user may play. A package may import React, React Native, Expo modules and
`@libraryofages/kit-core` only.

Device-only, not driven in CI: the track-player engine (background playback, the notification
and lock-screen controls, audio focus).
