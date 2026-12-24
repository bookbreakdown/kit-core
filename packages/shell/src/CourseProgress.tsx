import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Btn, Txt } from '@libraryofages/auth';
import { courseActivity, courseProgress, type CourseActivity } from '@libraryofages/kit-core';
import type { CourseAnswer, CourseEntry } from './content';
import { consumerDocumentPath } from './consumer';
import { useShell } from './context';
import { documentRoute, type Route } from './route';

const EMPTY: CourseActivity = new Map();

export function useCourseActivity(enabled = true): CourseActivity {
  const { courseProgress: store } = useShell();
  const [result, setResult] = useState<{ store: typeof store; activity: CourseActivity } | null>(null);
  useEffect(() => {
    if (!store || !enabled) return;
    let active = true;
    let version = 0;
    const refresh = async () => {
      const request = ++version;
      const [modules, places] = await Promise.all([store.list('course'), store.list('reading')]);
      if (active && request === version) setResult({ store, activity: courseActivity(modules, places) });
    };
    const stop = store.subscribe((changed) => {
      if (changed.some((record) => record.kind === 'course' || record.kind === 'reading')) void refresh();
    });
    void refresh();
    return () => { active = false; stop(); };
  }, [store, enabled]);
  return enabled && result && result.store === store ? result.activity : EMPTY;
}

type Course = CourseEntry | CourseAnswer['course'];

export function getCourseProgress(course: Course, activity: CourseActivity) {
  const lessons = 'lessons' in course ? course.lessons : null;
  const moduleIds = lessons?.map((lesson) => lesson.id) ?? course.moduleIds
    ?? Array.from({ length: course.lessonCount ?? 0 }, (_, i) => `${course.id}.${i + 1}`);
  const modules = moduleIds.map((id, i) => ({ id, open: lessons ? lessons[i].access.state === 'free' : course.openModuleIds?.includes(id) }));
  return courseProgress(modules, activity);
}

type Progress = ReturnType<typeof getCourseProgress>;

export function CourseProgressSummary({ progress }: { progress: Progress }) {
  const { colors } = useShell().theme;
  const { total, ordinal, completed, current } = progress;
  if (!total) return null;
  return <View style={styles.summary} testID="course-progress">
    <Txt variant="label">{current ? `Module ${ordinal} of ${total}` : 'Course complete'}</Txt>
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Course progress"
      accessibilityValue={{ min: 0, max: total, now: completed.size }} style={[styles.track, { backgroundColor: colors.border }]}>
      <View style={[styles.fill, { backgroundColor: colors.accent, width: `${completed.size / total * 100}%` }]} />
    </View>
    <Txt variant="muted">{`${completed.size} of ${total} completed`}</Txt>
  </View>;
}

export function CourseProgressAction({ course, progress, startLabel = 'Start Course', onOpen }: {
  course: Course; progress: Progress; startLabel?: string; onOpen?(route: Route): void;
}) {
  const s = useShell();
  const { current, started } = progress;
  if (!current) return null;
  const overview = () => s.navigate({ name: 'course', courseId: course.id });
  const lesson = 'lessons' in course ? course.lessons.find((item) => item.id === current.id) : null;
  const open = () => {
    if (!current.open) {
      if (lesson?.access.offerKey) s.showOffer(lesson.access.offerKey);
      else overview();
      return;
    }
    const ref = lesson?.document ?? { kind: 'lesson', id: current.id };
    const route = documentRoute(ref);
    if (s.sharedBrowserReader && !(s.webReader && route)) window.location.assign(consumerDocumentPath(ref));
    else if (route) (onOpen ?? s.navigate)(route);
  };
  if (lesson && !current.open && !lesson.access.offerKey) return null;
  const label = lesson && !current.open ? 'Unlock Course' : started ? 'Continue Course' : current.open === false ? 'View Course' : startLabel;
  return <Btn label={label}
    onPress={open} variant="secondary" testID="course-continue" />;
}

const styles = StyleSheet.create({
  summary: { gap: 5, marginVertical: 5 },
  track: { height: 6, overflow: 'hidden', borderRadius: 3 },
  fill: { height: '100%' },
});
