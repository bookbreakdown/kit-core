/**
 * Course lessons in the paged reader (one-app G3d, chunk 3d.1), on the real lessons (fixtures read-only, guest GETs
 * 2026-12-01): EC Foundation lesson 1 (narrated, with its Check yourself questions and answers) and Learn Aquinas "The Angelic
 * Doctor on Angels" lesson 1 (three review questions, sources, readings) with lesson 2 locked.
 */
import { createRef, useEffect } from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { courseBookDocument, type BookDocument, type PlaybackClock, type PositionStore, type Timing } from '@libraryofages/kit-core';
import { Reader } from '../Reader';
import { cssString, type HostCommand, type HostMessage } from '../document';
import { chapterBlockPaths } from '../markdown';
import type { PageHostHandle, PageHostProps } from '../host/types';
import type { ReaderHandle, ReaderThemes, SettingsStore } from '../types';
import { aqCourse, aqLesson, ecCourse, ecLesson, fixture, type AqLesson, type EcLesson, type EcLessonAudio } from '../../../kit-core/fixtures/courses/adapter';

const ecL1 = ecLesson(fixture('courses/ec-foundation-l1.json') as EcLesson, fixture('courses/ec-foundation-l1-audio.json') as EcLessonAudio);
const foundation = courseBookDocument(ecCourse('foundation', 'Foundation', [ecL1], 'course-foundation'));
const angels = courseBookDocument(aqCourse('course-aquinas-angels', 'The Angelic Doctor on Angels',
  [aqLesson(fixture('courses/aq-angels-l1.json') as AqLesson), aqLesson(fixture('courses/aq-angels-l2.json') as AqLesson)], { state: 'preview' }));

const hostApi: { onMessage: ((m: HostMessage) => void) | null; sent: HostCommand[]; html: string[] } = { onMessage: null, sent: [], html: [] };
function FakeHost({ onMessage, hostRef, html }: PageHostProps) {
  hostApi.onMessage = onMessage;
  if (hostApi.html[hostApi.html.length - 1] !== html) hostApi.html.push(html);
  useEffect(() => {
    const handle: PageHostHandle = { send: (cmd) => { hostApi.sent.push(cmd as HostCommand); } };
    hostRef?.(handle);
    return () => { hostRef?.(null); };
  }, [hostRef]);
  return <Text testID="fake-host">host</Text>;
}
const settingsStore: SettingsStore = { get: async () => null, set: async () => {} };
const positions: PositionStore = { load: async () => null, save: async () => {} };
const theme = (name: string) => ({ name, colors: { background: `bg-${name}`, text: `t-${name}`, muted: `m-${name}`, accent: `a-${name}`, surface: `s-${name}`, border: `b-${name}`, ornament: `o-${name}` }, fonts: { serif: 'serif', sans: 'sans' } });
const themes: ReaderThemes = { light: theme('light'), sepia: theme('sepia'), dark: theme('dark') };
const msg = (m: HostMessage) => act(() => { hostApi.onMessage?.(m); });
const page = () => hostApi.html[hostApi.html.length - 1];
const last = (cmd: HostCommand['cmd']) => [...hostApi.sent].reverse().find((c) => c.cmd === cmd);

function mount(document: BookDocument, extra: Record<string, unknown> = {}) {
  const props = { bookId: document.title, document, themes, positionStore: positions, settingsStore, hostComponent: FakeHost, ...extra };
  const utils = render(<Reader {...props} />);
  return { ...utils, props };
}
async function ready() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  msg({ type: 'ready' });
}
beforeEach(() => { hostApi.onMessage = null; hostApi.sent = []; hostApi.html = []; });

