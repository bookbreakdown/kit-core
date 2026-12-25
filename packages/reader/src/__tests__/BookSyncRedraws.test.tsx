/** The narration clock ticks 20 times a second. It must not redraw the page: a long article then takes longer to draw than to hear. */
import {act,render} from '@testing-library/react-native';
import {BookSyncReader} from '../BookSyncReader';
import type {TimingToken} from '../bookSync';
/** Every word the reader draws, by passage, and how often the page around the text is drawn. */
const mockDrawn={words:{} as Record<string,number>,pages:0};
jest.mock('react/jsx-runtime',()=>{
 const real=jest.requireActual('react/jsx-runtime');
 const counted=(make:(...a:unknown[])=>unknown)=>(type:unknown,props:{testID?:string;accessibilityLabel?:string},key:unknown)=>{
  const {Text,View}=require('react-native'); // only the reader's own elements, not what React Native makes of them
  if(type===View&&props?.testID==='verse-reader')mockDrawn.pages++;
  const word=/^sync-word-(\d+:\d+)-/.exec(props?.testID??'')?.[1]??(props?.testID==='sync-current-word'?'spoken':null);
  if(type===Text&&word)mockDrawn.words[word]=(mockDrawn.words[word]??0)+1;
  return make(type,props,key);
 };
 return{...real,jsx:counted(real.jsx),jsxs:counted(real.jsxs)};
});
const theme={name:'t',colors:{background:'#fff',text:'#000',muted:'#777',accent:'#264',surface:'#eee',border:'#ddd'},fonts:{serif:'serif',sans:'sans'}};
/** A word every 0.4 s, as in ordinary speech, with a short pause after each, or none. */
function article(sizes:number[],pause=.05){
 const tokens:TimingToken[]=[];let at=0;
 const verses=sizes.map((size,i)=>({anchor:`1:${i+1}`,source_label:String(i+1),text:Array.from({length:size},(_,word)=>{tokens.push([`w${word}`,at,at+.4-pause,1,i+1,word]);at+=.4;return`w${word}`;}).join(' ')}));
 return{verses,tokens};
}
beforeEach(()=>{jest.useFakeTimers();mockDrawn.words={};mockDrawn.pages=0;});afterEach(()=>jest.useRealTimers());
test.each([['short',[10,20,30]],['long',[10,83,17,13,309,195,245,160,115,63,92]]])('10 seconds of a %s article: only the passage being read is drawn again',(_name,sizes)=>{
 const {verses,tokens}=article(sizes as number[]);
 const page=(positionSeconds:number)=><BookSyncReader theme={theme} verses={verses} tokens={tokens} positionSeconds={positionSeconds} sources={[{key:'a',label:'A'}]} sourceKey="a" chapters={[1]} chapter={1} notes={[]} playing onSourceChange={()=>{}} onNavigate={()=>{}} onSeek={()=>{}} onTogglePlayback={()=>{}} onNotePlay={()=>{}} onNoteClose={()=>{}}/>;
 const view=render(page(0));
 expect(mockDrawn.words['1:3']).toBeGreaterThanOrEqual((sizes as number[])[2]); // the count works: every word has been drawn
 mockDrawn.words={};mockDrawn.pages=0;
 for(let second=1;second<=10;second++){for(let tick=0;tick<20;tick++)act(()=>{jest.advanceTimersByTime(50);});view.rerender(page(second));}
 act(()=>{jest.advanceTimersByTime(100);});
 expect(view.getByTestId('sync-current-word')).toHaveTextContent('w15');
 const {spoken,...passages}=mockDrawn.words;
 expect(Object.keys(passages).sort()).toEqual(['1:1','1:2']); // 25 words in: the first two passages, and nothing else
 expect(spoken).toBeLessThanOrEqual(26);
 // Twice for each word (its start and its end), never once for each of the 200 ticks.
 expect(passages['1:1']).toBeLessThanOrEqual(10*2*10);expect(passages['1:2']).toBeLessThanOrEqual((sizes as number[])[1]*2*17);
 // The page around the text: a pause begun or ended, and the player's own report once a second.
 expect(mockDrawn.pages).toBeLessThanOrEqual(2*26+10);
});
test('without pauses between words the page around the text is drawn once a second, not once a word',()=>{
 const {verses,tokens}=article([10,20,30],0);
 const page=(positionSeconds:number)=><BookSyncReader theme={theme} verses={verses} tokens={tokens} positionSeconds={positionSeconds} sources={[{key:'a',label:'A'}]} sourceKey="a" chapters={[1]} chapter={1} notes={[]} playing onSourceChange={()=>{}} onNavigate={()=>{}} onSeek={()=>{}} onTogglePlayback={()=>{}} onNotePlay={()=>{}} onNoteClose={()=>{}}/>;
 const view=render(page(0));mockDrawn.pages=0;
 for(let second=1;second<=10;second++){for(let tick=0;tick<20;tick++)act(()=>{jest.advanceTimersByTime(50);});view.rerender(page(second));}
 expect(mockDrawn.pages).toBeLessThanOrEqual(15); // ten reports and one new passage
});
test('new timings under the same notes still mark the note now reached as heard',()=>{
 const note=(id:number,verse:number)=>({id,title:`N${id}`,category:'x',text:'',audio_url:null,locked:false,anchor:{chapter:1,verse,word_start:0,word_end:0,quote:''}});
 const notes=[note(1,1),note(2,2)] as unknown as React.ComponentProps<typeof BookSyncReader>['notes'];
 const first:TimingToken[]=[['a',0,1,1,1,0],['c',2,60,1,3,0],['b',90,91,1,2,0]],later:TimingToken[]=[['b',0,1,1,2,0],['c',2,60,1,3,0],['a',90,91,1,1,0]];
 const page=(tokens:TimingToken[])=><BookSyncReader theme={theme} verses={[1,2,3].map(i=>({anchor:`1:${i}`,source_label:String(i),text:'w'}))} tokens={tokens} positionSeconds={5} sources={[]} sourceKey="a" chapters={[1]} chapter={1} notes={notes} playing onSourceChange={()=>{}} onNavigate={()=>{}} onSeek={()=>{}} onTogglePlayback={()=>{}} onNotePlay={()=>{}} onNoteClose={()=>{}}/>;
 const view=render(page(first));view.rerender(page(later));act(()=>{jest.advanceTimersByTime(3000);});
 expect(view.getByLabelText('Chapter note: N2')).toHaveTextContent(/heard/);
});
