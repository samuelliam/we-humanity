export const COLORS = {
  paper: '#F4F0E8',
  paperBright: '#FBF9F3',
  tray: '#F1EADC',
  ink: '#1B1A17',
  body: '#3E3A33',
  muted: '#6B655C',
  line: '#D9D1C2',
  rust: '#9C4D27',
  ochre: '#C89B59',
  tan: '#D9BC8F',
  blue: '#3F6C7A',
  black: '#171714',
  white: '#FFFDF8',
} as const;

export const FPS = 30;
export const WIDTH = 1080;
export const HEIGHT = 1920;

/** Usable area, clear of the TikTok and Instagram interface. */
export const SAFE = {left: 80, right: 80, top: 250, bottom: 1500, width: 920} as const;

export const SERIF = 'Georgia, "Times New Roman", serif';
export const SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';

export const MIN_SIZE = {heading: 72, body: 44, cta: 56, stat: 90, label: 30} as const;
