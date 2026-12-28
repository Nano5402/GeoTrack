/**
 * Design tokens for GeoTrack. Single dark "HUD" theme: deep midnight navy,
 * luminous mint/cyan signals and subtle grid lines so field photos and maps
 * stay legible outdoors.
 */
export const colors = {
  bg: '#060D1A',
  bgDeep: '#040810',
  surface: '#0B1628',
  surfaceAlt: '#102036',
  surfaceHigh: '#172C47',
  border: '#213B59',
  borderSoft: 'rgba(125, 211, 252, 0.13)',
  text: '#F4F9FF',
  textSoft: '#C9D8EA',
  muted: '#8EA3BF',
  faint: '#5E7592',
  primary: '#2DF0B5',
  primaryStrong: '#12C99A',
  primaryDark: '#065F46',
  primarySoft: 'rgba(45, 240, 181, 0.13)',
  cyan: '#38D9FF',
  cyanSoft: 'rgba(56, 217, 255, 0.13)',
  electric: '#4DB8FF',
  electricSoft: 'rgba(77, 184, 255, 0.13)',
  danger: '#FF7B7B',
  dangerSoft: 'rgba(255, 123, 123, 0.14)',
  warning: '#FFC857',
  warningSoft: 'rgba(255, 200, 87, 0.14)',
  info: '#4DB8FF',
  infoSoft: 'rgba(77, 184, 255, 0.14)',
  white: '#FFFFFF',
  black: '#000000',
  mapOverlay: 'rgba(6, 13, 26, 0.35)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  xxxl: 36,
} as const;

export const radius = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 26,
  full: 999,
} as const;

export const typography = {
  hero: 30,
  title: 24,
  heading: 19,
  body: 15,
  small: 13,
  tiny: 11,
} as const;

export const shadow = {
  card: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.32,
    shadowRadius: 26,
    elevation: 8,
  },
  floating: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.4,
    shadowRadius: 18,
    elevation: 12,
  },
} as const;

/** HUD (heads-up display) overlays: corner brackets, grids and scan lines. */
export const hud = {
  grid: 'rgba(125, 211, 252, 0.045)',
  gridStrong: 'rgba(125, 211, 252, 0.07)',
  bracket: 'rgba(56, 217, 255, 0.55)',
  bracketMint: 'rgba(45, 240, 181, 0.55)',
  line: 'rgba(125, 211, 252, 0.16)',
  lineSoft: 'rgba(125, 211, 252, 0.08)',
  glass: 'rgba(6, 15, 30, 0.72)',
  glassStrong: 'rgba(5, 12, 24, 0.88)',
  hairline: 'rgba(255, 255, 255, 0.06)',
} as const;

/** Gradientes de superficie/acento de la identidad GeoTrack. */
export const gradients = {
  card: ['rgba(19, 39, 64, 0.94)', 'rgba(8, 19, 35, 0.97)'],
  cardStrong: ['rgba(23, 47, 77, 0.96)', 'rgba(8, 18, 34, 0.98)'],
  hero: ['#12374F', '#0B2037', '#07111F'],
  panel: ['rgba(13, 30, 52, 0.92)', 'rgba(6, 15, 29, 0.96)'],
  mint: ['#4DF8CB', '#2DF0B5', '#16CCA0'],
  cyan: ['#68E8FF', '#38D9FF', '#1EBCEC'],
  danger: ['#FFA0A0', '#FF7B7B', '#E45C5C'],
  nav: ['rgba(9, 22, 40, 0.97)', 'rgba(5, 12, 24, 0.99)'],
  backdrop: ['#071528', '#060D1A', '#040912'],
} as const;

/** Deterministic accent colors for avatars. */
export const avatarPalette = [
  '#2DF0B5',
  '#4DB8FF',
  '#38D9FF',
  '#FFC857',
  '#A78BFA',
  '#FB923C',
  '#F472B6',
] as const;
