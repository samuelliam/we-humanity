'use strict';

// Account logos: generated with Gemini's image model (the one WF3c uses for AI illustrations), reviewed in
// the wizard, and kept as channels/<id>.logo.png. Candidates wait in channels/.logo-candidates until chosen.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');
const channels = require('./channels');

const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const candidatesDir = (dir = channels.CHANNELS_DIR) => path.join(dir, '.logo-candidates');
const CANDIDATE = /^[a-z][a-z0-9-]{1,30}-[0-9a-f]{12}\.png$/;

function logoPrompt(profile, style) {
  return [
    `Design a logo for a social media account called "${profile.name}" (@${profile.handle}), ${profile.description}.`,
    'It is the account\'s profile picture on TikTok and Instagram, so it is shown small and cropped to a circle:',
    'one bold, simple, centred symbol with generous margin, flat vector style, strong contrast, a limited palette of two or three colours, on a plain solid background that fills the whole square.',
    'No words, letters, numbers or watermarks anywhere, unless the style below asks for initials: any printed or written object (a newspaper, sign, screen, book or label) must be blank or show plain lines instead of writing. No photo, no gradient mesh, no tiny details.',
    style ? `Style direction from the account owner: ${style}` : '',
  ].filter(Boolean).join(' ');
}

/** Finds the image in a Gemini reply, wherever it sits. */
function findImage(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 8) return null;
  const inline = node.inlineData || node.inline_data;
  if (inline?.data && /^image\//.test(inline.mimeType || inline.mime_type || '')) return Buffer.from(inline.data, 'base64');
  for (const value of Object.values(node)) {
    const found = findImage(value, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * Generates one logo candidate for an account and saves it, 1024 px square PNG.
 * Returns {candidate} (a file name to pass to useLogo).
 */
async function generateLogo(id, {style = '', fetchImpl = fetch, key = process.env.GEMINI_API_KEY, model = process.env.LOGO_IMAGE_MODEL || 'gemini-2.5-flash-image', dir = channels.CHANNELS_DIR, resize = true} = {}) {
  const profile = channels.getChannel(id, {dir});
  if (!profile) throw Object.assign(new Error('Save the account first, then generate its logo.'), {status: 400});
  if (!key) throw Object.assign(new Error('Logos need GEMINI_API_KEY in .env.'), {status: 400});
  const res = await fetchImpl(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'x-goog-api-key': key},
    body: JSON.stringify({
      contents: [{role: 'user', parts: [{text: logoPrompt(profile, String(style).trim().slice(0, 300))}]}],
      generationConfig: {responseModalities: ['IMAGE'], imageConfig: {aspectRatio: '1:1'}},
    }),
    signal: AbortSignal.timeout(120000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`Gemini could not make a logo: ${body.error?.message || res.status}`), {status: 502});
  const image = findImage(body);
  if (!image) throw Object.assign(new Error('Gemini returned no image this time. Try again, perhaps with a different style hint.'), {status: 502});
  fs.mkdirSync(candidatesDir(dir), {recursive: true});
  const candidate = `${id}-${crypto.randomBytes(6).toString('hex')}.png`;
  const file = path.join(candidatesDir(dir), candidate);
  fs.writeFileSync(file, image);
  // Square PNG, no larger than 1024 px: profile pictures need no more, and the file stays small.
  if (resize) execFileSync('/usr/bin/sips', ['-s', 'format', 'png', '-Z', '1024', file, '--out', file], {stdio: 'ignore', timeout: 30000});
  return {candidate};
}

/** The file of a candidate, or null if the name is not one we made. */
function candidateFile(candidate, {dir = channels.CHANNELS_DIR} = {}) {
  if (!CANDIDATE.test(String(candidate))) return null;
  const file = path.join(candidatesDir(dir), candidate);
  return fs.existsSync(file) ? file : null;
}

const logoFile = (id, {dir = channels.CHANNELS_DIR} = {}) => path.join(dir, `${id}.logo.png`);

/** Makes a candidate the account's logo and records it in the profile. */
function useLogo(id, candidate, {dir = channels.CHANNELS_DIR} = {}) {
  const profile = channels.getChannel(id, {dir});
  const file = candidateFile(candidate, {dir});
  if (!profile) throw Object.assign(new Error('Unknown account.'), {status: 404});
  if (!file || !candidate.startsWith(`${id}-`)) throw Object.assign(new Error('That logo option has expired. Generate another.'), {status: 400});
  fs.copyFileSync(file, logoFile(id, {dir}));
  const profileFile = path.join(dir, `${id}.json`);
  const saved = JSON.parse(fs.readFileSync(profileFile, 'utf8'));
  saved.logo = `${id}.logo.png`;
  fs.writeFileSync(`${profileFile}.tmp`, `${JSON.stringify(saved, null, 2)}\n`);
  fs.renameSync(`${profileFile}.tmp`, profileFile);
  // Other options for this account are no longer needed.
  for (const f of fs.readdirSync(candidatesDir(dir))) if (f.startsWith(`${id}-`)) fs.rmSync(path.join(candidatesDir(dir), f), {force: true});
  return {logo: saved.logo};
}

module.exports = {logoPrompt, findImage, generateLogo, candidateFile, logoFile, useLogo};
