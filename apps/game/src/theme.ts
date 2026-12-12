import { Platform } from 'react-native';

/**
 * Design tokens for the "Studio di notte" look: ink-violet background, ivory tiles,
 * a violet-fuchsia accent for everything you can press or select, and two player colours.
 *
 * Rule of thumb: gold and cyan only ever mean "player 1" / "player 2"; the accent gradient
 * means "interface" (buttons, selection, badges). Never dark text on a bright fill.
 */
export const colors = {
  bg: '#0D0B1E',
  panel: '#1A1633',
  panelHigh: '#221E40',
  line: '#2F2A55',
  cellEmpty: '#1E1A3A',
  cellEmptyLine: '#3A3466',
  text: '#F4F1EA',
  soft: '#C9C4E2',
  muted: '#A49FC2',
  tile: '#F4EBD0',
  tileFlash: '#FFF3D6',
  tileInk: '#1A1530',
  /** Interface accent: solid fallback and text-on-panel variant of the gradient. */
  accent: '#8A4DFF',
  accentText: '#B48CFF',
  accentLine: '#A45CFF',
  accentTint: 'rgba(138,77,255,0.12)',
  p1: '#E3B95F',
  p2: '#3DC8FF',
  good: '#3EE08F',
  bad: '#FF4D6A',
  scrim: 'rgba(13,11,30,0.85)',
  /** Face of the timer ring and its hundredths tab. */
  clockFace: '#0F0C22',
  white: '#FFFFFF',
};

/**
 * Modal layers (dialogs, sheets): a dark veil that also blurs the page on the web, a brighter rim
 * and a deep shadow, so the surface clearly sits above the screen it covers.
 */
export const overlay = {
  scrim: 'rgba(4,3,12,0.72)',
  rim: '#3D3770',
  /** Web only (react-native-web passes it through to CSS); native ignores it. */
  blur: (Platform.OS === 'web' ? { backdropFilter: 'blur(6px)' } : {}) as object,
  shadow: {
    shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 40, shadowOffset: { width: 0, height: 20 }, elevation: 24,
  },
};

/** Violet → fuchsia gradient of primary buttons, badges and selected markers. */
export const accentGradient = ['#7B4DFF', '#A834D6'] as const;

export const PLAYER_COLORS = [colors.p1, colors.p2] as const;

export const fonts = {
  /** Lexend: logo, titles, timers, scores, letters, keyboard. */
  display: 'Lexend_700Bold',
  displayHeavy: 'Lexend_800ExtraBold',
  displaySemi: 'Lexend_600SemiBold',
  /** Inter: clues, buttons' secondary lines, body text. */
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemi: 'Inter_600SemiBold',
  /**
   * Inter for running clocks, always with `fontVariant: ['tabular-nums']`: Lexend has no tabular
   * figures, so its digits would shift at every hundredth.
   */
  clock: 'Inter_800ExtraBold',
  clockSmall: 'Inter_700Bold',
};

export const radius = { sm: 9, md: 14, lg: 18, xl: 20, pill: 999 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };

/** Screens never grow wider than this on desktop, except split-screen duels. */
export const CONTENT_MAX_WIDTH = 560;
/** At or above this width the duel halves sit side by side instead of stacked. */
export const WIDE_BREAKPOINT = 900;

/**
 * Avatar colours (keys shared with the server in game-core AVATAR_COLORS). Light tones so the
 * initial reads on the dark background; none of them is close to the player gold or cyan.
 */
export const avatarColors: Record<import('@lexfaceoff/game-core').AvatarColor, string> = {
  violet: '#A78BFA',
  fuchsia: '#E879F9',
  rose: '#FB7185',
  pink: '#F9A8D4',
  olive: '#C5D86D',
  green: '#7FD67A',
  indigo: '#818CF8',
  slate: '#CBD5E1',
};
