'use strict';

// The "Add account" wizard's server side: an AI-drafted profile, saving it, and checking the Instagram
// connection. Network access is passed in, so the tests can stub it.

const fs = require('fs');
const path = require('path');
const channels = require('./channels');

const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';

/** A channel ID from a name: "Food Lore" -> "foodlore". */
const slug = (name) => String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '').slice(0, 30);

const PROMPT_KEYS = ['voice', 'narrativeArc', 'rememberFocus', 'briefFocus', 'sourcing', 'rotationExample', 'copyPointOfView', 'lessonNoun',
  'disciplineExamples', 'creatorsOpinion', 'saveLine', 'designIdentity', 'ctaFallback', 'fallbackHashtags'];

function draftInstructions({name, handle, niche, source}) {
  const example = channels.getChannel(channels.DEFAULT_CHANNEL);
  return [
    'You set up a new social media account for an AI pipeline that researches one real, documented story, writes a 4–7 slide carousel and a narrated short video about it, and posts to TikTok and Instagram.',
    'The pipeline\'s prompts are fixed; each account supplies the wording below. Here is the profile of an existing account, WE, HUMANITY, as an example of the length and tone of each field:',
    JSON.stringify({description: example.description, pillars: example.pillars, subThemes: example.subThemes, outro: example.outro, prompt: example.prompt}, null, 2),
    '',
    'Write the same fields for this new account. Keep every field the same kind of thing as the example (a sentence where it is a sentence, a short phrase where it is a phrase), but about the new niche. Stories must be real and well documented, so subjects must have freely licensed images on Wikimedia Commons or Openverse.',
    `Account name: ${name}`,
    `Handle: @${handle}`,
    `Niche and audience: ${niche}`,
    ...(source ? [`Story ideas come from this source's current items: ${source}. So stories are recent, real items explained clearly (not historical research): write the fields for that, e.g. briefFocus about what the item is, who made it, what is new and why it matters; sourcing about the item's own pages and reputable coverage. Leave rotationExample empty ("").`] : []),
    '',
    `Also choose the video narrator: "voice" is one of ${require('./video/voice').VOICES.map((v) => `${v.name} (${v.hint})`).join(', ')}; "voiceStyle" is 1–2 sentences of delivery direction for that narrator, in the spirit of WE, HUMANITY's: ${JSON.stringify(require('./video/voice').STYLE)}`,
    'Rules: description starts with "a series about" (lowercase, no final full stop). 1 to 3 pillars, 3 or 4 subThemes, each {"name", "examples"}. outro is one spoken sentence inviting viewers to follow the account by name. fallbackHashtags is 3 hashtags. rotationExample starts with " (e.g., if recent stories were" and ends with ")". ctaFallback is a short question. Do not mention WE, HUMANITY.',
    'Return ONLY JSON: {"description":"...","pillars":["..."],"subThemes":[{"name":"...","examples":"..."}],"outro":"...","voice":"...","voiceStyle":"...","prompt":{' + PROMPT_KEYS.map((k) => `"${k}":"..."`).join(',') + '}}',
  ].join('\n');
}

/** Asks Gemini for a first draft of a new account's profile. The person reviews and edits it before saving. */
async function draftProfile(input, {fetchImpl = fetch, key = process.env.GEMINI_API_KEY, model = process.env.CHANNEL_DRAFT_MODEL || 'gemini-3.8-flash'} = {}) {
  const name = String(input.name || '').trim().slice(0, 60);
  const handle = String(input.handle || '').trim().replace(/^@/, '').slice(0, 60);
  const niche = String(input.niche || '').trim().slice(0, 600);
  const source = require('./sources').normalizeUrl(input.source);
  if (!name || !handle || niche.length < 10) throw Object.assign(new Error('Give the account a name, a handle and a sentence about its niche first.'), {status: 400});
  if (!key) throw Object.assign(new Error('Drafting needs GEMINI_API_KEY in .env.'), {status: 400});
  const res = await fetchImpl(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'x-goog-api-key': key},
    body: JSON.stringify({contents: [{role: 'user', parts: [{text: draftInstructions({name, handle, niche, source})}]}], generationConfig: {responseMimeType: 'application/json', temperature: 0.7}}),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`Gemini could not draft the profile: ${body.error?.message || res.status}`), {status: 502});
  const text = (body.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  let draft;
  try { draft = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { throw Object.assign(new Error('Gemini returned an unreadable draft. Try again.'), {status: 502}); }
  const prompt = Object.fromEntries(PROMPT_KEYS.filter((k) => typeof draft.prompt?.[k] === 'string').map((k) => [k, draft.prompt[k].trim()]));
  return {
    id: slug(name), name, handle,
    description: String(draft.description || '').trim().replace(/\.$/, ''),
    pillars: (draft.pillars || []).map(String).map((s) => s.trim()).filter(Boolean).slice(0, 3),
    subThemes: (draft.subThemes || []).filter((t) => t?.name && t?.examples).slice(0, 4).map((t) => ({name: String(t.name).trim(), examples: String(t.examples).trim()})),
    outro: String(draft.outro || `Follow ${name} for more stories like this.`).trim(),
    ...(require('./video/voice').VOICES.some((v) => v.name === draft.voice) ? {voice: draft.voice} : {}),
    ...(typeof draft.voiceStyle === 'string' && draft.voiceStyle.trim() ? {voiceStyle: draft.voiceStyle.trim().slice(0, 400)} : {}),
    schedule: 'off',
    ...(source ? {source: {url: source}} : {}),
    prompt,
  };
}

/** Keeps only the fields a profile may have, so nothing else (such as a token) can be saved in it. */
function cleanProfile(p) {
  // Empty fields fall back to the defaults, except rotationExample, where empty means "no example".
  const keep = (k) => typeof p.prompt?.[k] === 'string' && (p.prompt[k].trim() !== '' || k === 'rotationExample');
  const prompt = Object.fromEntries(PROMPT_KEYS.filter(keep).map((k) => [k, p.prompt[k]]));
  return {
    id: String(p.id || '').trim(), name: String(p.name || '').trim(), handle: String(p.handle || '').trim().replace(/^@/, ''),
    description: String(p.description || '').trim(),
    pillars: Array.isArray(p.pillars) ? p.pillars.map((x) => String(x).trim()).filter(Boolean) : [],
    subThemes: Array.isArray(p.subThemes) ? p.subThemes.map((t) => ({name: String(t?.name || '').trim(), examples: String(t?.examples || '').trim()})).filter((t) => t.name) : [],
    ...(Array.isArray(p.eras) && p.eras.length ? {eras: p.eras} : {}),
    ...(String(p.source?.url || '').trim() ? {source: {url: String(p.source.url).trim()}} : {}),
    outro: String(p.outro ?? '').trim(),
    ...(String(p.voice || '').trim() ? {voice: String(p.voice).trim()} : {}),
    ...(/^[a-z][a-z0-9-]{1,30}\.logo\.png$/.test(String(p.logo || '')) ? {logo: p.logo} : {}),
    ...(String(p.voiceStyle || '').trim() ? {voiceStyle: String(p.voiceStyle).trim()} : {}),
    prompt,
    schedule: p.schedule === 'daily' ? 'daily' : 'off',
    accounts: {instagram: {source: 'secrets'}, tiktok: {tokenFile: path.basename(channels.tiktokTokenFile(String(p.id || '')))}},
  };
}

/** Creates (or with `update`, replaces) an added account's profile. WE, HUMANITY is not edited here. */
/** Saves an account's brand guide (any account, WE, HUMANITY included); the rest of its profile is untouched. */
function saveBrand(id, input, {dir = channels.CHANNELS_DIR} = {}) {
  const brand = require('./brand');
  const file = path.join(dir, `${id}.json`);
  if (!channels.ID.test(String(id)) || !fs.existsSync(file)) throw Object.assign(new Error('Unknown account.'), {status: 404});
  const guide = brand.cleanBrand(input);
  const errors = brand.validateBrand(guide);
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), {status: 400, errors});
  const profile = JSON.parse(fs.readFileSync(file, 'utf8'));
  profile.brand = guide;
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(profile, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);
  return guide;
}

