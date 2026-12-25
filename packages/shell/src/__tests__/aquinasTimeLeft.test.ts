import { parseContentTree, parseTreeNodeAnswer, withLoadedNode } from '@libraryofages/kit-core';
import { timeLeftText } from '../navigator/ContinuousPlayback';

/** The server's own contents (every article narrated): questions that are not loaded count by their totals. */
const load = (tree: ReturnType<typeof parseContentTree>, q: string) => withLoadedNode(tree, parseTreeNodeAnswer(require(`./fixtures/aq-toc-node-${q}.json`)));
// The fixture lists only some questions of each Part, beside the real totals: the rest is put back as questions not loaded.
const whole = () => {
  const toc = JSON.parse(JSON.stringify(require('./fixtures/aq-toc.json')));
  let n = 0;
  const fill = (node: any) => {
    if (!node.children?.length) return;
    node.children.forEach(fill);
    const rest = node.durationSeconds - node.children.reduce((sum: number, c: any) => sum + c.durationSeconds, 0);
    if (node.kind !== 'group' && rest > 1) node.children.push({ id: `rest-${++n}`, kind: 'question', title: 'The rest', displayTitle: 'The rest', durationSeconds: rest, artworkUrl: null, childCount: 9 });
  };
  fill(toc.root ?? toc.data.root);
  return parseContentTree(toc);
};
const TREE = load(load(whole(), 'I.1'), 'I.2');
const left = (id: string, seconds: number | null = null) => timeLeftText(TREE, id, seconds, [], {});

test('the Summa’s time left is the whole Part’s listening time, with only the open questions loaded', () => {
  expect(left('I.1.1')).toBe('54 h 13 min left in First Part (Prima Pars)');
  expect(left('I.1.2')).toBe('54 h 9 min left in First Part (Prima Pars)');
  expect(left('I.1.10', 340)).toBe('53 h 33 min left in First Part (Prima Pars)'); // the last article of a question
  expect(left('I.2.1')).toBe('53 h 33 min left in First Part (Prima Pars)');
});
