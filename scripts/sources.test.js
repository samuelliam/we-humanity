'use strict';

const test = require('node:test');
const assert = require('assert');
const {normalizeUrl, parseFeed, feedLink, fetchSourceItems, sourceBlock, HN_FRONT_PAGE} = require('./sources');

const reply = (status, text) => ({ok: status < 400, status, text: async () => text});

test('addresses are normalised and only http(s) is accepted', () => {
  assert.strictEqual(normalizeUrl('news.ycombinator.com'), 'https://news.ycombinator.com/');
  assert.strictEqual(normalizeUrl('javascript:alert(1)'), null);
  assert.strictEqual(normalizeUrl('file:///etc/passwd'), null);
  assert.strictEqual(normalizeUrl(''), null);
});

test('Hacker News is read from its front-page API, with points and comments', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return reply(200, JSON.stringify({hits: [
      {title: 'Rust driver for GPUs', url: 'https://github.com/x/y', points: 870, num_comments: 430, objectID: '1', created_at: '2026-11-30T12:00:00Z'},
      {title: 'Ask HN: anything &amp; everything', url: null, points: 12, num_comments: 3, objectID: '2'},
    ]}));
  };
  const items = await fetchSourceItems('https://news.ycombinator.com/', {fetchImpl, now: 1});
  assert.deepStrictEqual(calls, [HN_FRONT_PAGE]);
  assert.deepStrictEqual(items[0], {title: 'Rust driver for GPUs', url: 'https://github.com/x/y', discussion: 'https://news.ycombinator.com/item?id=1', points: 870, comments: 430, published: '2026-11-30T12:00:00Z'});
  assert.strictEqual(items[1].title, 'Ask HN: anything & everything');
  assert.strictEqual(items[1].url, 'https://news.ycombinator.com/item?id=2', 'a text post links to its discussion');
  await fetchSourceItems('news.ycombinator.com', {fetchImpl, now: 2});
  assert.strictEqual(calls.length, 1, 'read once, then cached');
});

test('RSS and Atom feeds are read, directly or through the page that links to them', async () => {
  const rss = '<?xml version="1.0"?><rss><channel><item><title><![CDATA[New telescope mirror]]></title><link>https://ex.com/a</link><pubDate>Mon, 30 Nov 2026</pubDate><description>&lt;p&gt;Big glass&lt;/p&gt;</description></item></channel></rss>';
  const atom = '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom post</title><link rel="alternate" href="https://ex.org/b"/><updated>2026-11-30</updated></entry></feed>';
  assert.deepStrictEqual(parseFeed(rss), [{title: 'New telescope mirror', url: 'https://ex.com/a', published: 'Mon, 30 Nov 2026', summary: 'Big glass'}]);
  assert.strictEqual(parseFeed(atom)[0].url, 'https://ex.org/b');
  assert.strictEqual(feedLink('<link rel="alternate" type="application/rss+xml" href="/feed.xml">', 'https://ex.com/blog/'), 'https://ex.com/feed.xml');

  const pages = {'https://blog.example/': '<html><head><link rel="alternate" type="application/atom+xml" href="https://blog.example/atom"></head></html>', 'https://blog.example/atom': atom};
  const items = await fetchSourceItems('blog.example', {fetchImpl: async (u) => reply(200, pages[u]), now: 10});
  assert.strictEqual(items[0].title, 'Atom post');
  await assert.rejects(fetchSourceItems('https://nofeed.example/', {fetchImpl: async () => reply(200, '<html></html>'), now: 10}), /No RSS or Atom feed/);
  await assert.rejects(fetchSourceItems('https://down.example/', {fetchImpl: async () => reply(503, ''), now: 10}), /HTTP 503/);
});

test('the prompt block numbers the items and asks for a different item per candidate', () => {
  const block = sourceBlock('https://news.ycombinator.com/', [{title: 'A', url: 'https://a', points: 5, comments: 2}, {title: 'B', url: 'https://b'}]);
  assert.match(block, /^\n\nCURRENT SOURCE \(https:\/\/news\.ycombinator\.com\/\)/);
  assert.match(block, /DIFFERENT item/);
  assert.match(block, /\n1\. A — https:\/\/a \(5 points, 2 comments\)\n2\. B — https:\/\/b$/);
});

test('a network hiccup is retried, and a lasting failure is explained', async () => {
  let n = 0;
  const flaky = async () => { n += 1; if (n === 1) throw Object.assign(new TypeError('fetch failed'), {cause: {code: 'ECONNRESET'}}); return reply(200, JSON.stringify({hits: [{title: 'T', url: 'https://t', objectID: '9'}]})); };
  const items = await fetchSourceItems('https://news.ycombinator.com/?retry', {fetchImpl: flaky, now: 100, retryPauseMs: 0});
  assert.deepStrictEqual([n, items[0].title], [2, 'T']);
  const offline = async () => { throw Object.assign(new TypeError('fetch failed'), {cause: {code: 'ENOTFOUND'}}); };
  await assert.rejects(fetchSourceItems('https://blog.offline.example/', {fetchImpl: offline, now: 100, retryPauseMs: 0}), /Couldn't find blog\.offline\.example\. Check the address/);
  const slow = async () => { throw Object.assign(new Error('timed out'), {name: 'TimeoutError'}); };
  await assert.rejects(fetchSourceItems('https://slow.example/', {fetchImpl: slow, now: 100, retryPauseMs: 0}), /took too long/);
  let calls = 0;
  const gone = async () => { calls += 1; return reply(404, ''); };
  await assert.rejects(fetchSourceItems('https://gone.example/', {fetchImpl: gone, now: 100, retryPauseMs: 0}), /HTTP 404/);
  assert.strictEqual(calls, 1, 'a 404 is not retried');
});
