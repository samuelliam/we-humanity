'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');
const {
  getApprovalState, loadDotEnv, loadServiceAccount, getGoogleAccessToken,
  getPrivateStoryManifestObjectPath, downloadPrivateStorageObject,
} = require('../instagram-publisher');
const {RENDERS_DIR} = require('./state');
const {withoutTeaser} = require('./voice');
const {getChannel, channelOf, DEFAULT_CHANNEL} = require('../channels');
const {renderBrand} = require('../brand');

/** The account's brand palette and fonts for the video kit, when it has a brand guide. */
function brandLook(channel) {
  const look = renderBrand(channel);
  return look ? {palette: look.palette, headingFont: look.headingFont, bodyFont: look.bodyFont} : {};
}

const EXT = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp'};
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const clean = (value, max) => String(value || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
/** Slide text for a video: older carousels open with "Discover how …"; screen and voice both drop it. */
const copyText = (value, max) => withoutTeaser(clean(value, max));

function readMeta(storyId) {
  try { return JSON.parse(fs.readFileSync(path.join(RENDERS_DIR, `${storyId}.meta.json`), 'utf8')); } catch { return {}; }
}

function carouselApproval(storyId, meta = readMeta(storyId)) {
  const mtimes = fs.existsSync(RENDERS_DIR)
    ? fs.readdirSync(RENDERS_DIR).filter((f) => f.startsWith(`${storyId}_slide_`) && /\.(png|jpe?g)$/i.test(f)).map((f) => fs.statSync(path.join(RENDERS_DIR, f)).mtimeMs)
    : [];
  return getApprovalState(meta, mtimes);
}

/** Copy as last rendered by WF4; `meta.slides` keeps the first render's copy, so it can be out of date. */
const storyCopy = (meta) => (Array.isArray(meta.renderedSlides) && meta.renderedSlides.length ? meta.renderedSlides : meta.slides) || [];

/** Identifies the story copy a video was made from. Changing the copy changes it; approving the carousel does not. */
function sourceHash(meta) {
  return sha256(JSON.stringify(['v2', meta.title || '', meta.pillar || '', storyCopy(meta)]));
}

/** Whether a video's stored hash still matches the story. Videos made before slides became optional also hashed the carousel approval time. */
function sameSource(meta, hash) {
  if (!hash) return false;
  if (hash === sourceHash(meta)) return true;
  return hash === sha256(JSON.stringify([meta.title || '', meta.pillar || '', storyCopy(meta), meta.approvedAt || '']));
}

/** A video needs the story's slide copy (WF4 has run); approving the carousel itself is optional. */
function storyReady(meta) {
  return storyCopy(meta).some((s) => s && s.heading && s.body);
}

function creditShort(asset) {
  if (asset['AI Generated']) return 'AI illustration';
  const credit = String(asset.Credit || '');
  const license = clean(asset.License, 40);
  if (!credit || !license) throw new Error(`Slide ${asset.slideIndex} has no image credit or licence.`);
  const m = credit.match(/^".*" by (.+?)(?:, (?:public domain|CC0|via|licensed)| via )/i);
  const artist = clean(m ? m[1] : '', 80);
  if (!artist && /^CC BY/i.test(license)) throw new Error(`Slide ${asset.slideIndex}: the image licence needs a named author.`);
  return clean(artist ? `${artist} · ${license}` : license, 90);
}

async function loadManifest(storyId) {
  loadDotEnv();
  const account = loadServiceAccount();
  const auth = {accessToken: await getGoogleAccessToken(account), bucket: process.env.FIREBASE_STORAGE_BUCKET || `${account.project_id}.firebasestorage.app`};
  const stored = await downloadPrivateStorageObject({...auth, objectPath: getPrivateStoryManifestObjectPath(storyId)});
  const manifest = JSON.parse(stored.buffer.toString('utf8'));
  if (manifest.storyId !== storyId || !Array.isArray(manifest.slides) || !manifest.slides.length) throw new Error('The story has no stored images.');
  return {auth, manifest};
}

/** Builds the brief and downloads the story's images into `publicDir`, plus small previews for the agent. */
async function prepareBrief(storyId, {publicDir, previewDir}) {
  const meta = readMeta(storyId);
  if (!storyReady(meta)) throw new Error('This story has no slide copy yet; run its carousel step first.');
  const copy = storyCopy(meta);
  let loaded;
  try { loaded = await loadManifest(storyId); } catch (err) {
    if (err.statusCode === 404) throw new Error('This story has no stored images (it predates private image storage), so a video cannot be made.');
    throw err;
  }
  const {auth, manifest} = loaded;
  if (copy.length !== manifest.slides.length) throw new Error(`The story has ${copy.length} slides of copy but ${manifest.slides.length} images.`);
  const slides = [];
  for (const asset of [...manifest.slides].sort((a, b) => a.slideIndex - b.slideIndex)) {
    const index = Number(asset.slideIndex);
    const text = copy.find((s) => Number(s.slideIndex) === index);
    const ext = EXT[asset.contentType];
    if (!text?.heading || !text.body) throw new Error(`Slide ${index} has no approved heading and body.`);
    if (!ext) throw new Error(`Slide ${index}: ${asset.contentType} images are not supported.`);
    const stored = await downloadPrivateStorageObject({...auth, objectPath: asset.objectPath});
    if (sha256(stored.buffer) !== asset.sha256) throw new Error(`Slide ${index}: the stored image failed its checksum.`);
    const file = `s${index}.${ext}`;
    const full = path.join(publicDir, file);
    fs.writeFileSync(full, stored.buffer);
    const size = execFileSync('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', full], {encoding: 'utf8'});
    const [width, height] = [/pixelWidth: (\d+)/, /pixelHeight: (\d+)/].map((re) => Number(size.match(re)?.[1]));
    if (!width || !height) throw new Error(`Slide ${index}: the image could not be read.`);
    execFileSync('/usr/bin/sips', ['-Z', '900', '-s', 'format', 'jpeg', '-s', 'formatOptions', '75', full, '--out', path.join(previewDir, `s${index}.jpg`)], {stdio: 'ignore'});
    slides.push({
      index, heading: copyText(text.heading, 300), body: copyText(text.body, 600), cta: clean(text.cta, 120),
      image: {
        file, width, height, subject: clean(String(asset.Name || '').split(' — ').slice(1).join(' — ') || asset.Name, 240),
        aiGenerated: Boolean(asset['AI Generated']), license: clean(asset.License, 60), credit: clean(asset.Credit, 600), creditShort: creditShort(asset),
      },
    });
  }
  // The account the story belongs to: its name heads the video and its outro ends the narration.
  const channel = getChannel(channelOf(meta)) || getChannel(DEFAULT_CHANNEL);
  const brand = channel ? {
    name: clean(channel.name, 60), handle: clean(channel.handle, 60), outro: clean(channel.outro, 200),
    ...(channel.voice ? {voice: clean(channel.voice, 60)} : {}), ...(channel.voiceStyle ? {voiceStyle: clean(channel.voiceStyle, 400)} : {}),
    ...brandLook(channel),
  } : undefined;
  return {brief: {version: 1, storyId, title: clean(meta.title, 200), pillar: clean(meta.pillar, 60) || 'Form and function', ...(brand ? {brand} : {}), slides}, sourceHash: sourceHash(meta)};
}

module.exports = {prepareBrief, carouselApproval, sourceHash, sameSource, storyReady, storyCopy, readMeta, creditShort, copyText, sha256};
