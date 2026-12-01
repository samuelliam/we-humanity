'use strict';

// Collects post stats from Instagram at fixed checkpoints after posting (24 hours and 7 days) and saves
// them in each story's meta.performanceSnapshots, the same records Studio's Performance tab shows.
// Read-only towards Instagram: it only asks for insights of media we published.

const fs = require('fs');
const path = require('path');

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
    if (reel?.status === 'posted' && reel.id && Date.parse(reel.at)) posts.push({storyId, format: 'reel', mediaId: String(reel.id), postedAt: reel.at});
    else if (meta.instagramPublished && meta.instagramMediaId && Date.parse(meta.instagramPublishedAt)) {
      posts.push({storyId, format: 'carousel', mediaId: String(meta.instagramMediaId), postedAt: meta.instagramPublishedAt});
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
async function collectInstagram({dir = RENDERS_DIR, now = Date.now(), token = process.env.IG_ACCESS_TOKEN, fetchJson, posts} = {}) {
  const result = {collected: 0, checked: 0, errors: []};
  if (!token) return {...result, error: 'IG_ACCESS_TOKEN is not set in .env.'};
  for (const post of posts || instagramPosts(dir)) {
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

/** fetch() against the Graph API, returning status and parsed body. */
function graphFetchJson(base) {
  return async (endpoint) => {
    const res = await fetch(`${base}${endpoint}`);
    return {status: res.status, body: await res.json().catch(() => ({}))};
  };
}

/** One collection run with its outcome saved for Studio to show. */
async function runOnce({graphBase, statusFile = STATUS_FILE, ...options} = {}) {
  const startedAt = new Date().toISOString();
  let result;
  try {
    result = await collectInstagram({fetchJson: graphFetchJson(graphBase), ...options});
  } catch (err) {
    result = {collected: 0, checked: 0, errors: [], error: err.message};
  }
  const status = {instagram: {...result, ranAt: startedAt}};
  try { writeJson(statusFile, status); } catch { /* status is informative only */ }
  return status;
}

const readStatus = (statusFile = STATUS_FILE) => readJson(statusFile) || {};

module.exports = {WINDOWS, METRICS, instagramPosts, dueWindows, fetchInsights, toSnapshot, collectInstagram, runOnce, readStatus, PermissionError};
