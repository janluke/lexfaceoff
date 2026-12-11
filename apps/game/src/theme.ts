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
  white: '#FFFFFF',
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
};

export const radius = { sm: 9, md: 14, lg: 18, xl: 20, pill: 999 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };

/** Screens never grow wider than this on desktop, except split-screen duels. */
export const CONTENT_MAX_WIDTH = 560;
/** At or above this width the duel halves sit side by side instead of stacked. */
export const WIDE_BREAKPOINT = 900;
