import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, View, useColorScheme, type AppStateStatus } from 'react-native';
import { ENGINE_SOURCE, chapterMarks, chapterVerses, correspondingAnchor, documentHasAnchors, findAnchor, followKey, placeAnnotations, timingTokens, type ReadingPosition } from '@libraryofages/kit-core';
import { AnnotationSheet } from './chrome/AnnotationSheet';
import { bookPercent, formatDuration, locate, narrationIndex, wordOffsets } from './bookMath';
import { buildReaderDocument, themeVariables, type HostMessage } from './document';
import { PageHost as DefaultPageHost } from './host';
import type { PageHostHandle } from './host/types';
import { DEFAULT_LABELS } from './labels';
import type { EditionCarry, ReaderHandle, ReaderLabels, ReaderProps } from './types';
import { documentBlockPaths, type FollowTarget } from './readAlong';
import { GoToSheet } from './chrome/GoToSheet';
import { EditionSheet } from './chrome/EditionSheet';
import { FollowClock } from './FollowClock';
import { BackToNarration } from './chrome/BackToNarration';
import { useChapterHtml } from './useChapterHtml';
import { usePosition } from './usePosition';
import { useReaderSettings } from './useReaderSettings';
import { minutesFor, useReadingSpeed } from './useReadingSpeed';
import { BottomBar } from './chrome/BottomBar';
import { BrowserFooter, Footer, type FooterMode } from './chrome/Footer';
import { ACTION_BAND_HEIGHT, FOOTER_HEIGHT as PHONE_FOOTER_HEIGHT } from './chrome/styles';
import { BROWSER_FOOTER_HEIGHT, BROWSER_TEXT_WIDTH, BrowserContext, keepsArrows } from './chrome/browser';
import { FurthestPrompt } from './chrome/FurthestPrompt';
import { InsertPage } from './chrome/InsertPage';
import { NoticeSlot } from './chrome/NoticeSlot';
import { SettingsSheet } from './chrome/SettingsSheet';
import { TocSheet } from './chrome/TocSheet';
import { TopBar } from './chrome/TopBar';

const LAST_PAGE = 1e9;
const followCommand = (f: FollowTarget) => (f.word !== undefined
  ? { cmd: 'follow' as const, block: f.block, frac: f.frac, word: f.word, ...(f.silent ? { silent: true as const } : {}) }
  : { cmd: 'follow' as const, block: f.block, frac: f.frac });
type Pending = { page?: number; pct?: number; follow?: FollowTarget; anchor?: string; word?: number } | null;
type Sheet = null | 'toc' | 'settings' | 'goto' | 'note' | 'editions';

const elsewhereStayedKey = (bookId: string) => `reader.elsewhere-stayed.${bookId}`;

/** The words of the phone apps: "You reached chapter 9 on another device. Go there?" */
function elsewhereOffer(document: ReaderProps['document'], place: ReadingPosition, here: boolean): { place: ReadingPosition; title: string; goName?: string; here: boolean } {
  if (!here) return { place, here, title: 'You read this on another device more recently.' };
  const title = document.chapters.length > 1 ? document.chapters[place.chapterIndex]?.title?.trim() : undefined;
  if (!title || title.length > 60) return { place, here, title: 'You read this on another device more recently. Go there?' };
  const name = title.replace(/^(Chapter|Article|Question|Canto)(?= \S+$)/, (word) => word.toLowerCase());
  return { place, here, title: `You reached ${name} on another device. Go there?`, goName: `Go to ${name}` };
}

export function furthestDismissedKey(bookId: string): string {
  return `reader.furthest-dismissed.${bookId}`;
}

/**
 * Kindle-feel reader: immersive page host, centre-tap chrome, footer modes, go-to and back,
 * TOC, settings applied live, furthest-position prompt, host insert pages, finish callbacks.
 */
