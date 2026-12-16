import { firstPlayable } from '@libraryofages/kit-core';

/** A general Start action should open Scripture when the introductory summary is premium.
 * Direct summary taps and the saved summary preference are unaffected. */
export function firstOpening(...args: Parameters<typeof firstPlayable>) {
  const first = firstPlayable(...args);
  if (!first || !('node' in first) || first.node.kind !== 'summary' || first.node.listen?.state !== 'locked') return first;
  const [tree, id, switches, state, options] = args;
  if (tree.vertical !== 'ethiopiancanon') return first;
  const scripture = firstPlayable(tree, id, switches, { ...state, summaries: true }, options);
  return scripture && 'node' in scripture && scripture.node.listen?.state === 'free' ? scripture : first;
}