function saveProfile(input, {update = false, dir = channels.CHANNELS_DIR} = {}) {
  const profile = cleanProfile(input || {});
  const errors = channels.validateProfile(profile);
  if (profile.id === channels.DEFAULT_CHANNEL) errors.push('WE, HUMANITY is set up in its own files and cannot be changed here.');
  const file = path.join(dir, `${profile.id}.json`);
  const exists = fs.existsSync(file);
  if (!update && exists) errors.push(`An account with the ID "${profile.id}" already exists. Choose another ID.`);
  if (update && !exists) errors.push(`There is no account "${profile.id}" to update.`);
  // The logo and brand guide are edited in their own windows; saving the rest of the profile keeps them.
  if (update && exists) {
    const current = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!profile.logo && current.logo) profile.logo = current.logo;
    if (current.brand) profile.brand = current.brand;
  }
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), {status: 400, errors});
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(profile, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);
  return profile;
}

/**
 * Tests an Instagram user ID and token with read-only requests and, if they work, saves them for the account.
 * Returns {username, insights} where insights says whether post stats can be read.
 */
async function connectInstagram(id, {userId, token}, {fetchImpl = fetch, graphBase, secretsFile} = {}) {
  if (!channels.getChannel(id) || id === channels.DEFAULT_CHANNEL) throw Object.assign(new Error('Choose an added account first.'), {status: 400});
  userId = String(userId || '').trim();
  token = String(token || '').trim();
  if (!/^\d{5,25}$/.test(userId)) throw Object.assign(new Error('The Instagram user ID is a long number (the Instagram business account ID).'), {status: 400});
  if (token.length < 20) throw Object.assign(new Error('Paste the full access token.'), {status: 400});
  const get = async (endpoint) => {
    const res = await fetchImpl(`${graphBase}${endpoint}${endpoint.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`);
    return {ok: res.ok, body: await res.json().catch(() => ({}))};
  };
  const account = await get(`/${encodeURIComponent(userId)}?fields=username`);
  if (!account.ok || !account.body.username) {
    // Instagram's message can quote the token back; it is never shown.
    const reason = String(account.body.error?.message || 'no account found').split(token).join('[token]');
    throw Object.assign(new Error(`Instagram did not accept this user ID and token: ${reason}`), {status: 400});
  }
  const permissions = await get('/me/permissions');
  const granted = (permissions.body.data || []).filter((p) => p.status === 'granted').map((p) => p.permission);
  channels.saveSecrets(id, {instagram: {userId, token, username: account.body.username, checkedAt: new Date().toISOString()}}, secretsFile);
  return {username: account.body.username, insights: granted.includes('instagram_manage_insights'), publish: granted.includes('instagram_content_publish'), masked: channels.masked(token)};
}

/** What Studio may show about an account's Instagram connection: never the token itself. */
function instagramStatus(id, {secretsFile} = {}) {
  const saved = channels.readSecrets(secretsFile)[id]?.instagram;
  return saved?.token ? {connected: true, username: saved.username || '', userId: saved.userId, masked: channels.masked(saved.token), checkedAt: saved.checkedAt || null} : {connected: false};
}

module.exports = {saveBrand, slug, PROMPT_KEYS, draftInstructions, draftProfile, cleanProfile, saveProfile, connectInstagram, instagramStatus};
