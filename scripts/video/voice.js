'use strict';

// Narration for story videos: Gemini TTS reads each slide's approved heading and body word for word.
// Runs in the trusted job process, before any agent or sandboxed render.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {execFileSync, spawnSync} = require('child_process');
const {RENDERS_DIR} = require('./state');

const API = 'https://generativelanguage.googleapis.com/v1beta';
const FFMPEG = process.env.FFMPEG_BIN || '/opt/homebrew/bin/ffmpeg';
const FFPROBE = process.env.FFPROBE_BIN || '/opt/homebrew/bin/ffprobe';
const STYLE = 'Narration for a short documentary. A warm, curious storyteller talking to one person, not an announcer: natural conversational rhythm at a brisk, lively pace with no long pauses, varied intonation that follows the meaning, light emphasis on the key words, soft natural breaths, and only a short beat between ideas. Sounds like a real person who finds this fascinating.';
// Kept short: the pause between chapters is TAIL + the chapter's slack + the next LEAD_IN.
const LEAD_IN = 0.1;
const TAIL = 0.15;
const PREBUILT = new Set(['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirrhoe', 'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat']);

const settings = () => ({
  enabled: !/^(off|false|0|no)$/i.test(process.env.VIDEO_NARRATION || ''),
  key: process.env.GEMINI_API_KEY || '',
  voice: process.env.VIDEO_TTS_VOICE || 'Rami',
  model: process.env.VIDEO_TTS_MODEL || 'gemini-3.8-flash-tts',
});
const cacheDir = () => path.join(RENDERS_DIR, '.voice-cache');
/** Spoken at the end of the last slide: the account's own outro; VIDEO_OUTRO overrides it, VIDEO_OUTRO=off leaves it out. */
const DEFAULT_OUTRO = 'Follow We, Humanity for more stories like this.';
const outroText = (channelOutro) => {
  const value = process.env.VIDEO_OUTRO;
  if (value === undefined || value.trim() === '') return typeof channelOutro === 'string' ? channelOutro.trim() : DEFAULT_OUTRO;
  return /^(off|none|false|0)$/i.test(value.trim()) ? '' : value.trim();
};

