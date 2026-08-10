/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

// "Almanac" palette: a reference-instrument world, not a marketplace.
// Warm paper ground, single deep-indigo accent, no red anywhere except
// destructive confirmations -- a skill gap is a fact (rust), not an alarm.
export const Colors = {
  light: {
    text: '#1C1B19', // ink
    background: '#FAF8F3', // paper
    backgroundElement: '#F3F0E8',
    backgroundSelected: '#E8EDF3',
    textSecondary: '#5A574F', // ink-soft
    rule: '#DDD8CC',
    accent: '#1F3A5F', // indigo
    verified: '#2E6B4F',
    caution: '#B5741E',
    gap: '#8C4A3F',
  },
  dark: {
    text: '#F2EFE7',
    background: '#14140F',
    backgroundElement: '#1C1B16',
    backgroundSelected: '#22344A',
    textSecondary: '#A8A395',
    rule: '#2E2C26',
    accent: '#7FA3D1',
    verified: '#4C8B6B',
    caution: '#D1953F',
    gap: '#B06B5C',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
