/**
 * Content tree (continuous Bible navigation, Chunk 6). Types for `GET /api/v1/content/toc` and pure functions over the tree:
 * where a node sits (`pathTo`), what plays next or before (`nextPlayable` / `previousPlayable`), the first item of a
 * container (`firstPlayable`), what the switches grey out (`isSkipped` / `isGreyed`) and one time-left figure (`timeLeft`).
 *
 * The API decides which items exist, their order and their flags (docs/contracts.md, "Content tree"). This module never
 * derives grouping or eligibility; it walks what it was given. No DOM, no dependencies.
 *
 * Sequence rules:
 * - The play sequence is the depth-first order of leaves (`summary`, `chapter`, `extract`, `article`). A node with `refId`
 *   (a menu shortcut) and everything under it is never in the sequence.
 * - A switch `{ id, skipsFlag, includesFlag? }` that is on skips nodes carrying `skipsFlag` on themselves or any ancestor.
 * - A node carrying an include-gated flag (`extendedOnly`, or any switch's `includesFlag`) is in sequence only while a switch
 *   with that `includesFlag` is on.
 * - `audioOnly` (player autoplay and Next) also steps over leaves with `playable: false`; the reader's buttons do not.
 * - A container whose children were not sent (`childCount` only) returns `{ pending: node }` when the walk reaches it, unless
 *   its own flags skip it; the host loads `?node=<id>`, merges it with `withLoadedNode` and asks again.
 * - Starting from a node that is itself skipped (a tapped greyed item) continues from its place; switches never change here.
 *
 * Trees are treated as immutable: the index is cached per tree object, so merge loaded nodes with `withLoadedNode` (which
 * returns a new tree) rather than mutating in place.
 */

export type TreeNodeKind = 'group' | 'book' | 'part' | 'summary' | 'chapter' | 'extract' | 'treatise' | 'question' | 'article';

export const TREE_NODE_KINDS: readonly TreeNodeKind[] = ['group', 'book', 'part', 'summary', 'chapter', 'extract', 'treatise', 'question', 'article'];
export const TREE_LEAF_KINDS: readonly TreeNodeKind[] = ['summary', 'chapter', 'extract', 'article'];

export type TreeListenState = 'free' | 'entitled' | 'locked' | 'notNarrated';

export interface TreeNodeTarget {
  workId: string;
  editionId: string | null;
  unit?: string | null;
  chapterIndex?: number | null;
  path?: string | null;
  endPath?: string | null;
  trackIndex?: number | null;
}

/** Known flags are `summary`, `shared66`, `onlyInEthiopia`, `extendedOnly`; any other true flag is kept for switches to name. */
export type TreeFlags = { summary?: true; shared66?: true; onlyInEthiopia?: true; extendedOnly?: true } & Record<string, true | undefined>;

export interface TreeNode {
  id: string;
  kind: TreeNodeKind;
  title: string;
  displayTitle: string;
  flags?: TreeFlags;
  extendedTag?: string;
  refId?: string;
  target?: TreeNodeTarget;
  playable?: boolean;
  clip?: { startSeconds: number; endSeconds: number } | null;
  durationSeconds?: number | null;
  wordCount?: number | null;
  artworkUrl?: string | null;
  listen?: { state: TreeListenState; offerKey?: string; nearestId?: string };
  counts?: Record<string, number>;
  childCount?: number;
  children?: TreeNode[];
}

export interface ContentTreeAnswer {
  vertical: string;
  revision: string;
  artworkFallbackUrl: string | null;
  root: TreeNode;
}

/** A menu switch as the app config names it (Ethiopian Bible: summaries → summary; extended → shared66 + extendedOnly). */
export interface TreeSwitch {
  id: string;
  skipsFlag: string;
  includesFlag?: string;
}

/** Switch id → on. A missing id is off. */
export type SwitchState = Record<string, boolean>;

/** The shared position: a tree node and, while listening, the audio time inside it. */
export interface TreePosition {
  nodeId: string;
  seconds?: number | null;
}

export type SequenceStep = { node: TreeNode } | { pending: TreeNode };

export interface SequenceOptions {
  /** Player autoplay and Next: also step over leaves with `playable: false`. Reader buttons leave it false. */
  audioOnly?: boolean;
}

