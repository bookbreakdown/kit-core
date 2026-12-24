import type { DocumentRef } from '@libraryofages/kit-core';
import type { CourseEntry } from './content';

export interface ConsumerLink {
  label: string;
  href: string;
  icon?: 'headphones';
}

export function consumerDocumentPath(document: DocumentRef) {
  const anchor = document.path ? `?at=${encodeURIComponent(document.path)}` : '';
  return `/read-document/${encodeURIComponent(document.kind)}/${encodeURIComponent(document.id)}${anchor}`;
}

export function featuredCourses(courses: CourseEntry[], first: string) {
  const featured = courses.find(course => course.id === first);
  return featured ? [featured, ...courses.filter(course => course !== featured)] : courses;
}

export function courseDetails(course: CourseEntry) {
  return [
    course.lessonCount ? `${course.lessonCount} ${course.lessonCount === 1 ? 'lesson' : 'lessons'}` : null,
    course.audioMinutes ? `${Math.round(course.audioMinutes)} minutes of audio` : null,
  ].filter(Boolean).join(' · ');
}

export type ConsumerPanel =
  | { kind: 'daily'; label: string; action: string }
  | { kind: 'map'; label: string; collections: string[]; action: ConsumerLink }
  | { kind: 'course'; label: string; id: string; action: string }
  | { kind: 'courses'; label: string; title: string; action: ConsumerLink };

export interface NativeHomePresentation {
  summaryListening?: boolean;
  catalogueLabel?: string;
  brandLabel: string;
  title: string;
  summary: string;
  primary: ConsumerLink;
  secondary: ConsumerLink;
  sectionTitle: string;
  cards: Array<ConsumerLink & { title: string; summary: string; kind: 'read' | 'course' }>;
  discovery?: ConsumerLink & { title: string };
  /** A phone home that leads with listening: its hero's eyebrow, line and button words. */
  listen?: { label: string; summary: string; action: string; resume: string };
}

/** The fixed set of Home sections a navigator app may order (Chunk 10 renders them). */
export const NAVIGATOR_HOME_SECTIONS = [
  'continue', 'today', 'onlyIn', 'featuredExtended', 'listen', 'courses', 'browse',
  'dailyDevotional', 'dailyLearning', 'summaParts', 'archives',
] as const;
export type NavigatorHomeSection = typeof NAVIGATOR_HOME_SECTIONS[number];

/** A menu switch (kit-core `TreeSwitch`) with its label and its default. */
export interface NavigatorSwitchConfig {
  id: string;
  label: string;
  /** One line under the label in the menu. */
  description?: string;
  skipsFlag: string;
  includesFlag?: string;
  default: boolean;
}

/**
 * Continuous navigation (spec continuous-bible-navigation): the tree navigator, its switches, continuous play, the one
 * reader-player screen and the Home sections. Absent = today's behaviour exactly. Even when present, nothing changes until
 * the content API answers `/toc` for the app.
 */
export interface NavigatorConfig {
  enabled: boolean;
  /** The menu's heading at the top level ("The 81 books"); default: the tree root's title. */
  title?: string;
  switches: NavigatorSwitchConfig[];
  continuousPlay: boolean;
  readerPlayer: boolean;
  homeSections: NavigatorHomeSection[];
  /** The Home's own copy (Chunk 10). Absent fields fall back to `nativeHome` copy or plain defaults. */
  home?: NavigatorHomeCopy;
}

/** Copy for the navigator Home: the hero, the "Only in" row, and the featured extended-canon card (shown only with its copy). */
export interface NavigatorHomeCopy {
  title?: string;
  summary?: string;
  onlyInTitle?: string;
  extended?: { title: string; summary: string; action: string; resume: string };
}

