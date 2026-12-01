'use strict';

// Content sources: where an account's story ideas come from. Hacker News is read through its public
// front-page API (with points and comments); anything else must offer an RSS or Atom feed, given
// directly or linked from the page. Results are cached briefly so a pipeline run reads the source once.

const HN_FRONT_PAGE = 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30';
const CACHE_MS = 15 * 60 * 1000;
const cache = new Map();

const isHackerNews = (url) => /^https?:\/\/(news\.ycombinator\.com|hn\.algolia\.com)(\/|$)/i.test(url);

/** A usable http(s) address, or null. */
function normalizeUrl(input) {
  let url = String(input || '').trim();
  if (!url) return null;
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) && parsed.hostname.includes('.') ? parsed.toString() : null;
  } catch {
    return null;
  }
}

const decode = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&amp;/g, '&')
  .replace(/<[^>]+>/g, '') // feeds often carry HTML as escaped text
  .replace(/\s+/g, ' ').trim();

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]) : '';
};

/** Items of an RSS or Atom feed. */
function parseFeed(xml) {
  const items = [];
  for (const [, body] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    items.push({title: tag(body, 'title'), url: tag(body, 'link'), published: tag(body, 'pubDate') || tag(body, 'dc:date'), summary: tag(body, 'description').slice(0, 280)});
  }
  for (const [, body] of xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi)) {
    const link = body.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i) || body.match(/<link[^>]*href=["']([^"']+)["']/i);
    items.push({title: tag(body, 'title'), url: link ? decode(link[1]) : '', published: tag(body, 'updated') || tag(body, 'published'), summary: (tag(body, 'summary') || tag(body, 'content')).slice(0, 280)});
  }
  return items.filter((i) => i.title);
}

/** The feed a web page links to, if any. */
function feedLink(html, base) {
  const m = html.match(/<link[^>]+type=["']application\/(?:rss|atom)\+xml["'][^>]*>/i);
  const href = m && m[0].match(/href=["']([^"']+)["']/i);
  return href ? new URL(decode(href[1]), base).toString() : null;
}

/**
 * The source's current items: [{title, url, points?, comments?, published?, summary?}], newest or top first.
 * Throws with a message a person can act on when the address has nothing readable.
 */
async function fetchSourceItems(input, {fetchImpl = fetch, now = Date.now(), limit = 30, retryPauseMs = 1500} = {}) {
  const url = normalizeUrl(input);
  if (!url) throw Object.assign(new Error('Enter a web address, e.g. news.ycombinator.com or a site\'s RSS feed.'), {status: 400});
  const hit = cache.get(url);
  if (hit && now - hit.at < CACHE_MS) return hit.items;
  const get = async (address) => {
    // A brief network hiccup is common; try twice, then say what went wrong instead of "fetch failed".
    let lastError;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetchImpl(address, {
          headers: {'User-Agent': 'Mozilla/5.0 (content studio feed reader)', Accept: 'application/rss+xml, application/atom+xml, application/json, text/html;q=0.8'},
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) throw Object.assign(new Error(`The source answered with HTTP ${res.status}.`), {status: 502, final: res.status < 500});
        return await res.text();
      } catch (err) {
        if (err.final) throw err;
        lastError = err;
        if (attempt === 1) await new Promise((r) => setTimeout(r, retryPauseMs));
      }
    }
    throw Object.assign(new Error(networkMessage(address, lastError)), {status: 502});
  };
  let items;
  if (isHackerNews(url)) {
    const data = JSON.parse(await get(HN_FRONT_PAGE));
    items = (data.hits || []).map((h) => ({
      title: decode(h.title), url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      discussion: `https://news.ycombinator.com/item?id=${h.objectID}`, points: h.points, comments: h.num_comments, published: h.created_at,
    }));
  } else {
    let text = await get(url);
    if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(text)) {
      const feed = feedLink(text, url);
      if (!feed) throw Object.assign(new Error('No RSS or Atom feed found at this address. Paste the site\'s feed address instead.'), {status: 400});
      text = await get(feed);
    }
    items = parseFeed(text);
  }
  items = items.filter((i) => i.title).slice(0, limit);
  if (!items.length) throw Object.assign(new Error('The source has no items right now.'), {status: 502});
  cache.set(url, {at: now, items});
  return items;
}

/** What a failed request means, in words a person can act on. */
function networkMessage(address, err) {
  const host = (() => { try { return new URL(address).hostname; } catch { return address; } })();
  if (err?.status) return err.message; // the source answered, with an error status
  const code = err?.cause?.code || err?.code || err?.name || '';
  if (/ENOTFOUND|EAI_AGAIN/.test(code)) return `Couldn't find ${host}. Check the address and this Mac's internet connection, then try again.`;
  if (/TimeoutError|AbortError|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT/.test(code)) return `${host} took too long to answer. Try again in a moment.`;
  if (/ECONNREFUSED|ECONNRESET|EPIPE|UND_ERR_SOCKET/.test(code)) return `The connection to ${host} was dropped. Try again in a moment.`;
  return `Couldn't reach ${host}${code ? ` (${code})` : ''}. Check this Mac's internet connection, then try again.`;
}

/** The list WF1 chooses from, as prompt text. */
function sourceBlock(url, items) {
  const lines = items.map((i, n) => {
    const stats = [i.points != null ? `${i.points} points` : '', i.comments != null ? `${i.comments} comments` : ''].filter(Boolean).join(', ');
    return `${n + 1}. ${i.title} — ${i.url}${stats ? ` (${stats})` : ''}`;
  });
  return [
    '',
    '',
    `CURRENT SOURCE (${url}): base every candidate on a DIFFERENT item from this list, choosing items with real substance (a product, discovery, technique, system or event that can be explained and shown), not opinion pieces, jobs posts or "Ask"/"Show" threads without substance. Prefer items people are discussing most. Research each chosen item so the brief is factual, and end its brief with "Source: <item link>".`,
    ...lines,
  ].join('\n');
}

module.exports = {HN_FRONT_PAGE, isHackerNews, normalizeUrl, parseFeed, feedLink, fetchSourceItems, sourceBlock, decode};