export interface TimeLeft {
  seconds: number;
  /** 'audio' only when every counted item was measured audio; otherwise some of it is words over the reading speed. */
  basis: 'audio' | 'reading';
}

// ---------------------------------------------------------------------------------------------------------------------
// Parsing

export class ContentTreeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContentTreeError';
  }
}

const MAX_DEPTH = 64;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const optNum = (v: unknown): number | null | undefined => (num(v) ? v : v === null ? null : undefined);
const optStr = (v: unknown): string | null | undefined => (typeof v === 'string' ? v : v === null ? null : undefined);
const isKind = (v: unknown): v is TreeNodeKind => typeof v === 'string' && (TREE_NODE_KINDS as readonly string[]).includes(v);
const LISTEN_STATES: readonly TreeListenState[] = ['free', 'entitled', 'locked', 'notNarrated'];

function parseNode(raw: unknown, where: string, depth: number, seen: Set<string>): TreeNode {
  if (depth > MAX_DEPTH) throw new ContentTreeError(`Content tree is deeper than ${MAX_DEPTH} levels at ${where}`);
  if (!isObj(raw)) throw new ContentTreeError(`Content tree node at ${where} is not an object`);
  if (!str(raw.id)) throw new ContentTreeError(`Content tree node at ${where} has no id`);
  const at = `${where} (${raw.id})`;
  if (seen.has(raw.id)) throw new ContentTreeError(`Content tree node id "${raw.id}" appears twice (at ${where})`);
  seen.add(raw.id);
  if (!isKind(raw.kind)) throw new ContentTreeError(`Content tree node ${at} has unknown kind "${String(raw.kind)}"`);
  if (typeof raw.title !== 'string') throw new ContentTreeError(`Content tree node ${at} has no title`);
  const node: TreeNode = {
    id: raw.id,
    kind: raw.kind,
    title: raw.title,
    displayTitle: str(raw.displayTitle) ? raw.displayTitle : raw.title,
  };
  if (isObj(raw.flags)) {
    const flags: Record<string, true> = {};
    for (const [k, v] of Object.entries(raw.flags)) if (v === true) flags[k] = true;
    if (Object.keys(flags).length) node.flags = flags as TreeFlags;
  }
  if (str(raw.extendedTag)) node.extendedTag = raw.extendedTag;
  if (str(raw.refId)) node.refId = raw.refId;
  if (isObj(raw.target) && str(raw.target.workId)) {
    const t = raw.target;
    const target: TreeNodeTarget = { workId: t.workId as string, editionId: str(t.editionId) ? t.editionId : null };
    const unit = optStr(t.unit), path = optStr(t.path), endPath = optStr(t.endPath);
    const chapterIndex = optNum(t.chapterIndex), trackIndex = optNum(t.trackIndex);
    if (unit !== undefined) target.unit = unit;
    if (chapterIndex !== undefined) target.chapterIndex = chapterIndex;
    if (path !== undefined) target.path = path;
    if (endPath !== undefined) target.endPath = endPath;
    if (trackIndex !== undefined) target.trackIndex = trackIndex;
    node.target = target;
  }
  if (typeof raw.playable === 'boolean') node.playable = raw.playable;
  if (isObj(raw.clip) && num(raw.clip.startSeconds) && num(raw.clip.endSeconds) && raw.clip.endSeconds > raw.clip.startSeconds) {
    node.clip = { startSeconds: raw.clip.startSeconds, endSeconds: raw.clip.endSeconds };
  } else if (raw.clip === null) node.clip = null;
  const duration = optNum(raw.durationSeconds);
  if (duration !== undefined) node.durationSeconds = duration === null || duration < 0 ? null : duration;
  const words = optNum(raw.wordCount);
  if (words !== undefined) node.wordCount = words === null || words < 0 ? null : words;
  const art = optStr(raw.artworkUrl);
  if (art !== undefined) node.artworkUrl = art || null;
  if (isObj(raw.listen) && (LISTEN_STATES as readonly string[]).includes(raw.listen.state as string)) {
    const listen: NonNullable<TreeNode['listen']> = { state: raw.listen.state as TreeListenState };
    if (str(raw.listen.offerKey)) listen.offerKey = raw.listen.offerKey;
    if (str(raw.listen.nearestId)) listen.nearestId = raw.listen.nearestId;
    node.listen = listen;
  }
  if (isObj(raw.counts)) {
    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw.counts)) if (num(v)) counts[k] = v;
    node.counts = counts;
  }
  if (num(raw.childCount) && raw.childCount >= 0) node.childCount = Math.floor(raw.childCount);
  if (raw.children !== undefined && raw.children !== null) {
    if (!Array.isArray(raw.children)) throw new ContentTreeError(`Content tree node ${at} has children that are not a list`);
    if (isLeafKind(node.kind) && raw.children.length) throw new ContentTreeError(`Content tree leaf ${at} (kind ${node.kind}) has children`);
    if (!isLeafKind(node.kind)) node.children = raw.children.map((c, i) => parseNode(c, `${where}.children[${i}]`, depth + 1, seen));
  }
  return node;
}

