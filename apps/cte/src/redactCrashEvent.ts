import type { Event } from '@sentry/react-native';

type CrashStack = NonNullable<NonNullable<Event['exception']>['values']>[number]['stacktrace'];

function stripFrameData(stack: CrashStack) {
  for (const frame of stack?.frames ?? []) {
    delete frame.vars;
    delete frame.pre_context;
    delete frame.context_line;
    delete frame.post_context;
    if (frame.filename) frame.filename = frame.filename.split(/[?#]/, 1)[0];
    if (frame.abs_path) frame.abs_path = frame.abs_path.split(/[?#]/, 1)[0];
  }
}

export function redactCrashEvent<T extends Event>(event: T, appVariant: string): T {
  delete event.user;
  delete event.request;
  delete event.breadcrumbs;
  delete event.extra;
  delete event.contexts;
  delete event.transaction;
  delete event.server_name;
  delete event.fingerprint;
  delete event.message;
  delete event.logentry;
  event.tags = { app_variant: appVariant };
  for (const exception of event.exception?.values ?? []) {
    delete exception.value;
    delete exception.module;
    if (exception.mechanism) delete exception.mechanism.data;
    stripFrameData(exception.stacktrace);
  }
  for (const thread of event.threads?.values ?? []) {
    delete thread.name;
    stripFrameData(thread.stacktrace);
  }
  return event;
}
