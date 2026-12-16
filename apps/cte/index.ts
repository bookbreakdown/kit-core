import './src/crashReporting';
import { registerRootComponent } from 'expo';
import { registerPlaybackService } from '@libraryofages/player';
import App from './App';
import { getCalendars } from 'expo-localization';
import { setDeviceTimeZoneProvider } from '@libraryofages/shell';

setDeviceTimeZoneProvider(() => getCalendars()[0]?.timeZone);
registerPlaybackService();
registerRootComponent(App);
