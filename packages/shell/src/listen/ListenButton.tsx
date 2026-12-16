import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  findNode, firstPlayable, isLeafKind, nextPlayable,
  type Access, type ContentTreeAnswer, type DocumentRef, type Playlist, type TreeListenState, type TreeNode,
} from '@libraryofages/kit-core';
import { AUDIO_START_ERROR, usePlaybackClock, usePlayerOptional } from '@libraryofages/player';
import { isNativeDocumentKind, type CourseAnswer, type Offers } from '../content';
import { NarrationInvitation } from '../EthiopianUnlock';
import { useShell } from '../context';
import { useContinuousPlayback } from '../navigator/ContinuousPlayback';
import { useNavigator, type NavigatorState } from '../navigator/NavigatorProvider';
import { placeNode } from '../navigator/placeMemory';
import { nodeForRoute, routeForNode } from '../navigator/routes';
import { useNavigatorSwitches, type NavigatorSwitches } from '../navigator/switches';
import { documentRoute, type Route } from '../route';

/**
 * Chunk 9c (spec continuous-bible-navigation, behaviour 11): Listen everywhere, the paywall entry. One Listen control for
 * every surface of an app whose config has the `consumer.navigator` block (Home rows, the reader's book, chapter and
 * summary, course lessons, Summa articles, the devotional, Daily Learning, and the dock when no audio is loaded). It is
 * never hidden by reading mode or by entitlement, and a tap always does something:
 *
 * - free or entitled: plays here, from the remembered spot (the verse on screen, or the saved listening place);
 * - locked: opens the existing offer (`showOffer`) and remembers the spot; when a purchase completes (the store's
 *   reconciliation, `billing.revision`) that spot loads and plays;
 * - not narrated: plays the nearest narrated item the API names and says so in one line;
 * - the engine could not be set up (Chunk 9b): "Audio couldn't start. Tap to try again." and the next tap retries.
 *
 * The state comes from the tree's `listen` where the API sends one; elsewhere (daily, courses, documents) the surface
 * derives it from fields already in its answer (`access`, the recording's tracks, `recordedLessons`).
 */

/** What a Listen control starts. */
export type ListenTarget =
  | { kind: 'node'; node: TreeNode; fromPath?: string | null }
  | { kind: 'document'; document: DocumentRef }
  | { kind: 'course'; courseId: string }
  /** The "Beyond the 66" listen: turns the extended switch on, then resumes the extended place or starts at its first item. */
  | { kind: 'extended' }
  /** An edition the reader shows without a tree item (the tree not loaded, or no item for this route). */
  | { kind: 'edition'; workId: string; editionId: string; unit?: string | null; title?: string };

/** The listen state, as the tree sends it (`docs/contracts.md` "Content tree") or as a surface derives it. */
export interface ListenInfo { state: TreeListenState; offerKey?: string | null; nearestId?: string }

export type ListenOutcome =
  | { kind: 'played'; note?: string }
  /** The offer is showing (`note`: the nearest narrated item was locked). */
  | { kind: 'offer'; note?: string }
  /** Nothing to play and nothing to buy: the line says why. */
  | { kind: 'none'; note: string }
  | { kind: 'failed'; note?: string };

export interface ListenOptions {
  /** A state the surface derived (no tree `listen` for this target). */
  info?: ListenInfo;
  /** Open the item as well as playing it (Home rows). */
  follow?: boolean;
  /** After a purchase: never show the offer again; a still-locked item is left alone. */
  quiet?: boolean;
}

/** The listen state of an access verdict (a lesson, a daily part, a course): locked with its offer, else free. */
export function listenFromAccess(access: Access | null | undefined): ListenInfo {
  return access?.state === 'locked' ? { state: 'locked', ...(access.offerKey ? { offerKey: access.offerKey } : {}) } : { state: 'free' };
}

