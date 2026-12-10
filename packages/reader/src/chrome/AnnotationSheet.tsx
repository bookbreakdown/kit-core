import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Annotation, AnnotationAudio, Theme } from '@libraryofages/kit-core';
import { Sheet } from './Sheet';
import { chromeColors } from './styles';

export interface AnnotationSheetProps {
  theme: Theme;
  annotation: Annotation;
  labels: { listen: string; listening: string; close: string };
  /** Plays the note's audio through the player; without it there is no Listen button. */
  audio?: AnnotationAudio | null;
  /** The host's offer for a locked or preview note (the server's offer block, rendered by the host). */
  renderOffer?(offerKey: string | null, annotation: Annotation): ReactNode;
  onOpenLink?(href: string): void | Promise<void>;
  onClose(): void;
  bottomInset?: number;
}

/**
 * A note on the text, opened from its mark in the page (carried over from BookSyncReader's note popup, themed and inside the
 * reader). The sheet displays the body, source links, audio and offer supplied for the note's access state.
 */
export function AnnotationSheet({ theme, annotation: a, labels, audio, renderOffer, onOpenLink, onClose, bottomInset = 0 }: AnnotationSheetProps) {
  const c = chromeColors(theme);
  const ornament = theme.colors.ornament ?? c.accent;
  const onAccent = theme.colors.onAccent ?? c.page;
  const state = a.access.state;
  const body = state !== 'locked' ? a.body : null;
  const links = state !== 'locked' && onOpenLink ? a.links ?? [] : [];
  const [linkFailed, setLinkFailed] = useState(false);
  const openLink = async (href: string) => {
    setLinkFailed(false);
    try {
      await onOpenLink?.(href);
    } catch {
      setLinkFailed(true);
    }
  };
  const canListen = state !== 'locked' && !!a.audioUrl && !!audio;
  const listening = !!audio && audio.playingId === a.id;
  const offer = state !== 'free' ? renderOffer?.(a.access.offerKey ?? null, a) : null;
  return (
    <Sheet theme={theme} testID="reader-note" onClose={onClose} bottomInset={bottomInset}>
      <View accessibilityLabel={a.title} testID={`reader-note-${a.id}`} accessibilityState={{ disabled: state === 'locked' }}>
        <Text style={[styles.caption, { color: ornament }]}>{a.category.replace(/_/g, ' ')}</Text>
        <Text style={[styles.title, { color: c.text, fontFamily: theme.fonts.serif }]} accessibilityRole="header">{a.title}</Text>
        {a.quote ? <Text style={[styles.quote, { color: c.muted, fontFamily: theme.fonts.serif }]} testID="reader-note-quote">{`“${a.quote}”`}</Text> : null}
        {body ? body.split(/\n\s*\n/).map((para, i) => <Text key={i} style={[styles.body, { color: c.text }]} testID="reader-note-body">{para}</Text>) : null}
        {links.map((link, index) => (
          <Pressable key={index} accessibilityRole="link" onPress={() => { void openLink(link.href); }} style={styles.link}>
            <Text style={[styles.linkLabel, { color: c.accent }]}>{link.label}</Text>
          </Pressable>
        ))}
        {links.length > 0 && linkFailed ? (
          <Text accessibilityRole="alert" style={[styles.label, { color: c.text }]}>This source could not be opened.</Text>
        ) : null}
        {state !== 'free' ? (
          <View style={styles.offer} testID={`reader-note-${state}`}>
            {a.access.label ? <Text style={[styles.label, { color: c.muted }]}>{a.access.label}</Text> : null}
            {offer ? <View testID="reader-note-offer">{offer}</View> : null}
          </View>
        ) : null}
      </View>
      <View style={styles.actions}>
        {canListen ? (
          <Pressable accessibilityRole="button" accessibilityLabel={listening ? labels.listening : labels.listen} accessibilityState={{ selected: listening }}
            onPress={() => audio!.play(a)} testID="reader-note-listen" style={[styles.listen, { backgroundColor: c.accent }]}>
            <Text style={[styles.listenText, { color: onAccent }]}>{`▶ ${listening ? labels.listening : labels.listen}`}</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={labels.close} onPress={onClose} testID="reader-note-close" style={styles.close}>
          <Text style={{ color: c.text }}>{labels.close}</Text>
        </Pressable>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase', fontWeight: '700' },
  title: { fontSize: 22, marginTop: 8, marginBottom: 6 },
  quote: { fontSize: 15, fontStyle: 'italic', marginBottom: 10 },
  body: { fontSize: 17, lineHeight: 27, marginBottom: 10 },
  link: { minHeight: 44, justifyContent: 'center' },
  linkLabel: { fontSize: 17, textDecorationLine: 'underline' },
  offer: { marginTop: 6, gap: 10 },
  label: { fontSize: 15 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  listen: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 8, minHeight: 44, justifyContent: 'center' },
  listenText: { fontWeight: '600' },
  close: { padding: 12, minHeight: 44, justifyContent: 'center' },
});
