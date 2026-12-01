'use strict';

// Brand guides: an account's colours, fonts and tone. Studio turns the six colours into a carousel theme
// (for WF4's renderer) and a video palette (for the video kit), so every account has its own look.
// An account without a guide keeps WE, HUMANITY's look exactly.

const fs = require('fs');

const ROLES = [
  ['dark', 'Dark', 'Behind photos and on dark slides'],
  ['light', 'Light', 'Paper and light cards'],
  ['text', 'Text', 'Headings and body text on light'],
  ['muted', 'Muted', 'Secondary text, labels, credits'],
  ['accent', 'Accent', 'Highlights on dark: key words, cover label'],
  ['accentDeep', 'Deep accent', 'Highlights on light: key words, lines'],
];

/** Fonts every renderer here can use (installed on macOS), with fallbacks. */
const FONTS = [
  ['Georgia', "Georgia, 'Times New Roman', serif", 'serif'],
  ['Baskerville', "Baskerville, Georgia, serif", 'serif'],
  ['Didot', "Didot, 'Bodoni 72', Georgia, serif", 'serif'],
  ['Palatino', "Palatino, 'Palatino Linotype', Georgia, serif", 'serif'],
  ['Charter', "Charter, 'Bitstream Charter', Georgia, serif", 'serif'],
  ['Rockwell', "Rockwell, 'Courier New', serif", 'slab'],
  ['American Typewriter', "'American Typewriter', 'Courier New', serif", 'slab'],
  ['Helvetica Neue', 'Helvetica Neue, Inter, sans-serif', 'sans'],
  ['Avenir Next', "'Avenir Next', Avenir, 'Helvetica Neue', sans-serif", 'sans'],
  ['Futura', "Futura, 'Avenir Next', sans-serif", 'sans'],
  ['Gill Sans', "'Gill Sans', 'Gill Sans MT', 'Helvetica Neue', sans-serif", 'sans'],
  ['Optima', "Optima, 'Helvetica Neue', sans-serif", 'sans'],
  ['Trebuchet MS', "'Trebuchet MS', 'Helvetica Neue', sans-serif", 'sans'],
  ['Arial Rounded MT Bold', "'Arial Rounded MT Bold', 'Helvetica Neue', sans-serif", 'rounded'],
  ['Menlo', "Menlo, Monaco, 'Courier New', monospace", 'mono'],
].map(([name, stack, kind]) => ({name, stack, kind}));

const HEX = /^#[0-9A-Fa-f]{6}$/;
const fontStack = (name) => FONTS.find((f) => f.name === name)?.stack || null;

/** Problems with a brand guide, as sentences. Empty when it is fine. */
function validateBrand(b) {
  if (!b || typeof b !== 'object') return ['The brand guide is empty.'];
  const errors = [];
  for (const [key, label] of ROLES) if (!HEX.test(String(b.colors?.[key] || ''))) errors.push(`${label} colour must be a hex colour like #1A2B3C.`);
  if (!fontStack(b.headingFont)) errors.push('Choose a heading font from the list.');
  if (!fontStack(b.bodyFont)) errors.push('Choose a body font from the list.');
  if (b.tone !== undefined && (!Array.isArray(b.tone) || b.tone.length > 8 || !b.tone.every((t) => typeof t === 'string' && t.length <= 40))) errors.push('Tone is up to 8 short words.');
  for (const key of ['dos', 'donts']) if (b[key] !== undefined && (!Array.isArray(b[key]) || b[key].length > 8 || !b[key].every((t) => typeof t === 'string' && t.length <= 200))) errors.push('Do\'s and don\'ts are up to 8 short lines each.');
  if (b.colors && HEX.test(b.colors.text || '') && HEX.test(b.colors.light || '') && contrast(b.colors.text, b.colors.light) < 4.5) {
    errors.push(`Text on Light has too little contrast (${contrast(b.colors.text, b.colors.light).toFixed(1)}:1; needs at least 4.5:1 to be readable).`);
  }
  return errors;
}

