import * as Sentry from '@sentry/react-native';
import * as Application from 'expo-application';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { redactCrashEvent } from './redactCrashEvent';

const reporting = Constants.expoConfig?.extra?.crashReporting as
  { dsn: string; environment: string; appVariant: string } | undefined;
const { applicationId, nativeApplicationVersion, nativeBuildVersion } = Application;

if (reporting && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient
  && applicationId && nativeApplicationVersion && nativeBuildVersion) {
  Sentry.init({
    dsn: reporting.dsn,
    environment: reporting.environment,
    release: `${applicationId}@${nativeApplicationVersion}+${nativeBuildVersion}`,
    dist: nativeBuildVersion,
    // The native privacy callbacks are already installed before React Native starts.
    autoInitializeNativeSdk: false,
    sendDefaultPii: false,
    sendClientReports: false,
    enableAutoSessionTracking: false,
    enableAutoPerformanceTracing: false,
    enableNativeFramesTracking: false,
    enableStallTracking: false,
    enableAppStartTracking: false,
    enableCaptureFailedRequests: false,
    enableLogs: false,
    enableMetrics: false,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    maxBreadcrumbs: 0,
    beforeBreadcrumb: () => null,
    tracePropagationTargets: [],
    beforeSend: event => redactCrashEvent(event, reporting.appVariant),
  });
}