/** Validates a `/toc` answer. Throws `ContentTreeError` with a readable message on a malformed tree; drops unknown fields. */
export function parseContentTree(json: unknown): ContentTreeAnswer {
  if (!isObj(json)) throw new ContentTreeError('Content tree answer is not an object');
  if (!str(json.vertical)) throw new ContentTreeError('Content tree answer has no vertical');
  if (!isObj(json.root)) throw new ContentTreeError('Content tree answer has no root node');
  const root = parseNode(json.root, 'root', 0, new Set());
  if (isLeafKind(root.kind)) throw new ContentTreeError(`Content tree root must be a container, not ${root.kind}`);
  return {
    vertical: json.vertical,
    revision: typeof json.revision === 'string' ? json.revision : '',
    artworkFallbackUrl: str(json.artworkFallbackUrl) ? json.artworkFallbackUrl : null,
    root,
  };
}

/** Validates a `/toc?node=<id>` answer, `{ node }`. */
export function parseTreeNodeAnswer(json: unknown): TreeNode {
  if (!isObj(json) || !isObj(json.node)) throw new ContentTreeError('Content tree node answer has no node');
  return parseNode(json.node, 'node', 0, new Set());
}

/**
 * A new tree with `loaded` (from `?node=`) in place of the node with the same id. Returns the same tree when the id is not
 * in it. Other nodes are shared, not copied.
 */
export function withLoadedNode(tree: ContentTreeAnswer, loaded: TreeNode): ContentTreeAnswer {
  const replace = (n: TreeNode): TreeNode => {
    if (n.id === loaded.id) return loaded;
    if (!n.children) return n;
    let changed = false;
    const children = n.children.map((c) => {
      const r = replace(c);
      if (r !== c) changed = true;
      return r;
    });
    return changed ? { ...n, children } : n;
  };
  const root = replace(tree.root);
  return root === tree.root ? tree : { ...tree, root };
}

// ---------------------------------------------------------------------------------------------------------------------
// Index

export function isLeafKind(kind: TreeNodeKind): boolean {
  return (TREE_LEAF_KINDS as readonly string[]).includes(kind);
}

/** A container whose children were not sent: its children load through `?node=`. */
export function isUnloaded(node: TreeNode): boolean {
  return !isLeafKind(node.kind) && node.children === undefined && node.childCount !== 0;
}

export interface TreeIndex {
  byId: Map<string, TreeNode>;
  parent: Map<string, TreeNode | null>;
  /** Sequence slots in depth-first order: leaves and unloaded containers, without refId subtrees. */
  order: TreeNode[];
  /** Node id → [start, end) of its slots in `order`. Absent for refId nodes and anything under them. */
  range: Map<string, [number, number]>;
  /** Leaves only, in order (the "leaf order"). */
  leaves: TreeNode[];
}

const indexCache = new WeakMap<object, TreeIndex>();

/** Parent map, sequence order and per-node slot ranges. Cached per tree object. */
export function indexTree(tree: ContentTreeAnswer): TreeIndex {
  const hit = indexCache.get(tree);
  if (hit) return hit;
  const idx: TreeIndex = { byId: new Map(), parent: new Map(), order: [], range: new Map(), leaves: [] };
  const walk = (n: TreeNode, parent: TreeNode | null, inRef: boolean) => {
    if (!idx.byId.has(n.id)) idx.byId.set(n.id, n);
    idx.parent.set(n.id, parent);
    const ref = inRef || !!n.refId;
    const start = idx.order.length;
    if (isLeafKind(n.kind) || isUnloaded(n)) {
      if (!ref) {
        idx.order.push(n);
        if (isLeafKind(n.kind)) idx.leaves.push(n);
      }
    } else {
      for (const c of n.children ?? []) walk(c, n, ref);
    }
    if (!ref) idx.range.set(n.id, [start, idx.order.length]);
  };
  walk(tree.root, null, false);
  indexCache.set(tree, idx);
  return idx;
}

