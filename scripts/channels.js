'use strict';

// Channels: the accounts this system makes content for. Each one is a profile in channels/<id>.json
// (no secrets in it). A story belongs to one channel; stories made before channels existed belong to
// the default channel, WE, HUMANITY.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CHANNELS_DIR = path.join(ROOT, 'channels');
const DEFAULT_CHANNEL = 'wehumanity';
const ID = /^[a-z][a-z0-9-]{1,30}$/;

const text = (value, max) => typeof value === 'string' && value.trim() && value.length <= max;

/** Problems that make a profile unusable, as sentences for Studio to show. Empty when it is fine. */
function validateProfile(p) {
  const errors = [];
  if (!p || typeof p !== 'object') return ['The profile is empty.'];
  if (!ID.test(String(p.id || ''))) errors.push('The account ID must be 2–31 lowercase letters, digits or dashes, starting with a letter.');
  if (!text(p.name, 60)) errors.push('Give the account a name (up to 60 characters).');
  if (!text(p.handle, 60) || /[@\s]/.test(p.handle)) errors.push('Give the account handle without the @ (no spaces).');
  if (!text(p.description, 400)) errors.push('Describe the series in a sentence (up to 400 characters).');
  if (!Array.isArray(p.pillars) || !p.pillars.length || !p.pillars.every((x) => text(x, 60))) errors.push('Add at least one category (pillar).');
  if (!Array.isArray(p.subThemes) || !p.subThemes.length || !p.subThemes.every((s) => text(s?.name, 80) && text(s?.examples, 300))) {
    errors.push('Add at least one sub-theme, each with a name and examples.');
  }
  if (p.eras !== undefined && (!Array.isArray(p.eras) || !p.eras.every((e) => text(e?.value, 80) && text(e?.label, 80)))) errors.push('Each era needs a value and a label.');
  if (p.outro !== undefined && typeof p.outro !== 'string') errors.push('The spoken outro must be text.');
  if (p.voice !== undefined && !/^(?:[A-Za-z]{2,30}|voice_[A-Za-z0-9_-]{3,60})$/.test(String(p.voice))) errors.push('The narrator voice must be a voice name like Puck, or a voice_… ID.');
  if (p.voiceStyle !== undefined && (typeof p.voiceStyle !== 'string' || p.voiceStyle.length > 400)) errors.push('The narration style must be text of up to 400 characters.');
  if (p.schedule !== undefined && !['daily', 'off'].includes(p.schedule)) errors.push('The schedule must be "daily" or "off".');
  if (p.brand !== undefined) errors.push(...require('./brand').validateBrand(p.brand).map((e) => `Brand guide: ${e}`));
  if (p.source !== undefined && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(String(p.source?.url || ''))) errors.push('The content source must be a web address (http or https).');
  return errors;
}

const fileOf = (id, dir = CHANNELS_DIR) => path.join(dir, `${id}.json`);

/** One channel's profile, or null if it does not exist or is invalid. */
function getChannel(id = DEFAULT_CHANNEL, {dir = CHANNELS_DIR} = {}) {
  if (!ID.test(String(id || ''))) return null;
  try {
    const profile = JSON.parse(fs.readFileSync(fileOf(id, dir), 'utf8'));
    return profile.id === id && !validateProfile(profile).length ? profile : null;
  } catch {
    return null;
  }
}

/** Every valid channel, the default first. */
function listChannels({dir = CHANNELS_DIR} = {}) {
  let ids = [];
  try { ids = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)); } catch { return []; }
  return ids.map((id) => getChannel(id, {dir})).filter(Boolean)
    .sort((a, b) => (a.id === DEFAULT_CHANNEL ? -1 : b.id === DEFAULT_CHANNEL ? 1 : a.name.localeCompare(b.name)));
}

/** Text the n8n prompts need for a channel. Profiles may override any piece in `prompt`; the rest is derived. */
const PROMPT_DEFAULTS = {
  sourcing: 'Choose subjects that are well-documented in archives and reputable sources and likely to have freely licensed photographs or specimens on Wikimedia Commons or Openverse.',
  rotationExample: '',
  briefFocus: 'what it is, who made it, when and where, and what made it work',
  voice: 'Voice: vivid, specific, human-centered and never stuffy—use plain, concrete everyday words instead of academic jargon.',
  narrativeArc: 'NARRATIVE ARC: Start with the problem or question at the heart of the story, show exactly how it was solved or what made it work, and close with the lasting takeaway that still matters today.',
  rememberFocus: 'the lasting takeaway that still matters today',
  copyPointOfView: 'Take a clear editorial point of view on WHY this matters today—never just dry Wikipedia facts.',
  lessonNoun: 'lesson',
  disciplineExamples: 'subject area',
  creatorsOpinion: '(include one sharp opinion on why this matters today)',
  saveLine: 'Save this for later',
  designIdentity: 'one unmistakable identity',
  ctaFallback: 'Which story should we tell next?',
};

