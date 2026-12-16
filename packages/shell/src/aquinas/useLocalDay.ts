import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { dailyDateKey } from '@libraryofages/kit-core';

export function useLocalDay() {
  const [today, set] = useState(() => dailyDateKey(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      clearTimeout(timer);
      const now = new Date();
      set(dailyDateKey(now));
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(update, Math.min(60000, midnight.getTime() - now.getTime() + 100));
    };
    update();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') update(); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, []);
  return today;
}
