'use strict';

// Collects post stats from Instagram and TikTok at fixed checkpoints after posting (24 hours and 7 days)
// and saves them in each story's meta.performanceSnapshots, the same records Studio's Performance tab shows.
// Read-only: it only asks for stats, never changes a post.

const fs = require('fs');
const path = require('path');
const {channelOf} = require('./channels');

const ROOT = path.join(__dirname, '..');
const RENDERS_DIR = path.join(ROOT, 'renders');
const STATUS_FILE = path.join(RENDERS_DIR, '.performance-status.json');
const HOUR = 3600 * 1000;

/** When each checkpoint is taken, and the latest age at which it still means what it says. */
const WINDOWS = [
  {window: '24h', after: 24 * HOUR, until: 48 * HOUR},
  {window: '7d', after: 7 * 24 * HOUR, until: Infinity},
];

const METRICS = {
  reel: ['reach', 'views', 'likes', 'comments', 'shares', 'saved', 'follows', 'profile_visits', 'ig_reels_avg_watch_time'],
  carousel: ['reach', 'views', 'likes', 'comments', 'shares', 'saved', 'follows', 'profile_visits'],
};

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
function writeJson(file, data) {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

/** The Instagram post to measure for each story: its Reel when it has one (we post video first), else its carousel. */
function instagramPosts(dir = RENDERS_DIR) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.meta.json')); } catch { return []; }
  const posts = [];
  for (const file of files) {
    const storyId = file.slice(0, -'.meta.json'.length);
    const meta = readJson(path.join(dir, file)) || {};
    const reel = readJson(path.join(dir, `${storyId}.video.json`))?.publishes?.instagram;
    const channel = channelOf(meta);
    if (reel?.status === 'posted' && reel.id && Date.parse(reel.at)) posts.push({storyId, channel, format: 'reel', mediaId: String(reel.id), postedAt: reel.at});
    else if (meta.instagramPublished && meta.instagramMediaId && Date.parse(meta.instagramPublishedAt)) {
      posts.push({storyId, channel, format: 'carousel', mediaId: String(meta.instagramMediaId), postedAt: meta.instagramPublishedAt});
    }
  }
  return posts;
}

/** Checkpoints that are due now and not yet taken for this post. */
function dueWindows(post, snapshots, now) {
  const age = now - Date.parse(post.postedAt);
  return WINDOWS.filter((w) => age >= w.after && age < w.until && !snapshots.some((s) =>
    s.platform === 'instagram' && s.window === w.window && s.source === 'auto' && s.mediaId === post.mediaId));
}

class PermissionError extends Error {}

const valueOf = (item) => {
  const v = item?.total_value?.value ?? item?.values?.[0]?.value;
  return Number.isFinite(Number(v)) ? Number(v) : null;
};

/** Asks for all metrics at once; if Instagram rejects one as unsupported for this post, asks one by one. */
async function fetchInsights(mediaId, format, {token, fetchJson}) {
  const ask = async (metrics) => {
    const {status, body} = await fetchJson(`/${encodeURIComponent(mediaId)}/insights?metric=${metrics.join(',')}&access_token=${encodeURIComponent(token)}`);
    const error = body?.error;
    if (error && (error.code === 10 || error.code === 200 || error.code === 190 || /permission/i.test(error.message || ''))) {
      throw new PermissionError(error.code === 190
        ? 'The Instagram access token has expired. Generate a new one (with instagram_manage_insights) and update IG_ACCESS_TOKEN in .env.'
        : 'The Instagram access token cannot read post stats. Add the instagram_manage_insights permission in the Meta app, generate a new token and update IG_ACCESS_TOKEN in .env.');
    }
    if (error || status >= 400) return {error: error?.message || `HTTP ${status}`};
    return {data: Object.fromEntries((body?.data || []).map((item) => [item.name, valueOf(item)]))};
  };
  const all = await ask(METRICS[format]);
  if (all.data) return all.data;
  const data = {};
  for (const metric of METRICS[format]) {
    const one = await ask([metric]);
    if (one.data && metric in one.data) data[metric] = one.data[metric];
  }
  if (!Object.keys(data).length) throw new Error(`Instagram returned no stats for ${format} ${mediaId}: ${all.error}`);
  return data;
}