/** The node itself, or for a refId shortcut the node it points at. Null when unknown. */
function resolve(idx: TreeIndex, nodeId: string): TreeNode | null {
  let n = idx.byId.get(nodeId) ?? null;
  for (let hops = 0; n?.refId && hops < 8; hops++) n = idx.byId.get(n.refId) ?? null;
  return n && !n.refId ? n : null;
}

export function findNode(tree: ContentTreeAnswer, nodeId: string): TreeNode | null {
  return indexTree(tree).byId.get(nodeId) ?? null;
}

/** Ancestors root → node, the node included. Empty when the id is not in the tree. */
export function pathTo(tree: ContentTreeAnswer, nodeId: string): TreeNode[] {
  const idx = indexTree(tree);
  let n = idx.byId.get(nodeId) ?? null;
  const out: TreeNode[] = [];
  while (n) {
    out.unshift(n);
    n = idx.parent.get(n.id) ?? null;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Switches

function gatedFlags(switches: readonly TreeSwitch[]): Set<string> {
  const s = new Set<string>(['extendedOnly']);
  for (const sw of switches) if (sw.includesFlag) s.add(sw.includesFlag);
  return s;
}

function skippedBy(chain: TreeNode[], switches: readonly TreeSwitch[], state: SwitchState): boolean {
  const has = (flag: string) => chain.some((n) => n.flags?.[flag] === true);
  for (const sw of switches) if (state[sw.id] === true && has(sw.skipsFlag)) return true;
  for (const flag of gatedFlags(switches)) {
    if (has(flag) && !switches.some((sw) => sw.includesFlag === flag && state[sw.id] === true)) return true;
  }
  return false;
}

/**
 * True when the node is out of the sequence under these switches: a skipsFlag of an on switch on it or an ancestor, an
 * include-gated flag (extendedOnly) whose switch is off, or a refId shortcut (never in the sequence). Unknown ids: true.
 */
export function isSkipped(tree: ContentTreeAnswer, nodeId: string, switches: readonly TreeSwitch[], state: SwitchState): boolean {
  const idx = indexTree(tree);
  const node = idx.byId.get(nodeId);
  if (!node || !idx.range.has(nodeId)) return true;
  return skippedBy(pathTo(tree, nodeId), switches, state);
}

/**
 * Greyed in the menu. A leaf: `isSkipped`. A container: every slot under it is skipped (an unloaded container below counts
 * by its own flags); a container with nothing loaded, by its own flags. A refId shortcut shows its target's state.
 */
export function isGreyed(tree: ContentTreeAnswer, nodeId: string, switches: readonly TreeSwitch[], state: SwitchState): boolean {
  const idx = indexTree(tree);
  const node = resolve(idx, nodeId);
  if (!node) return true;
  const r = idx.range.get(node.id);
  if (!r) return true;
  if (r[1] === r[0]) return isSkipped(tree, node.id, switches, state);
  for (let i = r[0]; i < r[1]; i++) if (!isSkipped(tree, idx.order[i].id, switches, state)) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// Sequence

function stepAt(tree: ContentTreeAnswer, slot: TreeNode, switches: readonly TreeSwitch[], state: SwitchState, opts?: SequenceOptions): SequenceStep | null {
  if (isSkipped(tree, slot.id, switches, state)) return null;
  if (!isLeafKind(slot.kind)) return { pending: slot };
  if (opts?.audioOnly && slot.playable === false) return null;
  return { node: slot };
}

/**
 * The next item in sequence after `fromId` (a leaf, a refId shortcut = its target, or a container = after its last item).
 * `{ pending }` when the walk reaches a container whose children are not loaded. Null at the end or for an unknown id.
 */
export function nextPlayable(tree: ContentTreeAnswer, fromId: string, switches: readonly TreeSwitch[], state: SwitchState, opts?: SequenceOptions): SequenceStep | null {
  const idx = indexTree(tree);
  const from = resolve(idx, fromId);
  const r = from && idx.range.get(from.id);
  if (!r) return null;
  for (let i = r[1]; i < idx.order.length; i++) {
    const step = stepAt(tree, idx.order[i], switches, state, opts);
    if (step) return step;
  }
  return null;
}

/** The mirror of `nextPlayable`: the item in sequence before `fromId`. */
export function previousPlayable(tree: ContentTreeAnswer, fromId: string, switches: readonly TreeSwitch[], state: SwitchState, opts?: SequenceOptions): SequenceStep | null {
  const idx = indexTree(tree);
  const from = resolve(idx, fromId);
  const r = from && idx.range.get(from.id);
  if (!r) return null;
  for (let i = r[0] - 1; i >= 0; i--) {
    const step = stepAt(tree, idx.order[i], switches, state, opts);
    if (step) return step;
  }
  return null;
}

/**
 * The item a tap on `containerId` opens: its first item in sequence. When the container is greyed (nothing under it is in
 * sequence) the tap still opens something: its first item regardless of the switches (pending when not loaded). A leaf
 * returns itself. Null when there is nothing under it at all.
 */
export function firstPlayable(tree: ContentTreeAnswer, containerId: string, switches: readonly TreeSwitch[], state: SwitchState, opts?: SequenceOptions): SequenceStep | null {
  const idx = indexTree(tree);
  const node = resolve(idx, containerId);
  const r = node && idx.range.get(node.id);
  if (!node || !r) return null;
  if (isLeafKind(node.kind)) return { node };
  for (let i = r[0]; i < r[1]; i++) {
    const step = stepAt(tree, idx.order[i], switches, state, opts);
    if (step) return step;
  }
  for (let i = r[0]; i < r[1]; i++) {
    const slot = idx.order[i];
    if (!isLeafKind(slot.kind)) return { pending: slot };
    if (!(opts?.audioOnly && slot.playable === false)) return { node: slot };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Time left

/**
 * One time-left figure for the position: the current item's remainder (audio seconds less `position.seconds` when it is
 * narrated, else its words over `wordsPerMinute`) plus every later item in sequence in the same book (the nearest ancestor
 * of kind 'book', else 'part', else the parent). Basis 'audio' only when every counted item was measured audio.
 */
export function timeLeft(tree: ContentTreeAnswer, position: TreePosition, switches: readonly TreeSwitch[], state: SwitchState, opts: { wordsPerMinute: number }): TimeLeft {
  const wpm = opts?.wordsPerMinute;
  if (!num(wpm) || wpm <= 0) throw new RangeError('timeLeft: wordsPerMinute must be a positive number');
  const idx = indexTree(tree);
  const current = resolve(idx, position.nodeId);
  const r = current && idx.range.get(current.id);
  if (!current || !r) return { seconds: 0, basis: 'reading' };

  let allAudio = true;
  const itemSeconds = (n: TreeNode, offset: number): number => {
    if (n.playable === true && num(n.durationSeconds)) return Math.max(0, n.durationSeconds - offset);
    if (!isLeafKind(n.kind) && num(n.durationSeconds) && n.durationSeconds > 0 && !num(n.wordCount)) return n.durationSeconds;
    allAudio = false;
    return num(n.wordCount) ? (n.wordCount / wpm) * 60 : 0;
  };

  const offset = num(position.seconds) && position.seconds > 0 ? position.seconds : 0;
  let seconds = itemSeconds(current, offset);

  const chain = pathTo(tree, current.id).slice(0, -1).reverse();
  const scope = chain.find((n) => n.kind === 'book') ?? chain.find((n) => n.kind === 'part') ?? chain[0];
  const scopeRange = scope ? idx.range.get(scope.id) : undefined;
  if (scopeRange) {
    for (let i = r[1]; i < scopeRange[1]; i++) {
      const slot = idx.order[i];
      if (isSkipped(tree, slot.id, switches, state)) continue;
      seconds += itemSeconds(slot, 0);
    }
  }
  return { seconds: Math.round(seconds), basis: allAudio ? 'audio' : 'reading' };
}
