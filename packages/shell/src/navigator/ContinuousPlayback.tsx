import { firstOpening } from './firstOpening';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  findNode, indexTree, isLeafKind, nextPlayable, pathTo, previousPlayable, timeLeft,
  type ContentTreeAnswer, type Playlist, type SequenceStep, type SwitchState, type Theme, type Timing, type TreeNode,
} from '@libraryofages/kit-core';
import { usePlayer } from '@libraryofages/player';
import type { AudioAnswer } from '../content';
import { useShell } from '../context';
import { useNavigator } from './NavigatorProvider';
import { useNavigatorSwitches } from './switches';
import { usePlayerHostBridge, type PlayerHostHooks } from './playerBridge';
import { nodeForRoute, routeForNode } from './routes';

/**
 * Continuous Bible navigation, Chunk 9: one continuous listen over the content tree. Where the app's navigator block turns
 * `continuousPlay` on and the tree loaded, this replaces `NativeCanonPlayback`'s plan: playing an item loads its
 * edition's recording at the item's track (with its clip, display title and art), and every way of moving on (Next, the
 * lock screen's Next, the end of a clip, the natural end of a track, Previous) asks the tree (`nextPlayable` /
 * `previousPlayable`, audio only) under the menu switches, never the playlist index. Crossing into another book shows a
 * short "Now playing <book>" notice; with Extended canon only on, the player shows an "Extended canon" label with ×.
 * One time-left figure (kit-core `timeLeft`) feeds the mini player, the full player and the reader.
 *
 * Everything here is inert (no player props, `useContinuousPlayback()` null) until the navigator is active with
 * `continuousPlay`; then the app behaves exactly as before for every other build.
 */
type PlayOptions = { fromPath?: string | null; follow?: boolean; preserveTransport?: boolean; fromReader?: boolean; preserveFollow?: boolean; automatic?: boolean };

export interface ContinuousPlaybackApi {
  /** The tree item the player is on, when the player holds one of this controller's recordings. */
  nodeId: string | null;
  loading: boolean;
  error: string | null;
  /**
   * Play a tree item (a menu tap, Listen, Home). A container plays its first item under the switches; a greyed item plays
   * as tapped (the switches only govern what follows). `fromPath` starts at that verse when the narration has timing.
   * A locked item opens the offer instead. Resolves to whether audio started.
   */
  play(item: TreeNode | string, opts?: PlayOptions): Promise<boolean>;
  /** The next playable item after the current one (Next). `state` overrides the switches (a switch just turned on). */
  next(opts?: { state?: SwitchState }): Promise<boolean>;
  previous(): Promise<boolean>;
  /** One figure for a place: "29 min left in Genesis" (the player's time when it is on that item, else from its start). */
  timeLeftLabel(nodeId: string | null): string | null;
  narrationPath: string | null;
  reconnect(): void;
  extendedOn: boolean;
  turnOffExtended(): void;
  /**
   * How the last `play` ended (Chunk 9c, the shared Listen button): `played`, `offer` (locked audio: the offer is showing)
   * or `error` (the reason is in `error`). Null before any play.
   */
  lastOutcome(): 'played' | 'offer' | 'error' | null;
}

const ContinuousContext = createContext<ContinuousPlaybackApi | null>(null);

export function useContinuousPlayback(): ContinuousPlaybackApi | null {
  return useContext(ContinuousContext);
}

/** Words per minute for items without audio (the reader's starting estimate; one figure everywhere). */
export const READING_WPM = 230;
export const BOUNDARY_NOTICE_MS = 3000;

/** The book an item belongs to (Aquinas: its question), for the boundary notice and the time-left label. */
export function scopeOf(tree: ContentTreeAnswer, nodeId: string): TreeNode | null {
  const chain = pathTo(tree, nodeId).slice(0, -1).reverse();
  return chain.find((n) => n.kind === 'book') ?? chain.find((n) => n.kind === 'question') ?? chain.find((n) => n.kind === 'part') ?? chain[0] ?? null;
}
const scopeName = (n: TreeNode) => (n.kind === 'book' || n.kind === 'part' ? n.title : n.displayTitle);
/** The time-left figure's scope: the one `timeLeft` sums over (book, else part, else parent). */
function sumScopeOf(tree: ContentTreeAnswer, nodeId: string): TreeNode | null {
  const chain = pathTo(tree, nodeId).slice(0, -1).reverse();
  return chain.find((n) => n.kind === 'book') ?? chain.find((n) => n.kind === 'part') ?? chain[0] ?? null;
}

