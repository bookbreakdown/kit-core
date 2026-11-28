/** Positions supplied by the timing importer; the reader never searches source text. */
export type TimingToken = [string,number,number,number|null,number|null,number|null];
export interface PassageNote { id:number|string;category:string;title:string;text:string|null;audio_url:string|null;locked:boolean;anchor:{chapter:number;verse:number;word_start:number;word_end:number;quote:string} }
export function tokenAt(tokens:TimingToken[],seconds:number):number {
 let lo=0,hi=tokens.length-1,found=-1;
 while(lo<=hi){const mid=(lo+hi)>>1;if(tokens[mid][1]<=seconds){found=mid;lo=mid+1;}else hi=mid-1;}
 return found>=0&&seconds<tokens[found][2]?found:-1;
}
/** About ten seconds back, then to the start of that sentence. Never into a heading. */
export function sentenceRewind(tokens:TimingToken[],seconds:number):number {
 const target=Math.max(0,seconds-10);let index=tokens.findIndex(t=>t[2]>=target&&t[4]!==null);
 if(index<0)return 0;
 while(index>0&&tokens[index-1][4]!==null&&!/[.!?]["'’”)]*$/.test(tokens[index-1][0]))index--;
 return tokens[index]?.[1]??0;
}
export function passageNoteActive(note:PassageNote,token:TimingToken|undefined):boolean {return !!token&&token[3]===note.anchor.chapter&&token[4]===note.anchor.verse;}

const CATEGORY_ICONS:Record<string,string>={canon_status:"C",source_translation:"S",numbering:"#",names_places:"P",key_concepts:"K",liturgy_practice:"L",history_dating:"H",parallels:"=",textual_variants:"V"};
export function noteIcon(note:PassageNote):string{return note.locked?"L":CATEGORY_ICONS[note.category]??"*";}
