import { useEffect, useMemo, useRef, useState } from 'react';
import type { Theme, ThemeColors } from '@libraryofages/kit-core';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

/** Break only native text layout boxes; source bytes, labels and anchors stay whole. */
export function readerTextChunks(text: string, limit = 1800): string[] {
  const chunks: string[] = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + limit);
    if (end < text.length) { const space = text.lastIndexOf(' ', end); if (space > start) end = space + 1; }
    chunks.push(text.slice(start, end)); start = end;
  }
  return chunks;
}

export interface NumberedVerse { anchor: string; source_label: string; display_number?: string; text: string }
export interface ReaderSource { key: string; label: string }
export interface VerseReaderProps {
  verses: NumberedVerse[];
  sources: ReaderSource[];
  sourceKey: string;
  chapters: number[];
  chapter: number;
  chapterLabels?: Record<string,string>;
  initialVerse?: string;
  numberingLabel?: string;
  onSourceChange(key: string): void;
  onNavigate(chapter: number, verse: string): void;
  beforeText?: React.ReactNode;
  /** Rendered after the last verse (for example where a host's free preview ends). */
  afterText?: React.ReactNode;
  title?: string;
  headingActive?:boolean;
  renderVerse?(verse:NumberedVerse):React.ReactNode;
  activeAnchor?:string;
  follow?:boolean;
  onUserScroll?():void;
  readerActions?:React.ReactNode;
  /** The host's theme; the reader has no colours of its own. */
  theme: Theme;
}