export function formatLeft(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (seconds < 60) return 'less than a minute';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${minutes} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "29 min left in Genesis"; time worked out from words is labelled as reading time. */
export function timeLeftText(tree: ContentTreeAnswer, nodeId: string, seconds: number | null, switches: Parameters<typeof timeLeft>[2], state: SwitchState): string | null {
  if (!findNode(tree, nodeId)) return null;
  const left = timeLeft(tree, { nodeId, seconds }, switches, state, { wordsPerMinute: READING_WPM });
  const scope = sumScopeOf(tree, nodeId);
  const where = scope && scope.id !== tree.root.id ? ` in ${scopeName(scope)}` : '';
  return left.basis === 'audio' ? `${formatLeft(left.seconds)} left${where}` : `${formatLeft(left.seconds)} of reading left${where}`;
}

/** The unit an item's recording is asked for: an Aquinas article is addressed as the unit (spec Deviations). */
const unitOf = (n: TreeNode) => (n.target?.unit ? n.target.path ?? n.target.unit : null);
const recordingKey = (n: TreeNode) => `${n.target?.workId}|${n.target?.editionId}|${unitOf(n) ?? ''}`;
const sameClip = (a?: { startSeconds: number; endSeconds: number } | null, b?: { startSeconds: number; endSeconds: number } | null) =>
  (!a && !b) || (!!a && !!b && a.startSeconds === b.startSeconds && a.endSeconds === b.endSeconds);

/** The leaves that share an item's recording (same work, edition and unit), outside refId shortcuts. */
function recordingLeaves(tree: ContentTreeAnswer, n: TreeNode): TreeNode[] {
  const key = recordingKey(n);
  return indexTree(tree).leaves.filter((l) => !l.refId && l.target?.editionId && recordingKey(l) === key);
}

/** The edition's recording with each track titled and illustrated from its tree item, and this item's clip applied. */
export function decoratePlaylist(tree: ContentTreeAnswer, playlist: Playlist, node: TreeNode, fallbackArt: string | null): Playlist {
  const own = node.target?.trackIndex ?? 0;
  const leaves = recordingLeaves(tree, node);
  const tracks = playlist.tracks.map((t, i) => {
    const item = i === own ? node : leaves.find((l) => l.kind !== 'extract' && (l.target?.trackIndex ?? null) === i) ?? null;
    const art = item?.artworkUrl ?? t.artworkUrl;
    const fallback = t.artworkFallbackUrl ?? fallbackArt ?? undefined;
    return {
      ...t,
      ...(item ? { displayTitle: item.displayTitle } : {}),
      ...(art ? { artworkUrl: art } : {}),
      ...(fallback ? { artworkFallbackUrl: fallback } : {}),
      clip: i === own ? node.clip ?? null : null,
    };
  });
  return { ...playlist, tracks, ref: { ...(playlist.ref ?? {}), nodeId: node.id } };
}

/** The seconds a verse (or a finer anchor) starts at in a timing; null when it has none. */
export function secondsAtPath(timing: Timing | null, path: string): number | null {
  if (!timing) return null;
  const hit = (p: string) => p === path || p.startsWith(`${path}:`);
  if (timing.granularity === 'word') { const t = timing.tokens.find((w) => hit(w[3])); return t ? t[1] : null; }
  const c = timing.cues.find((q) => hit(q[2]));
  return c ? c[0] : null;
}
/** The verse spoken at `seconds` (the last anchor started by then). */
export function pathAtSeconds(timing: Timing | null, seconds: number): string | null {
  if (!timing) return null;
  let found: string | null = null;
  if (timing.granularity === 'word') { for (const w of timing.tokens) { if (w[1] > seconds) break; found = w[3]; } }
  else for (const c of timing.cues) { if (c[0] > seconds) break; found = c[2]; }
  return found;
}

type Owned = { nodeId: string; playlistId: string; trackIndex: number; unit: string | null };

export function ContinuousPlaybackProvider({ children }: { children: ReactNode }) {
  const s = useShell();
  const player = usePlayer();
  const nav = useNavigator();
  const sw = useNavigatorSwitches();
  const bridge = usePlayerHostBridge();
  const active = !!nav?.active && !!nav.config.continuousPlay && !!sw && !!nav.tree;
  const latest = useRef({ s, player, nav, sw });
  latest.current = { s, player, nav, sw };

  const owned = useRef<Owned | null>(null);
  const recordings = useRef(new Map<string, Promise<AudioAnswer>>());
  const timings = useRef(new Map<string, Promise<Timing | null>>());
  const generation = useRef(0);
  const pending = useRef<Promise<boolean> | null>(null);
  const mounted = useRef(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const outcome = useRef<'played' | 'offer' | 'error' | null>(null);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (noticeTimer.current) clearTimeout(noticeTimer.current); }; }, []);
  // A new content client (another account, a purchase) answers with that viewer's access: ask again.
  useEffect(() => { recordings.current = new Map(); timings.current = new Map(); }, [s.content]);

  const recording = useCallback((n: TreeNode) => {
    const key = recordingKey(n);
    let hit = recordings.current.get(key);
    if (!hit) {
      hit = latest.current.s.content.audio(n.target!.workId, n.target!.editionId!, unitOf(n));
      hit.catch(() => { if (recordings.current.get(key) === hit) recordings.current.delete(key); });
      recordings.current.set(key, hit);
    }
    return hit;
  }, []);
  const timingFor = useCallback((n: TreeNode) => {
    const key = `${recordingKey(n)}#${n.target?.trackIndex ?? 0}`;
    let hit = timings.current.get(key);
    if (!hit) {
      hit = latest.current.s.content.timing(n.target!.workId, n.target!.editionId!, n.target?.trackIndex ?? 0, unitOf(n)).catch(() => null);
      timings.current.set(key, hit);
    }
    return hit;
  }, []);

  /** The tree item the player is on, when the player holds one of our recordings (its `ref.nodeId`); else null. */
  const currentNodeId = useCallback((): string | null => {
    const { player: p, nav: n } = latest.current;
    const tree = n?.tree;
    const pl = p.playlist;
    if (!tree || !pl) return null;
    const refId = pl.ref?.nodeId;
    const refNode = typeof refId === 'string' ? findNode(tree, refId) : null;
    if (!refNode?.target) return null;
    const o = owned.current;
    if (o && o.playlistId === pl.id && o.trackIndex === p.index && (o.unit ?? null) === ((pl.ref?.unit as string | undefined) ?? null)) return o.nodeId;
    if ((refNode.target.trackIndex ?? 0) === p.index) return refNode.id;
    // Moved inside the recording (or restored after a restart at another track): the item narrated by that track.
    const onTrack = recordingLeaves(tree, refNode).filter((l) => (l.target?.trackIndex ?? null) === p.index);
    const clipped = !!pl.tracks[p.index]?.clip;
    const pick = (clipped ? onTrack.find((l) => l.kind === 'extract') : undefined) ?? onTrack.find((l) => l.kind !== 'extract') ?? onTrack[0];
    return pick?.id ?? null;
  }, []);

  const showBoundary = useCallback((tree: ContentTreeAnswer, from: string | null, to: string) => {
    if (!from) return;
    const a = scopeOf(tree, from);
    const b = scopeOf(tree, to);
    if (!b || a?.id === b.id) return;
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice(scopeName(b));
    noticeTimer.current = setTimeout(() => { if (mounted.current) setNotice(null); }, BOUNDARY_NOTICE_MS);
  }, []);

  /** Resolve a step, loading unloaded containers (Aquinas questions) on the way. */
  const resolveStep = useCallback(async (ask: (tree: ContentTreeAnswer) => SequenceStep | null): Promise<{ tree: ContentTreeAnswer; node: TreeNode } | null> => {
    let tree = latest.current.nav?.tree ?? null;
    for (let guard = 0; tree && guard < 8; guard++) {
      const step = ask(tree);
      if (!step) return null;
      if ('node' in step) return { tree, node: step.node };
      tree = await latest.current.nav!.loadNode(step.pending.id);
    }
    return null;
  }, []);

  const followRoute = useCallback((tree: ContentTreeAnswer, from: string | null, to: TreeNode, force: boolean) => {
    const { s: shell } = latest.current;
    const route = routeForNode(to);
    if (!route) return;
    const showing = shell.route.name === 'read' ? nodeForRoute(tree, shell.route) : null;
    const reading = shell.route.name === 'read';
    if (!force && (latest.current.nav?.sync !== 'following' || !shell.config.features.readAlong)) return;
    if (!force && !(reading && showing && from && sameDocument(tree, showing, from))) return;
    const now = shell.route;
    if (now.name === 'read' && route.name === 'read' && now.workId === route.workId && now.editionId === route.editionId
      && (now.unit ?? null) === (route.unit ?? null) && showing === to.id) return;
    shell.navigate(route, reading ? { replace: true } : undefined);
  }, []);

  const { playRevision, resumeFromPlayer } = player;
  const lastPlay = useRef(playRevision);
  useEffect(() => {
    if (playRevision === lastPlay.current) return;
    lastPlay.current = playRevision;
    if (!resumeFromPlayer) return;
    const { s: shell, nav: navigator } = latest.current;
    if (!shell.config.features.readAlong || shell.route.name !== 'read' || !navigator?.tree) return;
    const id = currentNodeId();
    const node = id ? findNode(navigator.tree, id) : null;
    if (node) followRoute(navigator.tree, null, node, true);
  }, [playRevision, resumeFromPlayer, currentNodeId, followRoute]);

  const start = useCallback(async (node: TreeNode, tree: ContentTreeAnswer, ticket: number, opts: PlayOptions = {}): Promise<boolean> => {
    const stale = () => !mounted.current || ticket !== generation.current;
    if (stale()) return false;
    const { s: shell, player: p } = latest.current;
    if (!node.target?.editionId) return false;
    const from = currentNodeId();
    outcome.current = 'error';
    if (node.listen?.state === 'locked') {
      // The paywall entry: never silence. The next item is locked: stop here and show the offer.
      if (p.playing) p.pause();
      outcome.current = 'offer';
      shell.showOffer(node.listen.offerKey ?? null);
      return false;
    }
    if (node.playable === false) {
      if (opts.preserveTransport || opts.fromReader) p.pause();
      setError('This text has no narration yet.');
      return false;
    }
    let answer: AudioAnswer;
    try { answer = await recording(node); } catch { setError('Could not load this recording. Try again.'); return false; }
    if (stale()) return false;
    shell.rememberOffers(answer.offers);
    const index = node.target.trackIndex ?? 0;
    const track = answer.playlist.tracks[index];
    if (!track) { if (opts.preserveTransport || opts.fromReader) p.pause(); setError('No recording is available for this selection.'); return false; }
    if (track.blocked || track.access?.state === 'locked') {
      if (p.playing) p.pause();
      outcome.current = 'offer';
      shell.showOffer(track.access?.offerKey ?? node.listen?.offerKey ?? Object.keys(answer.offers)[0] ?? null);
      return false;
    }
    const fallback = tree.artworkFallbackUrl ?? shell.consumerArtwork ?? null;
    const playlist = decoratePlaylist(tree, answer.playlist, node, fallback);
    const clipStart = node.clip?.startSeconds ?? 0;
    let at = clipStart;
    if (opts.fromPath && opts.fromPath !== node.target.path) {
      const seconds = secondsAtPath(await timingFor(node), opts.fromPath);
      if (seconds !== null && (!node.clip || (seconds >= node.clip.startSeconds && seconds < node.clip.endSeconds))) at = seconds;
    }
    if (stale()) return false;
    const current = latest.current.player;
    const shouldPlay = !opts.preserveTransport || current.playing;
    const loaded = current.playlist;
    const unit = unitOf(node);
    const sameRecording = !!loaded && loaded.id === playlist.id && loaded.tracks.length === playlist.tracks.length
      && ((loaded.ref?.unit as string | undefined) ?? null) === unit && sameClip(loaded.tracks[index]?.clip, playlist.tracks[index]?.clip);
    owned.current = { nodeId: node.id, playlistId: playlist.id, trackIndex: index, unit };
    if (sameRecording) { if (opts.automatic) current.goTo(index, at, { automatic: true }); else current.goTo(index, at); }
    else {
      if (current.playing) current.pause();
      await current.load(playlist, { trackIndex: index, positionSeconds: at });
      if (stale()) return false;
    }
    setError(null);
    outcome.current = 'played';
    if (shouldPlay) latest.current.player.play({ preserveFollow: opts.preserveTransport || opts.preserveFollow });
    showBoundary(tree, from, node.id);
    if (!opts.fromReader) followRoute(tree, from, node, !!opts.follow);
    return true;
  }, [currentNodeId, followRoute, recording, showBoundary, timingFor]);

  // Serialize native loads. Superseded fetches cannot seek, start or redirect the reader.
  const run = useCallback((work: (ticket: number) => Promise<boolean>, automatic = false) => {
    if (automatic && pending.current) return Promise.resolve(false);
    const ticket = ++generation.current;
    setLoading(true);
    const task = (pending.current ?? Promise.resolve(false)).then(() =>
      mounted.current && ticket === generation.current ? work(ticket) : false
    ).catch(() => {
      if (mounted.current && ticket === generation.current) setError('Could not load the next recording.');
      return false;
    }).finally(() => {
      if (ticket === generation.current) {
        pending.current = null;
        if (mounted.current) setLoading(false);
      }
    });
    pending.current = task;
    return task;
  }, []);

  const play = useCallback<ContinuousPlaybackApi['play']>((item, opts = {}) => run(async ticket => {
    outcome.current = 'error';
    const tree = latest.current.nav?.tree;
    const sws = latest.current.sw;
    if (!tree || !sws) return false;
    let node = typeof item === 'string' ? findNode(tree, item) : item;
    if (node?.refId) node = findNode(tree, node.refId) ?? node;
    if (!node) return false;
    if (!isLeafKind(node.kind)) {
      const id = node.id;
      const got = await resolveStep((t) => firstOpening(t, id, sws.treeSwitches, sws.state, { audioOnly: true }));
      if (!got) return false;
      return start(got.node, got.tree, ticket, opts);
    }
    return start(node, tree, ticket, opts);
  }), [resolveStep, run, start]);

  const step = useCallback((direction: 'next' | 'previous', override?: SwitchState, automatic = false) => run(async ticket => {
    const sws = latest.current.sw;
    const from = currentNodeId();
    if (!sws || !from) return false;
    const state = override ?? sws.state;
    const got = await resolveStep((t) => (direction === 'next' ? nextPlayable : previousPlayable)(t, from, sws.treeSwitches, state, { audioOnly: true }));
    if (!got) {
      // The end of the tree: stop, the place kept.
      if (direction === 'next' && latest.current.player.playing) latest.current.player.pause();
      return false;
    }
    return start(got.node, got.tree, ticket, { preserveFollow: true, automatic });
  }, automatic), [currentNodeId, resolveStep, run, start]);

  const next = useCallback<ContinuousPlaybackApi['next']>((opts) => step('next', opts?.state), [step]);
  const previous = useCallback(() => step('previous'), [step]);

  // A restored player (after the app was killed) holds our recording with `ref.nodeId`: it is ours again, so Next and
  // autoplay keep crossing books, and the menu opens there.
  const playingId = active ? currentNodeId() : null;
  useEffect(() => {
    if (!playingId) return;
    const pl = latest.current.player.playlist;
    if (pl && !owned.current) owned.current = { nodeId: playingId, playlistId: pl.id, trackIndex: latest.current.player.index, unit: (pl.ref?.unit as string | undefined) ?? null };

  }, [playingId]);

  const [spoken, setSpoken] = useState<{ id: string; timing: Timing | null } | null>(null);
  useEffect(() => {
    const node = playingId && nav?.tree ? findNode(nav.tree, playingId) : null;
    if (!node?.target) return;
    let live = true;
    void timingFor(node).then(timing => { if (live) setSpoken({ id: node.id, timing }); });
    return () => { live = false; };
  }, [playingId, nav?.tree, timingFor, s.content]);
  const narrationPath = spoken && spoken.id === playingId ? pathAtSeconds(spoken.timing, player.positionSeconds) : null;
  const reconnect = useCallback(() => {
    const { nav, s } = latest.current;
    const id = currentNodeId();
    const node = id && nav?.tree ? findNode(nav.tree, id) : null;
    const route = node && routeForNode(node);
    if (!nav || !route || route.name !== 'read') return;
    nav.setSync('following');
    s.navigate(narrationPath ? { ...route, at: narrationPath } : route, { replace: true });
  }, [currentNodeId, narrationPath]);

  const extendedOn = !!sw?.switches.some((x) => x.id === 'extended') && sw?.state.extended === true;
  const turnOffExtended = useCallback(() => { void latest.current.sw?.setSwitch('extended', false); }, []);

  /** The figure for an item; `position` is the player's absolute time when the player is on it. */
  const labelAt = useCallback((nodeId: string | null, position: number | null): string | null => {
    const tree = latest.current.nav?.tree;
    const sws = latest.current.sw;
    if (!tree || !sws || !nodeId) return null;
    const node = findNode(tree, nodeId);
    if (!node || !isLeafKind(node.kind)) return null;
    const seconds = position === null ? null : Math.max(0, position - (node.clip?.startSeconds ?? 0));
    return timeLeftText(tree, nodeId, seconds, sws.treeSwitches, sws.state);
  }, []);
  const timeLeftLabel = useCallback((nodeId: string | null): string | null =>
    labelAt(nodeId, nodeId && currentNodeId() === nodeId ? latest.current.player.positionSeconds : null), [currentNodeId, labelAt]);

  // --- the player's host hooks -------------------------------------------------------------------------------------
  const theme = s.theme;
  const expanded = player.expanded;
  const noticeNode = useMemo(() => {
    const label = expanded && extendedOn ? <ExtendedLabel theme={theme} onOff={turnOffExtended} /> : null;
    const toast = notice ? <BoundaryNotice theme={theme} title={notice} /> : null;
    return label || toast ? <View style={styles.noticeStack} pointerEvents="box-none">{label}{toast}</View> : null;
  }, [expanded, extendedOn, notice, theme, turnOffExtended]);
  const fallbackArt = nav?.tree?.artworkFallbackUrl ?? s.consumerArtwork ?? undefined;
  const switchesKey = sw ? JSON.stringify(sw.state) : '';
  useEffect(() => {
    if (!bridge) return;
    if (!active) { bridge(null); return; }
    const hooks: PlayerHostHooks = {
      onSkipNext: (ctx) => {
        if (currentNodeId()) { void step('next'); return; }
        const p = latest.current.player;
        if (p.playlist && ctx.index + 1 < p.playlist.tracks.length) p.goTo(ctx.index + 1);
      },
      onSkipPrevious: (ctx) => {
        if (currentNodeId()) { void step('previous'); return; }
        latest.current.player.goTo(Math.max(0, ctx.index - 1));
      },
      onTrackEnd: () => {
        if (!currentNodeId()) return false;
        // Decided after the player's own end handling has run (the engine's events come in one burst).
        void Promise.resolve().then(() => step('next', undefined, true));
        return true;
      },
      remainingLabel: (ctx) => { const id = currentNodeId(); return id ? labelAt(id, ctx.positionSeconds) : null; },
      notice: noticeNode,
      ...(fallbackArt ? { artworkFallbackUrl: fallbackArt } : {}),
    };
    bridge(hooks);
    // `switchesKey`: a new function whenever the switches change, so the player works the figure out again.
  }, [active, bridge, currentNodeId, fallbackArt, noticeNode, step, switchesKey, labelAt]);
  useEffect(() => () => { bridge?.(null); }, [bridge]);


  const lastOutcome = useCallback(() => outcome.current, []);
  const value = useMemo<ContinuousPlaybackApi | null>(() => (active ? {
    nodeId: playingId, loading, error, play, next, previous, timeLeftLabel, narrationPath, reconnect, extendedOn, turnOffExtended, lastOutcome,
  } : null), [active, playingId, loading, error, play, next, previous, timeLeftLabel, narrationPath, reconnect, extendedOn, turnOffExtended, lastOutcome]);
  return <ContinuousContext.Provider value={value}>{children}</ContinuousContext.Provider>;
}

