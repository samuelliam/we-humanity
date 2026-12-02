'use strict';

const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {instagramPosts, dueWindows, collectInstagram, runOnce} = require('./performance');

const HOUR = 3600 * 1000;
const NOW = Date.parse('2026-12-10T12:00:00Z');
const ago = (hours) => new Date(NOW - hours * HOUR).toISOString();

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-'));
  const write = (file, data) => fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
  // A story with a Reel and a carousel: the Reel is measured.
  write('recReel.meta.json', {title: 'Reel story', instagramPublished: true, instagramMediaId: 'car1', instagramPublishedAt: ago(200)});
  write('recReel.video.json', {publishes: {instagram: {status: 'posted', id: 'reel1', at: ago(30)}, tiktok: {status: 'posted', id: 'x', at: ago(30)}}});
  // A carousel only, posted 8 days ago, with a hand-entered 7-day record carrying a hook tag.
  write('recCar.meta.json', {instagramPublished: true, instagramMediaId: 'car2', instagramPublishedAt: ago(8 * 24),
    performanceSnapshots: [{platform: 'instagram', window: '7d', reach: 5, hookStyle: 'question', notes: 'mine'}]});
  // Not posted anywhere.
  write('recNone.meta.json', {title: 'Draft'});
  const read = (id) => JSON.parse(fs.readFileSync(path.join(dir, `${id}.meta.json`), 'utf8'));
  return {dir, read};
}

const graph = (handler) => {
  const calls = [];
  return {calls, fetchJson: async (endpoint) => {
    calls.push(endpoint);
    const [, id, metrics] = endpoint.match(/^\/([^/]+)\/insights\?metric=([^&]+)/);
    return handler(id, metrics.split(','));
  }};
};
const ok = (metrics, values) => ({status: 200, body: {data: metrics.filter((m) => m in values).map((name) => ({name, values: [{value: values[name]}]}))}});

test('finds the post to measure for each story', () => {
  const {dir} = setup();
  const posts = instagramPosts(dir).sort((a, b) => a.storyId.localeCompare(b.storyId));
  assert.deepStrictEqual(posts.map((p) => [p.storyId, p.format, p.mediaId]), [['recCar', 'carousel', 'car2'], ['recReel', 'reel', 'reel1']]);
});

test('checkpoints fall due once, and a late 24-hour one is skipped', () => {
  const post = {mediaId: 'm', postedAt: ago(30)};
  assert.deepStrictEqual(dueWindows(post, [], NOW).map((w) => w.window), ['24h']);
  assert.deepStrictEqual(dueWindows({...post, postedAt: ago(10)}, [], NOW), []);
  assert.deepStrictEqual(dueWindows({...post, postedAt: ago(60)}, [], NOW), [], 'a 24-hour record taken at 60 hours would mislead');
  assert.deepStrictEqual(dueWindows({...post, postedAt: ago(200)}, [], NOW).map((w) => w.window), ['7d']);
  assert.deepStrictEqual(dueWindows(post, [{platform: 'instagram', window: '24h', source: 'auto', mediaId: 'm'}], NOW), []);
  assert.deepStrictEqual(dueWindows(post, [{platform: 'instagram', window: '24h', reach: 3}], NOW).length, 1, 'a hand-entered record is replaced by real numbers');
});

test('collects stats, keeps hook tags and notes, and falls back to one metric at a time', async () => {
  const {dir, read} = setup();
  const values = {reach: 900, views: 1500, likes: 40, comments: 3, shares: 7, saved: 12, follows: 2, profile_visits: 9, ig_reels_avg_watch_time: 6420};
  const {calls, fetchJson} = graph((id, metrics) => {
    // Carousels reject one metric when asked together.
    if (id === 'car2' && metrics.length > 1) return {status: 400, body: {error: {code: 100, message: 'metric views not supported'}}};
    if (id === 'car2' && metrics[0] === 'views') return {status: 400, body: {error: {code: 100, message: 'not supported'}}};
    return ok(metrics, values);
  });
  const result = await collectInstagram({dir, now: NOW, token: 't', fetchJson});
  assert.deepStrictEqual([result.collected, result.errors], [2, []]);
  assert.ok(calls.every((c) => c.includes('access_token=t')));

  const reel = read('recReel').performanceSnapshots;
  assert.strictEqual(reel.length, 1);
  assert.deepStrictEqual({...reel[0], capturedAt: 0, updatedAt: 0}, {
    platform: 'instagram', window: '24h', source: 'auto', format: 'reel', mediaId: 'reel1', reach: 900, views: 1500, likes: 40, comments: 3,
    saves: 12, shares: 7, follows: 2, profileVisits: 9, avgWatchSeconds: 6.4, ageHours: 30, hookStyle: null, notes: '', capturedAt: 0, updatedAt: 0,
  });
  const car = read('recCar').performanceSnapshots;
  assert.strictEqual(car.length, 1, 'replaces the hand-entered 7-day record');
  assert.deepStrictEqual([car[0].format, car[0].reach, car[0].views, car[0].hookStyle, car[0].notes], ['carousel', 900, null, 'question', 'mine']);

  // Nothing is due any more.
  calls.length = 0;
  assert.strictEqual((await collectInstagram({dir, now: NOW + HOUR, token: 't', fetchJson})).collected, 0);
  assert.strictEqual(calls.length, 0);
});