const spoken = (text) => String(text || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
/** Teaser openers ("Discover how …") sound like an advert when read aloud; the narrator starts at the substance. */
const withoutTeaser = (text) => text.replace(/^(?:discover|see|learn|find out|explore|uncover|find out) how\s+(\S)/i, (_, first) => first.toUpperCase());
/** "Follow @by.wehumanity" stays on screen only: handles and links read badly aloud. */
const speakableCta = (cta) => (cta && !/@|https?:|www\.|\.com\b/i.test(cta) ? spoken(cta) : '');

// Gemini TTS allows few requests per minute (10 on Tier 1). Speech calls are paced to stay under
// VIDEO_TTS_PER_MINUTE, and a rate-limit reply is waited out and retried rather than failing the job.
const timing = {sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: () => Date.now()};
const recent = [];
const MAX_RATE_RETRIES = 6;

async function pace(onWait) {
  const perMinute = Math.max(1, Number(process.env.VIDEO_TTS_PER_MINUTE) || 8);
  while (recent.length && timing.now() - recent[0] > 60000) recent.shift();
  if (recent.length >= perMinute) {
    const wait = 60000 - (timing.now() - recent[0]) + 250;
    onWait?.(Math.ceil(wait / 1000));
    await timing.sleep(wait);
    return pace(onWait);
  }
  recent.push(timing.now());
}

/** Seconds Gemini asks us to wait: Retry-After, the error's retry info, or "retry in 3s" in its message. */
function retryAfter(res, body) {
  const header = Number(res.headers?.get?.('retry-after'));
  if (header > 0) return header;
  const info = (body.error?.details || []).find((d) => d.retryDelay)?.retryDelay;
  if (info) return parseFloat(info) || 0;
  const said = String(body.error?.message || '').match(/retry in ([\d.]+)\s*s/i);
  return said ? Number(said[1]) : 0;
}

async function call(url, options, {onWait, paced = false} = {}) {
  for (let attempt = 1; ; attempt++) {
    if (paced) await pace(onWait);
    const res = await fetch(url, options);
    const body = await res.json().catch(() => ({}));
    if (res.status === 429 && attempt < MAX_RATE_RETRIES) {
      // Wait as told (plus a margin), never less than a growing back-off.
      const seconds = Math.max(retryAfter(res, body) + 1, 5 * 2 ** (attempt - 1));
      onWait?.(Math.ceil(seconds));
      await timing.sleep(Math.min(seconds, 120) * 1000);
      continue;
    }
    if (!res.ok || body.error) {
      const limited = res.status === 429 ? ' Gemini kept refusing for rate limits; try again in a few minutes, or lower VIDEO_TTS_PER_MINUTE.' : '';
      throw new Error(`Gemini ${res.status}: ${String(body.error?.message || body.error || 'request failed').slice(0, 300)}${limited}`);
    }
    return body;
  }
}

/** Library voices (like Rami) are sent by ID; the lookup is cached so it happens once. */
async function resolveVoice({key, voice}) {
  if (PREBUILT.has(voice) || /^voice_/.test(voice)) return voice;
  const file = path.join(cacheDir(), 'voices.json');
  let known = {};
  try { known = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first lookup */ }
  if (known[voice]) return known[voice];
  const listing = await call(`${API}/voices?search=${encodeURIComponent(voice)}&page_size=50`, {headers: {'x-goog-api-key': key}});
  const nameOf = (v) => String(v.displayName || v.display_name || v.name || '').replace(/^.*\//, '');
  let matches = (listing.voices || []).filter((v) => nameOf(v).toLowerCase() === voice.toLowerCase());
  if (matches.length > 1) {
    const narrators = matches.filter((v) => /narrat|audiobook|documentary/i.test(JSON.stringify([v.persona, v.personas, v.contexts, v.context])));
    if (narrators.length) matches = narrators;
  }
  if (matches.length !== 1) {
    const found = (listing.voices || []).slice(0, 8).map((v) => `${nameOf(v)} (${v.id})`).join(', ') || 'none';
    throw new Error(`Voice "${voice}" ${matches.length ? 'is ambiguous' : 'was not found'} in the Gemini voice library. Matches: ${found}. Set VIDEO_TTS_VOICE to one voice_… ID.`);
  }
  const id = matches[0].id || matches[0].name;
  fs.mkdirSync(cacheDir(), {recursive: true});
  fs.writeFileSync(file, JSON.stringify({...known, [voice]: id}, null, 2));
  return id;
}

/** Finds the audio in a reply without depending on one exact response layout. */
function findAudio(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 8) return null;
  const mime = node.mime_type || node.mimeType || '';
  if (typeof node.data === 'string' && node.data.length > 100 && (/^audio\//.test(mime) || node.type === 'audio')) return {data: node.data, mime};
  for (const value of Object.values(node)) {
    const found = findAudio(value, depth + 1);
    if (found) return found;
  }
  return null;
}

/** Raw 16-bit PCM gets a WAV header; a reply that is already WAV is kept. */
function toWav(buffer, mime) {
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF') return buffer;
  const rate = Number(String(mime).match(/rate=(\d+)/)?.[1]) || 24000;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + buffer.length, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(buffer.length, 40);
  return Buffer.concat([header, buffer]);
}

async function speak({key, model, voiceId, text, style = STYLE, onWait}) {
  const reply = await call(`${API}/interactions`, {
    method: 'POST',
    headers: {'x-goog-api-key': key, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      model,
      input: [{type: 'user_input', content: [{type: 'text', text, annotations: [{type: 'speech_metadata', style}]}]}],
      response_format: {type: 'audio'},
      generation_config: {speech_config: [{voice: voiceId}]},
    }),
  }, {onWait, paced: true});
  const audio = findAudio(reply);
  if (!audio) throw new Error(`Gemini returned no audio (reply keys: ${Object.keys(reply).join(', ')}).`);
  return toWav(Buffer.from(audio.data, 'base64'), audio.mime);
}

const seconds = (file) => Number(execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], {encoding: 'utf8'}).trim());