function toSnapshot(raw, {post, window, now, previous}) {
  const n = (k) => (Number.isFinite(raw[k]) ? raw[k] : null);
  const watchMs = n('ig_reels_avg_watch_time');
  const iso = new Date(now).toISOString();
  return {
    platform: 'instagram',
    window,
    source: 'auto',
    format: post.format,
    mediaId: post.mediaId,
    reach: n('reach') ?? n('views'),
    views: n('views'),
    likes: n('likes'),
    comments: n('comments'),
    saves: n('saved'),
    shares: n('shares'),
    follows: n('follows'),
    profileVisits: n('profile_visits'),
    avgWatchSeconds: watchMs === null ? null : Math.round(watchMs / 100) / 10,
    ageHours: Math.round((now - Date.parse(post.postedAt)) / HOUR),
    // A person's hook tag and notes outlive a refresh of the numbers.
    hookStyle: previous?.hookStyle || null,
    notes: previous?.notes || '',
    capturedAt: iso,
    updatedAt: iso,
  };
}

/**
 * Takes every due checkpoint. Returns {collected, skipped, error}. Stops at the first permission
 * problem, since every later request would fail the same way.
 */
async function collectInstagram({dir = RENDERS_DIR, now = Date.now(), token = process.env.IG_ACCESS_TOKEN, fetchJson, posts, channel} = {}) {
  const result = {collected: 0, checked: 0, errors: []};
  if (!token) return {...result, error: 'IG_ACCESS_TOKEN is not set in .env.'};
  for (const post of (posts || instagramPosts(dir)).filter((p) => !channel || p.channel === channel)) {
    const metaFile = path.join(dir, `${post.storyId}.meta.json`);
    const due = dueWindows(post, (readJson(metaFile) || {}).performanceSnapshots || [], now);
    if (!due.length) continue;
    result.checked += 1;
    let raw;
    try {
      raw = await fetchInsights(post.mediaId, post.format, {token, fetchJson});
    } catch (err) {
      if (err instanceof PermissionError) return {...result, error: err.message};
      result.errors.push(`${post.storyId}: ${err.message}`);
      continue;
    }
    const meta = readJson(metaFile) || {};
    const snapshots = Array.isArray(meta.performanceSnapshots) ? meta.performanceSnapshots : [];
    for (const {window} of due) {
      const i = snapshots.findIndex((s) => s.platform === 'instagram' && s.window === window);
      const snapshot = toSnapshot(raw, {post, window, now, previous: i >= 0 ? snapshots[i] : null});
      if (snapshot.reach === null) continue;
      if (i >= 0) snapshots[i] = snapshot; else snapshots.push(snapshot);
      result.collected += 1;
    }
    meta.performanceSnapshots = snapshots;
    writeJson(metaFile, meta);
  }
  return result;
}

// ---------------------------------------------------------------- TikTok
// We send drafts; the person posts them in the app, so TikTok's video IDs are not known in advance.
// Each account video is matched to the story whose caption it carries, posted after its draft was sent.

const TIKTOK_FIELDS = 'id,create_time,title,video_description,duration,share_url,view_count,like_count,comment_count,share_count';
const TIKTOK_SCOPES_NEEDED = ['video.list'];

