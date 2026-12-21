import type { AppThemeId } from '../types';

/**
 * PRO RIDER AI — Absolute Global Design System Tokens
 * Single source of truth for palette primitives, semantic theme tokens,
 * relative typography & spacing scales, and adaptive UI scaling multipliers.
 */

export type AppUiScale = 'small' | 'normal' | 'large';

export interface UiScaleSpec {
  id: AppUiScale;
  labelEn: string;
  labelUr: string;
  /** Relative multiplier applied to the 16px base root font-size */
  factor: number;
  /** Display badge showing exact relative scale factor */
  badge: string;
}

export const DESIGN_SYSTEM_BASE_PX = 16;

export const UI_SCALE_SPECS: Record<AppUiScale, UiScaleSpec> = {
  small: {
    id: 'small',
    labelEn: 'Small',
    labelUr: 'چھوٹا',
    factor: 0.9375,
    badge: '0.94×',
  },
  normal: {
    id: 'normal',
    labelEn: 'Medium',
    labelUr: 'درمیانہ',
    factor: 1.0625,
    badge: '1.06×',
  },
  large: {
    id: 'large',
    labelEn: 'Large',
    labelUr: 'بڑا',
    factor: 1.22,
    badge: '1.22×',
  },
};

export const DESIGN_PALETTE = {
  ink: {
    950: '#08080B',
    925: '#09090C',
    900: '#0D0D10',
    850: '#121217',
    800: '#14141A',
    750: '#181820',
    700: '#1B1B24',
  },
  ivory: {
    50: '#FFFFFF',
    100: '#F8F8FA',
    150: '#FAF7F2',
    200: '#E5DECD',
    300: '#D4D4D8',
  },
  gold: {
    50: '#FFFBEB',
    100: '#FFF8E1',
    200: '#FDE68A',
    300: '#F4C430',
    400: '#E5B83B',
    500: '#D4A017',
    600: '#C89211',
    700: '#B8860B',
    800: '#9A6E08',
    900: '#8C6504',
  },
  semantic: {
    male: '#2563EB',
    female: '#EC4899',
    success: '#16A34A',
    warning: '#D97706',
    danger: '#DC2626',
    info: '#2563EB',
  },
} as const;

export const DESIGN_TYPOGRAPHY_REM = {
  '3xs': '0.5625rem',
  '2xs': '0.625rem',
  micro: '0.6875rem',
  xs: '0.75rem',
  compact: '0.8125rem',
  sm: '0.875rem',
  body: '0.9375rem',
  base: '1rem',
  md: '1.0625rem',
  lg: '1.125rem',
  xl: '1.25rem',
  '2xl': '1.5rem',
  '3xl': '1.875rem',
} as const;

export const DESIGN_SPACING_REM = {
  1: '0.25rem',
  2: '0.5rem',
  3: '0.75rem',
  4: '1rem',
  5: '1.25rem',
  6: '1.5rem',
  8: '2rem',
  touchSm: '2.25rem',
  touch: '2.75rem',
  touchLg: '3.125rem',
  cta: '3.375rem',
} as const;

export const DESIGN_RADIUS_REM = {
  xs: '0.375rem',
  sm: '0.5rem',
  md: '0.75rem',
  lg: '0.875rem',
  xl: '1rem',
  '2xl': '1.375rem',
  '3xl': '1.625rem',
  sheet: '1.75rem',
  pill: '9999px',
} as const;

export interface ThemeTokenSet {
  bg: string;
  surface: string;
  surfaceAlt: string;
  surfaceElevated: string;
  surfaceWarm: string;
  surfaceGold: string;
  canvasSoft: string;
  text: string;
  textMuted: string;
  border: string;
  borderStrong: string;
  borderWarm: string;
  gold: string;
  goldBright: string;
  goldDeep: string;
  obsidian: string;
  obsidianSoft: string;
  obsidianElevated: string;
  obsidianDeep: string;
}