/** A course lesson's state: its access, and not narrated when the course has no recorded lessons (`recordedLessons` 0). */
export function lessonListen(course: { recordedLessons?: number }, lesson: { access: Access; audioMinutes?: number }): ListenInfo {
  if (lesson.access.state === 'locked') return listenFromAccess(lesson.access);
  if (course.recordedLessons === 0 && lesson.audioMinutes === undefined) return { state: 'notNarrated' };
  return { state: 'free' };
}

/**
 * The length a course page shows beside a narrated lesson: the lesson's own minutes when the API sends them, else the
 * course's narrated minutes shared over its recorded lessons when every lesson is recorded. Null when unknown.
 */
export function lessonLengthLabel(course: { recordedLessons?: number; audioMinutes?: number; lessons: unknown[] }, lesson: { audioMinutes?: number }): string | null {
  if (typeof lesson.audioMinutes === 'number' && lesson.audioMinutes > 0) return `Narrated · ${lesson.audioMinutes} min`;
  const recorded = course.recordedLessons;
  if (!recorded || !course.audioMinutes || recorded !== course.lessons.length) return null;
  return `Narrated · about ${Math.max(1, Math.round(course.audioMinutes / recorded))} min`;
}

const notNarratedLine = (title: string | undefined) => `${title ?? 'This'} isn’t narrated yet.`;

/** The narrated item to play instead of `node`: the API's `nearestId`, else the next narrated item under the switches. */
export function nearestNarrated(tree: ContentTreeAnswer, node: TreeNode, sw: NavigatorSwitches | null): TreeNode | null {
  const named = node.listen?.nearestId ? findNode(tree, node.listen.nearestId) : null;
  if (named) return named;
  if (!sw) return null;
  const step = nextPlayable(tree, node.id, sw.treeSwitches, sw.state, { audioOnly: true });
  return step && 'node' in step ? step.node : null;
}

const narrated = (n: TreeNode) => n.listen?.state !== 'notNarrated' && n.playable !== false;

/**
 * Starts a target through the shell's existing playback: continuous playback for tree items (the navigator active), the
 * content API's recording loaded into the one player otherwise. Resolves to what happened; never throws for an answer
 * the server gave (a network failure does throw, and the control says audio couldn't start).
 */
