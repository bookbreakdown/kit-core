import { createContext, useContext } from 'react';
import { Pressable, Text, type ViewStyle } from 'react-native';
import { useShell } from './context';

const iconButton: ViewStyle = { minHeight: 44, minWidth: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' };

type NavigationMenu = { open(): void };
export const MenuContext = createContext<NavigationMenu | null>(null);

export function useNavigationMenu() {
  return useContext(MenuContext);
}

export function NavigationMenuButton() {
  const menu = useNavigationMenu();
  const { theme } = useShell();
  if (!menu) return null;
  return <Pressable onPress={menu.open} accessibilityRole="button" accessibilityLabel="Open navigation menu"
    testID="native-navigation-open" style={({ pressed }) => [iconButton, pressed && { backgroundColor: theme.colors.border }]}>
    <Text accessibilityElementsHidden importantForAccessibility="no" style={{ color: theme.colors.text, fontSize: 24 }}>☰</Text>
  </Pressable>;
}