/** Keeps only the guide's own fields. */
function cleanBrand(b) {
  const lines = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((s) => String(s).trim()).filter(Boolean).slice(0, 8);
  return {
    colors: Object.fromEntries(ROLES.map(([key]) => [key, String(b?.colors?.[key] || '').trim().toUpperCase()])),
    headingFont: String(b?.headingFont || ''), bodyFont: String(b?.bodyFont || ''),
    tone: lines(b?.tone).map((t) => t.slice(0, 40)), dos: lines(b?.dos), donts: lines(b?.donts),
  };
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
/** a blended towards b by t (0–1). */
const mix = (a, b, t) => toHex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** The carousel theme (same shape as WF4's THEMES entries). */
function carouselTheme(c) {
  return {
    bg: c.dark, cardBg: c.light, cardBorder: mix(c.light, c.text, 0.14), surfaceText: c.text, surfaceBody: mix(c.text, c.light, 0.14),
    surfaceMuted: c.muted, accentOnDark: c.accent, accentOnLight: c.accentDeep, isDarkCard: false,
  };
}

/** The video kit's palette (the keys of COLORS in video/reels/src/kit/theme.ts). */
function videoPalette(c) {
  return {
    paper: c.light, paperBright: mix(c.light, '#FFFFFF', 0.45), tray: mix(c.light, c.text, 0.06), ink: c.text, body: mix(c.text, c.light, 0.2),
    muted: c.muted, line: mix(c.light, c.text, 0.16), rust: c.accentDeep, ochre: c.accent, tan: mix(c.accent, c.light, 0.45),
    black: c.dark, white: mix(c.light, '#FFFFFF', 0.85),
  };
}

/** What the renderers need, or null for an account without a guide. */
function renderBrand(profile) {
  const b = profile?.brand;
  if (!b || validateBrand(b).length) return null;
  return {theme: carouselTheme(b.colors), palette: videoPalette(b.colors), headingFont: fontStack(b.headingFont), bodyFont: fontStack(b.bodyFont)};
}

const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';

/** A first draft of an account's brand guide from Gemini, matched to its logo when it has one. */
async function draftBrand(profile, {logoFile, fetchImpl = fetch, key = process.env.GEMINI_API_KEY, model = process.env.CHANNEL_DRAFT_MODEL || 'gemini-3.8-flash'} = {}) {
  if (!key) throw Object.assign(new Error('Drafting needs GEMINI_API_KEY in .env.'), {status: 400});
  const parts = [{text: [
    `Create a compact brand guide for the social media account "${profile.name}" (@${profile.handle}), ${profile.description}.`,
    profile.voiceStyle ? `Its narrator sounds like: ${profile.voiceStyle}` : '',
    logoFile ? 'Its logo is attached: build the palette from the logo\'s colours.' : '',
    'Its posts are 1080×1350 carousels (photos on a dark background with text on light cards) and 1080×1920 narrated videos on a light paper background.',
    `Colours, as hex: dark (behind photos), light (paper and cards), text (on light, must be at least 4.5:1 contrast on light), muted (secondary text), accent (highlights on dark), accentDeep (highlights on light).`,
    `Fonts: choose headingFont and bodyFont from exactly these: ${FONTS.map((f) => `${f.name} (${f.kind})`).join(', ')}.`,
    'tone: 3 to 5 single words for the look and voice. dos and donts: 3 short practical rules each for visuals and wording.',
    'Return ONLY JSON: {"colors":{"dark":"#","light":"#","text":"#","muted":"#","accent":"#","accentDeep":"#"},"headingFont":"","bodyFont":"","tone":[],"dos":[],"donts":[]}',
  ].filter(Boolean).join('\n')}];
  if (logoFile) parts.push({inlineData: {mimeType: 'image/png', data: fs.readFileSync(logoFile).toString('base64')}});
  const res = await fetchImpl(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'x-goog-api-key': key},
    body: JSON.stringify({contents: [{role: 'user', parts}], generationConfig: {responseMimeType: 'application/json', temperature: 0.6}}),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`Gemini could not draft the brand guide: ${body.error?.message || res.status}`), {status: 502});
  const text = (body.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  let draft;
  try { draft = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { throw Object.assign(new Error('Gemini returned an unreadable draft. Try again.'), {status: 502}); }
  const brand = cleanBrand(draft);
  if (!fontStack(brand.headingFont)) brand.headingFont = 'Georgia';
  if (!fontStack(brand.bodyFont)) brand.bodyFont = 'Helvetica Neue';
  // Make sure body text stays readable even if the draft's text colour is too light.
  if (HEX.test(brand.colors.text) && HEX.test(brand.colors.light) && contrast(brand.colors.text, brand.colors.light) < 4.5) brand.colors.text = luminance(brand.colors.light) > 0.4 ? '#161616' : '#F7F7F2';
  return brand;
}

/** The guide WE, HUMANITY's current look amounts to, as a starting point. */
const WE_HUMANITY_LOOK = {colors: {dark: '#181816', light: '#F6F4EF', text: '#171715', muted: '#5E5D58', accent: '#F5B841', accentDeep: '#B45309'}, headingFont: 'Georgia', bodyFont: 'Helvetica Neue', tone: [], dos: [], donts: []};

module.exports = {ROLES, FONTS, fontStack, validateBrand, cleanBrand, contrast, mix, carouselTheme, videoPalette, renderBrand, draftBrand, WE_HUMANITY_LOOK};
