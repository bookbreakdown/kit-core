import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type ViewStyle } from 'react-native';
import type { DocumentRef } from '@libraryofages/kit-core';
import { consumerDocumentPath, type ConsumerLink } from './consumer';
import { useShell } from './context';
import { documentRoute, parseRoute } from './route';

// React Native Web leaves Enter to the browser for role=link, even when
// Pressable renders a div without an href. Delegate to its normal click path.
export const linkKeyboard = Platform.OS === 'web' ? {
  onKeyDown(event: { key: string; repeat: boolean; currentTarget: HTMLElement; preventDefault(): void }) {
    if (event.key !== 'Enter' || event.repeat) return;
    event.preventDefault();
    event.currentTarget.click();
  },
} : {};

export function useConsumerLink() {
  const s = useShell();
  return (href: string) => {
    const route = parseRoute(href, ['home', ...s.config.shell.tabs]);
    if (route && (route.name !== 'read' || s.webReader)) s.navigate(route);
    else window.location.assign(href);
  };
}

export function ConsumerDocumentLink({ document, testID, style, children }: {
  document: DocumentRef; testID: string; style?: CSSProperties; children: ReactNode;
}) {
  const s = useShell();
  const route = s.webReader ? documentRoute(document) : null;
  const inApp = route ? (event: MouseEvent) => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    s.navigate(route);
  } : undefined;
  return <a href={consumerDocumentPath(document)} data-testid={testID} onClick={inApp}
    style={{ display: 'block', color: 'inherit', textDecoration: 'none', ...style }}>{children}</a>;
}

function Headphones({ color }: { color: string }) {
  // Consumer presentation is enabled only on the browser host.
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={color}
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 14v-3a9 9 0 0 1 18 0v3" />
    <path d="M3 13h2a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H4a1 1 0 0 1-1-1zm18 0h-2a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1a1 1 0 0 0 1-1z" />
  </svg>;
}

export function ConsumerAction({ link, tone = 'text', testID, onPress }: {
  /** `onPress`: do this instead of opening the link. */
  onPress?(): void; link: ConsumerLink; tone?: 'text' | 'primary' | 'outline' | 'secondary'; testID?: string;
}) {
  const s = useShell();
  const go = useConsumerLink();
  const colors = s.consumer!.colors;
  const c = s.theme.colors;
  const ink = tone === 'primary' ? colors.hero : tone === 'outline' ? colors.ink : c.accent;
  const border = tone === 'outline' ? `${colors.ink}55` : tone === 'secondary' ? c.border : 'transparent';
  return (
    <Pressable accessibilityRole="link" {...linkKeyboard} accessibilityLabel={link.label} onPress={onPress ?? (() => go(link.href))} testID={testID}
      style={({ pressed }) => [
        tone === 'text' ? styles.textAction : styles.action,
        { backgroundColor: tone === 'primary' ? colors.gold : 'transparent', borderColor: border, opacity: pressed ? 0.66 : 1 },
      ]}>
      {link.icon === 'headphones' ? <Headphones color={ink} /> : null}
      <Text style={{ color: ink, fontFamily: s.theme.fonts.sans, fontWeight: '700', fontSize: tone === 'text' ? 15 : 14 }}>
        {link.label}{tone === 'text' ? ' →' : ''}
      </Text>
    </Pressable>
  );
}