/** A source-neutral numbered-text surface. Availability and source decisions belong to its host API. */
export function VerseReader({ verses, sources, sourceKey, chapters, chapter, chapterLabels = {}, initialVerse, numberingLabel = 'Verse / paragraph', onSourceChange, onNavigate, beforeText, afterText, title, headingActive=false, renderVerse, activeAnchor, follow, onUserScroll, readerActions, theme }: VerseReaderProps) {
  const s = useMemo(() => styles(theme.colors), [theme]);
  const { width, height } = useWindowDimensions();
  const scroll = useRef<ScrollView>(null);
  const positions = useRef<Record<string, number>>({});
  const [picker, setPicker] = useState(false);
  const [chapterPicker, setChapterPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const source = sources.find((item) => item.key === sourceKey);
  const targetAnchor = initialVerse ? verses.find((v) => v.source_label === initialVerse || v.anchor === `${chapter}:${initialVerse}` || v.anchor === initialVerse)?.anchor : undefined;
  useEffect(() => { setChapterPicker(false); setError(null); }, [chapter, initialVerse]);
  const jump = (anchor: string, y: number) => {
    if (targetAnchor && anchor === targetAnchor) scroll.current?.scrollTo({ y: Math.max(0, y - 24), animated: false });
  };
  useEffect(() => {
    if (!initialVerse) { scroll.current?.scrollTo({ y: 0, animated: false }); return; }
    if (!targetAnchor) { setError('That verse or paragraph is not present in this source chapter.'); return; }
    if (positions.current[targetAnchor] !== undefined) jump(targetAnchor, positions.current[targetAnchor]);
  }, [chapter, initialVerse, verses, targetAnchor]);
  useEffect(()=>{if(follow&&activeAnchor&&positions.current[activeAnchor]!==undefined)scroll.current?.scrollTo({y:Math.max(0,positions.current[activeAnchor]-40),animated:true});},[follow,activeAnchor]);
  const chapterName = (n: number) => chapterLabels[String(n)] ?? `Chapter ${n}`;
  /** Tapping a chapter goes there at once (S16: no separate chapter/verse form). */
  const choose = (n: number) => { setChapterPicker(false); setError(null); if (n !== chapter) onNavigate(n, ''); };
  const columns = Math.max(4, Math.min(10, Math.floor((Math.min(width, 540) - 40) / 58)));
  const named = Object.keys(chapterLabels).length > 0;
  return <View style={s.root} testID="verse-reader">
    <View style={s.controls}>
      <Text style={s.caption}>TEXT SOURCE</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Source: ${source?.label ?? sourceKey}`} accessibilityState={{ expanded: picker }} onPress={() => { setChapterPicker(false); setPicker(!picker); }} style={s.sourceButton} testID="source-switcher">
        <Text numberOfLines={2} style={s.sourceText}>{source?.label ?? sourceKey}</Text><Text style={s.chevron}>{picker ? '−' : '+'}</Text>
      </Pressable>
      {picker ? <View style={s.options}><ScrollView nestedScrollEnabled testID="source-options" style={{maxHeight:Math.max(90,Math.min(230,height*.3))}}>{sources.map((item) => <Pressable accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ selected: item.key === sourceKey }} key={item.key} onPress={() => { setPicker(false); onSourceChange(item.key); }} style={[s.option, item.key === sourceKey && s.selected]}><Text style={s.optionText}>{item.label}</Text>{item.key === sourceKey ? <Text>✓</Text> : null}</Pressable>)}</ScrollView></View> : null}
      {chapters.length > 1 || named ? <Pressable accessibilityRole="button" accessibilityLabel={`Chapter: ${chapterName(chapter)}`} accessibilityState={{ expanded: chapterPicker }} onPress={() => { setPicker(false); setChapterPicker(!chapterPicker); }} style={s.chapterButton} testID="chapter-picker">
        <Text numberOfLines={1} style={s.chapterButtonText}>{chapterName(chapter)}</Text><Text style={s.chevron}>{chapterPicker ? '−' : '⌄'}</Text>
      </Pressable> : null}
      {chapterPicker ? <ScrollView nestedScrollEnabled testID="chapter-options" style={[s.options, { maxHeight: Math.max(120, Math.min(320, height * .4)) }]}>
        {named ? chapters.map(n => <Pressable accessibilityRole="button" accessibilityLabel={chapterName(n)} accessibilityState={{ selected: n === chapter }} key={n} testID={`chapter-picker-${n}`} style={[s.option, n === chapter && s.selected]} onPress={() => choose(n)}><Text style={s.optionText}>{chapterName(n)}</Text>{n === chapter ? <Text>✓</Text> : null}</Pressable>)
          : <View style={s.grid}>{chapters.map(n => <Pressable accessibilityRole="button" accessibilityLabel={chapterName(n)} accessibilityState={{ selected: n === chapter }} key={n} testID={`chapter-picker-${n}`} style={[s.cell, { width: `${100 / columns}%` }]} onPress={() => choose(n)}><View style={[s.cellInner, n === chapter && s.cellCurrent]}><Text style={[s.cellText, n === chapter && s.cellTextCurrent]}>{n}</Text></View></Pressable>)}</View>}
      </ScrollView> : null}
      {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
    </View>
    {readerActions}
    <ScrollView onScrollBeginDrag={onUserScroll} ref={scroll} contentContainerStyle={s.scroll} testID="verse-scroll">
      <View style={s.column}>
        {beforeText}
        {title ? <Text testID={headingActive?'sync-current-heading':'chapter-title'} style={[s.chapterTitle,headingActive&&s.headingActive]}>{title}</Text> : null}
        {verses.map((verse) => <View key={verse.anchor} nativeID={`verse-${verse.anchor}`} accessibilityLabel={`${numberingLabel} ${verse.source_label}`} onLayout={(event) => { const y = event.nativeEvent.layout.y; positions.current[verse.anchor] = y; jump(verse.anchor, y); }} style={s.verse} testID={`verse-${verse.anchor}`}>
          <Text style={s.number}>{verse.display_number??verse.source_label}</Text><View style={s.bodyColumn}>{renderVerse?renderVerse(verse):readerTextChunks(verse.text).map((chunk,index)=><Text key={index} selectable style={[s.body, width >= 700 && s.tablet]}>{chunk}</Text>)}</View>
        </View>)}
        {afterText}
      </View>
    </ScrollView>
  </View>;
}

/** Colours come only from the host theme (contracts: Theme). Optional tokens fall back to the six base tokens. */
// iOS has no "serif" family.
const serif=()=>Platform.OS==='ios'?'Georgia':'serif';
function styles(c:ThemeColors){
 const ornament=c.ornament??c.accent,raised=c.raised??c.surface,selected=c.selected??c.surface,onAccent=c.onAccent??c.background,danger=c.danger??c.accent,highlight=c.highlight??c.surface,onHighlight=c.onHighlight??c.text;
 return StyleSheet.create({
  root:{flex:1,backgroundColor:c.background},controls:{paddingHorizontal:20,paddingTop:14,paddingBottom:12,borderBottomWidth:1,borderColor:c.border,backgroundColor:c.surface},
  caption:{fontSize:10,letterSpacing:2,color:c.muted,fontWeight:'700',marginBottom:5},sourceButton:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12},sourceText:{fontSize:15,color:c.text,fontWeight:'600',flex:1},chevron:{fontSize:25,color:ornament},options:{borderWidth:1,borderColor:c.border,backgroundColor:raised,borderRadius:10,marginVertical:8,overflow:'hidden'},option:{minHeight:48,padding:12,flexDirection:'row',justifyContent:'space-between',gap:10},optionText:{fontSize:14,color:c.text,flex:1},selected:{backgroundColor:selected},
  chapterButton:{minHeight:44,marginTop:4,alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:10,borderWidth:1,borderColor:c.border,borderRadius:999,paddingHorizontal:16,backgroundColor:raised,maxWidth:'100%'},chapterButtonText:{fontSize:15,color:c.text,fontWeight:'600',flexShrink:1},
  grid:{flexDirection:'row',flexWrap:'wrap',padding:6},cell:{padding:4},cellInner:{minHeight:44,borderRadius:8,borderWidth:1,borderColor:c.border,alignItems:'center',justifyContent:'center',backgroundColor:raised},cellCurrent:{backgroundColor:c.accent,borderColor:c.accent},cellText:{fontSize:15,color:c.text},cellTextCurrent:{color:onAccent,fontWeight:'700'},error:{color:danger,fontSize:13,marginTop:10},
  scroll:{paddingHorizontal:22,paddingTop:30,paddingBottom:80,alignItems:'center'},column:{width:'100%',maxWidth:730},chapterTitle:{fontSize:28,fontFamily:serif(),color:c.text,marginBottom:30},verse:{flexDirection:'row',gap:9,marginBottom:15},number:{fontSize:11,lineHeight:17,color:ornament,paddingTop:2,minWidth:18,maxWidth:85,fontWeight:'700'},bodyColumn:{flex:1},body:{fontSize:19,lineHeight:32,color:c.text,fontFamily:serif()},tablet:{fontSize:22,lineHeight:37},
  headingActive:{backgroundColor:highlight,color:onHighlight},
 });
}