function sameDocument(tree: ContentTreeAnswer, a: string, b: string): boolean {
  const x = findNode(tree, a);
  const y = findNode(tree, b);
  return !!x?.target && !!y?.target && recordingKey(x) === recordingKey(y);
}

/** "Now playing Exodus": brief, non-blocking (it takes no touches). */
export function BoundaryNotice({ theme, title }: { theme: Theme; title: string }) {
  return <View pointerEvents="none" accessibilityLiveRegion="polite" testID="continuous-notice"
    style={[styles.toast, { backgroundColor: theme.colors.text }]}>
    <Text style={{ color: theme.colors.background, fontSize: 15 }} testID="continuous-notice-text">
      {'Now playing '}<Text style={{ fontWeight: '700', color: theme.colors.accent }}>{title}</Text>
    </Text>
  </View>;
}

/** The small "Extended canon" label; its × turns the switch off in one tap. */
export function ExtendedLabel({ theme, onOff, testID = 'extended-label' }: { theme: Theme; onOff(): void; testID?: string }) {
  const c = theme.colors;
  return <View style={[styles.chip, { borderColor: c.border, backgroundColor: c.surface }]} testID={testID}>
    <Text style={{ color: c.accent, fontWeight: '700', fontSize: 13 }}>Extended canon</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Turn off Extended canon only" onPress={onOff} hitSlop={10}
      testID={`${testID}-off`} style={styles.chipX}>
      <Text style={{ color: c.accent, fontSize: 15 }}>×</Text>
    </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  noticeStack: { alignItems: 'center', gap: 6 },
  toast: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: 14, maxWidth: '92%' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 12, paddingRight: 6, minHeight: 32, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  chipX: { minWidth: 28, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
});
