import { useState } from 'react';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { parseContentTree, parseTreeNodeAnswer, withLoadedNode, type ContentTreeAnswer, type SwitchState, type TreeNode } from '@libraryofages/kit-core';
import { readerThemes, parseVerticalConfig } from '../config';
import { TreeNavigator, type TreeNavigatorSwitch } from '../navigator/TreeNavigator';

/**
 * Chunk 8 (spec continuous-bible-navigation, M1–M5, M13–M15): the fly-out over the real `/toc` answers (trimmed from the
 * local API stage: Genesis, Exodus, Samuel, 2 Chronicles, Kufale, Esther, 1 Meqabyan, Psalms, Daniel; the Summa's First
 * Part with questions 1–4 and 27–28).
 *
 * One edit to the recorded EC answer: the four books holding an extract (2 Chronicles, Esther, Psalms, Daniel) do not
 * carry `shared66` on the book node. The stage API sends it there (openshelf EcToc::book / part), and kit-core applies a
 * skipsFlag from any ancestor, so with the real answer "Extended canon only" greys those books and skips their extracts
 * (behaviour 8). Their summaries and chapters carry `shared66` on each leaf, so dropping it from the book is the fix the
 * API needs; this fixture is the answer after that fix.
 */
const EC_TREE = parseContentTree(require('./fixtures/ec-toc.json'));
const AQ_TREE = parseContentTree(require('./fixtures/aq-toc.json'));
const node = (id: string) => parseTreeNodeAnswer(require(`./fixtures/aq-toc-node-${id}.json`));
const theme = readerThemes(parseVerticalConfig(require('./fixtures/ec.vertical.json'))).light;
const EC_SWITCHES: TreeNavigatorSwitch[] = [
  { id: 'summaries', label: 'Skip summaries', skipsFlag: 'summary' },
  { id: 'extended', label: 'Extended canon only', skipsFlag: 'shared66', includesFlag: 'extendedOnly' },
];

function Harness({ tree: initial, currentId, switches = EC_SWITCHES, state: initialState = {}, onOpen, onClose, onLoad, rootTitle }: {
  tree: ContentTreeAnswer; currentId?: string; switches?: TreeNavigatorSwitch[]; state?: SwitchState;
  onOpen: jest.Mock; onClose: jest.Mock; onLoad?: jest.Mock; rootTitle?: string;
}) {
  const [tree, setTree] = useState(initial);
  const [state, setState] = useState<SwitchState>(initialState);
  return <TreeNavigator tree={tree} currentId={currentId} switches={switches} switchState={state} theme={theme} rootTitle={rootTitle}
    onToggleSwitch={(id, on) => setState((s) => ({ ...s, [id]: on }))} onOpen={onOpen} onClose={onClose}
    loadNode={async (id) => { onLoad?.(id); const loaded = node(id); setTree((t) => withLoadedNode(t, loaded)); }} />;
}

function setup(props: Partial<Parameters<typeof Harness>[0]> = {}) {
  const onOpen = jest.fn();
  const onClose = jest.fn();
  const onLoad = jest.fn();
  const view = render(<Harness tree={EC_TREE} rootTitle="The 81 books" onOpen={onOpen} onClose={onClose} onLoad={onLoad} {...props} />);
  return { view, onOpen, onClose, onLoad };
}

const title = (view: ReturnType<typeof render>) => view.getByTestId('navigator-title').props.children;
const opened = (fn: jest.Mock) => fn.mock.calls.map(([n]: [TreeNode]) => n.id);

test('tapping Genesis drills into one list, Summary first, without navigating or closing', () => {
  const { view, onOpen, onClose } = setup();
  expect(title(view)).toBe('The 81 books');
  expect(view.getByText('OLD TESTAMENT · THE PENTATEUCH')).toBeTruthy();
  fireEvent.press(view.getByTestId('navigator-row-canon-book-1'));
  expect(onOpen).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(view.getByTestId('tree-navigator')).toBeTruthy();
  expect(title(view)).toBe('Genesis');
  expect(view.getByTestId('navigator-breadcrumb').props.children).toBe('The 81 books › The Pentateuch › Genesis');
  const level = view.getByTestId('navigator-level-canon-book-1');
  const rows = within(level).getAllByTestId(/^navigator-row-/).map((r) => r.props.testID);
  expect(rows[0]).toBe('navigator-row-ed_v1-summary');
  expect(rows.slice(1, 4)).toEqual(['navigator-row-ed_v1-brenton#1', 'navigator-row-ed_v1-brenton#2', 'navigator-row-ed_v1-brenton#3']);
  expect(rows).toHaveLength(51);
  // The chapters are one grid of numbers.
  expect(within(level).getAllByTestId(/^navigator-grid-/)).toHaveLength(1);
});

