import { useEffect, useState } from 'react';
import { AppState, type ImageSourcePropType } from 'react-native';
import { dailyDateKey } from '@libraryofages/kit-core';
import { consumerDocumentPath, type ConsumerConfig, type NativeHomePresentation } from './consumer';
import type { DailyAnswer } from './content';
import { useShell } from './context';
import { NativeConsumerHome, type NativeDailyRows } from './NativeConsumerHome';
import { hasDailyArchive } from './NativeDailyArchive';
import { NavigatorHome } from './home/NavigatorHome';
import type { HomeListenComponent } from './home/HomeListen';
import { useNavigator } from './navigator/NavigatorProvider';
import { parseRoute } from './route';
import { useLoad } from './screens';

type HomeProps = {
  consumer: ConsumerConfig;
  presentation: NativeHomePresentation;
  artwork?: ImageSourcePropType;
  /** The navigator Home's Listen control (Chunk 9c passes the shared ListenButton). */
  Listen?: HomeListenComponent;
};

/**
 * Home on a phone. With the navigator active (config block + `/toc` answered) it is the navigator Home (Chunk 10);
 * otherwise today's Home exactly, with today's daily rows only for an app that has the old daily surfaces (Aquinas).
 */
export function NativeHomeScreen({ Listen, ...props }: HomeProps) {
  const s = useShell();
  const nav = useNavigator();
  const navigate = (href: string) => {
    const route = parseRoute(href, ['home', ...s.config.shell.tabs.filter((tab) => tab !== 'home')]);
    if (route) s.navigate(route);
  };
  if (nav?.active) return <NavigatorHome consumer={props.consumer} Listen={Listen} />;
  if (hasDailyArchive(s.config)) return <NativeHomeWithDaily {...props} navigate={navigate} />;
  return <NativeConsumerHome {...props} navigate={navigate} />;
}

function NativeHomeWithDaily(props: HomeProps & { navigate(href: string): void }) {
  const s = useShell();
  const [date, setDate] = useState(() => dailyDateKey(new Date()));
  useEffect(() => {
    const updateDate = () => setDate(dailyDateKey(new Date()));
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') updateDate(); });
    const clock = setInterval(updateDate, 60_000);
    return () => { appState.remove(); clearInterval(clock); };
  }, []);
  const answer = useLoad(() => s.content.daily(date), [s.content, date]);
  const daily = answer.data?.date === date ? asDailyRows(answer.data) :
    answer.error ? { state: 'unavailable' as const, message: answer.error } : { state: 'loading' as const };
  return <NativeConsumerHome {...props} daily={daily} reloadDaily={answer.reload} />;
}

function asDailyRows(answer: DailyAnswer): NativeDailyRows {
  const reading = answer.devotional ?? (answer.document?.kind === 'devotional'
    ? { title: answer.title, document: answer.document } : undefined);
  if (!reading) return { state: 'unavailable', message: 'Today’s devotional is unavailable.' };
  return {
    state: 'ready',
    devotional: { title: reading.title, href: consumerDocumentPath(reading.document) },
    ...(answer.learning ? { learning: { title: answer.learning.title, href: consumerDocumentPath(answer.learning.document) } } : {}),
  };
}
