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
    const status = await runOnce({graphBase: 'https://graph.example', statusFile, dir, now: NOW, token: 't'});
    assert.strictEqual(status.instagram.collected, 1);
    assert.match(status.instagram.errors.join(), /recReel: Instagram returned no stats/);
    assert.ok(JSON.parse(fs.readFileSync(statusFile, 'utf8')).instagram.ranAt);
  } finally {
    global.fetch = original;
  }
});