export const Reader = forwardRef<ReaderHandle, ReaderProps>(function Reader(props, ref) {
  const {
    bookId, document, themes, positionStore: positionStoreProp, progressSync = null, settingsStore, furthest = null, title, onBack,
    saveOnOpen = !progressSync, initialAnchor, initialAnchorFrom, onPositionChange, onChapterChange, onChapterEnd, onBookEnd, onSelection, renderNotice, renderLocked, insertPages,
    renderChapterEnd, renderDocumentEnd, beforeStart = null, timeLeftLabel = null, covered = false,
    hostComponent, onSheetChange, insets, onChromeChange, onBrightness, topActions, follow: hostFollow = null, onUserNavigate,
    readAlong = null, verseNumbers = true, goTo: goToProp,
    annotations = null, annotationAudio = null, renderOffer, onAnnotationOpen, onAnnotationLink, onAnnotationsDropped,
    editions = null, editionId = null, onEditionChange, onReveal, browser = false,
  } = props;

  const FOOTER_HEIGHT = browser ? BROWSER_FOOTER_HEIGHT : PHONE_FOOTER_HEIGHT;

  // --- read-along owned by the reader (timing + player clock) ---------------------------------
  const raEnabled = !!readAlong && readAlong.enabled !== false && !!readAlong.timing;
  const raTiming = raEnabled ? readAlong!.timing : null;
  const raPathsGiven = readAlong?.blockPaths;
  const raPaths = useMemo(() => (raTiming ? raPathsGiven ?? documentBlockPaths(document) : []), [raTiming, raPathsGiven, document]);
  const raTokens = useMemo(() => timingTokens(raTiming, raPaths), [raTiming, raPaths]);
  const raClock = readAlong?.clock ?? null;
  const raAvailable = raTokens.length > 0 && !!raClock;
  const [localFollowing, setRaFollowing] = useState(true);
  const raFollowing = readAlong?.following ?? localFollowing;
  const [raTarget, setRaTarget] = useState<FollowTarget | null>(null);
  const playRevision = raClock?.playRevision;
  const lastPlay = useRef(playRevision);
  useEffect(() => {
    if (playRevision === undefined || playRevision === lastPlay.current) return;
    lastPlay.current = playRevision;
    setRaFollowing(true);
  }, [playRevision]);
  useEffect(() => { if (!raAvailable) setRaTarget(null); }, [raAvailable]);
  const raClockRef = useRef(raClock); raClockRef.current = raClock;
  const follow: FollowTarget | null = raAvailable ? (raFollowing ? raTarget : null) : hostFollow;
  const raSuspended = readAlong?.following === undefined && raAvailable && !raFollowing && !!raTarget;

  const followRef = useRef<FollowTarget | null>(follow); followRef.current = follow;
  const onUserNavigateRef = useRef(onUserNavigate); onUserNavigateRef.current = onUserNavigate;
  // Editions (G3c): the anchor the page is in (from the page), and one the reader was sent to and has not moved from since
  // (a jump, or an edition switch). An edition switch carries the held one first: it is the more exact place (a summary
  // section's page can report the section before it).
  const pageAnchor = useRef<string | null>(null);
  const heldAnchor = useRef<string | null>(null);
  const userNavigated = useCallback(() => {
    heldAnchor.current = null;
    if (raClockRef.current) setRaFollowing(false);
    onUserNavigateRef.current?.();
  }, []);
  const topInset = insets?.top ?? 0;
  const bottomInset = insets?.bottom ?? 0;
  const labels: ReaderLabels = useMemo(() => ({ ...DEFAULT_LABELS, ...(props.labels ?? {}) }), [props.labels]);
  const PageHost = hostComponent ?? DefaultPageHost;
  const scheme = useColorScheme();
  const { settings, update: updateSettings, loaded: settingsLoaded } = useReaderSettings(settingsStore);
  // A host that drives the screen's brightness gets the setting; the page then is never dimmed by the overlay.
  const pageSettings = useMemo(() => (onBrightness ? { ...settings, brightness: 1 } : settings), [onBrightness, settings]);
  const onBrightnessRef = useRef(onBrightness); onBrightnessRef.current = onBrightness;
  useEffect(() => { if (settingsLoaded) onBrightnessRef.current?.(settings.brightness); }, [settings.brightness, settingsLoaded]);
  const { wpm, sample } = useReadingSpeed(settingsStore);
  // Progress sync (OA-SYNC) behind its flag: the shared sync keeps the place when the host turns it on.
  const positionStore = useMemo(() => {
    if (progressSync) return progressSync.positionStore();
    if (!positionStoreProp) throw new Error('Reader needs a positionStore, or progressSync when progress sync is on.');
    return positionStoreProp;
  }, [progressSync, positionStoreProp]);
  const { restored, record, flush: flushPosition, moved, markMoved } = usePosition(bookId, positionStore, onPositionChange, props.onPositionError, saveOnOpen);
  // On a website: the account's place for this book when another device saved it and this reader opened or read on elsewhere
  // in the book. It is offered once; until then nothing read here replaces it.
  const [elsewhere, setElsewhere] = useState<{ place: ReadingPosition; shown: boolean } | null>(null);
  const openedBook = useRef(bookId); openedBook.current = bookId;
  const considerElsewhere = useCallback(async () => {
    if (!browser || !progressSync) return;
    const place = await progressSync.placeFromElsewhere(bookId);
    const stayed = place && await settingsStore.get(elsewhereStayedKey(bookId)).catch(() => null);
    if (openedBook.current !== bookId) return;
    if (place && stayed === JSON.stringify(place)) { progressSync.placeSeen(bookId); return; }
    setElsewhere((now) => (place ? now && JSON.stringify(now.place) === JSON.stringify(place) ? now : { place, shown: false } : null));
  }, [browser, progressSync, bookId, settingsStore]);
  const elsewhereRef = useRef(elsewhere); elsewhereRef.current = elsewhere;
  // The reader went on themselves. Once the other place was on screen, what they read from here counts (a new layout does not).
  const readOn = useCallback(() => {
    if (elsewhereRef.current?.shown) { progressSync?.placeSeen(bookId); setElsewhere(null); }
    markMoved();
  }, [progressSync, bookId, markMoved]);
  const narratingRef = useRef(false);
  useEffect(() => {
    if (!progressSync && !browser) return; // a website's guest: the page can go away within the save's delay
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next === 'active') return;
      flushPosition(); void progressSync?.flush();
      // A website's page put aside: if the reader reads on elsewhere meanwhile, coming back shows that place.
      if (browser && moved.current && !narratingRef.current && !elsewhereRef.current && !progressSync?.opensOwnPlace(bookId)) { moved.current = false; linked.current = false; }
    });
    return () => { sub.remove(); flushPosition(); void progressSync?.flush(); };
  }, [progressSync, flushPosition, browser]);
  const chapterCount = document.chapters.length;
  // --- structural anchors (G3a) ---------------------------------------------------------------
  const anchored = useMemo(() => documentHasAnchors(document), [document]);
  const anchorRevision = document.revisionId ?? document.contentRevision ?? bookId;
  const hasVerses = useMemo(() => chapterVerses(document).some((v) => v.length > 0), [document]);
  const showGoTo = goToProp ?? hasVerses;

  const theme = settings.theme === 'system' ? (scheme === 'dark' ? themes.dark : themes.light) : themes[settings.theme];

  const [chapterIndex, setChapterIndex] = useState(0);
  const [page, setPage] = useState(0);
  const [count, setCount] = useState(1);
  const [offsetPct, setOffsetPct] = useState(0);
  const [chrome, setChrome] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [footerMode, setFooterMode] = useState<FooterMode>(0);
  const [backTarget, setBackTarget] = useState<{ chapterIndex: number; page: number } | null>(null);
  const [insert, setInsert] = useState<{ chapter: number; k: number } | null>(null);
  const [started, setStarted] = useState(false);
  const [furthestDismissed, setFurthestDismissed] = useState<string | null | undefined>(undefined);
  const [noteId, setNoteId] = useState<string | null>(null);

  // --- annotations (G3b): placed by anchor, drawn as marks in the page, opened in the note sheet ----------------------
  const placement = useMemo(() => placeAnnotations(document, annotations), [document, annotations]);
  const onDroppedRef = useRef(onAnnotationsDropped); onDroppedRef.current = onAnnotationsDropped;
  useEffect(() => { if (placement.dropped.length) onDroppedRef.current?.(placement.dropped); }, [placement]);
  const openNote = placement.placed.find((p) => p.annotation.id === noteId)?.annotation ?? null;
  const onAnnotationOpenRef = useRef(onAnnotationOpen); onAnnotationOpenRef.current = onAnnotationOpen;
  const showNote = useCallback((id: string): boolean => {
    const hit = placement.placed.find((p) => p.annotation.id === id);
    if (!hit) return false;
    userNavigated();
    setChrome(false);
    setNoteId(id);
    setSheet('note');
    onAnnotationOpenRef.current?.(hit.annotation);
    return true;
  }, [placement, userNavigated]);
  // The open note left the set (a refetch dropped it): close its sheet rather than leave an empty one.
  useEffect(() => { if (sheet === 'note' && !openNote) { setSheet(null); setNoteId(null); } }, [sheet, openNote]);

  // Tell the host when one of the reader's own sheets (text settings, contents) opens or closes: transitions only,
  // and a final `false` on unmount if one was open.
  const onSheetChangeRef = useRef(onSheetChange); onSheetChangeRef.current = onSheetChange;
  const sheetReported = useRef(false);
  const sheetOpen = sheet !== null;
  useEffect(() => {
    if (sheetReported.current === sheetOpen) return;
    sheetReported.current = sheetOpen;
    onSheetChangeRef.current?.(sheetOpen);
  }, [sheetOpen]);
  useEffect(() => () => {
    if (sheetReported.current) { sheetReported.current = false; onSheetChangeRef.current?.(false); }
  }, []);

  // The status bar follows the chrome (a sheet counts as chrome): hidden while reading, as Kindle does.
  const onChromeChangeRef = useRef(onChromeChange); onChromeChangeRef.current = onChromeChange;
  const chromeShown = chrome || sheetOpen;
  useEffect(() => { onChromeChangeRef.current?.(chromeShown); }, [chromeShown]);

  const pending = useRef<Pending>(null);
  const host = useRef<PageHostHandle | null>(null);
  const hostReady = useRef(false);
  const bookEnded = useRef(false);
  const shownInserts = useRef(new Set<number>());
  const lastTurnAt = useRef<number | null>(null);
  const state = useRef({ chapterIndex, page, count, offsetPct });
  state.current = { chapterIndex, page, count, offsetPct };

  const sendTarget = useCallback((t: Pending) => {
    if (t?.anchor !== undefined) host.current?.send({ cmd: 'goToAnchor', path: t.anchor });
    else if (t?.word !== undefined) host.current?.send({ cmd: 'goToWord', word: t.word });
    else if (t?.page !== undefined) host.current?.send({ cmd: 'goTo', page: t.page });
    else if (t?.pct !== undefined) host.current?.send({ cmd: 'goToPct', pct: t.pct });
  }, []);

  const htmlFor = useChapterHtml(document, chapterIndex);
  const marks = useMemo(() => {
    const list = chapterMarks(placement, chapterIndex);
    if (!browser) return list;
    const titles = new Map(placement.placed.map((p) => [p.annotation.id, p.annotation.title]));
    return list.map((m) => ({ ...m, label: `Open annotation: ${titles.get(m.id)}` }));
  }, [placement, chapterIndex, browser]);
  const marksRef = useRef(marks); marksRef.current = marks;
  const marksKey = JSON.stringify(marks);
  // A changed note set (a purchase unlocking notes, a refetch) redraws the marks in place; a chapter's own marks go on 'ready'.
  useEffect(() => { if (hostReady.current) host.current?.send({ cmd: 'marks', marks: marksRef.current }); }, [marksKey]);
  const words = useMemo(() => wordOffsets(document), [document]);

  // --- restore ------------------------------------------------------------------------
  const placeTarget = useCallback((place: ReadingPosition | null | undefined): { chapterIndex: number; target: Pending } | null => {
    // An anchor saved for this revision is restored first: it survives a different font, screen or device.
    const a = place?.anchor && place.anchor.editionRevisionId === anchorRevision ? findAnchor(document, place.anchor.path) : null;
    if (place && a) return { chapterIndex: a.chapterIndex, target: { anchor: place.anchor!.path } };
    if (!place || place.chapterIndex < 0 || place.chapterIndex >= chapterCount) return null;
    return { chapterIndex: place.chapterIndex,
      // A website's readers change size and once had another reader: there how far into the chapter says more than a page number.
      target: !anchored && place.word !== null && place.word !== undefined ? { word: place.word }
        : !browser && place.pageIndex !== null && place.pageIndex !== undefined ? { page: place.pageIndex } : { pct: place.offsetPct } };
  }, [document, anchored, anchorRevision, chapterCount, browser]);
  const arrival = useRef(initialAnchorFrom).current;
  // The host put back its last screen: when the place the store gave was saved decides between the two.
  const restoredAt = arrival?.from === 'restored' && initialAnchor ? arrival.at : null;
  const [placeAt, setPlaceAt] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    if (restoredAt === null) return;
    if (restored === undefined) { setPlaceAt(undefined); return; }
    if (!progressSync || !restored) { setPlaceAt(null); return; }
    let alive = true;
    progressSync.get('reading', bookId).then((r) => { if (alive) setPlaceAt(r?.updatedAt ?? null); }, () => { if (alive) setPlaceAt(null); });
    return () => { alive = false; };
  }, [restoredAt, restored, progressSync, bookId]);
  // Opened on a passage by a link: a late place does not move the reader off it.
  const linked = useRef(false);
  // Still on the passage the host opened: a late place has not taken over.
  const atOpening = useRef(false);
  const latePlace = useRef<ReadingPosition | null>(null);
  useEffect(() => {
    if (started || restored === undefined || !settingsLoaded) return;
    if (restoredAt !== null && placeAt === undefined) return;
    const path = arrival?.from === 'edition' || arrival?.from === 'restored' ? correspondingAnchor(document, initialAnchor)?.path : initialAnchor;
    const opening = path && !(restoredAt !== null && (latePlace.current || (placeAt ?? 0) > restoredAt)) ? findAnchor(document, path) : null;
    if (opening && path) {
      setChapterIndex(opening.chapterIndex);
      heldAnchor.current = path;
      pending.current = { anchor: path };
      atOpening.current = true;
      if (arrival?.from === 'pick') markMoved();
      else linked.current = restoredAt === null;
      void considerElsewhere();
      setStarted(true);
      return;
    }
    // Their own place, while another device's is still to be answered: it opens, and the other one is offered again.
    const own = browser && !!progressSync?.opensOwnPlace(bookId);
    if (own) { linked.current = true; void considerElsewhere(); }
    const at = placeTarget(own ? restored : latePlace.current ?? restored);
    if (at) {
      if (!own && (latePlace.current || browser)) progressSync?.placeSeen(bookId);
      setChapterIndex(at.chapterIndex);
      pending.current = at.target;
    } else if (browser && restored) void considerElsewhere();
    setStarted(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, settingsLoaded, started, chapterCount, placeAt]);

  useEffect(() => {
    let alive = true;
    settingsStore.get(furthestDismissedKey(bookId)).then((v) => { if (alive) setFurthestDismissed(v); }).catch(() => { if (alive) setFurthestDismissed(null); });
    return () => { alive = false; };
  }, [bookId, settingsStore]);

  // --- document per chapter (settings applied live, not by rebuilding) ------------------
  const settingsAtMount = useRef(pageSettings);
  const themeAtMount = useRef(theme);
  const chapterTitle = document.chapters[chapterIndex]?.title;
  const frameTitle = chapterTitle && chapterTitle !== document.title ? `${document.title}, ${chapterTitle}` : document.title;
  const html = useMemo(() => {
    settingsAtMount.current = pageSettings;
    themeAtMount.current = theme;
    return buildReaderDocument({ bodyHtml: htmlFor(chapterIndex), theme, settings: pageSettings, engineSource: ENGINE_SOURCE, verseNumbers, revealLabel: labels.showAnswer, keepHeadings: anchored,
      ...(browser ? { browser: { lang: 'en', title: frameTitle } } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapterIndex, htmlFor, started, verseNumbers, labels.showAnswer, browser, anchored]);

  useEffect(() => {
    if (!hostReady.current) return;
    if (pageSettings === settingsAtMount.current && theme === themeAtMount.current) return;
    host.current?.send({ cmd: 'setSettings', vars: themeVariables(theme, pageSettings) });
    const f = followRef.current;
    if (f && f.chapterIndex === state.current.chapterIndex) host.current?.send(followCommand(f));
  }, [pageSettings, theme]);

  // --- navigation -----------------------------------------------------------------------
  const goChapter = useCallback((index: number, target: Pending) => {
    if (index < 0 || index >= chapterCount) return;
    hostReady.current = false;
    pending.current = target;
    shownInserts.current.delete(index);
    setInsert(null);
    setSheet(null);
    setChapterIndex(index);
    setPage(0);
    setOffsetPct(0);
    onChapterChange?.(index);
  }, [chapterCount, onChapterChange]);

  // A newer place for this book that the sync brings in while it is open: go there unless the reader has moved.
  const openLatePlace = (place: ReadingPosition, asked = false) => {
    if (!asked && (moved.current || linked.current)) { void considerElsewhere(); return; }
    const at = started ? placeTarget(place) : null; // not started: the restore above takes it
    if (!at?.target) { if (started) void considerElsewhere(); return; } // not in this text: they are told
    setElsewhere(null);
    linked.current = false;
    progressSync?.placeSeen(bookId);
    atOpening.current = false;
    if (at.chapterIndex !== state.current.chapterIndex) goChapter(at.chapterIndex, at.target);
    else if (hostReady.current) sendTarget(at.target);
    else pending.current = at.target;
  };
  const openLatePlaceRef = useRef(openLatePlace); openLatePlaceRef.current = openLatePlace;
  useEffect(() => { setElsewhere(null); }, [bookId]);
  // One sync can bring several (the push's answer, then the pull): only the last is the account's place. It is applied after
  // the render, when the chapter on screen is known.
  const [late, setLate] = useState<ReadingPosition | null>(null);
  useEffect(() => progressSync?.subscribe((records) => {
    const last = records.filter((r) => r.kind === 'reading' && r.key === bookId && r.value).pop();
    if (!last) return;
    if (restoredAt !== null && last.updatedAt <= restoredAt) { void considerElsewhere(); return; } // older than what is open: asked, not opened
    latePlace.current = last.value as ReadingPosition;
    setLate(latePlace.current);
  }), [progressSync, bookId, restoredAt, considerElsewhere]);
  useEffect(() => { if (late) openLatePlaceRef.current(late); }, [late]);
  // The sync can also be switched on after the book opened (a session or the server's switch answering late).
  useEffect(() => {
    if (started && progressSync && restored && (restoredAt === null || (placeAt ?? 0) > restoredAt)) openLatePlaceRef.current(restored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, placeAt]);

  const rememberBack = useCallback(() => {
    setBackTarget({ chapterIndex: state.current.chapterIndex, page: state.current.page });
  }, []);

  const jumpTo = useCallback((index: number, offsetPctTarget: number, hideChrome = true) => {
    userNavigated();
    readOn();
    rememberBack();
    if (hideChrome) setChrome(false);
    if (index === state.current.chapterIndex) host.current?.send({ cmd: 'goToPct', pct: offsetPctTarget });
    else goChapter(index, { pct: offsetPctTarget });
  }, [goChapter, rememberBack, userNavigated, readOn]);

  const goToAnchor = useCallback((path: string, options?: { fromRoute?: 'link' | 'pick' }): boolean => {
    const hit = findAnchor(document, path);
    if (!hit) return false;
    if (options?.fromRoute === 'link') linked.current = atOpening.current = true;
    else { if (!options?.fromRoute) userNavigated(); readOn(); }
    rememberBack();
    setChrome(false);
    setSheet(null);
    heldAnchor.current = path;
    if (hit.chapterIndex !== state.current.chapterIndex) goChapter(hit.chapterIndex, { anchor: path });
    else if (hostReady.current) host.current?.send({ cmd: 'goToAnchor', path });
    else pending.current = { anchor: path }; // this chapter is still loading: applied on 'ready'
    return true;
  }, [document, goChapter, rememberBack, userNavigated, readOn]);

  const advanceChapter = useCallback(() => {
    const i = state.current.chapterIndex;
    onChapterEnd?.(i);
    readOn(); // read to its end: a one-page book too
    if (i + 1 < chapterCount) {
      setBackTarget(null);
      goChapter(i + 1, { page: 0 });
    } else if (!bookEnded.current) {
      bookEnded.current = true;
      onBookEnd?.();
    }
  }, [chapterCount, goChapter, onChapterEnd, onBookEnd, readOn]);

  const crossForward = useCallback(() => {
    setChrome(false);
    setSheet(null);
    const i = state.current.chapterIndex;
    const pages = insertPages?.(i) ?? [];
    if (pages.length > 0 && !shownInserts.current.has(i)) {
      setInsert({ chapter: i, k: 0 });
      return;
    }
    advanceChapter();
  }, [advanceChapter, insertPages]);

  const crossBack = useCallback(() => {
    setChrome(false);
    setSheet(null);
    const i = state.current.chapterIndex;
    if (i > 0) { readOn(); setBackTarget(null); goChapter(i - 1, { page: LAST_PAGE }); }
  }, [goChapter, readOn]);

  const turn = useCallback((direction: 'next' | 'prev') => {
    userNavigated();
    setChrome(false);
    setSheet(null);
    const { page: p, count: n } = state.current;
    if (direction === 'next') { if (p >= n - 1) crossForward(); else { readOn(); host.current?.send({ cmd: 'next' }); } }
    else if (p <= 0) crossBack(); else { readOn(); host.current?.send({ cmd: 'prev' }); }
  }, [crossBack, crossForward, userNavigated, readOn]);

  // --- editions (G3c): switch in place, keep the place by anchor ---------------------------------------------------
  const showEditions = !!editions && editions.length > 1 && !!onEditionChange;
  const onEditionChangeRef = useRef(onEditionChange); onEditionChangeRef.current = onEditionChange;
  const [carrying, setCarrying] = useState<(EditionCarry & { target: string }) | null>(null);
  const [landing, setLanding] = useState<{ anchor: string | null; held: string | null; n: number } | null>(null);
  const pickEdition = useCallback((id: string) => {
    setSheet(null);
    setChrome(false);
    if (id === editionId) return;
    const c: EditionCarry = { path: anchored ? heldAnchor.current ?? pageAnchor.current : null, chapterIndex: state.current.chapterIndex,
      ...(atOpening.current && !moved.current ? { unsaved: true, ...(!linked.current && restoredAt !== null ? { restoredAt } : {}) } : {}) };
    setCarrying({ ...c, target: id });
    onEditionChangeRef.current?.(id, c);
  }, [anchored, editionId]);
  // The host passed the other edition's document: open it at the carried place (same path, enclosing, or within), else
  // at the same chapter position's start. Resolved during render, so the page host loads the new edition once, already
  // on the right chapter. The carried path stays held, so switching back without moving returns to it.
  const [shownDocument, setShownDocument] = useState(document);
  if (shownDocument !== document) {
    setShownDocument(document);
    // Only the asked-for edition's document lands the carried place. Any other document change (a refetch, the host
    // refusing the switch) drops the carry instead of jumping to it later.
    if (carrying && editionId !== carrying.target) setCarrying(null);
    if (carrying && editionId === carrying.target) {
      const hit = correspondingAnchor(document, carrying.path);
      setCarrying(null);
      setInsert(null);
      setBackTarget(null);
      setPage(0);
      setOffsetPct(0);
      setChapterIndex(hit ? hit.chapterIndex : Math.max(0, Math.min(carrying.chapterIndex, document.chapters.length - 1)));
      setLanding({ anchor: hit ? hit.path : null, held: hit ? carrying.path : null, n: (landing?.n ?? 0) + 1 });
    }
  }
  useEffect(() => {
    if (!landing) return;
    hostReady.current = false;
    pageAnchor.current = null;
    heldAnchor.current = landing.held;
    pending.current = landing.anchor ? { anchor: landing.anchor } : { page: 0 };
  }, [landing]);

  // --- read-along -------------------------------------------------------------------------
  // The host owns following: while it passes a target the reader shows that block (changing chapter if it
  // must); a reader's own page turn is reported through onUserNavigate and the host decides to stop passing one.
  const followBucket = follow ? followKey(follow) : null;
  // Listening is reading, so its page is saved; a paused recording moves nobody.
  const narrating = started && !!follow && (raAvailable ? !!raClock?.playing : true);
  narratingRef.current = narrating;
  useEffect(() => { if (narrating) markMoved(); }, [narrating, markMoved]);
  useEffect(() => {
    if (!started) return;
    const f = followRef.current;
    if (!f) { if (hostReady.current) host.current?.send({ cmd: 'follow', block: null }); return; }
    heldAnchor.current = null; // the narration moves the page: its place, not an old jump, is the one to keep
    if (f.chapterIndex < 0 || f.chapterIndex >= chapterCount) return;
    if (f.chapterIndex !== state.current.chapterIndex) { setBackTarget(null); goChapter(f.chapterIndex, { follow: f }); return; }
    if (hostReady.current) host.current?.send(followCommand(f));
  }, [followBucket, started, chapterCount, goChapter]);

  // --- host messages --------------------------------------------------------------------
  const handleMessage = useCallback((m: HostMessage) => {
    switch (m.type) {
      case 'ready': {
        hostReady.current = true;
        const t = pending.current;
        pending.current = null;
        if (marksRef.current.length) host.current?.send({ cmd: 'marks', marks: marksRef.current });
        sendTarget(t);
        if (pageSettings !== settingsAtMount.current || theme !== themeAtMount.current) host.current?.send({ cmd: 'setSettings', vars: themeVariables(theme, pageSettings) });
        // The latest target, not the one the chapter change was asked with: narration moved on while it loaded.
        const f = followRef.current;
        if (f && f.chapterIndex === state.current.chapterIndex) host.current?.send(followCommand(f));
        break;
      }
      case 'page': {
        // Layout can report the chapter's first page before the host applies a pending anchor.
        if (!hostReady.current && (pending.current?.anchor !== undefined || pending.current?.word !== undefined)) break;
        const prev = state.current;
        const now = Date.now();
        if (m.page === prev.page + 1 && m.count === prev.count && lastTurnAt.current !== null) {
          sample((document.chapters[prev.chapterIndex]?.wordCount ?? 0) / Math.max(m.count, 1), (now - lastTurnAt.current) / 1000);
        }
        lastTurnAt.current = now;
        if (m.user && m.page !== prev.page) { userNavigated(); readOn(); }
        setPage(m.page);
        setCount(m.count);
        setOffsetPct(m.offsetPct);
        pageAnchor.current = m.anchor ?? null;
        // Structured text: the position keeps the anchor the page is in (LOA's plain text keeps the page's first word).
        record(anchored
          ? { chapterIndex: prev.chapterIndex, offsetPct: m.offsetPct, pageIndex: m.page, anchor: m.anchor ? { editionRevisionId: anchorRevision, path: m.anchor } : null }
          : { chapterIndex: prev.chapterIndex, offsetPct: m.offsetPct, pageIndex: m.page, ...(m.word === undefined ? {} : { word: m.word }) });
        break;
      }
      case 'tap':
        if (m.zone === 'center') { setChrome((c) => !c); setSheet(null); }
        else { setChrome(false); setSheet(null); }
        break;
      case 'edge':
        userNavigated();
        if (m.direction === 'next') crossForward(); else crossBack();
        break;
      case 'key':
        turn(m.key === 'ArrowRight' ? 'next' : 'prev');
        break;
      case 'selection':
        onSelection?.(m.action, m.text);
        break;
      case 'note':
        if (typeof m.id === 'string') showNote(m.id);
        break;
      case 'reveal':
        if (typeof m.path === 'string' && m.path) onReveal?.(m.path, m.user === true);
        break;
      case 'error':
        break;
      default:
        break;
    }
  }, [anchored, anchorRevision, crossBack, crossForward, document, markMoved, sendTarget, onSelection, record, sample, pageSettings, theme, turn, userNavigated, showNote, onReveal]);
  const handleMessageRef = useRef(handleMessage);
  handleMessageRef.current = handleMessage;
  const onMessage = useCallback((m: HostMessage) => { handleMessageRef.current(m); }, []);

  // The host may re-register its handle on re-render; readiness is reset only by a chapter change.
  const hostRef = useCallback((h: PageHostHandle | null) => { if (h) host.current = h; }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (browser && (e.altKey || e.ctrlKey || e.metaKey || keepsArrows(e.target))) return;
      if (browser && e.key === 'Escape') setChrome(false);
      if (e.key === 'ArrowRight') { e.preventDefault(); turn('next'); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); turn('prev'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [turn, browser]);

  // --- handle ---------------------------------------------------------------------------
  useImperativeHandle(ref, () => ({
    followNarration: () => setRaFollowing(true),
    goToChapter: (index, pct = 0) => jumpTo(index, pct),
    goToAnchor,
    hasMoved: () => moved.current,
    goToPct: (bookPct) => { const t = locate(document, bookPct); jumpTo(t.chapterIndex, t.offsetPct); },
    toggleChrome: () => setChrome((c) => !c),
    openAnnotation: showNote,
    closeAnnotation: () => {
      setSheet(current => current === 'note' ? null : current);
      setNoteId(null);
    },
    revealAnswer: (path) => {
      const hit = findAnchor(document, path);
      if (!hit || hit.chapterIndex !== state.current.chapterIndex || !hostReady.current || !host.current) return false;
      host.current.send({ cmd: 'reveal', path });
      return true;
    },
    onVolumeKey: (direction) => { if (settings.volumeKeysTurnPages) turn(direction === 'down' ? 'next' : 'prev'); },
  }), [document, goToAnchor, jumpTo, settings.volumeKeysTurnPages, turn, showNote]);

  // --- derived text ---------------------------------------------------------------------
  const chapter = document.chapters[chapterIndex];
  // "% read" follows the shared position: while the narration drives the reader it is the spoken word's place (it moves
  // while listening, the page or not); otherwise the page's (Chunk 9b).
  const narrationPct = useMemo(() => narrationIndex(raTokens), [raTokens]);
  const listenedPct = raAvailable && raFollowing && raTarget ? narrationPct(raTarget) : null;
  const bookPct = listenedPct !== null && raTarget
    ? bookPercent(document, raTarget.chapterIndex, listenedPct)
    : bookPercent(document, chapterIndex, offsetPct);
  const wordsPerPage = (chapter?.wordCount ?? 0) / Math.max(count, 1);
  const pagesLeft = Math.max(0, count - page - 1);
  const chapterMinutes = minutesFor(pagesLeft * wordsPerPage, wpm);
  const bookMinutes = minutesFor(pagesLeft * wordsPerPage + (words.total - (words.before[chapterIndex] ?? 0) - (chapter?.wordCount ?? 0)), wpm);
  // Kindle's footer: time left in the book by default; a tap cycles to the chapter, then the page. Percent stays on the right.
  const footerText = footerMode === 0
    ? timeLeftLabel ?? `${formatDuration(bookMinutes, labels)} ${labels.leftInBook}`
    : footerMode === 1
      ? `${formatDuration(chapterMinutes, labels)} ${labels.leftInChapter}`
      : `${page + 1} of ${count} ${labels.inChapter}`;

  const describe = useCallback((pct: number) => {
    const t = locate(document, pct);
    if (t.chapterIndex === state.current.chapterIndex) {
      const p = state.current.count <= 1 ? 1 : Math.round((t.offsetPct / 100) * (state.current.count - 1)) + 1;
      return `${labels.chapter} ${t.chapterIndex + 1} · ${labels.page} ${p}`;
    }
    return `${labels.chapter} ${t.chapterIndex + 1} · ${t.offsetPct}%`;
  }, [document, labels]);

  // Keep the saved-place prompt out of a narration session so it cannot cover Back to narration.
  const furthestBeyond = !raAvailable && !follow && !!furthest && started && furthestDismissed !== undefined
    && (furthest.chapterIndex > chapterIndex || (furthest.chapterIndex === chapterIndex && furthest.offsetPct > offsetPct + 2))
    && furthestDismissed !== JSON.stringify([furthest.chapterIndex, furthest.offsetPct]);

  const dismissFurthest = useCallback(() => {
    if (!furthest) return;
    const v = JSON.stringify([furthest.chapterIndex, furthest.offsetPct]);
    setFurthestDismissed(v);
    void settingsStore.set(furthestDismissedKey(bookId), v);
  }, [bookId, furthest, settingsStore]);

  const locked = renderLocked?.();
  // Never over the text while the narration plays, and not before the reader does something of their own.
  const offering = browser && started && !!elsewhere && (elsewhere.shown || moved.current || !!progressSync?.opensOwnPlace(bookId)) && !narrating && !insert && !sheet && !covered && !locked;
  const offered = offering ? elsewhereOffer(document, elsewhere.place, !!placeTarget(elsewhere.place)) : null;
  useEffect(() => {
    if (!offering) return;
    setElsewhere((now) => (now && !now.shown ? { ...now, shown: true } : now));
  }, [offering]);
  // End-of-chapter and end-of-document actions live in a band between the page and the footer, kept free on every page
  // (so pagination never changes and nothing covers text). The Back to narration pill uses the same band.
  const band = renderChapterEnd || renderDocumentEnd ? ACTION_BAND_HEIGHT : 0;
  const onLastPage = started && page >= count - 1;
  const lastChapter = chapterIndex >= chapterCount - 1;
  const endAction = !onLastPage || insert || sheet ? null
    : lastChapter && renderDocumentEnd ? renderDocumentEnd()
      : renderChapterEnd?.(chapterIndex) ?? null;
  const insertNodes = insert ? (insertPages?.(insert.chapter) ?? []) : [];
  const insertForward = () => {
    if (!insert) return;
    if (insert.k + 1 < insertNodes.length) setInsert({ chapter: insert.chapter, k: insert.k + 1 });
    else { shownInserts.current.add(insert.chapter); setInsert(null); advanceChapter(); }
  };
  const insertBackward = () => { if (insert && insert.k > 0) setInsert({ chapter: insert.chapter, k: insert.k - 1 }); else setInsert(null); };
  // Nothing follows: the last page of the last chapter, unless a host page still waits after it.
  const atEnd = started && page >= count - 1 && lastChapter && (!insertPages?.(chapterIndex)?.length || shownInserts.current.has(chapterIndex));
  // The first page of the first chapter, once the saved place has been restored.
  const before = started && !insert && page <= 0 && chapterIndex <= 0 ? beforeStart : null;
  const footer = { theme, percent: `${bookPct}%`, bottomInset, onCycle: () => setFooterMode((m) => ((m + 1) % 3) as FooterMode) };
  const pageHost = <PageHost key={`${bookId}:${landing?.n ?? 0}:${chapterIndex}`} html={html} onMessage={onMessage} hostRef={hostRef} onSelection={onSelection}
    {...(browser ? { title: frameTitle } : {})} />;

  return (
    <BrowserContext.Provider value={browser}>
    <View style={[styles.root, { backgroundColor: theme.colors.background }]} testID="reader" {...(browser ? {} : { accessibilityState: { expanded: chrome } })}>
      {started && !locked ? (
        <View style={[styles.host, { top: topInset, bottom: bottomInset + FOOTER_HEIGHT + band }]} testID="reader-host-slot">
          {browser ? <View style={styles.column} testID="reader-text-column">{pageHost}</View> : pageHost}
        </View>
      ) : null}
      {locked ? <View style={styles.host} testID="reader-locked">{locked}</View> : null}

      {insert && insertNodes[insert.k] ? (
        <InsertPage
          onForward={insertForward}
          onBackward={insertBackward}
          bottom={bottomInset}
        >
          {insertNodes[insert.k]}
        </InsertPage>
      ) : null}

      {browser ? (locked ? null : <BrowserFooter {...footer} text={footerText}
        onPrevious={insert ? insertBackward : page > 0 || chapterIndex > 0 ? () => turn('prev') : before ? before.open : null}
        {...(before ? { previousLabel: before.label } : {})}
        onNext={insert ? insertForward : atEnd ? null : () => turn('next')} />)
        : !insert ? <Footer {...footer} text={footerText} /> : null}

      {chrome && !insert ? (
        <>
          <TopBar theme={theme} title={title ?? document.title} labels={labels} onBack={onBack} onToc={() => setSheet('toc')} onGoTo={showGoTo ? () => setSheet('goto') : undefined} onEditions={showEditions ? () => setSheet('editions') : undefined} onSettings={() => setSheet('settings')} topInset={topInset} actions={topActions} />
          <NoticeSlot>{renderNotice?.()}</NoticeSlot>
          <BottomBar
            theme={theme}
            bookPct={bookPct}
            describe={describe}
            bottomInset={bottomInset}
            onJump={(pct) => { const t = locate(document, pct); jumpTo(t.chapterIndex, t.offsetPct, false); }}
            backLabel={backTarget ? `${labels.backTo} ${labels.chapter} ${backTarget.chapterIndex + 1} · ${labels.page} ${backTarget.page + 1}` : null}
            onBack={() => {
              if (!backTarget) return;
              const t = backTarget;
              markMoved();
              setBackTarget(null);
              if (t.chapterIndex === state.current.chapterIndex) host.current?.send({ cmd: 'goTo', page: t.page });
              else goChapter(t.chapterIndex, { page: t.page });
            }}
          />
        </>
      ) : null}

      {raAvailable && raClock ? <FollowClock tokens={raTokens} clock={raClock} onTarget={setRaTarget} /> : null}
      {endAction && !(raSuspended && !insert && !sheet) && !chrome ? (
        <View style={[styles.band, { bottom: bottomInset + FOOTER_HEIGHT, height: band }]} testID="reader-end-action" pointerEvents="box-none">{endAction}</View>
      ) : null}
      {raSuspended && !insert && !sheet ? (
        <BackToNarration theme={theme} label={labels.backToNarration} bottom={bottomInset + FOOTER_HEIGHT + (band ? (band - 44) / 2 : 12)} onPress={() => setRaFollowing(true)} />
      ) : null}

      {furthestBeyond && !insert && furthest ? (
        <FurthestPrompt
          theme={theme}
          title={labels.furthestTitle}
          body={labels.furthestBody}
          goLabel={labels.go}
          dismissLabel={labels.dismiss}
          onGo={() => { dismissFurthest(); jumpTo(furthest.chapterIndex, furthest.offsetPct); }}
          onDismiss={dismissFurthest}
        />
      ) : null}

      {offered ? (
        <View style={styles.offer} pointerEvents="box-none" accessibilityLiveRegion="polite">
          <FurthestPrompt theme={theme} title={offered.title} goLabel={labels.go} goName={offered.goName} dismissLabel={labels.dismiss}
            onGo={offered.here ? () => { userNavigated(); openLatePlaceRef.current(offered.place, true); } : undefined}
            onDismiss={() => {
              void settingsStore.set(elsewhereStayedKey(bookId), JSON.stringify(offered.place)).catch(() => {});
              progressSync?.placeSeen(bookId);
              setElsewhere(null);
              moved.current = false; // the page they stay on is their place now
              markMoved();
            }} />
        </View>
      ) : null}

      {sheet === 'toc' ? (
        <TocSheet theme={theme} document={document} currentIndex={chapterIndex} backMatterLabel={labels.backMatter} title={labels.contents} closeLabel={labels.close} onPick={(i) => jumpTo(i, 0)} onPickAnchor={goToAnchor} onClose={() => setSheet(null)} bottomInset={bottomInset} />
      ) : null}
      {sheet === 'goto' ? (
        <GoToSheet theme={theme} document={document} currentIndex={chapterIndex} labels={labels} onPickChapter={(i) => jumpTo(i, 0)} onPickAnchor={goToAnchor} onClose={() => setSheet(null)} bottomInset={bottomInset} />
      ) : null}
      {sheet === 'editions' && showEditions ? (
        <EditionSheet theme={theme} editions={editions!} currentId={editionId} labels={labels} onPick={pickEdition} onClose={() => setSheet(null)} bottomInset={bottomInset} />
      ) : null}
      {sheet === 'note' && openNote ? (
        <AnnotationSheet key={openNote.id} theme={theme} annotation={openNote} labels={labels} audio={annotationAudio}
          renderOffer={renderOffer} onOpenLink={onAnnotationLink}
          onClose={() => { setSheet(null); setNoteId(null); }} bottomInset={bottomInset} />
      ) : null}
      {sheet === 'settings' ? (
        <SettingsSheet theme={theme} settings={settings} labels={labels} onChange={updateSettings} onClose={() => setSheet(null)} bottomInset={bottomInset} />
      ) : null}
    </View>
    </BrowserContext.Provider>
  );
});

const styles = StyleSheet.create({
  offer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: BROWSER_FOOTER_HEIGHT - 36 },
  root: { flex: 1, overflow: 'hidden' },
  column: { flex: 1, width: '100%', maxWidth: BROWSER_TEXT_WIDTH, alignSelf: 'center' },
  host: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  band: { position: 'absolute', left: 0, right: 0, paddingHorizontal: 16, justifyContent: 'center' },
});
