import { Platform } from 'react-native';
import { useShell } from '../context';

/** iOS has no "serif" family; it takes the theme's named face (Android has no Georgia). */
export function useSerif() {
  const { theme } = useShell();
  return Platform.OS === 'android' ? 'serif' : theme.fonts.serif;
}
