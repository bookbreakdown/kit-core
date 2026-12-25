import { createContext, useContext } from 'react';
import { Pressable, Text, type ViewStyle } from 'react-native';
import { useShell } from './context';

const iconButton: ViewStyle = { minHeight: 44, minWidth: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' };

/** `open()` shows the app's menu; with the tree navigator on, `at` opens it at that node instead of the current place. */
type NavigationMenu = { open(options?: { at?: string | null }): void; isOpen?: boolean };
export const MenuContext = createContext<NavigationMenu | null>(null);

export function useNavigationMenu() {
  return useContext(MenuContext);
}

export function NavigationMenuButton({ color }: { color?: string } = {}) {
  const menu = useNavigationMenu();
  const { theme } = useShell();
  if (!menu) return null;
  return <Pressable onPress={() => menu.open()} accessibilityRole="button" accessibilityLabel="Open navigation menu"
    testID="native-navigation-open" style={({ pressed }) => [iconButton, pressed && { backgroundColor: theme.colors.border }]}>
    <Text accessibilityElementsHidden importantForAccessibility="no" style={{ color: color ?? theme.colors.text, fontSize: 24 }}>☰</Text>
  </Pressable>;
}