export function useListenPlayback() {
  const s = useShell();
  const nav = useNavigator();
  const switches = useNavigatorSwitches();
  const player = usePlayerOptional();
  const continuous = useContinuousPlayback();
  const latest = useRef({ s, nav, switches, player, continuous });
  latest.current = { s, nav, switches, player, continuous };

  const offerOrNone = useCallback((offers: Offers, quiet: boolean, line: string): ListenOutcome => {
    const key = Object.keys(offers)[0];
    if (!key) return { kind: 'none', note: line };
    if (!quiet) latest.current.s.showOffer(key);
    return { kind: 'offer' };
  }, []);

  const loadAndPlay = useCallback(async (playlist: Playlist, start?: { trackIndex: number; positionSeconds: number }) => {
    const p = latest.current.player!;
    if (p.playlist?.id === playlist.id && p.loaded && !start && p.error !== AUDIO_START_ERROR) { p.play(); return; }
    if (p.playing) p.pause();
    await p.load(playlist, start);
    latest.current.player!.play();
  }, []);

  const playNode = useCallback(async (node: TreeNode, opts: ListenOptions & { fromPath?: string | null }): Promise<ListenOutcome> => {
    const { s: shell, nav: navigator, switches: sw, player: p, continuous: c } = latest.current;
    const tree = navigator?.tree ?? null;
    let heard = node;
    let note: string | undefined;
    if (!narrated(node)) {
      const near = tree ? nearestNarrated(tree, node, sw) : null;
      if (!near || !narrated(near)) return { kind: 'none', note: notNarratedLine(node.displayTitle) };
      heard = near;
      note = `${node.displayTitle} isn’t narrated yet. Playing ${near.displayTitle}.`;
    }
    const opened = heard !== node && routeForNode(heard) ? heard : node;
    const openedRoute = routeForNode(opened);
    const open = () => { if (opts.follow && openedRoute) shell.navigate(openedRoute); };
    if (opts.follow) navigator?.noteOpened(opened);
    const locked: ListenOutcome = { kind: 'offer', ...(note ? { note: notNarratedLine(node.displayTitle) } : {}) };
    if (heard.listen?.state === 'locked') {
      if (opts.quiet) return locked;
      open();
      shell.showOffer(heard.listen.offerKey ?? null);
      return locked;
    }
    if (c && isLeafKind(heard.kind)) {
      const ok = await c.play(heard, { fromPath: heard === node ? opts.fromPath ?? null : null, follow: !!opts.follow });
      if (ok) return { kind: 'played', ...(note ? { note } : {}) };
      return latest.current.continuous?.lastOutcome() === 'offer' ? locked : { kind: 'failed' };
    }
    if (c) {
      // A container (a book, a part): its first item under the switches.
      const ok = await c.play(heard, { follow: !!opts.follow });
      return ok ? { kind: 'played' } : latest.current.continuous?.lastOutcome() === 'offer' ? { kind: 'offer' } : { kind: 'failed' };
    }
    const t = heard.target;
    if (!p || !t?.editionId) { open(); return { kind: 'failed' }; }
    const unit = t.unit ? (t.path ?? t.unit) : null;
    const answer = await shell.content.audio(t.workId, t.editionId, unit);
    shell.rememberOffers(answer.offers);
    if (!answer.playlist.tracks.length) { open(); return offerOrNone(answer.offers, !!opts.quiet, notNarratedLine(heard.displayTitle)); }
    const trackIndex = Math.min(Math.max(0, t.trackIndex ?? 0), answer.playlist.tracks.length - 1);
    await loadAndPlay(answer.playlist, { trackIndex, positionSeconds: heard.clip?.startSeconds ?? 0 });
    open();
    return { kind: 'played', ...(note ? { note } : {}) };
  }, [loadAndPlay, offerOrNone]);

  const playRecording = useCallback(async (read: () => Promise<{ playlist: Playlist; offers: Offers }>, route: Route | null, title: string | undefined, opts: ListenOptions): Promise<ListenOutcome> => {
    const { s: shell, player: p } = latest.current;
    const open = () => { if (opts.follow && route) shell.navigate(route); };
    if (!p) { open(); return { kind: 'failed' }; }
    const answer = await read();
    shell.rememberOffers(answer.offers);
    if (!answer.playlist.tracks.length) { open(); return offerOrNone(answer.offers, !!opts.quiet, notNarratedLine(title)); }
    await loadAndPlay(answer.playlist);
    open();
    return { kind: 'played' };
  }, [loadAndPlay, offerOrNone]);

  const playDocument = useCallback(async (document: DocumentRef, opts: ListenOptions): Promise<ListenOutcome> => {
    const { s: shell, nav: navigator } = latest.current;
    if (document.kind === 'tree') {
      const node = navigator?.tree ? findNode(navigator.tree, document.id) : null;
      return node ? playNode(node, opts) : { kind: 'failed' };
    }
    const route = documentRoute(document);
    if (!isNativeDocumentKind(document.kind)) { if (opts.follow && route) shell.navigate(route); return { kind: 'failed' }; }
    return playRecording(() => shell.content.audioRef(document.kind as Parameters<typeof shell.content.audioRef>[0], document.id), route, undefined, opts);
  }, [playNode, playRecording]);

  const listen = useCallback(async (target: ListenTarget, opts: ListenOptions = {}): Promise<ListenOutcome> => {
    const { s: shell, nav: navigator, switches: sw } = latest.current;
    // A state the surface derived from its own answer (no tree `listen` here).
    if (target.kind !== 'node' && opts.info?.state === 'locked') {
      if (!opts.quiet) shell.showOffer(opts.info.offerKey ?? null);
      return { kind: 'offer' };
    }
    if (target.kind !== 'node' && opts.info?.state === 'notNarrated') {
      return { kind: 'none', note: notNarratedLine(target.kind === 'edition' ? target.title : undefined) };
    }
    if (target.kind === 'node') return playNode(target.node, { ...opts, fromPath: target.fromPath });
    if (target.kind === 'document') return playDocument(target.document, opts);
    if (target.kind === 'edition') {
      const route: Route = { name: 'read', workId: target.workId, editionId: target.editionId, at: null, ...(target.unit ? { unit: target.unit } : {}) };
      return playRecording(() => shell.content.audio(target.workId, target.editionId, target.unit ?? null), route, target.title, opts);
    }
    if (target.kind === 'course') {
      const answer: CourseAnswer = await shell.content.course(target.courseId);
      shell.rememberOffers(answer.offers);
      const lesson = answer.course.lessons[0];
      if (!lesson) { if (opts.follow) shell.navigate({ name: 'course', courseId: target.courseId }); return { kind: 'failed' }; }
      const info = lessonListen(answer.course as { recordedLessons?: number }, lesson);
      return listen({ kind: 'document', document: lesson.document }, { ...opts, info });
    }
    // Beyond the 66: the switch goes on (and stays on), then the extended place resumes or the extended listen starts.
    if (!navigator?.tree || !sw) return { kind: 'failed' };
    await sw.setSwitch('extended', true);
    const state = { ...sw.state, extended: true };
    if (navigator.extendedPlace) return playNode(placeNode(navigator.tree, navigator.extendedPlace), opts);
    let step = firstPlayable(navigator.tree, navigator.tree.root.id, sw.treeSwitches, state, { audioOnly: true });
    for (let guard = 0; step && 'pending' in step && guard < 8; guard++) {
      await navigator.loadNode(step.pending.id);
      const tree = latest.current.nav?.tree;
      if (!tree) return { kind: 'failed' };
      step = firstPlayable(tree, tree.root.id, sw.treeSwitches, state, { audioOnly: true });
    }
    return step && 'node' in step ? playNode(step.node, opts) : { kind: 'failed' };
  }, [playDocument, playNode, playRecording]);

  return { listen };
}

