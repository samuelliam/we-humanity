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

/**
 * Clear of the TikTok and Instagram interface. Tall phones crop about 55 px off each side, the
 * search bar covers the top 240 px, the buttons cover x > 900 from y 880 to 1640, and the account
 * name and caption start near y 1600.
 */
export const SAFE = {left: 100, right: 980, top: 250, bottom: 1570, railX: 900, railTop: 880, railBottom: 1640} as const;

/** The standard places for the picture and the words. */
export const CARD = {x: 100, y: 340, width: 880, height: 680} as const;
export const TEXT = {x: 100, y: 1060, width: 790} as const;
/** The opening picture: wider and taller than CARD, since the first frame decides whether people stay. Pair it with HERO_TEXT. */
export const HERO = {x: 50, y: 340, width: 980, height: 820} as const;
export const HERO_TEXT = {x: 100, y: 1190, width: 790} as const;

export const SERIF = 'Georgia, "Times New Roman", serif';
export const SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';

/** The fonts in use: WE, HUMANITY's, or the account's brand fonts once applyBrand has run. */
export const FONTS = {serif: SERIF, sans: SANS};

/**
 * An account's brand guide (brief.brand) replaces the palette and fonts before anything is drawn.
 * Returns whether it did; without a guide everything stays exactly as above.
 */
export const applyBrand = (brand?: {palette?: Record<string, string>; headingFont?: string; bodyFont?: string}): boolean => {
  if (!brand?.palette) return false;
  Object.assign(COLORS as Record<string, string>, brand.palette);
  if (brand.headingFont) FONTS.serif = brand.headingFont;
  if (brand.bodyFont) FONTS.sans = brand.bodyFont;
  return true;
};

export const MIN_SIZE = {heading: 72, body: 44, cta: 56, stat: 90, label: 30} as const;
