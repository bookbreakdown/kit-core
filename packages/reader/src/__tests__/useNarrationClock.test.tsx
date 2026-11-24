import {act,renderHook} from '@testing-library/react-native';
import {AppState} from 'react-native';
import {useNarrationClock} from '../useNarrationClock';
beforeEach(()=>jest.useFakeTimers());afterEach(()=>jest.useRealTimers());
test('fills engine intervals, accepts authoritative seeks, holds pause and resumes at rate',()=>{const v=renderHook(({seconds,playing,rate})=>useNarrationClock(seconds,playing,rate),{initialProps:{seconds:10,playing:true,rate:1}});act(()=>jest.advanceTimersByTime(550));expect(v.result.current).toBeCloseTo(10.55,2);v.rerender({seconds:20,playing:false,rate:1});act(()=>jest.advanceTimersByTime(1000));expect(v.result.current).toBe(20);v.rerender({seconds:20,playing:true,rate:1.5});act(()=>jest.advanceTimersByTime(1000));expect(v.result.current).toBeCloseTo(21.5,2);});
