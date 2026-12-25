import {useCallback,useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {ThemeColors} from '@libraryofages/kit-core';
import {AppState,Platform,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {NarrationSpot,noteStarts,SpotClock,SyncText,timedWords} from './SyncText';
import {VerseReader,type VerseReaderProps,type NumberedVerse} from './VerseReader';
import {passageNoteActive,noteIcon,type PassageNote,type TimingToken} from './bookSync';
export interface BookSyncReaderProps extends VerseReaderProps {tokens:TimingToken[];positionSeconds:number;playing:boolean;notes:PassageNote[];onSeek(seconds:number):void;onTogglePlayback():void;onNotePlay(note:PassageNote):void;onNoteClose():void;onNoteOpen?(note:PassageNote):void;notePlaying?:boolean;audioError?:string|null;downloadAction?:React.ReactNode;playbackRate?:number;renderNoteIcon?(note:PassageNote):React.ReactNode;following?:boolean;onFollowingChange?(following:boolean):void;openedNote?:PassageNote|null;narrationPlaying?:boolean;onNarrationToggle?():void;
 /** Host content under an open note's body (for example a locked note's label and offer). */
 renderNoteFooter?(note:PassageNote):React.ReactNode;
 /** False for an edition with notes but no recording: no narration toolbar, sticky notes or Pause/Resume; note marks and the note sheet stay. */
 narration?:boolean;
 /** Playback resumed from the shared player while this chapter is open. */
 resumeRevision?:number}
/** Audio time comes from the host engine, including its lock-screen progress events. */
export function BookSyncReader({tokens,positionSeconds,playing,notes,onSeek,onTogglePlayback,onNotePlay,onNoteClose,onNoteOpen,notePlaying,audioError,downloadAction,playbackRate=1,renderNoteIcon,following:externalFollowing,onFollowingChange,openedNote,narrationPlaying,onNarrationToggle,renderNoteFooter,narration=true,resumeRevision,...props}:BookSyncReaderProps){
 const s=useMemo(()=>styles(props.theme.colors),[props.theme]);
 const [enabled,setEnabled]=useState(true),[localFollowing,setLocalFollowing]=useState(true),[settings,setSettings]=useState(false),[localOpen,setOpen]=useState<PassageNote|null>(null),[passed,setPassed]=useState<Array<string|number>>([]);
 const open=openedNote===undefined?localOpen:openedNote,narrationIsPlaying=narrationPlaying??playing;
 const following=externalFollowing??localFollowing,setFollowing=(value:boolean)=>{setLocalFollowing(value);onFollowingChange?.(value);};
 const lastResume=useRef(resumeRevision);
 useEffect(()=>{
  if(!playing||!resumeRevision||lastResume.current===resumeRevision)return;
  lastResume.current=resumeRevision;
  setEnabled(true);
  setLocalFollowing(true);
  onFollowingChange?.(true);
 },[playing,resumeRevision,onFollowingChange]);
 const togglePlayback=()=>{
  if(!playing){setEnabled(true);setFollowing(true);}
  onTogglePlayback();
 };
 const starts=useMemo(()=>noteStarts(notes,tokens),[notes,tokens]),words=useMemo(()=>timedWords(tokens),[tokens]);
 const [spot]=useState(()=>{const first=new NarrationSpot();first.move(tokens,starts,positionSeconds);return first;});
 const place=useSyncExternalStore(spot.subscribe,spot.snapshot,spot.snapshot),token=spot.token,activeNotes=notes.filter(n=>passageNoteActive(n,spot.passage));
 const latest=useRef({notes,starts,onSeek,setFollowing});latest.current={notes,starts,onSeek,setFollowing};
 const collect=()=>{const s=latest.current;setPassed(old=>{const reached=s.notes.filter((n,i)=>s.starts[i]<=spot.seconds&&!old.includes(n.id));return reached.length?[...old,...reached.map(n=>n.id)]:old;});};
 useEffect(()=>{collect();},[place,notes,starts]);
 useEffect(()=>{const sub=AppState.addEventListener('change',()=>collect());return()=>sub.remove();},[]);
 const onWord=useCallback((seconds:number)=>{latest.current.onSeek(seconds);latest.current.setFollowing(true);},[]);
 const openNote=(n:PassageNote)=>{setOpen(n);onNoteOpen?.(n);};
 const close=()=>{setOpen(null);onNoteClose();};
 const label=(n:PassageNote,heard=false)=><View style={{flexDirection:'row',alignItems:'center',gap:7,flexShrink:1}}>{renderNoteIcon?renderNoteIcon(n):<Text style={s.noteText}>{noteIcon(n)}</Text>}<Text style={s.noteText}>{n.title}{heard?' · heard':''}{n.locked?' · locked':''}</Text></View>;
 const renderVerse=(verse:NumberedVerse)=><View><SyncText spot={spot} anchor={verse.anchor} text={verse.text} words={words.get(verse.anchor)} enabled={enabled} chapter={props.chapter} onWord={onWord} style={s.body} highlight={s.highlight}/>{notes.filter(n=>`${n.anchor.chapter}:${n.anchor.verse}`===verse.anchor).map(n=><Pressable key={n.id} accessibilityRole="button" accessibilityLabel={`Note: ${n.title}${n.locked?' (locked)':''}`} onPress={()=>openNote(n)} style={s.note}>{label(n)}</Pressable>)}</View>;
 const actions=!narration?(audioError?<Text accessibilityRole="alert" style={s.error}>{audioError}</Text>:null):<View><View style={s.toolbar}><Pressable accessibilityRole="button" accessibilityLabel={playing?'Pause narration':'Play narration'} onPress={togglePlayback} style={s.play}><Text style={s.playText}>{playing?'Ⅱ Pause':'▶ Listen'}</Text></Pressable><Text style={s.clock} testID="narration-position">{Math.floor(positionSeconds/60)}:{String(Math.floor(positionSeconds%60)).padStart(2,'0')}</Text><Pressable accessibilityRole="button" accessibilityLabel="Reading settings" onPress={()=>setSettings(!settings)} style={s.small}><Text>Aa</Text></Pressable>{downloadAction}</View>{audioError?<Text accessibilityRole="alert" style={s.error}>{audioError}</Text>:null}{settings?<View style={s.settings}><Text style={s.caption}>READING SETTINGS</Text><Pressable accessibilityRole="switch" accessibilityLabel="Book Sync" accessibilityState={{checked:enabled}} onPress={()=>setEnabled(!enabled)} style={s.small}><Text>Book Sync {enabled?'On':'Off'}</Text></Pressable></View>:null}{!following?<Pressable accessibilityRole="button" accessibilityLabel="Back to narration" onPress={()=>setFollowing(true)} style={s.return}><Text style={s.noteText}>↓ Back to narration</Text></Pressable>:null}{activeNotes.map(n=><Pressable testID="sticky-note" key={n.id} accessibilityRole="button" accessibilityLabel={`Current note: ${n.title}`} onPress={()=>openNote(n)} style={s.sticky}>{label(n)}<Text style={s.caption}>NOTE ON THIS PASSAGE</Text></Pressable>)}</View>;
 return <View style={{flex:1}}><SpotClock spot={spot} tokens={tokens} starts={starts} positionSeconds={positionSeconds} playing={playing} rate={playbackRate}/><VerseReader {...props} headingActive={enabled&&playing&&!!token&&token[4]===null} renderVerse={renderVerse} follow={following&&enabled&&playing} activeAnchor={token?.[4]!==null?`${token?.[3]}:${token?.[4]}`:undefined} onUserScroll={()=>{if(playing)setFollowing(false);}} readerActions={actions} beforeText={<>{props.beforeText}{notes.length?<View style={s.list}><Text style={s.caption}>NOTES IN THIS CHAPTER</Text>{notes.map(n=><Pressable accessibilityRole="button" key={n.id} accessibilityLabel={`Chapter note: ${n.title}`} onPress={()=>openNote(n)} style={s.small}>{label(n,passed.includes(n.id))}</Pressable>)}</View>:null}</>}/>{open?<View style={s.overlay} testID="note-popup"><Pressable style={{flex:1}} accessibilityRole="button" accessibilityLabel="Close note" onPress={close}/><View style={s.popup}><ScrollView><Text style={s.caption}>Annotation</Text><Text style={s.title}>{open.title}{open.locked?' · locked':''}</Text>{open.text?<Text style={s.noteBody}>{open.text}</Text>:null}{renderNoteFooter?.(open)}<View style={s.toolbar}>{open.audio_url&&!open.locked?<Pressable accessibilityRole="button" accessibilityLabel="Play note" onPress={()=>onNotePlay(open)} style={s.play}><Text style={s.playText}>{notePlaying?'▶ Listening':'▶ Listen'}</Text></Pressable>:null}{narration?<Pressable accessibilityRole="button" accessibilityLabel={narrationIsPlaying?'Pause narration in note':'Resume narration in note'} onPress={onNarrationToggle??onTogglePlayback} style={s.small}><Text>{narrationIsPlaying?'Pause':'Resume'}</Text></Pressable>:null}<Pressable accessibilityRole="button" accessibilityLabel="Close note" onPress={close} style={s.small}><Text>Close</Text></Pressable></View></ScrollView></View></View>:null}</View>;
}
/** Colours come only from the host theme (contracts: Theme). Optional tokens fall back to the six base tokens. */
// iOS has no "serif" family.
const serif=()=>Platform.OS==='ios'?'Georgia':'serif';
function styles(c:ThemeColors){
 const ornament=c.ornament??c.accent,raised=c.raised??c.surface,selected=c.selected??c.surface,onAccent=c.onAccent??c.background,danger=c.danger??c.accent,highlight=c.highlight??c.surface,onHighlight=c.onHighlight??c.text;
 return StyleSheet.create({body:{fontSize:20,lineHeight:34,fontFamily:serif(),color:c.text},highlight:{backgroundColor:highlight,color:onHighlight,borderRadius:3},toolbar:{flexDirection:'row',alignItems:'center',gap:12,padding:12,flexWrap:'wrap'},play:{backgroundColor:c.accent,paddingHorizontal:16,paddingVertical:12,borderRadius:8},playText:{color:onAccent,fontWeight:'600'},clock:{fontSize:12,color:c.muted,fontVariant:['tabular-nums']},small:{padding:12,minHeight:44,justifyContent:'center'},note:{alignSelf:'flex-start',paddingVertical:10,paddingHorizontal:4},noteText:{fontSize:14,color:ornament},caption:{fontSize:10,letterSpacing:1.2,color:ornament,textTransform:'uppercase'},settings:{paddingHorizontal:16,paddingVertical:8,backgroundColor:c.surface},return:{padding:12,alignItems:'center',backgroundColor:selected},sticky:{paddingHorizontal:18,paddingVertical:10,flexDirection:'row',justifyContent:'space-between',gap:12,backgroundColor:highlight,borderBottomWidth:1,borderColor:c.border},list:{borderTopWidth:1,borderColor:c.border,paddingTop:18,marginBottom:30},overlay:{position:'absolute',top:0,right:0,bottom:0,left:0,backgroundColor:c.scrim,justifyContent:'flex-end'},popup:{maxHeight:'75%',backgroundColor:raised,borderTopLeftRadius:20,borderTopRightRadius:20,padding:24},title:{fontSize:25,fontFamily:serif(),color:c.text,marginVertical:14},noteBody:{fontSize:17,lineHeight:29,color:c.text},error:{fontSize:13,color:danger,paddingHorizontal:18,paddingBottom:10}});
}