/** Pauses in a clip, as [start, end] seconds. */
function silences(file) {
  // ffmpeg reports what it detects on stderr.
  const log = spawnSync(FFMPEG, ['-v', 'info', '-i', file, '-af', 'silencedetect=noise=-38dB:d=0.18', '-f', 'null', '-'], {encoding: 'utf8', timeout: 30000}).stderr || '';
  const found = [];
  const re = /silence_start: ([\d.]+)[\s\S]*?silence_end: ([\d.]+)/g;
  let m;
  while ((m = re.exec(log))) found.push([Number(m[1]), Number(m[2])]);
  return found;
}

/**
 * Where the narrator moves from one part to the next. The text is spoken in one take, so the split is
 * the pause nearest to where it is expected from the share of letters; failing that, the expected point.
 */
function splitPoints(total, pauses, lengths) {
  const all = lengths.reduce((a, b) => a + b, 0);
  const points = [];
  let used = 0;
  for (let i = 0; i < lengths.length - 1; i++) {
    used += lengths[i];
    const expected = (total * used) / all;
    const near = pauses
      .filter(([a, b]) => Math.abs((a + b) / 2 - expected) < total * 0.22 && (!points.length || a > points[points.length - 1][1]))
      .sort((p, q) => Math.abs((p[0] + p[1]) / 2 - expected) - Math.abs((q[0] + q[1]) / 2 - expected))[0];
    points.push(near || [expected, expected]);
  }
  return points;
}

async function makeClip({config, voiceId, text, style, cached, onWait}) {
  const raw = await speak({...config, voiceId, text, style, onWait});
  const tmp = `${cached}.raw.wav`;
  fs.writeFileSync(tmp, raw);
  try {
    // Trim silence at both ends only, then even out the loudness for the whole take.
    execFileSync(FFMPEG, ['-v', 'error', '-y', '-i', tmp, '-af', 'areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', '-ac', '1', `${cached}.part.wav`], {timeout: 60000});
    fs.renameSync(`${cached}.part.wav`, cached);
  } finally {
    fs.rmSync(tmp, {force: true});
  }
}

/**
 * Speaks every slide in one take each (heading, a pause, then body), so the voice flows like one
 * narrator instead of restarting for every line. Returns one audio file per slide plus when each part
 * is spoken, found from the pauses in the take. Takes are cached by text, voice, model and style.
 */