// --- the spot to play after a purchase ------------------------------------------------------------------------------

interface ListenResumeApi {
  /** A Listen tap opened the offer (or could not play): this is the spot to play once a purchase completes. */
  remember(target: ListenTarget): void;
  /** Audio started: nothing to resume. */
  forget(): void;
  /**
   * The line a Listen tap left that must outlive its control (a Home row opens the reader, which shows it): "Genesis 6
   * isn't narrated yet. Playing Genesis · Summary." Cleared after `NOTICE_MS`.
   */
  notice: string | null;
  announce(text: string | null): void;
}
const ListenResumeContext = createContext<ListenResumeApi | null>(null);
export const useListenResume = () => useContext(ListenResumeContext);

/** How long a remembered spot waits for a purchase (the offer sheet, the store, the server's reconciliation). */
export const RESUME_WINDOW_MS = 30 * 60 * 1000;
/** How long the resume waits for the tree to come back with the buyer's new access before using what it has. */
export const RESUME_TREE_WAIT_MS = 5000;
export const NOTICE_MS = 8000;

/**
 * Plays the remembered spot when a purchase completes. The completion event is the existing store reconciliation
 * (`billing.revision`, which also gives the shell a new content client, so every answer is asked again with the new
 * access). A tree item waits for the tree to be answered again; an item still locked after it is left alone (the offer
 * is not shown a second time).
 */