test('a token without permission stops the run with a clear message', async () => {
  const {dir, read} = setup();
  const {calls, fetchJson} = graph(() => ({status: 400, body: {error: {code: 10, message: 'Application does not have permission for this action'}}}));
  const result = await collectInstagram({dir, now: NOW, token: 't', fetchJson});
  assert.match(result.error, /instagram_manage_insights/);
  assert.strictEqual(calls.length, 1, 'stops at the first refusal');
  assert.strictEqual(read('recReel').performanceSnapshots, undefined);
  assert.match((await collectInstagram({dir, now: NOW, token: '', fetchJson})).error, /IG_ACCESS_TOKEN/);
});

test('one failing post does not stop the others, and the run is recorded', async () => {
  const {dir} = setup();
  const statusFile = path.join(dir, '.status.json');
  const original = global.fetch;
  global.fetch = async (url) => {
    const fail = url.includes('/reel1/');
    return {status: fail ? 500 : 200, json: async () => (fail ? {error: {code: 1, message: 'boom'}} : {data: [{name: 'reach', values: [{value: 10}]}]})};
  };
  try {
    const status = await runOnce({graphBase: 'https://graph.example', statusFile, dir, now: NOW, accounts: [{channel: 'wehumanity', token: 't'}]});
    assert.strictEqual(status.channels.wehumanity.instagram.collected, 1);
    assert.match(status.channels.wehumanity.instagram.errors.join(), /recReel: Instagram returned no stats/);
    assert.ok(JSON.parse(fs.readFileSync(statusFile, 'utf8')).channels.wehumanity.instagram.ranAt);
  } finally {
    global.fetch = original;
  }
});

// ---------------------------------------------------------------- TikTok
const {captionScore, matchTikTok, collectTikTok} = require('./performance');

function tiktokSetup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-tt-'));
  const write = (file, data) => fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
  write('recKamal.meta.json', {title: 'The Kamal Celestial Navigation Card and Knotted String'});
  write('recKamal.video.json', {publishes: {tiktok: {status: 'posted', at: ago(40)}}});
  write('recMinard.meta.json', {title: "Charles Joseph Minard's Figurative Map of the Russian Campaign", tiktokPublished: true, tiktokPublishedAt: ago(220),
    performanceSnapshots: [{platform: 'tiktok', window: '7d', reach: 9, hookStyle: 'contrast', notes: 'by hand'}]});
  write('recDraft.meta.json', {title: 'Never sent'});
  return {dir, read: (id) => JSON.parse(fs.readFileSync(path.join(dir, `${id}.meta.json`), 'utf8'))};
}
const secs = (hoursAgo) => Math.floor((NOW - hoursAgo * HOUR) / 1000);
const VIDEOS = [
  {id: 'v1', create_time: secs(30), video_description: 'The kamal: Arab navigators measured latitude with a card and a knotted string. #history', view_count: 812, like_count: 40, comment_count: 5, share_count: 9, share_url: 'https://tiktok.com/v1'},
  {id: 'v2', create_time: secs(200), title: '', video_description: "Minard's figurative map of Napoleon's Russian campaign, 1869", view_count: 120, like_count: 4, comment_count: 0, share_count: 1},
  {id: 'v3', create_time: secs(5), video_description: 'Something else entirely', view_count: 3},
];

test('matches TikTok videos to stories by caption and timing', () => {
  assert.ok(captionScore('The Kamal Celestial Navigation Card', 'kamal celestial navigation card explained') === 1);
  assert.ok(captionScore('The Kamal Celestial Navigation Card', 'a video about cards') < 0.6);
  const drafts = [
    {storyId: 'a', title: 'Kamal celestial navigation card', sentAt: NOW - 40 * HOUR},
    {storyId: 'b', title: 'Kamal celestial navigation card', sentAt: NOW - 2 * HOUR},
  ];
  const pairs = matchTikTok(drafts, [{id: 'x', create_time: secs(30), video_description: 'Kamal celestial navigation card'}]);
  assert.deepStrictEqual(pairs.map((p) => p.draft.storyId), ['a'], 'a video posted before its draft was sent cannot be that draft');
  const byCaption = matchTikTok([{storyId: 'c', title: 'Something unrelated entirely', caption: 'In 1092 Kaifeng, Su Song built a water-driven clock tower with an escapement.', sentAt: 0}],
    [{id: 'y', create_time: secs(1), video_description: 'In 1092 Kaifeng, Su Song built a water-driven clock tower with an escapement. #history'}]);
  assert.deepStrictEqual(byCaption.map((p) => p.video.id), ['y'], 'our own pasted caption is a sure match');
  const remembered = matchTikTok([{storyId: 'a', title: 'zzz', sentAt: 0, videoId: 'x'}], [{id: 'x', create_time: 1, video_description: 'unrelated'}]);
  assert.deepStrictEqual([remembered.length, remembered[0].remembered], [1, true]);
});