async function narrate(slides, {publicDir, outro: channelOutro, voice: channelVoice, style: channelStyle, onClip = () => undefined, onWait = () => undefined} = {}) {
  // Each account may have its own voice and delivery; without them, VIDEO_TTS_VOICE (default Rami) and STYLE.
  const config = {...settings(), ...(channelVoice ? {voice: channelVoice} : {})};
  const style = String(channelStyle || '').trim() || STYLE;
  if (!config.enabled) return null;
  if (!config.key) throw new Error('Narration needs GEMINI_API_KEY in .env (or set VIDEO_NARRATION=off for silent videos).');
  const voiceId = await resolveVoice(config);
  fs.mkdirSync(cacheDir(), {recursive: true});
  const out = [];
  let made = 0;
  const last = slides.length ? Math.max(...slides.map((s) => s.index)) : 0;
  for (const slide of slides) {
    const cta = speakableCta(slide.cta);
    // The last slide ends by inviting viewers to follow, unless its spoken CTA already does.
    const outro = slide.index === last && !/\bfollow\b/i.test(cta) ? outroText(channelOutro) : '';
    const parts = [['heading', spoken(slide.heading)], ['body', withoutTeaser(spoken(slide.body))], ['cta', cta], ['outro', outro]].filter(([, text]) => text);
    // A sentence end plus a pause tag gives the turn a natural beat without changing the words.
    const text = parts.map(([, t]) => (/[.!?]$/.test(t) ? t : `${t}.`)).join(' ');
    const hash = crypto.createHash('sha256').update(JSON.stringify([2, text, voiceId, config.model, style])).digest('hex').slice(0, 32);
    const cached = path.join(cacheDir(), `${hash}.wav`);
    if (!fs.existsSync(cached)) {
      await makeClip({config, voiceId, text, style, cached, onWait});
      made += 1;
      onClip(made);
    }
    const file = `n${slide.index}.wav`;
    fs.copyFileSync(cached, path.join(publicDir, file));
    const total = Math.round(seconds(cached) * 100) / 100;
    if (!(total > 0.5)) throw new Error(`Narration for slide ${slide.index} is empty.`);
    const points = splitPoints(total, silences(cached), parts.map(([, t]) => t.length));
    const timing = {audio: {file, start: LEAD_IN, seconds: total}};
    parts.forEach(([field], i) => {
      const from = i === 0 ? 0 : points[i - 1][1];
      const to = i === parts.length - 1 ? total : points[i][0];
      timing[field] = {start: Math.round((LEAD_IN + from) * 100) / 100, seconds: Math.round(Math.max(0.2, to - from) * 100) / 100};
    });
    timing.minSeconds = Math.ceil((LEAD_IN + total + TAIL) * 10) / 10;
    out.push({index: slide.index, narration: timing});
  }
  return {voice: config.voice, voiceId, model: config.model, newClips: made, slides: out};
}

/** Voices to choose from: Rami (the library narrator WE, HUMANITY uses) and Gemini's built-in voices, with Google's one-word character. */
const VOICES = [['Rami', 'documentary narrator'], ['Zephyr', 'bright'], ['Puck', 'upbeat'], ['Charon', 'informative'], ['Kore', 'firm'], ['Fenrir', 'excitable'],
  ['Leda', 'youthful'], ['Orus', 'firm'], ['Aoede', 'breezy'], ['Callirrhoe', 'easy-going'], ['Autonoe', 'bright'], ['Enceladus', 'breathy'], ['Iapetus', 'clear'],
  ['Umbriel', 'easy-going'], ['Algieba', 'smooth'], ['Despina', 'smooth'], ['Erinome', 'clear'], ['Algenib', 'gravelly'], ['Rasalgethi', 'informative'],
  ['Laomedeia', 'upbeat'], ['Achernar', 'soft'], ['Alnilam', 'firm'], ['Schedar', 'even'], ['Gacrux', 'mature'], ['Pulcherrima', 'forward'], ['Achird', 'friendly'],
  ['Zubenelgenubi', 'casual'], ['Vindemiatrix', 'gentle'], ['Sadachbia', 'lively'], ['Sadaltager', 'knowledgeable'], ['Sulafat', 'warm']].map(([name, hint]) => ({name, hint}));

/** A short sample in a voice and delivery, for choosing one in Studio. Cached like narration; returns the WAV file. */
async function previewVoice({voice, style, text}) {
  const config = {...settings(), ...(voice ? {voice} : {})};
  if (!config.key) throw new Error('Voice previews need GEMINI_API_KEY in .env.');
  const sample = spoken(text || 'A rogue Rust driver just unlocked locked Nvidia silicon. Here is how it works.').slice(0, 300);
  const voiceId = await resolveVoice(config);
  const use = String(style || '').trim() || STYLE;
  fs.mkdirSync(cacheDir(), {recursive: true});
  const cached = path.join(cacheDir(), `preview-${crypto.createHash('sha256').update(JSON.stringify([sample, voiceId, config.model, use])).digest('hex').slice(0, 24)}.wav`);
  if (!fs.existsSync(cached)) await makeClip({config, voiceId, text: sample, style: use, cached});
  return cached;
}

module.exports = {DEFAULT_OUTRO, VOICES, previewVoice, narrate, resolveVoice, findAudio, toWav, speakableCta, spoken, settings, retryAfter, timing, splitPoints, withoutTeaser, STYLE};