export function ListenResumeProvider({ children }: { children: ReactNode }) {
  const s = useShell();
  const nav = useNavigator();
  const { listen } = useListenPlayback();
  const pending = useRef<{ target: ListenTarget; at: number } | null>(null);
  const revision = s.billing?.revision ?? 0;
  const seen = useRef(revision);
  const [due, setDue] = useState<{ tree: ContentTreeAnswer | null; since: number; force: boolean } | null>(null);
  const tree = nav?.tree ?? null;

  useEffect(() => {
    if (revision === seen.current) return;
    seen.current = revision;
    const p = pending.current;
    if (p && Date.now() - p.at < RESUME_WINDOW_MS) setDue({ tree, since: Date.now(), force: false });
    // `tree` is read at the moment of the purchase on purpose: the resume waits for a newer one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision]);

  useEffect(() => {
    if (!due || due.force || pending.current?.target.kind !== 'node' || !nav?.config) return;
    const timer = setTimeout(() => setDue((d) => (d === due ? { ...d, force: true } : d)), RESUME_TREE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [due, nav?.config]);

  useEffect(() => {
    const p = pending.current;
    if (!due || !p) return;
    let target = p.target;
    if (target.kind === 'node') {
      if (!due.force && tree && tree === due.tree) return; // the tree with the new access is not back yet
      const fresh = tree ? findNode(tree, target.node.id) : null;
      if (fresh) target = { ...target, node: fresh };
      if (target.node.listen?.state === 'locked') { pending.current = null; setDue(null); return; }
    }
    pending.current = null;
    setDue(null);
    void listen(target, { quiet: true }).then((outcome) => {
      if (outcome.kind === 'played') s.closeOffer?.();
    }, () => {});
  }, [due, tree, listen, s]);

  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current); }, []);
  const announce = useCallback((text: string | null) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice(text);
    if (text) noticeTimer.current = setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);
  const remember = useCallback((target: ListenTarget) => { pending.current = { target, at: Date.now() }; }, []);
  const forget = useCallback(() => { pending.current = null; }, []);
  const api = useMemo<ListenResumeApi>(() => ({ remember, forget, notice, announce }), [remember, forget, notice, announce]);
  return <ListenResumeContext.Provider value={api}>{children}</ListenResumeContext.Provider>;
}

// --- the control ------------------------------------------------------------------------------------------------------

export interface ListenActionOptions {
  target: ListenTarget;
  /** The state the surface derived where the API sends no `listen`. */
  info?: ListenInfo;
  /** The player already holds this item: a tap pauses or resumes it. */
  playingHere?: boolean;
  follow?: boolean;
  /** A surface's own start for a case it handles itself (null: the shared rules). */
  override?: () => Promise<ListenOutcome | null>;
}

export interface ListenAction {
  press(): Promise<void>;
  busy: boolean;
  /** "Pause" while this item plays, "Opening…" while it starts, else null (the surface's own label). */
  label: string | null;
  /** One plain line: what played instead, or why nothing could. */
  note: string | null;
  /** "Audio couldn't start. Tap to try again." (the next tap retries). */
  error: string | null;
}

/** The tap rules behind every Listen control (see the module comment). */
export function useListenAction({ target, info, playingHere = false, follow = false, override }: ListenActionOptions): ListenAction {
  const player = usePlayerOptional();
  const clock = usePlaybackClock();
  const { listen } = useListenPlayback();
  const resume = useListenResume();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [tried, setTried] = useState(false);
  const running = useRef(false);
  const latest = useRef({ target, info, playingHere, follow, override, player, tried });
  latest.current = { target, info, playingHere, follow, override, player, tried };

  const press = useCallback(async () => {
    const l = latest.current;
    if (running.current) return;
    // The engine could not be set up after this control's tap: this tap sets it up again and plays (Chunk 9b's retry).
    if (l.player && l.tried && l.player.error === AUDIO_START_ERROR) {
      setFailed(false);
      l.player.markManualControl();
      l.player.retry();
      return;
    }
    if (l.playingHere && l.player) { l.player.markManualControl(); l.player.toggle(); return; }
    running.current = true;
    setBusy(true);
    setNote(null);
    setFailed(false);
    setTried(true);
    try {
      const outcome = (l.override ? await l.override() : null) ?? await listen(l.target, { info: l.info, follow: l.follow });
      // A control that opened another screen hands its line to that screen (the reader shows the shell's notice).
      if (l.follow && 'note' in outcome) resume?.announce(outcome.note ?? null);
      if (outcome.kind === 'played') { resume?.forget(); setNote(outcome.note ?? null); }
      else if (outcome.kind === 'offer') { resume?.remember(l.target); setNote(outcome.note ?? null); }
      else if (outcome.kind === 'none') setNote(outcome.note);
      else { setFailed(true); if (outcome.note) setNote(outcome.note); }
    } catch {
      setFailed(true);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [listen, resume]);

  const engineFailed = tried && player?.error === AUDIO_START_ERROR;
  return {
    press, busy,
    label: busy ? 'Opening…' : playingHere && clock?.playing ? 'Pause' : null,
    note: engineFailed ? null : note,
    error: failed || engineFailed ? AUDIO_START_ERROR : null,
  };
}

export interface ListenButtonProps {
  target: ListenTarget;
  /** The visible label (default "Listen"). */
  label?: string;
  /** Spoken label (default: the visible label). */
  accessibilityLabel?: string;
  /** `hero` and `card`: Home's pills; `dock`: the strip where the mini player sits when no audio is loaded. */
  tone?: 'hero' | 'card' | 'dock';
  testID: string;
  /** The state the surface derived where the API sends no `listen`. */
  info?: ListenInfo;
  playingHere?: boolean;
  /** Open the item too (Home rows: yes; course pages and the dock: play in place). Default: yes for hero and card. */
  follow?: boolean;
  /** The dock's second line (the current item). */
  subtitle?: string | null;
}
export type ListenComponent = ComponentType<ListenButtonProps>;

/** The shared Listen control. Always rendered; never disabled; one tap always does something (see `useListenAction`). */
export function ListenButton({ target, label = 'Listen', accessibilityLabel, tone = 'card', testID, info, playingHere, follow, subtitle }: ListenButtonProps) {
  const { theme, config, route, hostPlatform } = useShell();
  const colors = config.consumer?.colors;
  const action = useListenAction({ target, info, playingHere, follow: follow ?? tone !== 'dock' });
  const hero = tone === 'hero';
  const shown = action.label ?? label;
  const message = action.error ?? action.note;
  const ink = hero ? colors?.hero ?? theme.colors.background : theme.colors.accent;
  if (tone === 'dock') {
    const c = theme.colors;
    if (hostPlatform !== 'web' && config.key === 'ethiopiancanon' && route.name === 'read' && target.kind === 'node' && target.node.playable !== false) {
      const state = target.node.listen?.state;
      return <View testID={`${testID}-strip`}>
        <NarrationInvitation testID={testID} title={target.node.displayTitle} locked={state === 'locked'} free={state === 'free'}
          busy={action.busy} onPress={() => { void action.press(); }} />
        {message ? <Text accessibilityLiveRegion="polite" style={{ color: action.error ? c.danger ?? c.text : c.text, padding: 8 }}>{message}</Text> : null}
      </View>;
    }
    return <View style={[styles.dock, { backgroundColor: c.surface, borderTopColor: c.border }]} testID={`${testID}-strip`}>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? (subtitle ? `${label}: ${subtitle}` : label)}
        accessibilityState={{ busy: action.busy }} testID={testID} onPress={() => { void action.press(); }} style={styles.dockRow}>
        <View style={[styles.dockPlay, { backgroundColor: c.accent }]}>
          <Text accessibilityElementsHidden importantForAccessibility="no" style={{ color: c.background, fontSize: 13 }}>▶</Text>
        </View>
        <View style={styles.dockTitles}>
          <Text style={[styles.label, { color: c.text }]}>{shown}</Text>
          {subtitle ? <Text numberOfLines={1} style={{ color: c.muted, fontSize: 13 }} testID={`${testID}-subtitle`}>{subtitle}</Text> : null}
        </View>
      </Pressable>
      {message ? <Text accessibilityLiveRegion="polite" style={[styles.message, { color: action.error ? c.accent : c.text }]} testID={`${testID}-message`}>{message}</Text> : null}
    </View>;
  }
  return <View style={styles.wrap}>
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={{ busy: action.busy }}
      testID={testID} onPress={() => { void action.press(); }}
      style={[styles.button, hero
        ? { backgroundColor: colors?.gold ?? theme.colors.accent }
        : { borderColor: theme.colors.accent, borderWidth: 1 }]}>
      <Text accessibilityElementsHidden importantForAccessibility="no" style={[styles.icon, { color: ink }]}>▶</Text>
      <Text style={[styles.label, { color: ink }]}>{shown}</Text>
    </Pressable>
    {message ? <Text accessibilityLiveRegion="polite" testID={`${testID}-message`} style={[styles.error, { color: hero ? colors?.ink ?? theme.colors.text : theme.colors.text }]}>
      {message}
    </Text> : null}
  </View>;
}

// --- the dock -----------------------------------------------------------------------------------------------------------

/** What the dock's Listen starts on a route: the reader's item, else the current place, else the first narrated item. */
export function dockTarget(route: Route, nav: NavigatorState, sw: NavigatorSwitches | null): { target: ListenTarget; title: string | null } | null {
  const tree = nav.active ? nav.tree : null;
  if (route.name === 'read') {
    const id = tree ? nodeForRoute(tree, route) : null;
    const node = tree && id ? findNode(tree, id) : null;
    if (node) return { target: { kind: 'node', node, fromPath: route.at }, title: node.displayTitle };
    return { target: { kind: 'edition', workId: route.workId, editionId: route.editionId, unit: route.unit ?? null }, title: null };
  }
  if (route.name === 'document') return { target: { kind: 'document', document: { kind: route.kind, id: route.id } }, title: null };
  if (!tree) return null;
  const current = nav.currentId ? findNode(tree, nav.currentId) : null;
  const place = current && isLeafKind(current.kind) ? current : nav.place ? placeNode(tree, nav.place) : null;
  if (place) return { target: { kind: 'node', node: place }, title: place.displayTitle };
  const step = firstPlayable(tree, tree.root.id, sw?.treeSwitches ?? [], sw?.state ?? {}, { audioOnly: true });
  return step && 'node' in step ? { target: { kind: 'node', node: step.node }, title: step.node.displayTitle } : null;
}

/**
 * The mini player area when no audio is loaded (spec behaviour 11, check 28): a "Listen" entry for the current item, so
 * the area is never blank. Only for an app with the navigator block; with a player session the mini player shows.
 */
export function ListenDock() {
  const s = useShell();
  const nav = useNavigator();
  const sw = useNavigatorSwitches();
  const player = usePlayerOptional();
  if (!nav || !player || (player.playlist && player.loaded)) return null;
  const at = dockTarget(s.route, nav, sw);
  if (!at) return null;
  const key = at.target.kind === 'node' ? at.target.node.id : JSON.stringify(at.target);
  return <ListenButton key={key} tone="dock" target={at.target} subtitle={at.title} testID="listen-dock" />;
}

const styles = StyleSheet.create({
  wrap: { gap: 4, alignItems: 'flex-start' },
  button: { minHeight: 44, minWidth: 44, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 22, paddingHorizontal: 14 },
  icon: { fontSize: 12 },
  label: { fontSize: 14, fontWeight: '700' },
  error: { fontSize: 12 },
  dock: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 6 },
  dockRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  dockPlay: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dockTitles: { flex: 1, minWidth: 0 },
  message: { fontSize: 13, paddingBottom: 4 },
});
