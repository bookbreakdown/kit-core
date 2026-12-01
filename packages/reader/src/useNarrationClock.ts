import {useEffect,useRef,useState} from 'react';
import {AppState} from 'react-native';
/** Engine samples remain authoritative; interpolation only fills the intervals between them. */
export function useNarrationClock(seconds:number,playing:boolean,rate=1){
 const sample=useRef({seconds,at:Date.now(),playing,rate});
 const [clock,setClock]=useState(seconds);
 useEffect(()=>{sample.current={seconds,at:Date.now(),playing,rate};setClock(seconds);},[seconds,playing,rate]);
 useEffect(()=>{const tick=()=>{const s=sample.current;setClock(s.seconds+(s.playing?(Date.now()-s.at)/1000*s.rate:0));};const interval=setInterval(tick,50);const sub=AppState.addEventListener('change',state=>{if(state==='active')tick();});return()=>{clearInterval(interval);sub.remove();};},[]);
 return clock;
}