test('collects TikTok checkpoints and remembers each match', async () => {
  const {dir, read} = tiktokSetup();
  const calls = [];
  const api = async (endpoint, body) => {
    calls.push([endpoint, body]);
    if (!body.cursor) return {status: 200, body: {data: {videos: VIDEOS.slice(0, 2), cursor: 2, has_more: true}, error: {code: 'ok'}}};
    return {status: 200, body: {data: {videos: VIDEOS.slice(2), cursor: 3, has_more: false}, error: {code: 'ok'}}};
  };
  const result = await collectTikTok({dir, now: NOW, api, scope: 'user.info.basic,video.list'});
  assert.deepStrictEqual([result.collected, result.matched, result.unmatched, result.error], [2, 2, 1, undefined]);
  assert.strictEqual(calls.length, 2, 'follows the cursor');
  assert.match(calls[0][0], /^\/video\/list\/\?fields=.*view_count/);

  const kamal = read('recKamal');
  assert.strictEqual(kamal.tiktokVideoId, 'v1');
  assert.deepStrictEqual({...kamal.performanceSnapshots[0], capturedAt: 0, updatedAt: 0}, {
    platform: 'tiktok', window: '24h', source: 'auto', format: 'video', mediaId: 'v1', reach: 812, views: 812, likes: 40, comments: 5, shares: 9,
    saves: null, follows: null, profileVisits: null, avgWatchSeconds: null, ageHours: 30, hookStyle: null, notes: '', capturedAt: 0, updatedAt: 0,
  });
  const minard = read('recMinard');
  assert.deepStrictEqual([minard.tiktokVideoId, minard.performanceSnapshots.length, minard.performanceSnapshots[0].reach, minard.performanceSnapshots[0].hookStyle, minard.performanceSnapshots[0].notes, minard.performanceSnapshots[0].format],
    ['v2', 1, 120, 'contrast', 'by hand', 'carousel']);
  assert.strictEqual(read('recDraft').tiktokVideoId, undefined);

  // Run again: nothing new is due, and the matches are remembered.
  const again = await collectTikTok({dir, now: NOW + HOUR, api, scope: 'video.list'});
  assert.deepStrictEqual([again.collected, again.matched], [0, 2]);
});

test('TikTok without the stats permission explains what to do', async () => {
  const {dir} = tiktokSetup();
  let called = false;
  const api = async () => { called = true; return {status: 200, body: {}}; };
  assert.match((await collectTikTok({dir, now: NOW, api, scope: 'user.info.basic,video.upload,video.publish'})).error, /video\.list.*TIKTOK_SCOPES.*reconnect/);
  assert.strictEqual(called, false, 'no request is made');
  const refused = async () => ({status: 401, body: {error: {code: 'scope_not_authorized', message: 'The user did not authorize the scope'}}});
  assert.match((await collectTikTok({dir, now: NOW, api: refused, scope: 'video.list'})).error, /video\.list/);
});

test("each account's stats use only its own stories", async () => {
  const {dir, read} = setup();
  const meta = read('recCar');
  fs.writeFileSync(path.join(dir, 'recCar.meta.json'), JSON.stringify({...meta, channel: 'foodlore'}));
  const seen = [];
  const fetchJson = async (endpoint) => { seen.push(endpoint.split('/')[1]); return ok(['reach'], {reach: 5}); };
  await collectInstagram({dir, now: NOW, token: 'wh', fetchJson, channel: 'wehumanity'});
  assert.deepStrictEqual(seen, ['reel1'], "WE, HUMANITY's run never asks about another account's post");
  seen.length = 0;
  await collectInstagram({dir, now: NOW, token: 'fl', fetchJson, channel: 'foodlore'});
  assert.deepStrictEqual(seen, ['car2']);
  const {calls, fetchJson: tkFetch} = graph(() => ({}));
  const tt = tiktokSetup();
  fs.writeFileSync(path.join(tt.dir, 'recMinard.meta.json'), JSON.stringify({...tt.read('recMinard'), channel: 'foodlore'}));
  const api = async () => ({status: 200, body: {data: {videos: VIDEOS, has_more: false}, error: {code: 'ok'}}});
  const result = await collectTikTok({dir: tt.dir, now: NOW, api, scope: 'video.list', channel: 'wehumanity'});
  assert.strictEqual(result.matched, 1, 'the Minard video is not matched to a WE, HUMANITY story');
  assert.strictEqual(tt.read('recMinard').tiktokVideoId, undefined);
  void calls; void tkFetch;
});
