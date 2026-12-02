import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { CardCopy, CardTitle } from './ConsumerUI';
import type { Catalogue, CatalogueSection } from './content';
import { useShell } from './context';

export function ConsumerCanonMap({ catalogue, sections, division, choose }: {
  catalogue: Catalogue; sections: CatalogueSection[]; division?: string; choose(id?: string): void;
}) {
  const s = useShell();
  const c = s.theme.colors;
  const compact = useWindowDimensions().width < 760;
  const works = new Map(catalogue.works.map(work => [work.id, work.title]));
  const divisions = [{ id: '', title: 'All divisions' }, ...catalogue.sections ?? []];
  const options = divisions.map(section => {
    const active = (division ?? '') === section.id;
    return (
      <Pressable key={section.id} accessibilityRole="button" accessibilityState={{ selected: active }}
        accessibilityLabel={section.title} testID={`canon-division-${section.id || 'all'}`}
        onPress={() => choose(section.id || undefined)} style={[styles.division, {
          borderColor: active ? c.accent : c.border, backgroundColor: active ? c.surface : 'transparent',
        }]}>
        <Text style={{ color: c.text, fontWeight: active ? '700' : '500' }}>{section.title}</Text>
      </Pressable>
    );
  });
  return (
    <View style={[styles.layout, !compact && styles.layoutDesktop]}>
      {compact ? <select aria-label="Canon divisions" value={division ?? ''} onChange={event => choose(event.target.value || undefined)}
        style={{ width: '100%', minHeight: 42, padding: '6px 10px', borderRadius: 6, borderColor: c.border,
          backgroundColor: c.surface, color: c.text, fontSize: 15 }}>
        {divisions.map(section => <option key={section.id} value={section.id}>{section.title}</option>)}
      </select>
        : <View role="navigation" accessibilityLabel="Canon divisions" style={styles.divisionsDesktop}>{options}</View>}
      <View style={styles.sections}>
        {sections.map(section => {
          const bookCount = section.groups.length;
          const volumeCount = section.groups.reduce((count, group) => count + group.workIds.length, 0);
          return (
          <View key={section.id} testID={`shell-catalogue-section-${section.id}`} style={styles.section}>
            <View style={styles.sectionHeader}>
              <CardTitle>{section.title}</CardTitle>
              <Text style={[styles.sectionCount, { color: c.muted }]}>
                {bookCount} {bookCount === 1 ? 'book' : 'books'} · {volumeCount} {volumeCount === 1 ? 'volume' : 'volumes'}
              </Text>
            </View>
            <View style={styles.columns}>
              <Text style={[styles.columnLabel, { color: c.muted }]}>Canonical book</Text>
              <Text style={[styles.columnLabel, styles.volumeColumn, { color: c.muted }]}>Printed volumes</Text>
            </View>
            {section.groups.map(group => {
              const volumes = group.workIds.map(id => ({ id, title: works.get(id) ?? '' }));
              const grouped = volumes.length > 1;
              return (
                <View key={group.id} style={[styles.book, { borderColor: c.border, backgroundColor: grouped
                  ? `${s.consumer!.colors.gold}2b` : c.surface }]}>
                  <Pressable accessibilityRole="link" accessibilityLabel={group.title} testID={`shell-collection-${group.id}`}
                    onPress={() => s.navigate({ name: 'collection', groupId: group.id })} style={styles.bookLink}>
                    <Text style={{ color: c.text, fontSize: 17, lineHeight: 23, fontFamily: s.theme.fonts.serif }}>{group.title}</Text>
                  </Pressable>
                  <View style={[styles.volumes, styles.volumeColumn,
                    { borderLeftColor: grouped ? c.accent : 'transparent' }]}>
                    {volumes.map(volume => (
                      <Pressable key={volume.id} accessibilityRole="link" accessibilityLabel={`${volume.title}, printed volume`}
                        testID={`canon-volume-${volume.id}`} onPress={() => s.navigate({ name: 'work', workId: volume.id })}
                        style={styles.volumeLink}><CardCopy>{volume.title}</CardCopy></Pressable>
                    ))}
                  </View>
                </View>
              );
            })}
          </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  layout: { gap: 16 },
  layoutDesktop: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  divisionsDesktop: { width: 216, gap: 8 },
  division: { minHeight: 42, borderWidth: 1, borderRadius: 7, paddingHorizontal: 12, paddingVertical: 9, justifyContent: 'center' },
  sections: { flex: 1, minWidth: 0, gap: 24 },
  section: { gap: 6 },
  sectionHeader: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', justifyContent: 'space-between', gap: 5, marginBottom: 8 },
  sectionCount: { fontSize: 12 },
  columns: { flexDirection: 'row', paddingHorizontal: 10, paddingVertical: 4 },
  columnLabel: { flex: 1, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  book: { borderWidth: 1, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 3, flexDirection: 'row', alignItems: 'center' },
  bookLink: { flex: 1, paddingVertical: 6, minHeight: 44, justifyContent: 'center' },
  volumes: { paddingLeft: 9, borderLeftWidth: 2 },
  volumeColumn: { flex: 1.15 },
  volumeLink: { minHeight: 40, justifyContent: 'center' },
});