describe('EC Foundation lesson 1 in the reader', () => {
  test('the page holds the real lesson: title, sections, each question with its answer covered, the sources; every block at its path', async () => {
    mount(foundation);
    await ready();
    const html = page();
    expect(html).toContain(`<h1 data-path="L1.0" class="text-3xl font-bold text-center mt-8 mb-6">It's Not Just a Bible With Extra Books</h1>`);
    expect(html).toContain('<h2 data-path="L1.3" class="text-2xl font-bold text-center mt-8 mb-4">Begin with a collection</h2>');
    expect(html).toContain('<p data-role="question" data-path="L1.19" class="mb-4">1. What three questions should be kept separate when assessing an English Ethiopian Bible?</p>');
    expect(html).toContain('<p data-role="answer" data-path="L1.23" class="mb-4">Which books are included, which source or textual form each English book follows');
    expect(html).toContain('<p data-path="L1.src1" class="mb-4">Jude 14-15, King James Version.</p>');
    expect(html).toContain('<strong>Learning goal:</strong> Distinguish a church');
    // The answer is covered by a box with the host's words until it is tapped.
    expect(html).toContain('#column > [data-role="answer"]:not(.shown)::before { content: "Show answer";');
    expect(chapterBlockPaths(foundation.chapters[0].markdown).filter((p) => /^L1\.(19|23|20|24|21|25)$/.test(p))).toEqual(['L1.19', 'L1.23', 'L1.20', 'L1.24', 'L1.21', 'L1.25']);
  });

  test('a reveal in the page reaches the host as the answer\'s path; the host\'s label is drawn on the cover', async () => {
    const onReveal = jest.fn();
    mount(foundation, { onReveal, labels: { showAnswer: 'Tap for the answer' } });
    await ready();
    expect(page()).toContain('content: "Tap for the answer";');
    msg({ type: 'reveal', path: 'L1.23', user: true });
    expect(onReveal).toHaveBeenCalledWith('L1.23', true);
    // A tap on a covered answer is the page's: it is not a tap zone, so the chrome stays hidden and no page turns.
    expect(last('next')).toBeUndefined();
    expect(last('prev')).toBeUndefined();
  });

  test('read-along on the lesson recording: when the narration reaches answer 1, the page is told to follow that block (it uncovers it)', async () => {
    jest.useFakeTimers();
    try {
      const timing: Timing = { v: 2, granularity: 'word', revisionId: foundation.revisionId ?? 'fixture', audioSha256: 'a'.repeat(64),
        tokens: [['Which', 10, 11, 'L1.23', 0]] };
      const clock: PlaybackClock = { positionSeconds: 10.5, playing: true, rate: 1 };
      mount(foundation, { readAlong: { timing, clock } });
      await ready();
      act(() => { jest.advanceTimersByTime(100); });
      const block = chapterBlockPaths(foundation.chapters[0].markdown).indexOf('L1.23');
      expect(last('follow')).toEqual(expect.objectContaining({ cmd: 'follow', block, word: 0 }));
    } finally {
      jest.useRealTimers();
    }
  });

  test('review: a host restores a revealed answer through the handle; only an answer on the page shown, after ready', async () => {
    const ref = createRef<ReaderHandle>();
    mount(foundation, { ref });
    expect(ref.current!.revealAnswer('L1.23')).toBe(false); // the page is not ready yet
    await ready();
    expect(ref.current!.revealAnswer('L1.23')).toBe(true);
    expect(last('reveal')).toEqual({ cmd: 'reveal', path: 'L1.23' });
    expect(ref.current!.revealAnswer('L9.9')).toBe(false);
  });

  test('review: a label can never end the CSS string (quotes, backslashes, line and form feeds, </style>)', () => {
    expect(cssString('a"b\\c\fd\ne</style>')).toBe('"a\\"b\\\\c d e\\3c /style>"');
  });

  test('the contents tree lists the lesson and its sections; a section opens at its anchor', async () => {
    const view = mount(foundation);
    await ready();
    msg({ type: 'tap', zone: 'center' });
    fireEvent.press(view.getByTestId('reader-toc-button'));
    expect(view.getByTestId('reader-toc-group-L1')).toBeTruthy();
    fireEvent.press(view.getByTestId('reader-toc-node-L1.18'));
    expect(last('goToAnchor')).toEqual({ cmd: 'goToAnchor', path: 'L1.18' });
  });
});

describe('Learn Aquinas: The Angelic Doctor on Angels in the reader', () => {
  test('lesson 1: italic spans, the review questions and their covered answers, sources and readings', async () => {
    mount(angels);
    await ready();
    const html = page();
    expect(html).toContain('<h1 data-path="L1.0" class="text-3xl font-bold text-center mt-8 mb-6">Why angels belong in the Summa</h1>');
    expect(html).toContain('<h2 data-path="L1.4" class="text-2xl font-bold text-center mt-8 mb-4">A creature without a body</h2>');
    expect(html).toContain('<p data-role="question" data-path="L1.q2" class="mb-4">2. If an angel has no matter, what keeps it from being pure act like God?</p>');
    expect(html).toMatch(/<p data-role="answer" data-path="L1\.q2\.a1" class="mb-4">[^<]+/);
    expect(html).toContain('<p data-path="L1.src1" class="mb-4"><em>Summa Theologiae</em> I, q. 50, a. 1: whether an angel is altogether incorporeal');
    expect(html).toContain('<p data-path="L1.rd1" class="mb-4"><em>ST I, q. 50, a. 1</em>: Whether an angel is altogether incorporeal?</p>');
    expect(html).not.toMatch(/\{[.#v]|\\\*/);
  });

  test('Contents opens the review questions at their anchor; lesson 2 shows only its title and the server\'s locked notice', async () => {
    const view = mount(angels);
    await ready();
    msg({ type: 'tap', zone: 'center' });
    fireEvent.press(view.getByTestId('reader-toc-button'));
    fireEvent.press(view.getByTestId('reader-toc-node-L1.questions'));
    expect(last('goToAnchor')).toEqual({ cmd: 'goToAnchor', path: 'L1.questions' });
    if (!view.queryByTestId('reader-toc-button')) msg({ type: 'tap', zone: 'center' });
    fireEvent.press(view.getByTestId('reader-toc-button'));
    fireEvent.press(view.getByTestId('reader-toc-node-L2'));
    await waitFor(() => expect(page()).toContain('data-path="L2.0"'));
    expect(page()).toContain('<p class="hold mb-4" data-hold="L2.rest" data-path="L2.rest">Included with Learn Thomas Aquinas</p>');
    expect(page()).not.toContain('<p data-role="question"');
  });
});
