import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { localDay } from './timeZone';

export function useLocalDay() {
  const [today, set] = useState(() => localDay(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      clearTimeout(timer);
      const now = new Date();
      set(localDay(now));
      timer = setTimeout(update, 60100 - now.getTime() % 60000);
    };
    update();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') update(); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, []);
  return today;
}