export const THEME_TOKENS: Record<AppThemeId, ThemeTokenSet> = {
  'classic-ivory': {
    bg: '#FFFFFF',
    surface: '#FFFFFF',
    surfaceAlt: '#F4F4F6',
    surfaceElevated: '#FFFFFF',
    surfaceWarm: '#FAF7F2',
    surfaceGold: '#FFF8E1',
    canvasSoft: '#F8F8FA',
    text: '#0D0D10',
    textMuted: '#52525B',
    border: '#E4E4E7',
    borderStrong: '#D4D4D8',
    borderWarm: '#E5DECD',
    gold: '#D4A017',
    goldBright: '#F4C430',
    goldDeep: '#B8860B',
    obsidian: '#0D0D10',
    obsidianSoft: '#121217',
    obsidianElevated: '#181820',
    obsidianDeep: '#09090C',
  },
  'obsidian-gold': {
    bg: '#07080B',
    surface: '#111318',
    surfaceAlt: '#181B22',
    surfaceElevated: '#20242E',
    surfaceWarm: '#16171F',
    surfaceGold: 'rgba(243, 211, 122, 0.16)',
    canvasSoft: '#0B0C10',
    text: '#FFFFFF',
    textMuted: '#C4C0B4',
    border: 'rgba(243, 211, 122, 0.36)',
    borderStrong: 'rgba(244, 196, 48, 0.68)',
    borderWarm: 'rgba(232, 194, 82, 0.40)',
    gold: '#E5BC46',
    goldBright: '#F7D774',
    goldDeep: '#D4A017',
    obsidian: '#0A0B0E',
    obsidianSoft: '#111318',
    obsidianElevated: '#181B22',
    obsidianDeep: '#060709',
  },
  'emerald-noir': {
    bg: '#06130D',
    surface: '#0C1D15',
    surfaceAlt: '#12291E',
    surfaceElevated: '#163325',
    surfaceWarm: '#0E2218',
    surfaceGold: 'rgba(243, 211, 122, 0.15)',
    canvasSoft: '#081810',
    text: '#F4FAF6',
    textMuted: '#A7C7B5',
    border: 'rgba(24, 201, 100, 0.28)',
    borderStrong: 'rgba(243, 211, 122, 0.56)',
    borderWarm: 'rgba(24, 201, 100, 0.34)',
    gold: '#F3D37A',
    goldBright: '#FFE494',
    goldDeep: '#18C964',
    obsidian: '#07150E',
    obsidianSoft: '#0C1D15',
    obsidianElevated: '#12291E',
    obsidianDeep: '#040D08',
  },
  'frosted-glass': {
    bg: '#E4E9F0',
    surface: 'rgba(255, 255, 255, 0.80)',
    surfaceAlt: 'rgba(241, 245, 249, 0.82)',
    surfaceElevated: 'rgba(255, 255, 255, 0.90)',
    surfaceWarm: 'rgba(250, 248, 243, 0.85)',
    surfaceGold: 'rgba(244, 196, 48, 0.20)',
    canvasSoft: '#DCE3EC',
    text: '#12161D',
    textMuted: '#4B5563',
    border: 'rgba(255, 255, 255, 0.88)',
    borderStrong: 'rgba(212, 160, 23, 0.55)',
    borderWarm: 'rgba(203, 213, 225, 0.85)',
    gold: '#D4A017',
    goldBright: '#F4C430',
    goldDeep: '#B8860B',
    obsidian: '#181C24',
    obsidianSoft: '#222834',
    obsidianElevated: '#2D3545',
    obsidianDeep: '#10141B',
  },
  'royal-navy': {
    bg: '#040B1B',
    surface: '#091836',
    surfaceAlt: '#0E234D',
    surfaceElevated: '#132E63',
    surfaceWarm: '#0B1D42',
    surfaceGold: 'rgba(56, 189, 248, 0.16)',
    canvasSoft: '#061129',
    text: '#F8FAFC',
    textMuted: '#CBD5E1',
    border: 'rgba(56, 189, 248, 0.34)',
    borderStrong: 'rgba(59, 130, 246, 0.65)',
    borderWarm: 'rgba(96, 165, 250, 0.38)',
    gold: '#2563EB',
    goldBright: '#38BDF8',
    goldDeep: '#1D4ED8',
    obsidian: '#030916',
    obsidianSoft: '#091836',
    obsidianElevated: '#0E234D',
    obsidianDeep: '#020712',
  },
  'pearl-marble': {
    bg: '#F3EAD3',
    surface: '#FFF9EC',
    surfaceAlt: '#EBE0C4',
    surfaceElevated: '#FFFDF7',
    surfaceWarm: '#F7EED6',
    surfaceGold: '#FFF4CC',
    canvasSoft: '#F6F1E5',
    text: '#1C160C',
    textMuted: '#56482F',
    border: '#D8C394',
    borderStrong: '#B8860B',
    borderWarm: '#D8C394',
    gold: '#C8941D',
    goldBright: '#E5BE53',
    goldDeep: '#9E7210',
    obsidian: '#1E1911',
    obsidianSoft: '#262016',
    obsidianElevated: '#30281C',
    obsidianDeep: '#14100A',
  },
  'sovereign-noir': {
    bg: '#080705',
    surface: '#14110C',
    surfaceAlt: '#1F1A11',
    surfaceElevated: '#272015',
    surfaceWarm: '#1B160F',
    surfaceGold: 'rgba(244, 196, 48, 0.16)',
    canvasSoft: '#0D0B07',
    text: '#FFF9EB',
    textMuted: '#DED4C2',
    border: 'rgba(244, 196, 48, 0.38)',
    borderStrong: 'rgba(255, 216, 107, 0.65)',
    borderWarm: 'rgba(244, 196, 48, 0.40)',
    gold: '#E8B931',
    goldBright: '#FFD86B',
    goldDeep: '#F4C430',
    obsidian: '#0D0B07',
    obsidianSoft: '#14110C',
    obsidianElevated: '#1F1A11',
    obsidianDeep: '#060503',
  },
  'light-blue': {
    bg: '#F5F9FF',
    surface: '#FFFFFF',
    surfaceAlt: '#EFF6FF',
    surfaceElevated: '#FFFFFF',
    surfaceWarm: '#F8FBFF',
    surfaceGold: '#DBEAFE',
    canvasSoft: '#F0F6FF',
    text: '#0F172A',
    textMuted: '#475569',
    border: '#DBEAFE',
    borderStrong: '#93C5FD',
    borderWarm: '#BFDBFE',
    gold: '#1D5CE5',
    goldBright: '#3B82F6',
    goldDeep: '#1E40AF',
    obsidian: '#0F172A',
    obsidianSoft: '#1E293B',
    obsidianElevated: '#334155',
    obsidianDeep: '#090F1D',
  },
  'green-fresh': {
    bg: '#F6FBF7',
    surface: '#FFFFFF',
    surfaceAlt: '#ECFDF3',
    surfaceElevated: '#FFFFFF',
    surfaceWarm: '#F4FBF6',
    surfaceGold: '#DCFCE7',
    canvasSoft: '#EFFAF2',
    text: '#0F1F15',
    textMuted: '#476152',
    border: '#D1FAE5',
    borderStrong: '#86EFAC',
    borderWarm: '#BBF7D0',
    gold: '#16A34A',
    goldBright: '#22C55E',
    goldDeep: '#15803D',
    obsidian: '#0F1F15',
    obsidianSoft: '#163020',
    obsidianElevated: '#1E422C',
    obsidianDeep: '#09150E',
  },
};