function promptText(p) {
  const raw = {...PROMPT_DEFAULTS, ...(p.prompt || {})};
  const n = p.subThemes.length;
  const items = p.subThemes.map((t, i) => `(${i + 1}) ${t.name} (${t.examples})`);
  const list = n > 1 ? `${items.slice(0, -1).join(', ')}, and ${items[n - 1]}` : items[0];
  const quoted = p.pillars.map((x) => `"${x}"`);
  return {
    ...raw,
    name: p.name,
    handle: p.handle,
    nameUpper: p.name.toUpperCase(),
    discoveryIntro: raw.discoveryIntro || `You are the editorial researcher for ${p.name}, ${p.description}.`,
    editorIntro: raw.editorIntro || `You are the editor of ${p.name}, ${p.description}.`,
    plannerIntro: raw.plannerIntro || `You are planning slides for ${p.name}, ${p.description}.`,
    // What WF1 proposes. Accounts with a content source pick from its current items (sourceBlock, filled per run).
    discoveryTask: p.source?.url
      ? 'Propose THREE distinct, specific, real stories, each based on a different item from the CURRENT SOURCE list above, '
      : 'Propose THREE distinct, specific, real, historically documented subjects from different eras and regions, ',
    sourceBlock: '',
    subThemeRotation: `rotating across these ${n} sub-theme${n === 1 ? '' : 's'}: ${list}.`,
    rotateAll: `Rotate across all ${n} sub-theme${n === 1 ? '' : 's'}.`,
    pillarRule: p.pillars.length === 1 ? `Set pillar to ${quoted[0]} for every item.` : `Set pillar to one of ${quoted.join(', ')} for every item.`,
    pillarExample: p.pillars[0],
    fallbackHashtags: raw.fallbackHashtags || `#${p.name.replace(/[^A-Za-z0-9]+/g, '')}`,
  };
}

/** What n8n fetches for a story: the profile's prompt text, with no account details. */
function promptProfile(p) {
  // brand: the carousel theme and fonts from the account's brand guide (null keeps WF4's own look).
  return {id: p.id, name: p.name, handle: p.handle, pillars: p.pillars, brand: require('./brand').renderBrand(p), text: promptText(p)};
}

/** The channel a story belongs to: its own, else the default. */
const channelOf = (meta) => (ID.test(String(meta?.channel || '')) ? meta.channel : DEFAULT_CHANNEL);

// ---------------------------------------------------------------- credentials
// WE, HUMANITY keeps its Instagram token in .env and its TikTok token in .tiktok-token.json, as before.
// Other accounts keep theirs in .channel-secrets.json and .tiktok-token.<id>.json (both gitignored,
// readable only by this user). A channel never falls back to another channel's credentials.

const SECRETS_FILE = path.join(ROOT, '.channel-secrets.json');

function readSecrets(file = SECRETS_FILE) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { return {}; }
}

/** Merges `patch` into one channel's secrets and saves the file readable by this user only. */
function saveSecrets(id, patch, file = SECRETS_FILE) {
  if (!ID.test(String(id)) || id === DEFAULT_CHANNEL) throw new Error('Secrets are kept per added account; WE, HUMANITY uses .env.');
  const all = readSecrets(file);
  all[id] = {...(all[id] || {}), ...patch};
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(all, null, 2), {mode: 0o600});
  fs.renameSync(`${file}.tmp`, file);
  fs.chmodSync(file, 0o600);
  return all[id];
}

const tiktokTokenFile = (id, root = ROOT) => path.join(root, id === DEFAULT_CHANNEL ? '.tiktok-token.json' : `.tiktok-token.${id}.json`);

/** Where a channel's accounts are: {instagram: {userId, token}, tiktokTokenFile}. Missing values stay empty. */
function credentials(id, {env = process.env, secretsFile = SECRETS_FILE, root = ROOT} = {}) {
  const instagram = id === DEFAULT_CHANNEL
    ? {userId: env.IG_USER_ID || '', token: env.IG_ACCESS_TOKEN || ''}
    : {userId: readSecrets(secretsFile)[id]?.instagram?.userId || '', token: readSecrets(secretsFile)[id]?.instagram?.token || ''};
  return {channel: id, instagram, tiktokTokenFile: tiktokTokenFile(id, root)};
}

/**
 * The TikTok developer app an account signs in through: its own (saved by the wizard) or, by default,
 * WE, HUMANITY's from .env. Several accounts may share one app; each still has its own sign-in.
 */
function tiktokApp(id, {env = process.env, secretsFile = SECRETS_FILE} = {}) {
  const own = id === DEFAULT_CHANNEL ? null : readSecrets(secretsFile)[id]?.tiktokApp;
  if (own?.clientKey && own?.clientSecret) return {own: true, clientKey: own.clientKey, clientSecret: own.clientSecret, redirectUri: own.redirectUri || ''};
  return {own: false, clientKey: env.TIKTOK_CLIENT_KEY || '', clientSecret: env.TIKTOK_CLIENT_SECRET || '', redirectUri: env.TIKTOK_REDIRECT_URI || ''};
}

/** The app a saved sign-in came from, by its client key (for refreshing its token). */
function tiktokAppByKey(clientKey, {env = process.env, secretsFile = SECRETS_FILE} = {}) {
  if (!clientKey || clientKey === env.TIKTOK_CLIENT_KEY) return tiktokApp(DEFAULT_CHANNEL, {env, secretsFile});
  const match = Object.values(readSecrets(secretsFile)).find((s) => s?.tiktokApp?.clientKey === clientKey);
  return match ? {own: true, ...match.tiktokApp} : tiktokApp(DEFAULT_CHANNEL, {env, secretsFile});
}

/** The last 4 characters, for showing that a secret is set without showing it. */
const masked = (secret) => (secret ? `••••${String(secret).slice(-4)}` : '');

module.exports = {CHANNELS_DIR, DEFAULT_CHANNEL, ID, SECRETS_FILE, validateProfile, getChannel, listChannels, channelOf, promptText, promptProfile, readSecrets, saveSecrets, credentials, tiktokTokenFile, tiktokApp, tiktokAppByKey, masked};
