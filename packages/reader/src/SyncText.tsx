import {memo,useLayoutEffect,useMemo,useSyncExternalStore} from 'react';
import {Text,type StyleProp,type TextStyle} from 'react-native';
import {tokenAt,type PassageNote,type TimingToken} from './bookSync';
import {useNarrationClock} from './useNarrationClock';

const anchorOf=(t:TimingToken|undefined)=>t&&`${t[3]}:${t[4]}`;
/** Notes on passages the narrator has reached. `starts`: when each note's passage is first read. */
export const noteStarts=(notes:PassageNote[],tokens:TimingToken[])=>notes.map(n=>Math.min(...tokens.filter(t=>t[3]===n.anchor.chapter&&t[4]===n.anchor.verse).map(t=>t[1])));
/** The recording's words by passage, then by place in the passage. The first timing of a word counts. */
export function timedWords(tokens:TimingToken[]):Map<string,Map<number,TimingToken>>{
 const passages=new Map<string,Map<number,TimingToken>>();
 for(const t of tokens){if(t[5]===null)continue;const key=anchorOf(t)!,words=passages.get(key)??new Map<number,TimingToken>();if(!words.has(t[5]))words.set(t[5],t);passages.set(key,words);}
 return passages;
}
/** Where the narrator is, outside React's state: the page listens for a new passage and each passage for its own words, so the clock redraws neither. */
export class NarrationSpot{
 seconds=0;
 /** The word being spoken; none in a pause. */
 token:TimingToken|undefined;
 /** The last word begun, which keeps the passage through a pause. */
 passage:TimingToken|undefined;
 /** Changes when the page around the text must: another passage, a pause begun or ended, or another note reached. */
 key='';
 private listeners=new Set<()=>void>();
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
 snapshot=()=>this.key;
 move(tokens:TimingToken[],starts:number[],seconds:number){
  this.seconds=seconds;
  this.token=tokens[tokenAt(tokens,seconds)];
  this.passage=this.token??tokens.filter(t=>t[1]<=seconds).slice(-1)[0];
  this.key=`${anchorOf(this.token)}|${anchorOf(this.passage)}|${starts.filter(at=>at<=seconds).length}`;
  this.listeners.forEach(listener=>listener());
 }
}
/** Runs the 50 ms clock in a component of its own that draws nothing. */
export function SpotClock({spot,tokens,starts,positionSeconds,playing,rate}:{spot:NarrationSpot;tokens:TimingToken[];starts:number[];positionSeconds:number;playing:boolean;rate:number}){
 const seconds=useNarrationClock(positionSeconds,playing,rate);
 useLayoutEffect(()=>{spot.move(tokens,starts,seconds);},[spot,tokens,starts,seconds]);
 return null;
}
export interface SyncTextProps {spot:NarrationSpot;anchor:string;text:string;words:Map<number,TimingToken>|undefined;enabled:boolean;chapter:number;onWord(seconds:number):void;style:StyleProp<TextStyle>;highlight:StyleProp<TextStyle>}
/** One passage's words. Drawn again only when its own spoken word changes. */
export const SyncText=memo(function SyncText({spot,anchor,text,words,enabled,chapter,onWord,style,highlight}:SyncTextProps){
 const spoken=()=>{const t=spot.token;return enabled&&t&&t[3]===chapter&&anchorOf(t)===anchor?t[5]:null;};
 const current=useSyncExternalStore(spot.subscribe,spoken,spoken);
 const parts=useMemo(()=>{let word=-1;return text.split(/(\s+)/).map(part=>({part,word:/[\p{L}\p{N}]/u.test(part)?++word:null}));},[text]);
 return <Text style={style}>{parts.map(({part,word},i)=>{if(word===null)return part;const timing=words?.get(word),active=current===word;return <Text key={i} testID={active?'sync-current-word':`sync-word-${anchor}-${word}`} accessibilityRole={timing?'button':undefined} accessibilityLabel={timing?`Seek to ${part}`:undefined} onPress={timing?()=>onWord(timing[1]):undefined} style={active?highlight:undefined}>{part}</Text>;})}</Text>;
});