const STOPWORDS = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'its', 'into', 'how', 'why', 'was', 'were', 'are', 'his', 'her', 'their', 'our']);
const words = (text) => new Set(String(text || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/#\w+/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOPWORDS.has(w)));

/** Share of the story title's words found in the TikTok caption (0–1). */
function captionScore(storyTitle, description) {
  const title = words(storyTitle);
  if (!title.size) return 0;
  const caption = words(description);
  let hits = 0;
  for (const w of title) if (caption.has(w)) hits += 1;
  return hits / title.size;
}

const flat = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** True when the TikTok text contains the opening of our own caption (the caption Studio offers to copy). */
const sameOpening = (caption, text) => {
  const opening = flat(caption).slice(0, 60);
  return opening.length >= 30 && flat(text).includes(opening);
};

/** Stories sent to TikTok as drafts, with when the draft was sent. */
function tiktokDrafts(dir = RENDERS_DIR) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.meta.json')); } catch { return []; }
  const drafts = [];
  for (const file of files) {
    const storyId = file.slice(0, -'.meta.json'.length);
    const meta = readJson(path.join(dir, file)) || {};
    const video = readJson(path.join(dir, `${storyId}.video.json`))?.publishes?.tiktok;
    const sentAt = [video?.status === 'posted' ? video.at : null, meta.tiktokPublished ? meta.tiktokPublishedAt : null]
      .map((t) => Date.parse(t)).filter(Number.isFinite);
    if (!sentAt.length && !meta.tiktokVideoId) continue;
    drafts.push({storyId, channel: channelOf(meta), title: meta.title || '', caption: meta.instagramCaption || '', sentAt: sentAt.length ? Math.min(...sentAt) : 0, videoId: meta.tiktokVideoId || null, format: video?.status === 'posted' ? 'video' : 'carousel'});
  }
  return drafts;
}

/** Pairs account videos with stories: a remembered ID first, then the best caption match (at least 60% of the title's words). */
function matchTikTok(drafts, videos) {
  const pairs = [];
  const usedVideos = new Set();
  for (const draft of drafts) {
    const video = draft.videoId && videos.find((v) => String(v.id) === String(draft.videoId));
    if (video) { pairs.push({draft, video, remembered: true}); usedVideos.add(String(video.id)); }
  }
  const candidates = [];
  for (const draft of drafts.filter((d) => !pairs.some((p) => p.draft === d))) {
    for (const video of videos.filter((v) => !usedVideos.has(String(v.id)))) {
      if (Number(video.create_time) * 1000 < draft.sentAt - HOUR) continue;
      const text = `${video.title || ''} ${video.video_description || ''}`;
      const score = sameOpening(draft.caption, text) ? 1 : captionScore(draft.title, text);
      if (score >= 0.6) candidates.push({draft, video, score});
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const usedDrafts = new Set();
  for (const c of candidates) {
    if (usedDrafts.has(c.draft) || usedVideos.has(String(c.video.id))) continue;
    usedDrafts.add(c.draft); usedVideos.add(String(c.video.id));
    pairs.push({draft: c.draft, video: c.video, remembered: false});
  }
  return pairs;
}

async function listTikTokVideos(api, limit = 200) {
  const videos = [];
  let cursor;
  while (videos.length < limit) {
    const {status, body} = await api(`/video/list/?fields=${TIKTOK_FIELDS}`, {max_count: 20, ...(cursor ? {cursor} : {})});
    const code = body?.error?.code;
    if (code && code !== 'ok') {
      if (/scope|permission|access_token|unauthorized/i.test(`${code} ${body.error.message}`)) throw new PermissionError(tiktokSetupMessage());
      throw new Error(`TikTok refused the video list: ${body.error.message || code}`);
    }
    if (status >= 400) throw new Error(`TikTok video list failed (HTTP ${status}).`);
    videos.push(...(body?.data?.videos || []));
    if (!body?.data?.has_more || !body.data.cursor) break;
    cursor = body.data.cursor;
  }
  return videos;
}

const tiktokSetupMessage = () => 'TikTok stats need the video.list permission (and user.info.stats for follower counts). Enable them for the app in the TikTok developer portal, add them to TIKTOK_SCOPES in .env, then reconnect TikTok in Studio.';

async function collectTikTok({dir = RENDERS_DIR, now = Date.now(), api, scope = '', channel} = {}) {
  const result = {collected: 0, matched: 0, unmatched: 0, errors: []};
  const granted = String(scope).split(/[,\s]+/);
  if (!TIKTOK_SCOPES_NEEDED.every((s) => granted.includes(s))) return {...result, error: tiktokSetupMessage()};
  let videos;
  try {
    videos = await listTikTokVideos(api);
  } catch (err) {
    return {...result, error: err.message};
  }
  // Only this account's stories: its TikTok videos can belong to no one else.
  const pairs = matchTikTok(tiktokDrafts(dir).filter((d) => !channel || d.channel === channel), videos);
  result.matched = pairs.length;
  result.unmatched = videos.length - pairs.length;
  for (const {draft, video} of pairs) {
    const metaFile = path.join(dir, `${draft.storyId}.meta.json`);
    const meta = readJson(metaFile) || {};
    const post = {mediaId: String(video.id), postedAt: new Date(Number(video.create_time) * 1000).toISOString()};
    const snapshots = Array.isArray(meta.performanceSnapshots) ? meta.performanceSnapshots : [];
    const due = WINDOWS.filter((w) => {
      const age = now - Date.parse(post.postedAt);
      return age >= w.after && age < w.until && !snapshots.some((s) => s.platform === 'tiktok' && s.window === w.window && s.source === 'auto' && s.mediaId === post.mediaId);
    });
    let changed = meta.tiktokVideoId !== post.mediaId;
    meta.tiktokVideoId = post.mediaId;
    meta.tiktokUrl = video.share_url || meta.tiktokUrl || null;
    for (const {window} of due) {
      const i = snapshots.findIndex((s) => s.platform === 'tiktok' && s.window === window);
      const previous = i >= 0 ? snapshots[i] : null;
      const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
      const iso = new Date(now).toISOString();
      const snapshot = {
        platform: 'tiktok', window, source: 'auto', format: draft.format, mediaId: post.mediaId,
        reach: n(video.view_count), views: n(video.view_count), likes: n(video.like_count), comments: n(video.comment_count),
        shares: n(video.share_count), saves: null, follows: null, profileVisits: null, avgWatchSeconds: null,
        ageHours: Math.round((now - Date.parse(post.postedAt)) / HOUR),
        hookStyle: previous?.hookStyle || null, notes: previous?.notes || '', capturedAt: iso, updatedAt: iso,
      };
      if (snapshot.reach === null) continue;
      if (i >= 0) snapshots[i] = snapshot; else snapshots.push(snapshot);
      result.collected += 1;
      changed = true;
    }
    if (changed) { meta.performanceSnapshots = snapshots; writeJson(metaFile, meta); }
  }
  return result;
}

/** Follower and like totals, when the token allows it (user.info.stats). */
async function tiktokAccount(api, scope = '') {
  if (!String(scope).split(/[,\s]+/).includes('user.info.stats')) return null;
  const {body} = await api('/user/info/?fields=follower_count,following_count,likes_count,video_count');
  const user = body?.data?.user;
  return user ? {followers: user.follower_count, likes: user.likes_count, videos: user.video_count} : null;
}

/** TikTok's API: a POST with a JSON body, or a GET when there is none. */
function tiktokApi(base, token) {
  return async (endpoint, body) => {
    const res = await fetch(`${base}${endpoint}`, {
      method: body ? 'POST' : 'GET',
      headers: {Authorization: `Bearer ${token}`, ...(body ? {'Content-Type': 'application/json; charset=UTF-8'} : {})},
      ...(body ? {body: JSON.stringify(body)} : {}),
    });
    return {status: res.status, body: await res.json().catch(() => ({}))};
  };
}

/** fetch() against the Graph API, returning status and parsed body. */
function graphFetchJson(base) {
  return async (endpoint) => {
    const res = await fetch(`${base}${endpoint}`);
    return {status: res.status, body: await res.json().catch(() => ({}))};
  };
}

/** One account's collection: its Instagram (with its token) and, if connected, its TikTok ({base, getToken, scope}). */
async function runAccount({graphBase, channel, token, tiktok, dir, now}) {
  const startedAt = new Date().toISOString();
  let result;
  try {
    result = await collectInstagram({fetchJson: graphFetchJson(graphBase), token, channel, dir, now});
  } catch (err) {
    result = {collected: 0, checked: 0, errors: [], error: err.message};
  }
  const status = {instagram: {...result, ranAt: startedAt}};
  if (tiktok) {
    let tk;
    try {
      const api = tiktokApi(tiktok.base, await tiktok.getToken());
      tk = await collectTikTok({dir, now, api, scope: tiktok.scope, channel});
      if (!tk.error) tk.account = await tiktokAccount(api, tiktok.scope).catch(() => null);
    } catch (err) {
      tk = {collected: 0, errors: [], error: err.message};
    }
    status.tiktok = {...tk, ranAt: startedAt};
  }
  return status;
}

/**
 * One collection run for every account, saved for Studio to show: {channels: {<id>: {instagram, tiktok}}}.
 * `accounts` is [{channel, token, tiktok}]; without it, one run with the given token (WE, HUMANITY).
 */
async function runOnce({graphBase, accounts, statusFile = STATUS_FILE, dir, now, token, tiktok} = {}) {
  const list = accounts || [{channel: undefined, token: token ?? process.env.IG_ACCESS_TOKEN, tiktok}];
  const status = {channels: {}};
  for (const account of list) {
    status.channels[account.channel || 'all'] = await runAccount({graphBase, dir, now, ...account});
  }
  try { writeJson(statusFile, status); } catch { /* status is informative only */ }
  return status;
}

const readStatus = (statusFile = STATUS_FILE) => readJson(statusFile) || {};

module.exports = {WINDOWS, METRICS, captionScore, tiktokDrafts, matchTikTok, collectTikTok, instagramPosts, dueWindows, fetchInsights, toSnapshot, collectInstagram, runOnce, readStatus, PermissionError};