test('opens at Genesis 6 with "now" marked, and a leaf tap opens it and closes the menu', () => {
  const { view, onOpen, onClose } = setup({ currentId: 'ed_v1-brenton#6' });
  expect(title(view)).toBe('Genesis');
  expect(view.getByTestId('navigator-now-ed_v1-brenton#6')).toBeTruthy();
  expect(view.getByTestId('navigator-row-ed_v1-brenton#6').props.accessibilityState).toMatchObject({ selected: true });
  fireEvent.press(view.getByTestId('navigator-row-ed_v1-brenton#7'));
  expect(opened(onOpen)).toEqual(['ed_v1-brenton#7']);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('the back arrow returns to the books with Genesis marked now; back is labelled', () => {
  const { view } = setup({ currentId: 'ed_v1-brenton#6' });
  const back = view.getByTestId('navigator-back');
  expect(back.props.accessibilityLabel).toBe('Back to The 81 books');
  fireEvent.press(back);
  expect(title(view)).toBe('The 81 books');
  expect(view.queryByTestId('navigator-back')).toBeNull();
  expect(view.getByTestId('navigator-now-canon-book-1')).toBeTruthy();
  expect(view.getByTestId('navigator-row-canon-book-2').props.accessibilityLabel).toBe('Exodus');
});

test('Skip summaries hides the row and turning it off restores it', () => {
  const { view } = setup({ currentId: 'ed_v1-brenton#6' });
  const toggle = () => view.getByTestId('navigator-switch-summaries');
  fireEvent(toggle(), 'valueChange', true);
  expect(view.queryByTestId('navigator-row-ed_v1-summary')).toBeNull();
  expect(view.getByTestId('navigator-now-ed_v1-brenton#6')).toBeTruthy();
  fireEvent(toggle(), 'valueChange', false);
  expect(view.getByTestId('navigator-row-ed_v1-summary')).toBeTruthy();
});

test('filtering out the current book returns to visible books without opening another one', () => {
  const { view, onOpen } = setup({ currentId: 'ed_v1-brenton#6' });
  fireEvent(view.getByTestId('navigator-switch-extended'), 'valueChange', true);
  expect(view.queryByTestId('navigator-row-canon-book-1')).toBeNull();
  expect(view.queryByText(/PENTATEUCH/)).toBeNull();
  expect(view.getByTestId('navigator-row-canon-book-13')).toBeTruthy();
  fireEvent(view.getByTestId('navigator-switch-extended'), 'valueChange', false);
  expect(view.getByTestId('navigator-now-canon-book-1')).toBeTruthy();
  expect(onOpen).not.toHaveBeenCalled();
});

test('Extended canon only hides the shared books, tags the four with extracts, and opens their extracts', () => {
  const { view, onOpen } = setup();
  const label = (id: string) => view.getByTestId(`navigator-row-${id}`).props.accessibilityLabel as string;
  expect(view.queryByTestId('navigator-tag-canon-book-19')).toBeNull();
  fireEvent(view.getByTestId('navigator-switch-extended'), 'valueChange', true);
  for (const id of ['canon-book-1', 'canon-book-2', 'canon-book-9']) expect(view.queryByTestId(`navigator-row-${id}`)).toBeNull();
  for (const id of ['canon-book-13', 'canon-book-20']) expect(label(id)).not.toMatch(/skipped/);
  const tags = { 'canon-book-12': 'Prayer of Manasseh', 'canon-book-19': 'Additions A–F', 'canon-book-23': 'Psalm 151', 'canon-book-33': 'Additions' };
  for (const [id, tag] of Object.entries(tags)) {
    expect(view.getByTestId(`navigator-tag-${id}`).props.children).toBe(tag);
    expect(label(id)).not.toMatch(/skipped/);
  }
  // The additions remain under Daniel.
  fireEvent.press(view.getByTestId('navigator-row-canon-book-33'));
  expect(view.getByText('ADDITIONS TO DANIEL')).toBeTruthy();
  expect(view.queryByText('THE WHOLE BOOK')).toBeNull();
  expect(label('ed_v42-brenton#daniel-azariah')).not.toMatch(/skipped/);
  expect(label('ext-v42-daniel-susanna')).toBe('Susanna, ch. 13');
  expect(view.queryByTestId('navigator-row-ed_v42-brenton#13')).toBeNull();
  expect(view.queryByTestId('navigator-row-ed_v42-summary')).toBeNull();
  expect(view.queryByTestId('navigator-row-ed_v42-brenton#3')).toBeNull();
  // A shortcut opens its target.
  fireEvent.press(view.getByTestId('navigator-row-ext-v42-daniel-susanna'));
  expect(opened(onOpen)).toEqual(['ed_v42-brenton#13']);
});

test('both switches on together: union of what each skips', () => {
  const { view } = setup({ state: { summaries: true, extended: true } });
  fireEvent.press(view.getByTestId('navigator-row-canon-book-13'));
  const label = (id: string) => view.getByTestId(`navigator-row-${id}`).props.accessibilityLabel as string;
  expect(view.queryByTestId('navigator-row-ed_v15-summary')).toBeNull();
  expect(label('ed_v15-charles-1902#1')).toBe('Kufale (Jubilees) 1');
  // Back at the books: Genesis hidden by the extended switch, Kufale not.
  fireEvent.press(view.getByTestId('navigator-back'));
  expect(view.queryByTestId('navigator-row-canon-book-1')).toBeNull();
  expect(label('canon-book-13')).not.toMatch(/skipped/);
});

test('a book whose only item is its summary opens it directly; a book with parts lists the parts', () => {
  const { view, onOpen, onClose } = setup();
  fireEvent.press(view.getByTestId('navigator-row-canon-book-20'));
  expect(opened(onOpen)).toEqual(['ed_v24-summary']);
  expect(onClose).toHaveBeenCalled();
  const samuel = setup();
  expect(samuel.view.getByTestId('navigator-row-canon-book-9').props.accessibilityLabel).toBe('Samuel, 2 parts');
  fireEvent.press(samuel.view.getByTestId('navigator-row-canon-book-9'));
  expect(samuel.onOpen).not.toHaveBeenCalled();
  fireEvent.press(samuel.view.getByTestId('navigator-row-bk_2-samuel'));
  expect(within(samuel.view.getByTestId('navigator-level-bk_2-samuel')).getAllByTestId(/^navigator-row-/)[0].props.testID).toBe('navigator-row-ed_v10-summary');
});

test('switches, rows and the back arrow carry accessible labels; the menu never calls the player', () => {
  const { view } = setup({ currentId: 'ed_v1-brenton#6' });
  expect(view.getByLabelText('Skip summaries')).toBeTruthy();
  expect(view.getByLabelText('Extended canon only')).toBeTruthy();
  expect(view.getByLabelText('Back to The 81 books')).toBeTruthy();
  expect(view.getByLabelText('Close menu')).toBeTruthy();
  expect(view.getByLabelText('Genesis 6, now')).toBeTruthy();
});

describe('Aquinas', () => {
  const withQ2 = withLoadedNode(AQ_TREE, node('I.2'));

  test('opens at I.2.3 inside question 2, with the treatise level on the way back', () => {
    const { view, onOpen } = setup({ tree: withQ2, currentId: 'I.2.3', switches: [], rootTitle: 'The Summa' });
    expect(view.queryByTestId('navigator-switches')).toBeNull();
    expect(title(view)).toBe('Q. 2 · The existence of God');
    expect(view.getByTestId('navigator-breadcrumb').props.children).toBe('The Summa › First Part (Prima Pars) › Treatise on the One God › The existence of God');
    expect(view.getByTestId('navigator-now-I.2.3')).toBeTruthy();
    expect(view.getByTestId('navigator-row-I.2.1').props.accessibilityLabel).toBe('Whether the existence of God is self-evident?');
    expect(view.getByText('NEXT QUESTION')).toBeTruthy();
    fireEvent.press(view.getByTestId('navigator-row-I.2.2'));
    expect(opened(onOpen)).toEqual(['I.2.2']);
  });

  test('back goes question → treatise → part → the Summa', () => {
    const { view } = setup({ tree: withQ2, currentId: 'I.2.3', switches: [], rootTitle: 'The Summa' });
    fireEvent.press(view.getByTestId('navigator-back'));
    expect(title(view)).toBe('Treatise on the One God');
    expect(view.getByTestId('navigator-now-I.2')).toBeTruthy();
    expect(view.getByTestId('navigator-row-I.3').props.accessibilityLabel).toBe('The simplicity of God, 8 articles');
    fireEvent.press(view.getByTestId('navigator-back'));
    expect(title(view)).toBe('First Part (Prima Pars)');
    expect(view.getByTestId('navigator-row-I.t2').props.accessibilityLabel).toBe('Treatise on the One God, q. 2–4, now');
    fireEvent.press(view.getByTestId('navigator-back'));
    expect(title(view)).toBe('The Summa');
  });

  test('an unloaded question loads its articles, then drills', async () => {
    const { view, onLoad, onOpen } = setup({ tree: withQ2, currentId: 'I.2.3', switches: [], rootTitle: 'The Summa' });
    fireEvent.press(view.getByTestId('navigator-back'));
    fireEvent.press(view.getByTestId('navigator-row-I.3'));
    expect(onOpen).not.toHaveBeenCalled();
    await waitFor(() => expect(onLoad).toHaveBeenCalledWith('I.3'));
    expect(await view.findByTestId('navigator-row-I.3.1')).toBeTruthy();
    expect(title(view)).toBe('Q. 3 · The simplicity of God');
  });

  test('a one-question treatise opens its articles straight away', async () => {
    const { view, onLoad } = setup({ tree: AQ_TREE, switches: [], rootTitle: 'The Summa' });
    fireEvent.press(view.getByTestId('navigator-row-I'));
    expect(view.getByTestId('navigator-row-I.t1').props.accessibilityLabel).toBe('Treatise on Sacred Doctrine, q. 1');
    fireEvent.press(view.getByTestId('navigator-row-I.t1'));
    await waitFor(() => expect(onLoad).toHaveBeenCalledWith('I.1'));
    expect(await view.findByTestId('navigator-row-I.1.1')).toBeTruthy();
    // Back skips the one-question treatise and returns to the Part.
    await act(async () => { fireEvent.press(view.getByTestId('navigator-back')); });
    expect(title(view)).toBe('First Part (Prima Pars)');
  });
});