export function ConsumerNav() {
  const s = useShell();
  const consumer = s.consumer!;
  const c = s.theme.colors;
  const go = useConsumerLink();
  const compact = useWindowDimensions().width < 760;
  const besideBrand = compact && !!consumer.homeOrder;
  const upgrade = besideBrand ? consumer.navigation.find(link => link.href === '/upgrade') : undefined;
  const route = s.route;
  const active = (href: string) => {
    const target = parseRoute(href, ['home', ...s.config.shell.tabs]);
    if (target?.name === 'tab') {
      if (route.name === 'tab') return route.tab === target.tab;
      return (target.tab === 'library' && (route.name === 'collection' || route.name === 'work')) ||
        (target.tab === 'courses' && route.name === 'course');
    }
    return target?.name === 'work' && route.name === 'work' && target.workId === route.workId;
  };
  return (
    <View role="navigation" accessibilityLabel="App navigation" style={[styles.nav, { borderBottomColor: c.border }]}>
      <View style={[styles.frame, styles.navBar, compact ? styles.navPhone : styles.navDesktop]}>
        <Pressable accessibilityRole="link" {...linkKeyboard} accessibilityLabel={`${consumer.name} home`} onPress={() => go('/')}
          style={[styles.brand, compact && styles.brandPhone]}>
          <Text style={{ color: c.text, fontFamily: s.theme.fonts.serif, fontSize: 22 }}>{consumer.name}</Text>
        </Pressable>
        {upgrade && s.consumerShowUpgrade && <Pressable accessibilityRole="link" {...linkKeyboard} accessibilityLabel={upgrade.label} onPress={() => go(upgrade.href)}
          testID="consumer-nav-upgrade" style={{ position: 'absolute', right: 18, top: 5, borderColor: c.border,
            borderWidth: 1, borderRadius: 6, minHeight: 32, justifyContent: 'center', paddingHorizontal: 10 }}>
          <Text style={{ color: c.text, fontWeight: '700', fontSize: 13 }}>{upgrade.label}</Text>
        </Pressable>}
        <View style={[styles.navLinks, compact && styles.navLinksPhone, besideBrand && { justifyContent: 'space-between' }]}>
          {consumer.navigation.filter(link => link !== upgrade).map(link => {
            const purchase = link.href === '/upgrade';
            if (purchase && !s.consumerShowUpgrade) return null;
            const current = active(link.href);
            return (
              <Pressable key={link.href} testID={`consumer-nav-${link.href.split('/')[1]}`}
                accessibilityRole="link" {...linkKeyboard} accessibilityLabel={link.label} accessibilityState={{ selected: current }}
                onPress={() => go(link.href)} style={[
                  styles.navLink, compact && styles.navLinkPhone, besideBrand && { paddingHorizontal: 4 }, purchase && { borderColor: c.border, borderWidth: 1, borderRadius: 6 },
                  current && { backgroundColor: c.surface, borderRadius: 6 },
                ]}>
                {link.icon === 'headphones' ? <Headphones color={c.text} /> : null}
                <Text style={{ color: c.text, fontSize: compact ? 13 : 14, fontFamily: s.theme.fonts.sans,
                  fontWeight: purchase || current ? '700' : '500' }}>{link.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

export function CardLabel({ children, light }: { children: ReactNode; light?: boolean }) {
  const s = useShell();
  return <Text style={[styles.label, { color: light ? s.consumer?.colors.gold : s.theme.colors.accent }]}>{children}</Text>;
}

export function CardTitle({ children, light, linked }: { children: ReactNode; light?: boolean; linked?: boolean }) {
  const s = useShell();
  const color = light ? s.consumer?.colors.ink : linked ? s.theme.colors.accent : s.theme.colors.text;
  return <Text accessibilityRole="header" style={[styles.heading, { color, fontFamily: s.theme.fonts.serif },
    linked && styles.linkHeading]}>{children}</Text>;
}

export function CardCopy({ children, light }: { children: ReactNode; light?: boolean }) {
  const s = useShell();
  return <Text style={[styles.copy, { color: light ? s.consumer?.colors.ink : s.theme.colors.muted,
    fontFamily: s.theme.fonts.sans }]}>{children}</Text>;
}

export function ConsumerCard({ children, style, testID }: { children: ReactNode; style?: ViewStyle; testID?: string }) {
  const s = useShell();
  return <View testID={testID} style={[styles.card, {
    borderColor: s.theme.colors.border,
    backgroundColor: s.theme.name === 'dark' ? s.theme.colors.surface : s.consumer?.colors.card,
  }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  frame: { width: '100%', maxWidth: 1120, alignSelf: 'center', paddingHorizontal: 18 },
  nav: { flexShrink: 0, borderBottomWidth: StyleSheet.hairlineWidth },
  navBar: { justifyContent: 'space-between' },
  navPhone: { paddingTop: 2 },
  navDesktop: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 16 },
  brand: { minHeight: 36, justifyContent: 'center' },
  brandPhone: { alignSelf: 'flex-start' },
  navLinks: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  navLinksPhone: { gap: 2, flexWrap: 'wrap', paddingBottom: 4 },
  navLink: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12 },
  navLinkPhone: { minHeight: 36, paddingHorizontal: 7 },
  action: { minHeight: 44, paddingHorizontal: 16, borderRadius: 6, borderWidth: 1, alignSelf: 'flex-start',
    flexDirection: 'row', alignItems: 'center', gap: 8 },
  textAction: { alignSelf: 'flex-start', minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { padding: 20, borderRadius: 12, borderWidth: 1, gap: 8 },
  label: { fontSize: 12, lineHeight: 17, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' },
  heading: { fontSize: 27, lineHeight: 32, fontWeight: '400' },
  linkHeading: { textDecorationLine: 'underline' },
  copy: { fontSize: 15, lineHeight: 22 },
});
