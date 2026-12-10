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
}

export interface ConsumerConfig {
  name: string;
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
    ...(native.discovery === undefined ? {} : {
      discovery: {
        ...link(native.discovery, 'nativeHome.discovery.'),
        title: str(obj(native.discovery), 'title', 'nativeHome.discovery.'),
      },
    }),
  };
  const shelf = obj(value.shelf);
  const upgrade = obj(value.upgrade);
  return {
    name: str(value, 'name', ''),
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