const homeSections = ['strip', 'hero', 'courses', 'bible', 'upgrade', 'shelf'] as const;
const formationKeys = ['learning', 'devotional', 'listen', 'read', 'week', 'month', 'today', 'learningLabel', 'devotionalLabel'] as const;
export interface ConsumerConfig {
  homeOrder?: (typeof homeSections[number])[];
  formation?: Record<typeof formationKeys[number], string>;
  bible?: { label: string; title: string; summary: string; firstWork: string; prefix: string; browse: ConsumerLink };
  name: string;
  navigator?: NavigatorConfig;
  nativeHome?: NativeHomePresentation;
  colors: { hero: string; ink: string; gold: string; card: string };
  navigation: ConsumerLink[];
  hero: {
    label: string;
    title: string;
    summary: string;
    primary: ConsumerLink;
    secondary: ConsumerLink;
    art: { file: string; alt: string; credit: string };
  };
  panels: ConsumerPanel[];
  firstCourse: string;
  shelf: { title: string; entries: Array<ConsumerLink & { title: string }> };
  upgrade: { title: string; summary: string; action: ConsumerLink };
}

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj => value && typeof value === 'object' && !Array.isArray(value) ? value as Obj : {};

/** Read the presentation contract at the same boundary as the existing vertical configuration. */
export function parseConsumerConfig(raw: unknown, problems: string[]): ConsumerConfig | undefined {
  if (raw === undefined) return;
  const value = obj(raw);
  const str = (source: Obj, key: string, path: string) => {
    const item = source[key];
    if (typeof item === 'string' && item.trim()) return item;
    problems.push(`consumer.${path}${key}: a non-empty string`);
    return '';
  };
  const list = (item: unknown, key: string) => {
    if (Array.isArray(item) && item.length) return item as unknown[];
    problems.push(`consumer.${key}: a non-empty list`);
    return [];
  };
  const link = (item: unknown, path: string): ConsumerLink => {
    const target = obj(item);
    const label = str(target, 'label', path);
    const href = str(target, 'href', path);
    if (!/^\/(?!\/)[^\\\s]*$/.test(href)) problems.push(`consumer.${path}href: a same-app path`);
    if (target.icon !== undefined && target.icon !== 'headphones') problems.push(`consumer.${path}icon: headphones or absent`);
    return { label, href, ...(target.icon === 'headphones' ? { icon: 'headphones' } : {}) };
  };
  const colors = obj(value.colors);
  const hue = (name: string) => {
    const color = str(colors, name, 'colors.');
    if (!/^#[a-f\d]{6}$/i.test(color)) problems.push(`consumer.colors.${name}: a six-digit hex color`);
    return color;
  };
  const hero = obj(value.hero);
  const art = obj(hero.art);
  const file = str(art, 'file', 'hero.art.');
  if (!/^[\w-]+\.(?:jpe?g|png|webp)$/i.test(file)) problems.push('consumer.hero.art.file: a local image filename');
  const panels = list(value.panels, 'panels').flatMap((item, index): ConsumerPanel[] => {
    const panel = obj(item);
    const path = `panels.${index}.`;
    const label = str(panel, 'label', path);
    if (panel.kind === 'daily') return [{ kind: panel.kind, label, action: str(panel, 'action', path) }];
    if (panel.kind === 'course') return [{ kind: panel.kind, label, id: str(panel, 'id', path), action: str(panel, 'action', path) }];
    if (panel.kind === 'courses') return [{ kind: panel.kind, label, title: str(panel, 'title', path), action: link(panel.action, `${path}action.`) }];
    if (panel.kind === 'map') {
      const collections = list(panel.collections, `${path}collections`).filter((id): id is string => typeof id === 'string' && !!id);
      return [{ kind: panel.kind, label, collections, action: link(panel.action, `${path}action.`) }];
    }
    problems.push(`consumer.${path}kind: daily, map, course or courses`);
    return [];
  });
  const native = obj(value.nativeHome);
  const nativeText = (key: string) => str(native, key, 'nativeHome.');
  if (native.summaryListening !== undefined && typeof native.summaryListening !== 'boolean') {
    problems.push('consumer.nativeHome.summaryListening: true or false');
  }
  const nativeHome: NativeHomePresentation | undefined = value.nativeHome === undefined ? undefined : {
    ...(native.summaryListening === true ? { summaryListening: true } : {}),
    ...(native.catalogueLabel !== undefined ? { catalogueLabel: nativeText('catalogueLabel') } : {}),
    brandLabel: nativeText('brandLabel'),
    title: nativeText('title'),
    summary: nativeText('summary'),
    primary: link(native.primary, 'nativeHome.primary.'),
    secondary: link(native.secondary, 'nativeHome.secondary.'),
    sectionTitle: nativeText('sectionTitle'),
    cards: list(native.cards, 'nativeHome.cards').flatMap((item, i) => {
      const card = obj(item);
      const path = `nativeHome.cards.${i}.`;
      if (card.kind !== 'read' && card.kind !== 'course') {
        problems.push(`consumer.${path}kind: read or course`);
        return [];
      }
      return [{ ...link(card, path), title: str(card, 'title', path), summary: str(card, 'summary', path), kind: card.kind }];
    }),
    ...(native.listen === undefined ? {} : {
      listen: {
        label: str(obj(native.listen), 'label', 'nativeHome.listen.'), summary: str(obj(native.listen), 'summary', 'nativeHome.listen.'),
        action: str(obj(native.listen), 'action', 'nativeHome.listen.'), resume: str(obj(native.listen), 'resume', 'nativeHome.listen.'),
      },
    }),
    ...(native.discovery === undefined ? {} : {
      discovery: {
        ...link(native.discovery, 'nativeHome.discovery.'),
        title: str(obj(native.discovery), 'title', 'nativeHome.discovery.'),
      },
    }),
  };
  const shelf = obj(value.shelf);
  const upgrade = obj(value.upgrade);
  const navigator = parseNavigatorConfig(value.navigator, problems);
  const order = value.homeOrder === undefined ? undefined : list(value.homeOrder, 'homeOrder');
  if (order && (order.length !== homeSections.length || !homeSections.every(key => order.includes(key)))) {
    problems.push('consumer.homeOrder: each home section exactly once');
  }
  const bible = obj(value.bible);
  const bibleText = (key: string) => str(bible, key, 'bible.');
  return {
    name: str(value, 'name', ''),
    ...(order ? {
      homeOrder: order as ConsumerConfig['homeOrder'],
      formation: Object.fromEntries(formationKeys.map(key => [key, str(obj(value.formation), key, 'formation.')])) as ConsumerConfig['formation'],
      bible: { label: bibleText('label'), title: bibleText('title'), summary: bibleText('summary'),
        firstWork: bibleText('firstWork'), prefix: bibleText('prefix'), browse: link(bible.browse, 'bible.browse.') },
    } : {}),
    ...(navigator ? { navigator } : {}),
    ...(nativeHome ? { nativeHome } : {}),
    colors: { hero: hue('hero'), ink: hue('ink'), gold: hue('gold'), card: hue('card') },
    navigation: list(value.navigation, 'navigation').map((item, i) => link(item, `navigation.${i}.`)),
    hero: {
      label: str(hero, 'label', 'hero.'), title: str(hero, 'title', 'hero.'), summary: str(hero, 'summary', 'hero.'),
      primary: link(hero.primary, 'hero.primary.'), secondary: link(hero.secondary, 'hero.secondary.'),
      art: { file, alt: str(art, 'alt', 'hero.art.'), credit: str(art, 'credit', 'hero.art.') },
    },
    panels,
    firstCourse: str(value, 'firstCourse', ''),
    shelf: {
      title: str(shelf, 'title', 'shelf.'), entries: list(shelf.entries, 'shelf.entries').map((item, i) => ({
        ...link(item, `shelf.entries.${i}.`), title: str(obj(item), 'title', `shelf.entries.${i}.`),
      })),
    },
    upgrade: { title: str(upgrade, 'title', 'upgrade.'), summary: str(upgrade, 'summary', 'upgrade.'), action: link(upgrade.action, 'upgrade.action.') },
  };
}

const FLAG = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
const SWITCH_ID = /^[a-z][a-zA-Z0-9-]{0,39}$/;

/** `consumer.navigator`: validated like the rest of the presentation contract (problems, never a throw). */
export function parseNavigatorConfig(raw: unknown, problems: string[]): NavigatorConfig | undefined {
  if (raw === undefined) return;
  const where = 'consumer.navigator';
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    problems.push(`${where}: an object`);
    return;
  }
  const value = raw as Obj;
  const bool = (key: string) => {
    if (typeof value[key] === 'boolean') return value[key] as boolean;
    problems.push(`${where}.${key}: true or false`);
    return false;
  };
  const enabled = bool('enabled');
  const continuousPlay = bool('continuousPlay');
  const readerPlayer = bool('readerPlayer');
  const switches: NavigatorSwitchConfig[] = [];
  if (!Array.isArray(value.switches)) problems.push(`${where}.switches: a list (empty for none)`);
  else value.switches.forEach((item, i) => {
    const path = `${where}.switches.${i}`;
    const sw = obj(item);
    const before = problems.length;
    if (typeof sw.id !== 'string' || !SWITCH_ID.test(sw.id)) problems.push(`${path}.id: a short id (letters, digits, dashes)`);
    else if (switches.some((s) => s.id === sw.id)) problems.push(`${path}.id: "${sw.id}" is listed twice`);
    if (typeof sw.label !== 'string' || !sw.label.trim()) problems.push(`${path}.label: a non-empty string`);
    if (sw.description !== undefined && (typeof sw.description !== 'string' || !sw.description.trim())) problems.push(`${path}.description: a non-empty string or absent`);
    if (typeof sw.skipsFlag !== 'string' || !FLAG.test(sw.skipsFlag)) problems.push(`${path}.skipsFlag: a tree flag name`);
    if (sw.includesFlag !== undefined && (typeof sw.includesFlag !== 'string' || !FLAG.test(sw.includesFlag))) problems.push(`${path}.includesFlag: a tree flag name or absent`);
    if (typeof sw.default !== 'boolean') problems.push(`${path}.default: true or false`);
    if (problems.length !== before) return;
    switches.push({
      id: sw.id as string, label: sw.label as string,
      ...(typeof sw.description === 'string' ? { description: sw.description } : {}),
      skipsFlag: sw.skipsFlag as string,
      ...(typeof sw.includesFlag === 'string' ? { includesFlag: sw.includesFlag } : {}),
      default: sw.default as boolean,
    });
  });
  const homeSections: NavigatorHomeSection[] = [];
  if (!Array.isArray(value.homeSections)) problems.push(`${where}.homeSections: a list`);
  else for (const section of value.homeSections) {
    if (!(NAVIGATOR_HOME_SECTIONS as readonly unknown[]).includes(section)) problems.push(`${where}.homeSections: "${String(section)}" is not one of ${NAVIGATOR_HOME_SECTIONS.join(', ')}`);
    else if (homeSections.includes(section as NavigatorHomeSection)) problems.push(`${where}.homeSections: "${String(section)}" is listed twice`);
    else homeSections.push(section as NavigatorHomeSection);
  }
  if (value.title !== undefined && (typeof value.title !== 'string' || !value.title.trim())) problems.push(`${where}.title: a non-empty string or absent`);
  const home = parseNavigatorHome(value.home, `${where}.home`, problems);
  const known = new Set(['enabled', 'title', 'switches', 'continuousPlay', 'readerPlayer', 'homeSections', 'home']);
  for (const key of Object.keys(value)) if (!known.has(key)) problems.push(`${where}.${key}: not a navigator setting`);
  return {
    enabled, ...(typeof value.title === 'string' && value.title.trim() ? { title: value.title } : {}), switches, continuousPlay, readerPlayer, homeSections,
    ...(home ? { home } : {}),
  };
}

function parseNavigatorHome(raw: unknown, where: string, problems: string[]): NavigatorHomeCopy | undefined {
  if (raw === undefined) return;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { problems.push(`${where}: an object`); return; }
  const value = raw as Obj;
  const text = (source: Obj, key: string, path: string, required: boolean): string | undefined => {
    const item = source[key];
    if (typeof item === 'string' && item.trim()) return item;
    if (item !== undefined || required) problems.push(`${path}.${key}: a non-empty string${required ? '' : ' or absent'}`);
    return undefined;
  };
  const out: NavigatorHomeCopy = {};
  for (const key of ['title', 'summary', 'onlyInTitle'] as const) {
    const t = text(value, key, where, false);
    if (t) out[key] = t;
  }
  if (value.extended !== undefined) {
    const ext = obj(value.extended);
    const path = `${where}.extended`;
    const [title, summary, action, resume] = (['title', 'summary', 'action', 'resume'] as const).map((k) => text(ext, k, path, true));
    if (title && summary && action && resume) out.extended = { title, summary, action, resume };
  }
  for (const key of Object.keys(value)) if (!['title', 'summary', 'onlyInTitle', 'extended'].includes(key)) problems.push(`${where}.${key}: not a Home setting`);
  return out;
}
