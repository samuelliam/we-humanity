#!/usr/bin/env node
'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, execFileSync, spawn } = require('child_process');
const crypto = require('crypto');
const {
  loadDotEnv,
  loadServiceAccount,
  getGoogleAccessToken,
  uploadPrivateAssetToFirebaseStorage,
  downloadPrivateAssetFromFirebaseStorage,
  getPrivateStorySlideObjectPath,
  getPrivateStoryManifestObjectPath,
  isAllowedPrivateStorageObjectPath,
  getPrivateStorageObjectMetadata,
  uploadPrivateStorageObject,
  downloadPrivateStorageObject,
  getApprovalState,
  publishStoryToInstagram,
  GRAPH_API_BASE,
} = require('../scripts/instagram-publisher');
const { getTikTokAuthUrl, exchangeTikTokCode, readTikTokToken, publishStoryToTikTok, getValidTikTokAccessToken, TIKTOK_API_BASE } = require('../scripts/tiktok-publisher');

const videoState = require('../scripts/video/state');
const { carouselApproval, storyReady, readMeta: readVideoMeta, sourceHash: videoSourceHash } = require('../scripts/video/brief');
const { publishVideo, approveVideo, videoApproval, isPublishing, caption: videoCaption } = require('../scripts/video-publisher');
const { isCrash } = require('../scripts/video/render');
const performance = require('../scripts/performance');
const channels = require('../scripts/channels');
const channelSetup = require('../scripts/channel-setup');
const access = require('../scripts/access');
const sources = require('../scripts/sources');

// Post stats: checked hourly, so each 24-hour and 7-day checkpoint is taken within an hour of falling due.
const PERFORMANCE_AUTO = !/^(off|false|0|no)$/i.test(process.env.PERFORMANCE_AUTO || '');
let performanceRun = null;
function collectPerformance() {
  if (!performanceRun) {
    loadDotEnv();
    // Every account, each with its own tokens; one account's stats never use another's.
    const accounts = channels.listChannels().map(({ id }) => {
      const creds = channels.credentials(id);
      const tiktokToken = readTikTokToken(creds.tiktokTokenFile);
      return {
        channel: id,
        token: creds.instagram.token,
        tiktok: tiktokToken?.access_token ? { base: TIKTOK_API_BASE, getToken: () => getValidTikTokAccessToken(creds.tiktokTokenFile), scope: tiktokToken.scope || '' } : undefined,
      };
    });
    performanceRun = performance.runOnce({ graphBase: GRAPH_API_BASE, accounts })
      .catch((err) => ({ channels: {}, error: err.message }))
      .finally(() => { performanceRun = null; });
  }
  return performanceRun;
}

loadDotEnv();

const PORT = Number(process.env.APP_PORT || 5695);
// 127.0.0.1: this Mac only. STUDIO_HOST=0.0.0.0 in .env also lets your phone on the same Wi-Fi or hotspot in (with the access code).
const STUDIO_HOST = process.env.STUDIO_HOST || '127.0.0.1';
// The Mac's own name (e.g. my-mac.local) first: it stays the same when the network or IP changes, so a
// phone signed in by name stays signed in. The IP addresses follow as a fallback.
const macName = (() => {
  try { return execFileSync('/usr/sbin/scutil', ['--get', 'LocalHostName'], { encoding: 'utf8', timeout: 3000 }).trim(); } catch { return ''; }
})();
const lanUrls = () => [
  ...(macName ? [`http://${macName}.local:${PORT}`] : []),
  ...Object.values(os.networkInterfaces()).flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => `http://${n.address}:${PORT}`),
];
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(__dirname, 'public');
const RENDERS_DIR = path.join(ROOT_DIR, 'renders');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets');
const N8N_BIN = process.env.N8N_BIN || '/Users/admin/.npm-global/bin/n8n';
const N8N_DB = process.env.N8N_DB || path.join(process.env.HOME || '', '.n8n', 'database.sqlite');

const PIPELINE_ENTRY_ID = 'Ifx5YGd9WgDVqvRF';
const PIPELINE_STAGES = [
  { id: 'WHWF1ResearchStory1', code: 'WF1', label: 'Backlog Research', optional: true },
  { id: 'Ifx5YGd9WgDVqvRF', code: 'WF2', label: 'Draft Story', optional: false },
  { id: 'Bnv0SFCD8oerXXhs', code: 'WF3c', label: 'Image Research', optional: false },
  { id: 'eSrdqP9mk6hg6Xls', code: 'WF4', label: 'Render Carousel', optional: false },
];
const STALL_THRESHOLDS_SEC = { WF1: 8 * 60, WF2: 8 * 60, WF3c: 12 * 60, WF4: 8 * 60 };
const N8N_UI_BASE_URL = (process.env.N8N_BASE_URL || 'http://127.0.0.1:5678').replace(/\/+$/, '');
const MAX_FIREBASE_ASSET_BYTES = 12 * 1024 * 1024;
const MAX_FIREBASE_ASSET_JSON_BYTES = 20 * 1024 * 1024;
const MAX_FIREBASE_MANIFEST_JSON_BYTES = 2 * 1024 * 1024;

let currentPipelineRun = null;
let currentChild = null;
let lastPipelineRun = null;
let runSeq = 1;
let runnerHealthCache = { checkedAt: 0, available: false };
const executionDiagnosticsCache = new Map();
let firebaseAccessTokenCache = { token: '', expiresAt: 0 };

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(err.code === 'ENOENT' ? 404 : 500);
      res.end(err.code === 'ENOENT' ? 'Not found' : 'Internal error');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const isAppAsset = ext === '.html' || ext === '.css' || ext === '.js';
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': data.length,
      ...(isAppAsset ? { 'Cache-Control': 'no-store' } : {}),
    });
    res.end(data);
  });
}

function decodeFlatted(raw) {
  const arr = JSON.parse(raw);
  const seen = new Map();
  function decode(val) {
    if (typeof val === 'string' && /^\d+$/.test(val)) {
      const idx = Number(val);
      if (seen.has(idx)) return seen.get(idx);
      const target = arr[idx];
      if (target && typeof target === 'object') {
        const out = Array.isArray(target) ? [] : {};
        seen.set(idx, out);
        if (Array.isArray(target)) {
          for (const v of target) out.push(decode(v));
        } else {
          for (const [k, v] of Object.entries(target)) out[k] = decode(v);
        }
        return out;
      }
      return target;
    }
    return val;
  }
  return decode('0');
}

function querySqliteJson(sql) {
  if (!fs.existsSync(N8N_DB)) return [];
  try {
    const out = execFileSync('sqlite3', ['-json', N8N_DB, sql], { maxBuffer: 50 * 1024 * 1024 }).toString('utf8').trim();
    return out ? JSON.parse(out) : [];
  } catch {
    return [];
  }
}

/**
 * Reads one execution's saved data. Plain output on purpose: `sqlite3 -json` takes about 17 seconds
 * per MB to escape these records and would freeze Studio for minutes.
 */
function readExecutionData(executionId) {
  const id = Number(executionId);
  if (!Number.isSafeInteger(id) || id <= 0 || !fs.existsSync(N8N_DB)) return null;
  try {
    const sql = `SELECT data FROM execution_data WHERE executionId = ${id} AND length(data) < 20000000;`;
    return execFileSync('sqlite3', ['-readonly', '-list', '-noheader', N8N_DB, sql], { encoding: 'utf8', timeout: 10000, maxBuffer: 100 * 1024 * 1024 }).trim() || null;
  } catch {
    return null;
  }
}

const missedStoryIds = new Set();

function loadStoryMetadataFromN8n(neededStoryIds) {
  const byStory = new Map();
  if (!neededStoryIds.length) return byStory;

  // 1. Read fast cached <storyId>.meta.json files from renders/
  const missing = [];
  for (const storyId of neededStoryIds) {
    const metaPath = path.join(RENDERS_DIR, `${storyId}.meta.json`);
    if (fs.existsSync(metaPath)) {
      try {
        byStory.set(storyId, JSON.parse(fs.readFileSync(metaPath, 'utf8')));
        continue;
      } catch {
        // Re-extract if corrupted
      }
    }
    if (!missedStoryIds.has(storyId)) {
      missing.push(storyId);
    }
  }

  if (!missing.length) return byStory;

  // 2. Only query the most recent n8n execution once per missing storyId so it never stalls the server
  const execIds = querySqliteJson(`
    SELECT e.id AS executionId, e.startedAt, e.stoppedAt
    FROM execution_entity e
    WHERE e.workflowId = 'eSrdqP9mk6hg6Xls' AND e.status IN ('success', 'error')
    ORDER BY e.id DESC
    LIMIT 1;
  `);

  for (const row of execIds) {
    if (missing.every((id) => byStory.has(id))) break;
    const data = readExecutionData(row.executionId);
    if (!data) continue;
    try {
      const root = decodeFlatted(data);
      const runItems = root?.resultData?.runData?.['Render Carousel Slides']?.[0]?.data?.main?.[0];
      if (!Array.isArray(runItems) || runItems.length === 0) continue;
      for (const item of runItems) {
        const j = item?.json;
        if (!j?.storyId || byStory.has(j.storyId)) continue;
        const meta = {
          storyId: j.storyId,
          title: j.title || j.storyId,
          pillar: j.pillar || '',
          instagramCaption: j.instagramCaption || '',
          linkedinCaption: j.linkedinCaption || '',
          xThread: j.xThread || null,
          credits: Array.isArray(j.credits) ? j.credits : [],
          recommendedMusic: Array.isArray(j.recommendedMusic) ? j.recommendedMusic : [],
          executionId: row.executionId,
          renderedAt: row.stoppedAt || row.startedAt,
        };
        byStory.set(j.storyId, meta);
        try {
          fs.writeFileSync(path.join(RENDERS_DIR, `${j.storyId}.meta.json`), JSON.stringify(meta, null, 2));
        } catch {
          // Non-fatal cache write error
        }
      }
    } catch {
      // Skip malformed execution rows
    }
  }
  for (const id of missing) {
    if (!byStory.has(id)) missedStoryIds.add(id);
  }
  return byStory;
}

const MUSIC_PRESETS = [
  {
    match: /\b(apollo|space|orbit|nasa|computer|macintosh|xerox|alto|silicon|digital|interface|pixel|code|software|cyber|terminal)\b/i,
    tracks: [
      { track: 'Cornfield Chase — Hans Zimmer', vibe: 'Awe & cosmic engineering' },
      { track: 'Says — Nils Frahm', vibe: 'Building momentum & precision' },
      { track: 'An Ending (Ascent) — Brian Eno', vibe: 'Reflective tech & discovery' },
    ],
  },
  {
    match: /\b(ship|viking|oseberg|sea|ocean|maritime|chronometer|harrison|compass|navigation|star|chart|celestial|astronomy)\b/i,
    tracks: [
      { track: 'First Step — Hans Zimmer', vibe: 'Voyage & precision craft' },
      { track: 'Saman — Ólafur Arnalds', vibe: 'Quiet reverence & navigation' },
      { track: 'Time — Hans Zimmer', vibe: 'Timeless scale & endurance' },
    ],
  },
  {
    match: /\b(qanat|well|vav|water|persia|roman|ancient|antikythera|bronze|lycurgus|glass|stone|temple|architecture)\b/i,
    tracks: [
      { track: 'Experience — Ludovico Einaudi', vibe: 'Monumental human ingenuity' },
      { track: 'On the Nature of Daylight — Max Richter', vibe: 'Museum & archival depth' },
      { track: 'Nuvole Bianche — Ludovico Einaudi', vibe: 'Warm historical storytelling' },
    ],
  },
];

const DEFAULT_MUSIC_TRACKS = [
  { track: 'Experience — Ludovico Einaudi', vibe: 'Editorial storytelling' },
  { track: 'Saman — Ólafur Arnalds', vibe: 'Minimalist & thoughtful' },
  { track: 'Says — Nils Frahm', vibe: 'Craft & precision' },
];

function suggestMusicForStory({ title, pillar, instagramCaption }) {
  const haystack = `${title || ''} ${pillar || ''} ${instagramCaption || ''}`;
  for (const preset of MUSIC_PRESETS) {
    if (preset.match.test(haystack)) return preset.tracks;
  }
  return DEFAULT_MUSIC_TRACKS;
}

function sanitizeFlowText(raw) {
  return String(raw || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*+/g, '')
    // Strip possessive named-person prefixes like "Filippo Brunelleschi’s " or "John Harrison's "
    .replace(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}[’']s\s+/g, 'the ')
    // Replace common "by/engineer/architect/designer Name Name" patterns with generic artisan/engineer
    .replace(/\b(architect|engineer|designer|inventor|craftsman|maker|queen|king|emperor)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\b/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function fitShortVoiceover(raw, maxWords = 17) {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  const kept = [];
  let count = 0;
  for (const s of sentences) {
    const words = s.split(/\s+/).filter(Boolean).length;
    if (kept.length === 0 || count + words <= maxWords) {
      kept.push(s);
      count += words;
    } else {
      break;
    }
  }
  const joined = kept.join(' ');
  const allWords = joined.split(/\s+/).filter(Boolean);
  if (allWords.length <= maxWords) return joined;
  // Trim to maxWords cleanly at punctuation or end
  const sliced = allWords.slice(0, maxWords).join(' ').replace(/[,;:\-]+$/, '');
  return /[.!?]$/.test(sliced) ? sliced : `${sliced}.`;
}

function buildFlowScenesForStory(meta, slideCount) {
  const rawTitle = meta.title || 'WE, HUMANITY';
  const safeTitle = sanitizeFlowText(rawTitle);
  const pillar = meta.pillar || 'Form and function';
  const metaSlides = Array.isArray(meta.slides) ? meta.slides : [];
  const sectionLabels = ['Hook & Establishing Shot', 'The Hard Constraint', 'The Mechanism', 'Key Detail', 'Legacy & Takeaway'];
  const cameraMoves = [
    'wide establishing push-in',
    'slow lateral tracking shot',
    'tactile macro close-up',
    'steady slow pan across craftsmanship',
    'slow pull-back reveal',
  ];

  if (metaSlides.length >= 2) {
    return metaSlides.map((s, idx) => {
      const label = idx === metaSlides.length - 1
        ? 'Legacy & Takeaway'
        : (sectionLabels[idx] || `Scene ${idx + 1}`);
      const cam = idx === metaSlides.length - 1 ? cameraMoves[4] : (cameraMoves[idx] || 'slow cinematic dolly-in');
      const narration = [s.heading, s.body, idx === metaSlides.length - 1 ? s.cta : '']
        .filter(Boolean)
        .join('. ')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*+/g, '')
        .trim();
      const visualSubject = sanitizeFlowText(s.heading || s.body || safeTitle);
      const safeNarration = fitShortVoiceover(sanitizeFlowText(narration), 17);
      const prompt = [
        `9:16 vertical documentary VIDEO CLIP (moving footage, not a still image) for "${safeTitle}" (${pillar}), scene ${idx + 1} of ${metaSlides.length} (${label}).`,
        `Visual subject: ${visualSubject}. Focus strictly on the artifact, architecture, materials, and anonymous artisan hands—no named or recognizable real-world people.`,
        safeNarration ? `Voiceover narration (speak briskly within 7 seconds): "${safeNarration}"` : '',
        `Camera & style: ${cam}, subtle natural light shifting across authentic materials and craftsmanship, museum-grade realism, subtle ambient room acoustics (no background music), no on-screen text, no subtitles, no watermarks.`,
      ].filter(Boolean).join(' ');
      return { sceneIndex: idx + 1, label, prompt, narration };
    });
  }

  const rawCap = String(meta.instagramCaption || rawTitle)
    .replace(/#\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const sentences = rawCap.split(/(?<=[.!?])\s+/).filter(Boolean);
  const totalScenes = Math.max(4, Math.min(5, slideCount || 4));
  const perScene = Math.max(1, Math.ceil(sentences.length / totalScenes));

  const scenes = [];
  for (let i = 0; i < totalScenes; i++) {
    const label = i === totalScenes - 1 ? 'Legacy & Takeaway' : (sectionLabels[i] || `Scene ${i + 1}`);
    const cam = i === totalScenes - 1 ? cameraMoves[4] : (cameraMoves[i] || 'slow cinematic dolly-in');
    const chunk = sentences.slice(i * perScene, (i + 1) * perScene).join(' ').trim();
    const narration = chunk || (i === 0 ? rawTitle : 'Human ingenuity in form and function.');
    const visualCue = sanitizeFlowText(chunk || safeTitle);
    const safeNarration = fitShortVoiceover(sanitizeFlowText(narration), 17);
    const prompt = [
      `9:16 vertical documentary VIDEO CLIP (moving footage, not a still image) for "${safeTitle}" (${pillar}), scene ${i + 1} of ${totalScenes} (${label}).`,
      `Visual subject: ${visualCue}. Focus strictly on the artifact, architecture, materials, and anonymous artisan hands—no named or recognizable real-world people.`,
      safeNarration ? `Voiceover narration (speak briskly within 7 seconds): "${safeNarration}"` : '',
      `Camera & style: ${cam}, subtle natural light shifting across authentic materials and craftsmanship, museum-grade realism, subtle ambient room acoustics (no background music), no on-screen text, no subtitles, no watermarks.`,
    ].filter(Boolean).join(' ');
    scenes.push({ sceneIndex: i + 1, label, prompt, narration });
  }
  return scenes;
}

function getStories() {
  if (!fs.existsSync(RENDERS_DIR)) return [];
  const files = fs.readdirSync(RENDERS_DIR);
  const grouped = new Map();

  for (const file of files) {
    const m = file.match(/^(.+?)_slide_(\d+)\.(png|jpe?g|svg)$/i);
    if (!m) continue;
    const [, storyId, slideNumStr, ext] = m;
    const slideIndex = Number(slideNumStr);
    const format = ext.toLowerCase() === 'svg' ? 'svg' : 'raster';
    if (!grouped.has(storyId)) grouped.set(storyId, new Map());
    const slidesMap = grouped.get(storyId);
    const existing = slidesMap.get(slideIndex);
    // Prefer raster PNG/JPEG over SVG when both exist
    if (!existing || (existing.format === 'svg' && format === 'raster')) {
      const stat = fs.statSync(path.join(RENDERS_DIR, file));
      slidesMap.set(slideIndex, {
        slideIndex,
        filename: file,
        url: `/renders/${encodeURIComponent(file)}`,
        format,
        sizeBytes: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    }
  }

  const metaMap = loadStoryMetadataFromN8n([...grouped.keys()]);
  const stories = [];
  for (const [storyId, slidesMap] of grouped.entries()) {
    const slides = [...slidesMap.values()].sort((a, b) => a.slideIndex - b.slideIndex);
    const meta = metaMap.get(storyId) || {};
    const approval = getApprovalState(
      meta,
      slides.filter((s) => s.format === 'raster').map((s) => s.mtimeMs)
    );
    const latestMtime = Math.max(...slides.map((s) => s.mtimeMs));
    stories.push({
      storyId,
      title: meta.title || storyId,
      pillar: meta.pillar || 'WE, HUMANITY',
      instagramCaption: meta.instagramCaption || '',
      linkedinCaption: meta.linkedinCaption || '',
      xThread: meta.xThread || null,
      credits: Array.isArray(meta.credits) ? meta.credits : [],
      recommendedMusic: Array.isArray(meta.recommendedMusic) && meta.recommendedMusic.length
        ? meta.recommendedMusic
        : suggestMusicForStory(meta),
      flowScenes: buildFlowScenesForStory(meta, slides.length),
      approved: approval.approved,
      approvalStale: approval.reason === 'changed_since_approval',
      approvedAt: meta.approvedAt || null,
      instagramPublished: Boolean(meta.instagramPublished),
      instagramPermalink: meta.instagramPermalink || null,
      instagramPublishedAt: meta.instagramPublishedAt || null,
      tiktokPublished: Boolean(meta.tiktokPublished),
      tiktokStatus: meta.tiktokStatus || null,
      videoStatus: videoState.STORY_ID.test(storyId) ? videoState.currentState(storyId)?.status || null : null,
      channel: channels.channelOf(meta),
      performanceSnapshots: Array.isArray(meta.performanceSnapshots) ? meta.performanceSnapshots : [],
      renderedAt: meta.renderedAt || new Date(latestMtime).toISOString(),
      executionId: meta.executionId || null,
      slides,
    });
  }

  stories.sort((a, b) => new Date(b.renderedAt).getTime() - new Date(a.renderedAt).getTime());
  return stories;
}

const PERFORMANCE_HOOK_LABELS = {
  'artifact-mystery': 'artifact mystery',
  'constraint-first': 'constraint-first',
  counterintuitive: 'counterintuitive fact',
  'design-lesson': 'design lesson',
  other: 'other',
};

function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percentLabel(value) {
  return value === null ? null : `${(value * 100).toFixed(1)}%`;
}

function buildPerformanceResearchContext(channel = channels.DEFAULT_CHANNEL) {
  const allStories = getStories().filter((story) => story.channel === channel);
  const insights = [];
  for (const platform of ['instagram', 'tiktok']) {
    const observations = allStories.flatMap((story) => {
      const snapshot = (story.performanceSnapshots || []).find((item) =>
        item.platform === platform && item.window === '7d' && Number(item.reach) > 0
      );
      return snapshot ? [{ story, snapshot }] : [];
    });
    if (observations.length < 3) continue;

    const saveRates = observations
      .filter(({ snapshot }) => Number.isFinite(snapshot.saves))
      .map(({ snapshot }) => snapshot.saves / snapshot.reach);
    const shareRates = observations
      .filter(({ snapshot }) => Number.isFinite(snapshot.shares))
      .map(({ snapshot }) => snapshot.shares / snapshot.reach);
    const followRates = observations
      .filter(({ snapshot }) => Number.isFinite(snapshot.follows))
      .map(({ snapshot }) => snapshot.follows / snapshot.reach);

    const summary = [
      `${platform}: ${observations.length} posts with 7-day metrics`,
      saveRates.length ? `median save/favorite rate ${percentLabel(median(saveRates))}` : null,
      shareRates.length ? `median share rate ${percentLabel(median(shareRates))}` : null,
      followRates.length ? `median follow rate ${percentLabel(median(followRates))}` : null,
    ].filter(Boolean).join('; ');
    insights.push(summary);

    for (const [field, label] of [['pillar', 'pillar'], ['hookStyle', 'cover hook']]) {
      const groups = new Map();
      for (const { story, snapshot } of observations) {
        const key = field === 'pillar' ? String(story.pillar || '').trim() : snapshot.hookStyle;
        if (!key) continue;
        const counts = [snapshot.saves, snapshot.shares]
          .filter(Number.isFinite)
        if (!counts.length) continue;
        const value = counts.reduce((sum, count) => sum + count, 0) / snapshot.reach;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(value);
      }
      const eligible = [...groups.entries()]
        .filter(([, values]) => values.length >= 3)
        .map(([key, values]) => ({ key, rate: median(values), count: values.length }))
        .sort((a, b) => b.rate - a.rate);
      if (eligible.length) {
        const best = eligible[0];
        const display = field === 'hookStyle' ? (PERFORMANCE_HOOK_LABELS[best.key] || best.key) : best.key;
        insights.push(`${platform}: strongest ${label} signal so far is “${display}” (${best.count} posts).`);
      }
    }
  }
  if (!insights.length) return '';
  return [
    'POST-PERFORMANCE SIGNALS (descriptive, 7-day snapshots; use only as a light tie-breaker):',
    ...insights.map((line) => `- ${line}`),
    'Keep editorial quality, factual confidence, sub-theme diversity, and story distinctiveness ahead of engagement optimization. Do not repeat an existing story or treat small samples as causal proof.',
  ].join('\n').slice(0, 1800);
}

function toSqliteUtc(isoString) {
  return isoString.replace('T', ' ').replace('Z', '');
}

function parseSqliteUtcMs(sqlTs) {
  if (!sqlTs) return null;
  const iso = String(sqlTs).includes('T') ? sqlTs : String(sqlTs).replace(' ', 'T') + 'Z';
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function countRecentFiles(dir, sinceMs, extRegex) {
  if (!sinceMs || !fs.existsSync(dir)) return 0;
  try {
    let count = 0;
    for (const file of fs.readdirSync(dir)) {
      if (!extRegex.test(file)) continue;
      const stat = fs.statSync(path.join(dir, file));
      if (stat.mtimeMs >= sinceMs - 1000) count += 1;
    }
    return count;
  } catch {
    return 0;
  }
}

function computeDurationSec(startTs, stopTs) {
  const startMs = parseSqliteUtcMs(startTs);
  if (!startMs) return null;
  const stopMs = stopTs ? parseSqliteUtcMs(stopTs) : Date.now();
  if (!stopMs) return null;
  return Math.max(1, Math.round((stopMs - startMs) / 1000));
}

function toIsoTimestamp(sqliteTimestamp) {
  const ms = parseSqliteUtcMs(sqliteTimestamp);
  return ms ? new Date(ms).toISOString() : null;
}

function executionState(row) {
  if (!row) return 'waiting';
  if (row.status === 'running') return 'running';
  if (row.status === 'success') return 'success';
  if (row.status === 'canceled') return 'stopped';
  if (row.status === 'error' || row.status === 'crashed') return 'error';
  return 'waiting';
}

function normalizePipelineError(raw) {
  const message = String(raw || 'Pipeline encountered an error.')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .trim();
  if (/Code node task was not matched to a runner|Task request timed out|task runner.*timeout/i.test(message)) {
    return 'n8n could not assign a Code node to its JavaScript runner. Confirm “JS Task Runner” is registered in n8n, then retry the failed execution there instead of starting a fresh pipeline.';
  }
  return message.length > 2000 ? `${message.slice(0, 1997)}…` : message;
}

function getExecutionDiagnostics(row) {
  if (!row || row.status === 'running') return null;
  const executionId = Number(row.id);
  if (!Number.isSafeInteger(executionId) || executionId <= 0) return null;
  if (executionDiagnosticsCache.has(executionId)) return executionDiagnosticsCache.get(executionId);

  const data = readExecutionData(executionId);
  if (!data) return null;

  try {
    const result = decodeFlatted(data)?.resultData || {};
    const runData = result.runData || {};
    const nodeRuns = Object.entries(runData).flatMap(([nodeName, runs]) =>
      (Array.isArray(runs) ? runs : []).map((run) => ({ nodeName, ...run }))
    );
    nodeRuns.sort((a, b) => Number(a.startTime || 0) - Number(b.startTime || 0));
    const failedRun = [...nodeRuns].reverse().find((run) => run.executionStatus === 'error' || run.error);
    const lastSuccessfulRun = [...nodeRuns].reverse().find((run) =>
      run.executionStatus === 'success' && !run.error
    );
    // n8n's message is often generic ("Your request is invalid…"); the service's own reason is in description.
    const message = result.error?.message || failedRun?.error?.message || '';
    const description = String(result.error?.description || failedRun?.error?.description || '').trim();
    let rawError = description && (!message || /invalid or could not be processed|bad request|forbidden|problem in node/i.test(message)) ? description : message;
    const option = rawError.match(/create new select option \W*([^"\\]+)/i);
    if (option) rawError = `Airtable has no "${option[1].trim()}" option in a single-select field (usually Pillar), and n8n may not add options. In Airtable, change the Pillar field to "Single line text" in both the Backlog and Stories tables (or add this option), then generate again.`;
    const diagnostics = {
      failedNode: result.lastNodeExecuted || failedRun?.nodeName || null,
      lastSuccessfulNode: lastSuccessfulRun?.nodeName || null,
      error: rawError ? normalizePipelineError(rawError) : null,
    };
    executionDiagnosticsCache.set(executionId, diagnostics);
    if (executionDiagnosticsCache.size > 100) {
      executionDiagnosticsCache.delete(executionDiagnosticsCache.keys().next().value);
    }
    return diagnostics;
  } catch {
    return null;
  }
}

function getLatestRecentFileMtime(dir, sinceMs, extRegex) {
  if (!sinceMs || !fs.existsSync(dir)) return null;
  try {
    let latest = null;
    for (const file of fs.readdirSync(dir)) {
      if (!extRegex.test(file)) continue;
      const mtimeMs = fs.statSync(path.join(dir, file)).mtimeMs;
      if (mtimeMs >= sinceMs - 1000 && (!latest || mtimeMs > latest)) latest = mtimeMs;
    }
    return latest;
  } catch {
    return null;
  }
}

function getJavaScriptRunnerHealth() {
  const now = Date.now();
  if (now - runnerHealthCache.checkedAt < 3000) return runnerHealthCache;
  let available = false;
  try {
    const processes = execFileSync('/bin/ps', ['-axo', 'command'], {
      encoding: 'utf8',
      timeout: 2000,
      maxBuffer: 1024 * 1024,
    });
    available = processes.split(/\r?\n/).some((command) =>
      command.includes('/task-runner/dist/start.js')
    );
  } catch {}
  runnerHealthCache = { checkedAt: now, available };
  return runnerHealthCache;
}

function getPipelineStatus() {
  const memoryRun = currentPipelineRun || lastPipelineRun;
  const latestRootRows = querySqliteJson(`
    SELECT id, workflowId, mode, status, startedAt, stoppedAt
    FROM execution_entity
    WHERE workflowId IN ('WHWF1ResearchStory1','Ifx5YGd9WgDVqvRF','eSrdqP9mk6hg6Xls')
      AND mode = 'cli'
    ORDER BY id DESC
    LIMIT 1;
  `);
  const latestRoot = latestRootRows[0] || null;
  const memoryStartedMs = memoryRun?.startedAt ? new Date(memoryRun.startedAt).getTime() : 0;
  const latestRootStartedMs = parseSqliteUtcMs(latestRoot?.startedAt) || 0;
  const useMemoryRun = Boolean(memoryRun && (currentPipelineRun || !latestRoot || memoryStartedMs >= latestRootStartedMs));
  const refRun = useMemoryRun ? memoryRun : latestRoot ? {
    runId: `n8n-${latestRoot.id}`,
    workflowId: latestRoot.workflowId,
    status: executionState(latestRoot),
    startedAt: toIsoTimestamp(latestRoot.startedAt),
    finishedAt: toIsoTimestamp(latestRoot.stoppedAt),
    executionId: latestRoot.id,
    error: null,
  } : null;

  const runStart = refRun?.startedAt ? new Date(refRun.startedAt).getTime() : 0;
  // The in-memory run start already covers any WF1 pre-step. After a Studio
  // restart, include a short look-back so a custom-topic WF1 execution is still
  // visible beside the later WF2 root execution.
  const runLookbackMs = useMemoryRun ? 2000 : 15 * 60 * 1000;
  let sinceSql = runStart ? toSqliteUtc(new Date(runStart - runLookbackMs).toISOString()) : null;
  if (!sinceSql) {
    const latestWf2 = querySqliteJson(`
      SELECT startedAt FROM execution_entity
      WHERE workflowId = '${PIPELINE_ENTRY_ID}'
      ORDER BY id DESC LIMIT 1;
    `);
    if (latestWf2[0]?.startedAt) {
      const startedMs = parseSqliteUtcMs(latestWf2[0].startedAt);
      if (startedMs) sinceSql = toSqliteUtc(new Date(startedMs - 60000).toISOString());
    }
  }

  const execRows = sinceSql
    ? querySqliteJson(`
        SELECT id, workflowId, mode, status, startedAt, stoppedAt
        FROM execution_entity
        WHERE workflowId IN ('WHWF1ResearchStory1','Ifx5YGd9WgDVqvRF','Bnv0SFCD8oerXXhs','eSrdqP9mk6hg6Xls')
          AND startedAt >= '${sinceSql}'
        ORDER BY id DESC;
      `)
    : [];

  const byWf = new Map();
  for (const row of execRows) {
    if (!byWf.has(row.workflowId)) byWf.set(row.workflowId, row);
  }

  const wf1Exec = byWf.get('WHWF1ResearchStory1') || null;
  const wf2Exec = byWf.get(PIPELINE_ENTRY_ID) || null;
  const wf3cExec = byWf.get('Bnv0SFCD8oerXXhs') || null;
  const wf4Exec = byWf.get('eSrdqP9mk6hg6Xls') || null;
  const isRerenderRun = refRun?.workflowId === 'eSrdqP9mk6hg6Xls';
  const entryExec = isRerenderRun ? wf4Exec : wf2Exec;

  if (currentPipelineRun && entryExec && entryExec.stoppedAt) {
    currentPipelineRun.status = entryExec.status === 'success'
      ? 'success'
      : entryExec.status === 'canceled' ? 'stopped' : 'error';
    currentPipelineRun.finishedAt = toIsoTimestamp(entryExec.stoppedAt) || new Date().toISOString();
    currentPipelineRun.executionId = entryExec.id;
    currentPipelineRun = null;
    if (currentChild) {
      const childToKill = currentChild;
      currentChild = null;
      setTimeout(() => { try { childToKill.kill('SIGTERM'); } catch {} }, 1500);
    }
  }

  const wf2StartMs = parseSqliteUtcMs(wf2Exec?.startedAt);
  const idleMode = !refRun && !sinceSql;
  const stages = PIPELINE_STAGES.map((stage) => {
    let state = idleMode ? 'idle' : 'waiting';
    let activeStartedAt = null;
    let activeStoppedAt = null;
    let detail = null;
    let stageExecution = null;
    let lastProgressMs = null;
    let progressLabel = 'stage output';

    if (isRerenderRun && stage.id !== 'eSrdqP9mk6hg6Xls') {
      state = 'skipped';
    } else if (stage.id === 'WHWF1ResearchStory1') {
      if (wf1Exec) {
        stageExecution = wf1Exec;
        state = executionState(wf1Exec);
        activeStartedAt = wf1Exec.startedAt;
        activeStoppedAt = wf1Exec.stoppedAt;
        if (state === 'running') detail = 'Researching archival story candidates with Gemini…';
      } else if (wf2Exec && (wf3cExec || wf2Exec.stoppedAt || (wf2StartMs && Date.now() - wf2StartMs > 4000))) {
        state = 'skipped';
      }
    } else if (stage.id === 'Ifx5YGd9WgDVqvRF') {
      const ownStart = wf1Exec?.stoppedAt || wf2Exec?.startedAt || null;
      stageExecution = wf2Exec;
      if (wf1Exec?.status === 'running') {
        state = 'waiting';
      } else if (wf3cExec) {
        state = 'success';
        activeStartedAt = ownStart;
        activeStoppedAt = wf3cExec.startedAt;
      } else if (wf2Exec) {
        state = executionState(wf2Exec);
        activeStartedAt = ownStart;
        activeStoppedAt = wf2Exec.stoppedAt;
        if (state === 'running') detail = 'Drafting story sections (Glance, Explore, Deep Dive, Remember)…';
      } else if (currentPipelineRun) {
        state = 'running';
        activeStartedAt = toSqliteUtc(new Date(currentPipelineRun.startedAt).toISOString());
        detail = 'Starting WF2 workflow…';
      }
    } else if (stage.id === 'Bnv0SFCD8oerXXhs') {
      stageExecution = wf3cExec;
      if (wf3cExec && ['error', 'crashed', 'canceled'].includes(wf3cExec.status)) {
        state = executionState(wf3cExec);
        activeStartedAt = wf3cExec.startedAt;
        activeStoppedAt = wf3cExec.stoppedAt;
      } else if (wf4Exec) {
        state = 'success';
        activeStartedAt = wf3cExec?.startedAt || null;
        activeStoppedAt = wf4Exec.startedAt;
      } else if (wf3cExec) {
        state = executionState(wf3cExec);
        activeStartedAt = wf3cExec.startedAt;
        activeStoppedAt = wf3cExec.stoppedAt;
        if (state === 'running') {
          const sinceMs = parseSqliteUtcMs(wf3cExec.startedAt);
          const pattern = /_slide_\d+\.(jpe?g|png|webp)$/i;
          const n = countRecentFiles(ASSETS_DIR, sinceMs, pattern);
          lastProgressMs = getLatestRecentFileMtime(ASSETS_DIR, sinceMs, pattern);
          progressLabel = 'image files';
          detail = n === 0
            ? 'Planning slides & searching Wikimedia / Openverse…'
            : `Downloaded / generated ${n} slide image${n === 1 ? '' : 's'} & uploading to Airtable…`;
        }
      }
    } else if (stage.id === 'eSrdqP9mk6hg6Xls') {
      stageExecution = wf4Exec;
      if (wf4Exec) {
        state = executionState(wf4Exec);
        activeStartedAt = wf4Exec.startedAt;
        activeStoppedAt = wf4Exec.stoppedAt;
        if (state === 'running') {
          const sinceMs = parseSqliteUtcMs(wf4Exec.startedAt);
          const pattern = /_slide_\d+\.png$/i;
          const n = countRecentFiles(RENDERS_DIR, sinceMs, pattern);
          lastProgressMs = getLatestRecentFileMtime(RENDERS_DIR, sinceMs, pattern);
          progressLabel = 'rendered PNGs';
          detail = n === 0
            ? 'Polishing carousel copy & building slide SVGs; no PNG saved yet…'
            : `Rendered ${n} slide PNG${n === 1 ? '' : 's'} (1080×1350)…`;
        }
      }
    }

    const durationSec = computeDurationSec(activeStartedAt, activeStoppedAt);
    const startedMs = parseSqliteUtcMs(activeStartedAt);
    const progressMs = lastProgressMs || startedMs;
    const idleSec = progressMs ? Math.max(0, Math.floor((Date.now() - progressMs) / 1000)) : durationSec;
    const stallThresholdSec = STALL_THRESHOLDS_SEC[stage.code];
    if (state === 'running' && stallThresholdSec && idleSec >= stallThresholdSec) {
      state = 'stalled';
      detail = `No new ${progressLabel} for ${Math.floor(idleSec / 60)}m. Check n8n execution ${stageExecution?.id || ''}; don't start a second run while it is active.`;
    }

    const diagnostics = state === 'error' ? getExecutionDiagnostics(stageExecution) : null;
    if (diagnostics?.error) {
      detail = diagnostics.failedNode
        ? `Failed at ${diagnostics.failedNode}: ${diagnostics.error}`
        : diagnostics.error;
    }

    return {
      code: stage.code,
      label: stage.label,
      state,
      startedAt: toIsoTimestamp(activeStartedAt),
      stoppedAt: toIsoTimestamp(activeStoppedAt),
      durationSec,
      lastProgressAt: progressMs ? new Date(progressMs).toISOString() : null,
      executionId: stageExecution?.id || null,
      failedNode: diagnostics?.failedNode || null,
      lastSuccessfulNode: diagnostics?.lastSuccessfulNode || null,
      detail,
    };
  });

  const runningRows = execRows.filter((row) => ['running', 'new', 'waiting'].includes(row.status));
  const running = Boolean(currentPipelineRun) || runningRows.length > 0;
  const stalled = stages.some((stage) => stage.state === 'stalled');
  const failedExecution = [wf4Exec, wf3cExec, wf2Exec, wf1Exec].find((row) =>
    row && ['error', 'crashed'].includes(row.status)
  ) || null;
  const failedDiagnostics = getExecutionDiagnostics(failedExecution);
  const lastCompletedStage = [...stages].reverse().find((stage) => stage.state === 'success') || null;
  const failedStage = failedExecution
    ? PIPELINE_STAGES.find((stage) => stage.id === failedExecution.workflowId) || null
    : null;
  const stalledStage = stages.find((stage) => stage.state === 'stalled') || null;
  const lastCompletedStep = failedDiagnostics?.lastSuccessfulNode
    ? { stage: failedStage?.code || null, label: failedDiagnostics.lastSuccessfulNode }
    : lastCompletedStage ? { stage: lastCompletedStage.code, label: lastCompletedStage.label } : null;
  const rootExecution = execRows.find((row) => row.mode === 'cli' &&
    ['WHWF1ResearchStory1', PIPELINE_ENTRY_ID, 'eSrdqP9mk6hg6Xls'].includes(row.workflowId)) || null;
  const reportRun = currentPipelineRun || (rootExecution ? {
    runId: `n8n-${rootExecution.id}`,
    workflowId: rootExecution.workflowId,
    status: executionState(rootExecution),
    startedAt: toIsoTimestamp(rootExecution.startedAt),
    finishedAt: toIsoTimestamp(rootExecution.stoppedAt),
    executionId: rootExecution.id,
  } : lastPipelineRun);

  if (reportRun && (failedDiagnostics?.error || failedExecution)) {
    reportRun.executionId = failedExecution?.id || reportRun.executionId;
    reportRun.failedNode = failedDiagnostics?.failedNode || null;
    reportRun.lastSuccessfulNode = failedDiagnostics?.lastSuccessfulNode || null;
    if (failedDiagnostics?.error) reportRun.error = failedDiagnostics.error;
    if (!running && failedExecution) reportRun.status = 'error';
  }
  if (reportRun && stalled && running) reportRun.status = 'stalled';

  const runnerHealth = getJavaScriptRunnerHealth();
  return {
    running,
    stalled,
    run: reportRun || null,
    stages,
    lastCompletedStep,
    recovery: failedExecution || stalledStage ? {
      available: failedExecution ? !running : true,
      executionId: failedExecution?.id || stalledStage?.executionId || null,
      url: `${N8N_UI_BASE_URL}/executions`,
      message: failedExecution
        ? failedDiagnostics?.error && /JavaScript runner/i.test(failedDiagnostics.error)
          ? failedDiagnostics.error
          : 'Inspect the failed execution in n8n, then use Retry from the failed node to preserve its inputs. Check for completed publishing side effects before retrying.'
        : 'Inspect the active execution in n8n. Do not retry while it is still running; stop it only after confirming it has stopped making progress.',
    } : null,
    runner: {
      available: runnerHealth.available,
      warning: runnerHealth.available ? null : 'The local n8n JavaScript Task Runner is not detected. Wait for “JS Task Runner” to register, then press Refresh before starting a Code-node workflow.',
    },
  };
}
function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function readJsonBodyLimited(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        const err = new Error('Storage upload request is too large');
        err.statusCode = 413;
        reject(err);
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Storage upload request must be valid JSON');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function isLoopbackRequest(req) {
  const address = req.socket?.remoteAddress || '';
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

/** True unless a browser says the request came from another site (or a rebinding host name). */
/** Another device Studio lets in: one on your iPhone hotspot, or one that has entered the access code. */
function trustedDevice(req) {
  return access.arrivedViaHotspot(req.socket?.localAddress, os.networkInterfaces()) || access.signedIn(req);
}

function isSameOriginRequest(req) {
  // A phone that has entered the access code reaches Studio by this Mac's network address.
  const hosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`, ...(macName ? [`${macName}.local:${PORT}`] : []), ...(!isLoopbackRequest(req) && trustedDevice(req) ? [req.headers.host] : [])];
  if (!hosts.includes(req.headers.host)) return false;
  if (['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return false;
  return !req.headers.origin || hosts.some((host) => req.headers.origin === `http://${host}`);
}

/** Serves the video with byte ranges, which browsers need for seeking. */
function serveVideo(req, res, filePath, downloadName) {
  let size;
  try { size = fs.statSync(filePath).size; } catch { res.writeHead(404); return res.end('Not found'); }
  const headers = {
    'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    ...(downloadName ? { 'Content-Disposition': `attachment; filename="${downloadName}"` } : {}),
  };
  let start = 0;
  let end = size - 1;
  let status = 200;
  const range = String(req.headers.range || '').match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), size - 1);
    } else {
      start = Math.max(0, size - Number(range[2]));
    }
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  res.writeHead(status, { ...headers, 'Content-Length': end - start + 1 });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(filePath, { start, end }).on('error', () => res.destroy()).pipe(res);
}

function getVideoStatus(storyId) {
  const state = videoState.currentState(storyId);
  const meta = readVideoMeta(storyId);
  const carousel = carouselApproval(storyId, meta);
  const busyWith = videoState.runningJob();
  const approval = state?.status === 'ready' ? videoApproval(storyId, state) : null;
  const { pid, jobId, ...shown } = state || {};
  return {
    status: state?.status || 'none',
    ...shown,
    carouselApproved: carousel.approved,
    storyReady: storyReady(meta),
    canGenerate: storyReady(meta) && !busyWith && !isPublishing(storyId),
    canRetryRender: canReuseScene(state, storyId),
    busyWith: busyWith && busyWith !== storyId ? busyWith : null,
    stale: approval?.reason === 'story_changed',
    approved: Boolean(approval?.approved),
    caption: state ? videoCaption(storyId, state) : '',
    url: state?.video ? `/api/stories/${storyId}/video/file?v=${state.video.sha256.slice(0, 12)}` : null,
  };
}

/** A job that failed only because the browser crashed can be retried from its saved scene, with no AI cost. */
function canReuseScene(state, storyId) {
  if (state?.status !== 'failed' || !fs.existsSync(videoState.scenePath(storyId))) return false;
  if (state.renderCrashed) return true;
  // Jobs from before crashes were recognised: every check was a browser crash.
  const checks = state.attempts?.at(-1)?.checks || [];
  return checks.length > 0 && checks.every((c) => isCrash(c));
}

function startVideo(storyId) {
  if (!storyReady(readVideoMeta(storyId))) return { status: 409, error: 'This story has no slide copy yet; run its carousel step first.' };
  const busy = videoState.runningJob();
  if (busy) return { status: 409, error: busy === storyId ? 'This video is already being made.' : 'Another video is being made. Try again when it finishes.' };
  if (isPublishing(storyId)) return { status: 409, error: 'This video is being sent. Wait for that to finish.' };
  const jobId = `video-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}`;
  const previous = videoState.readState(storyId);
  const reuse = canReuseScene(previous, storyId);
  videoState.writeState(storyId, {
    jobId, status: 'running', stage: reuse ? 'Retrying the saved video' : 'Starting', progress: 0, reusedScene: reuse, startedAt: new Date().toISOString(), publishes: previous?.publishes || {},
  });
  // Detached: the job must outlive a Studio restart.
  const child = spawn(process.execPath, [path.join(ROOT_DIR, 'scripts', 'video', 'job.js'), storyId, jobId, ...(reuse ? ['--reuse-scene'] : [])], { cwd: ROOT_DIR, detached: true, stdio: 'ignore' });
  child.on('error', () => {
    const state = videoState.readState(storyId);
    if (state?.jobId === jobId) videoState.writeState(storyId, { ...state, status: 'failed', error: 'The video job could not start.' });
  });
  if (child.pid) videoState.writeState(storyId, { ...videoState.readState(storyId), pid: child.pid });
  child.unref();
  return { status: 202, jobId };
}

function stopVideo(storyId) {
  const state = videoState.currentState(storyId);
  if (state?.status !== 'running') return { status: 409, error: 'No video is being made for this story.' };
  if (!videoState.jobAlive(state)) return { status: 409, error: 'The video job has not started yet. Try again in a moment.' };
  try { process.kill(state.pid, 'SIGTERM'); } catch { return { status: 409, error: 'The video job has already ended.' }; }
  return { status: 202 };
}

let firebaseServiceAccountCache = null;
async function getFirebaseStorageAuth() {
  if (!firebaseServiceAccountCache) firebaseServiceAccountCache = loadServiceAccount();
  if (firebaseAccessTokenCache.token && Date.now() < firebaseAccessTokenCache.expiresAt) {
    return { serviceAccount: firebaseServiceAccountCache, accessToken: firebaseAccessTokenCache.token };
  }
  const accessToken = await getGoogleAccessToken(firebaseServiceAccountCache);
  firebaseAccessTokenCache = {
    token: accessToken,
    expiresAt: Date.now() + 50 * 60 * 1000,
  };
  return { serviceAccount: firebaseServiceAccountCache, accessToken };
}

function getFirebaseStorageBucket(serviceAccount) {
  return process.env.FIREBASE_STORAGE_BUCKET || `${serviceAccount.project_id}.firebasestorage.app`;
}

function runN8nWorkflow(workflowId, onDone) {
  return execFile(N8N_BIN, ['execute', `--id=${workflowId}`, '--rawOutput'], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      N8N_RUNNERS_BROKER_PORT: process.env.N8N_EXECUTE_BROKER_PORT || '5680',
      N8N_RESTRICT_FILE_ACCESS_TO: process.env.N8N_RESTRICT_FILE_ACCESS_TO || ROOT_DIR,
    },
    // Full research + image + render chains can legitimately exceed 8 minutes.
    // The Studio surfaces a stalled warning separately; this is only a hard ceiling.
    timeout: 45 * 60 * 1000,
    maxBuffer: 20 * 1024 * 1024,
  }, onDone);
}

function getPipelinePreflightError() {
  if (!fs.existsSync(N8N_BIN)) {
    return `n8n CLI not found at ${N8N_BIN}. Set N8N_BIN before starting a workflow.`;
  }
  if (!getJavaScriptRunnerHealth().available) {
    return 'The local n8n JavaScript Task Runner is not detected. Start n8n and wait until “JS Task Runner” is registered, then try again.';
  }
  return null;
}

function triggerPipeline(options = {}) {
  if (currentPipelineRun) {
    return { error: 'Pipeline is already running', status: 409 };
  }
  const preflightError = getPipelinePreflightError();
  if (preflightError) return { error: preflightError, status: 503 };

  const subject = String(options.subject || '').trim();
  const subTheme = String(options.subTheme || '').trim();
  const era = String(options.era || '').trim().slice(0, 80);
  const channel = String(options.channel || channels.DEFAULT_CHANNEL);
  if (!channels.getChannel(channel)) return { error: `Unknown account "${channel}".`, status: 400 };
  const hasCustomOptions = Boolean(subject || subTheme || era);
  const performanceContext = buildPerformanceResearchContext(channel);
  // The default channel needs no entry: WF1 treats a missing channel as WE, HUMANITY.
  const hasStudioOptions = hasCustomOptions || Boolean(performanceContext) || channel !== channels.DEFAULT_CHANNEL;
  const optionsFile = path.join(ROOT_DIR, '.studio-run-options.json');

  if (hasStudioOptions) {
    fs.writeFileSync(optionsFile, JSON.stringify({ subject, subTheme, era, performanceContext, ...(channel !== channels.DEFAULT_CHANNEL ? { channel } : {}) }), 'utf8');
  } else {
    try { fs.unlinkSync(optionsFile); } catch {}
  }

  const run = {
    runId: `run-${runSeq++}`,
    workflowId: PIPELINE_ENTRY_ID,
    channel,
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
  };

  currentPipelineRun = run;
  lastPipelineRun = run;

  const finishRun = (err, stdout, stderr) => {
    currentChild = null;
    try { fs.unlinkSync(optionsFile); } catch {}
    if (run.stopped) return;
    if (currentPipelineRun === run) {
      currentPipelineRun = null;
      run.finishedAt = new Date().toISOString();
      if (err) {
        run.status = 'error';
        run.error = [stderr, stdout, err.message].filter(Boolean).join('\n').trim().slice(-400);
      } else {
        run.status = 'success';
      }
    }
  };

  if (hasStudioOptions) {
    currentChild = runN8nWorkflow('WHWF1ResearchStory1', (err, stdout, stderr) => {
      try { fs.unlinkSync(optionsFile); } catch {}
      if (run.stopped) return;
      if (err) return finishRun(err, stdout, stderr);
      currentChild = runN8nWorkflow(PIPELINE_ENTRY_ID, finishRun);
    });
  } else {
    currentChild = runN8nWorkflow(PIPELINE_ENTRY_ID, finishRun);
  }

  return { run, status: 202 };
}

function rerenderStory(storyId) {
  if (currentPipelineRun) {
    return { error: 'Pipeline is already running', status: 409 };
  }
  const preflightError = getPipelinePreflightError();
  if (preflightError) return { error: preflightError, status: 503 };
  const cleanId = String(storyId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) return { error: 'Invalid story ID', status: 400 };

  const rerenderFile = path.join(ROOT_DIR, '.studio-rerender.json');
  fs.writeFileSync(rerenderFile, JSON.stringify({ storyId: cleanId }), 'utf8');

  const run = {
    runId: `run-${runSeq++}`,
    workflowId: 'eSrdqP9mk6hg6Xls',
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
  };

  currentPipelineRun = run;
  lastPipelineRun = run;

  currentChild = runN8nWorkflow('eSrdqP9mk6hg6Xls', (err, stdout, stderr) => {
    currentChild = null;
    try { fs.unlinkSync(rerenderFile); } catch {}
    if (run.stopped) return;
    if (currentPipelineRun === run) {
      currentPipelineRun = null;
      run.finishedAt = new Date().toISOString();
      if (err) {
        run.status = 'error';
        run.error = [stderr, stdout, err.message].filter(Boolean).join('\n').trim().slice(-400);
      } else {
        run.status = 'success';
      }
    }
  });

  return { run, status: 202 };
}

function markStuckExecutionsCanceled() {
  if (!fs.existsSync(N8N_DB)) return 0;
  try {
    const out = execFileSync(
      'sqlite3',
      [
        N8N_DB,
        "UPDATE execution_entity SET status = 'canceled', finished = 1, stoppedAt = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE workflowId IN ('WHWF1ResearchStory1','Ifx5YGd9WgDVqvRF','Bnv0SFCD8oerXXhs','eSrdqP9mk6hg6Xls') AND status IN ('running', 'waiting', 'new'); SELECT changes();",
      ],
      { encoding: 'utf8', timeout: 3000 }
    );
    return Number(String(out || '').trim().split(/\s+/).pop() || 0);
  } catch {
    return 0;
  }
}

function stopPipeline() {
  const hadActiveRun = Boolean(currentPipelineRun);
  const run = currentPipelineRun || lastPipelineRun || { id: `run_${Date.now()}`, startedAt: new Date().toISOString() };
  run.stopped = true;
  run.status = 'stopped';
  run.finishedAt = new Date().toISOString();
  run.error = 'Stopped by user.';
  currentPipelineRun = null;

  try { fs.unlinkSync(path.join(ROOT_DIR, '.studio-run-options.json')); } catch {}
  try { fs.unlinkSync(path.join(ROOT_DIR, '.studio-rerender.json')); } catch {}

  if (currentChild) {
    const child = currentChild;
    currentChild = null;
    try { child.kill('SIGTERM'); } catch {}
    setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 1500);
  }

  const canceledRows = markStuckExecutionsCanceled();
  if (!hadActiveRun && canceledRows === 0) {
    return { error: 'No pipeline run is currently active', status: 409 };
  }

  return { run, status: 200 };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const pathname = decodeURIComponent(url.pathname);

  // Other devices must enter the access code first, except on your iPhone hotspot; this Mac never needs it.
  if (!isLoopbackRequest(req) && !trustedDevice(req)) {
    if (pathname === '/login' && req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 2000) break; }
      const result = access.signIn(new URLSearchParams(raw).get('code'), req.socket.remoteAddress);
      if (result.cookie) {
        res.writeHead(303, { 'Set-Cookie': result.cookie, Location: '/' });
        return res.end();
      }
      res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(access.loginPage(result.error));
    }
    if (pathname.startsWith('/api/')) return sendJson(res, 401, { error: 'Enter the access code first.' });
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(access.loginPage());
  }

  // The address and code for opening Studio on your phone; shown only on this Mac.
  if (pathname === '/api/phone-access' && req.method === 'GET') {
    if (!isLoopbackRequest(req)) return sendJson(res, 403, { error: 'Shown only on the Mac.' });
    const hotspot = Object.values(os.networkInterfaces()).flat().some((n) => n && n.family === 'IPv4' && access.onHotspot(n.address, [n.address]));
    return sendJson(res, 200, { enabled: STUDIO_HOST !== '127.0.0.1', urls: lanUrls(), code: access.settings().code, hotspot });
  }

  if ((req.method === 'GET' || req.method === 'POST') && pathname.startsWith('/api/storage/')) {
    if (!isLoopbackRequest(req)) return sendJson(res, 403, { error: 'Storage access is restricted to this machine' });
  }

  if (req.method === 'POST' && pathname === '/api/storage/story-slides') {
    let body;
    try {
      body = await readJsonBodyLimited(req, MAX_FIREBASE_ASSET_JSON_BYTES);
    } catch (err) {
      return sendJson(res, err.statusCode || 400, { error: err.message || 'Invalid Firebase slide upload request' });
    }
    const storyId = String(body.storyId || '');
    const runId = String(body.runId || '');
    const slideIndex = Number(body.slideIndex);
    const contentType = String(body.contentType || '').toLowerCase();
    const filename = path.basename(String(body.filename || 'image'));
    const encodedFile = String(body.file || '');
    if (!/^rec[A-Za-z0-9]{10,20}$/.test(storyId) || !/^[A-Za-z0-9_-]{8,80}$/.test(runId)) {
      return sendJson(res, 400, { error: 'A valid Story ID and image run ID are required' });
    }
    if (!Number.isInteger(slideIndex) || slideIndex < 1 || slideIndex > 7) {
      return sendJson(res, 400, { error: 'Slide Index must be between 1 and 7' });
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/tiff'].includes(contentType)) {
      return sendJson(res, 400, { error: 'Unsupported image content type' });
    }
    if (!encodedFile || !/^[A-Za-z0-9+/]*={0,2}$/.test(encodedFile)) {
      return sendJson(res, 400, { error: 'Image file must be valid base64 data' });
    }
    const buffer = Buffer.from(encodedFile, 'base64');
    if (!buffer.length || buffer.toString('base64') !== encodedFile) {
      return sendJson(res, 400, { error: 'Image file must be non-empty valid base64 data' });
    }
    if (buffer.length > MAX_FIREBASE_ASSET_BYTES) {
      return sendJson(res, 413, { error: `Image exceeds the ${MAX_FIREBASE_ASSET_BYTES} byte Firebase upload limit` });
    }

    try {
      const { serviceAccount, accessToken } = await getFirebaseStorageAuth();
      const objectPath = getPrivateStorySlideObjectPath(storyId, runId, slideIndex);
      const result = await uploadPrivateStorageObject({
        accessToken,
        bucket: getFirebaseStorageBucket(serviceAccount),
        objectPath,
        contentType,
        buffer,
        metadata: {
          storyId,
          runId,
          slideIndex,
          filename,
        },
      });
      return sendJson(res, 200, { ...result, storyId, runId, slideIndex, filename });
    } catch (err) {
      return sendJson(res, 502, { error: err.message || 'Firebase Storage upload failed' });
    }
  }

  if (req.method === 'POST' && pathname === '/api/storage/manifests') {
    let body;
    try {
      body = await readJsonBodyLimited(req, MAX_FIREBASE_MANIFEST_JSON_BYTES);
    } catch (err) {
      return sendJson(res, err.statusCode || 400, { error: err.message || 'Invalid Firebase manifest request' });
    }
    const storyId = String(body.storyId || '');
    const runId = String(body.runId || '');
    const slides = Array.isArray(body.slides) ? body.slides : [];
    if (!/^rec[A-Za-z0-9]{10,20}$/.test(storyId) || !/^[A-Za-z0-9_-]{8,80}$/.test(runId)) {
      return sendJson(res, 400, { error: 'A valid Story ID and image run ID are required' });
    }
    if (slides.length < 4 || slides.length > 7) {
      return sendJson(res, 400, { error: 'A Firebase manifest must contain 4 to 7 slides' });
    }
    const slideIndexes = slides.map((slide) => Number(slide.slideIndex ?? slide['Slide Index']));
    if (slideIndexes.some((index) => !Number.isInteger(index) || index < 1 || index > slides.length)
      || new Set(slideIndexes).size !== slides.length
      || !Array.from({ length: slides.length }, (_, i) => i + 1).every((index) => slideIndexes.includes(index))) {
      return sendJson(res, 400, { error: 'Manifest slide indexes must be unique and contiguous from 1' });
    }

    try {
      const { serviceAccount, accessToken } = await getFirebaseStorageAuth();
      const bucket = getFirebaseStorageBucket(serviceAccount);
      const verifiedSlides = await Promise.all(slides.map(async (slide) => {
        const slideIndex = Number(slide.slideIndex ?? slide['Slide Index']);
        const expectedPath = getPrivateStorySlideObjectPath(storyId, runId, slideIndex);
        if (slide.objectPath !== expectedPath) throw new Error(`Unexpected Firebase object path for slide ${slideIndex}`);
        const stored = await getPrivateStorageObjectMetadata({ accessToken, bucket, objectPath: expectedPath });
        if (!stored || stored.metadata?.sha256 !== slide.sha256) {
          throw new Error(`Firebase image verification failed for slide ${slideIndex}`);
        }
        if (String(stored.metadata?.storyId) !== storyId
          || String(stored.metadata?.runId) !== runId
          || Number(stored.metadata?.slideIndex) !== slideIndex) {
          throw new Error(`Firebase image metadata mismatch for slide ${slideIndex}`);
        }
        return {
          ...slide,
          slideIndex,
          'Slide Index': slideIndex,
          size: Number(stored.size || slide.size),
          contentType: stored.contentType || slide.contentType,
        };
      }));
      const manifest = {
        version: 1,
        storyId,
        runId,
        createdAt: new Date().toISOString(),
        slides: verifiedSlides.sort((a, b) => a.slideIndex - b.slideIndex),
      };
      const manifestPath = getPrivateStoryManifestObjectPath(storyId);
      const manifestBuffer = Buffer.from(JSON.stringify(manifest), 'utf8');
      const storedManifest = await uploadPrivateStorageObject({
        accessToken,
        bucket,
        objectPath: manifestPath,
        contentType: 'application/json',
        buffer: manifestBuffer,
        metadata: { storyId, runId, storageProvider: 'firebase-storage-manifest' },
        overwrite: true,
      });
      return sendJson(res, 200, {
        storyId,
        runId,
        manifestPath,
        manifestSha256: storedManifest.sha256,
        slideCount: verifiedSlides.length,
      });
    } catch (err) {
      return sendJson(res, 502, { error: err.message || 'Firebase manifest commit failed' });
    }
  }

  const firebaseManifestMatch = req.method === 'GET' && pathname.match(/^\/api\/storage\/manifests\/(rec[A-Za-z0-9]{10,20})$/);
  if (firebaseManifestMatch) {
    const storyId = firebaseManifestMatch[1];
    try {
      const { serviceAccount, accessToken } = await getFirebaseStorageAuth();
      const manifestPath = getPrivateStoryManifestObjectPath(storyId);
      const stored = await downloadPrivateStorageObject({
        accessToken,
        bucket: getFirebaseStorageBucket(serviceAccount),
        objectPath: manifestPath,
      });
      const manifest = JSON.parse(stored.buffer.toString('utf8'));
      if (manifest.storyId !== storyId || !Array.isArray(manifest.slides)) {
        return sendJson(res, 502, { error: 'Firebase story manifest is invalid' });
      }
      return sendJson(res, 200, manifest);
    } catch (err) {
      if (err.statusCode === 404) return sendJson(res, 200, { version: 1, storyId, slides: [] });
      return sendJson(res, err.statusCode || 502, { error: err.message || 'Firebase manifest download failed' });
    }
  }

  if (req.method === 'GET' && pathname === '/api/storage/objects') {
    const objectPath = String(url.searchParams.get('path') || '');
    if (!isAllowedPrivateStorageObjectPath(objectPath)
      || !/^stories\/rec[A-Za-z0-9]{10,20}\/runs\//.test(objectPath)) {
      return sendJson(res, 400, { error: 'Invalid private Firebase image path' });
    }
    try {
      const { serviceAccount, accessToken } = await getFirebaseStorageAuth();
      const stored = await downloadPrivateStorageObject({
        accessToken,
        bucket: getFirebaseStorageBucket(serviceAccount),
        objectPath,
      });
      res.writeHead(200, {
        'Content-Type': stored.contentType,
        'Content-Length': stored.buffer.length,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(stored.buffer);
    } catch (err) {
      return sendJson(res, err.statusCode || 502, { error: err.message || 'Firebase image download failed' });
    }
  }

  if (req.method === 'POST' && pathname === '/api/storage/assets') {
    let body;
    try {
      body = await readJsonBodyLimited(req, MAX_FIREBASE_ASSET_JSON_BYTES);
    } catch (err) {
      return sendJson(res, err.statusCode || 400, { error: err.message || 'Invalid storage upload request' });
    }

    const assetId = String(body.assetId || '');
    const storyId = String(body.storyId || '');
    const slideIndex = Number(body.slideIndex);
    const contentType = String(body.contentType || '').toLowerCase();
    const filename = path.basename(String(body.filename || 'image'));
    const encodedFile = String(body.file || '');
    if (!/^rec[A-Za-z0-9]{10,20}$/.test(assetId) || !/^rec[A-Za-z0-9]{10,20}$/.test(storyId)) {
      return sendJson(res, 400, { error: 'A valid Story ID and Asset ID are required' });
    }
    if (!Number.isInteger(slideIndex) || slideIndex < 1 || slideIndex > 7) {
      return sendJson(res, 400, { error: 'Slide Index must be between 1 and 7' });
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/tiff'].includes(contentType)) {
      return sendJson(res, 400, { error: 'Unsupported image content type' });
    }
    if (!encodedFile || !/^[A-Za-z0-9+/]*={0,2}$/.test(encodedFile)) {
      return sendJson(res, 400, { error: 'Image file must be valid base64 data' });
    }
    const buffer = Buffer.from(encodedFile, 'base64');
    if (!buffer.length || buffer.toString('base64') !== encodedFile) {
      return sendJson(res, 400, { error: 'Image file must be non-empty valid base64 data' });
    }
    if (buffer.length > MAX_FIREBASE_ASSET_BYTES) {
      return sendJson(res, 413, { error: `Image exceeds the ${MAX_FIREBASE_ASSET_BYTES} byte Firebase upload limit` });
    }

    try {
      const { serviceAccount, accessToken } = await getFirebaseStorageAuth();
      const result = await uploadPrivateAssetToFirebaseStorage({
        accessToken,
        bucket: getFirebaseStorageBucket(serviceAccount),
        assetId,
        storyId,
        slideIndex,
        filename,
        contentType,
        buffer,
      });
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 502, { error: err.message || 'Firebase Storage upload failed' });
    }
  }

  const privateAssetMatch = req.method === 'GET' && pathname.match(/^\/api\/storage\/assets\/(rec[A-Za-z0-9]{10,20})$/);
  if (privateAssetMatch) {
    try {
      const { serviceAccount, accessToken } = await getFirebaseStorageAuth();
      const result = await downloadPrivateAssetFromFirebaseStorage({
        accessToken,
        bucket: getFirebaseStorageBucket(serviceAccount),
        assetId: privateAssetMatch[1],
      });
      res.writeHead(200, {
        'Content-Type': result.contentType,
        'Content-Length': result.buffer.length,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(result.buffer);
    } catch (err) {
      return sendJson(res, err.statusCode || 502, { error: err.message || 'Firebase Storage download failed' });
    }
  }

  if (req.method === 'GET' && pathname === '/api/stories') {
    return sendJson(res, 200, { stories: getStories() });
  }

  if (req.method === 'GET' && pathname === '/api/pipeline') {
    return sendJson(res, 200, getPipelineStatus());
  }

  // "Add account" wizard. Changes are accepted only from Studio's own page.
  // Account logos: generate options (Gemini image, from your credits), pick one, and serve it.
  const logoCandidate = req.method === 'GET' && pathname.match(/^\/api\/channels\/logo-candidates\/([a-z0-9.-]+)$/);
  if (logoCandidate) {
    const file = require('../scripts/logo').candidateFile(logoCandidate[1]);
    if (!file) return sendJson(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
    return fs.createReadStream(file).pipe(res);
  }
  const logoMatch = pathname.match(/^\/api\/channels\/([a-z][a-z0-9-]{1,30})\/logo(\/generate)?$/);
  if (logoMatch) {
    const logo = require('../scripts/logo');
    const [, id, generate] = logoMatch;
    if (req.method === 'GET' && !generate) {
      const file = logo.logoFile(id);
      if (!channels.getChannel(id)?.logo || !fs.existsSync(file)) return sendJson(res, 404, { error: 'No logo' });
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(file).pipe(res);
    }
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
    if (!isSameOriginRequest(req)) return sendJson(res, 403, { error: 'Only accepted from Studio.' });
    try {
      loadDotEnv();
      const body = await readJsonBody(req);
      if (generate) {
        const { candidate } = await logo.generateLogo(id, { style: body.style });
        return sendJson(res, 200, { candidate, url: `/api/channels/logo-candidates/${candidate}` });
      }
      return sendJson(res, 200, logo.useLogo(id, body.candidate));
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  // Brand guides: fonts and colour roles to choose from, an AI draft (Gemini, from your credits), and saving.
  if (pathname === '/api/brand/options' && req.method === 'GET') {
    const brand = require('../scripts/brand');
    return sendJson(res, 200, { roles: brand.ROLES.map(([key, label, hint]) => ({ key, label, hint })), fonts: brand.FONTS, weHumanityLook: brand.WE_HUMANITY_LOOK });
  }
  const brandMatch = pathname.match(/^\/api\/channels\/([a-z][a-z0-9-]{1,30})\/brand(\/draft)?$/);
  if (brandMatch && req.method !== 'GET') {
    if (!isSameOriginRequest(req)) return sendJson(res, 403, { error: 'Only accepted from Studio.' });
    const [, id, draft] = brandMatch;
    try {
      loadDotEnv();
      const body = await readJsonBody(req);
      const profile = channels.getChannel(id);
      if (!profile) return sendJson(res, 404, { error: 'Unknown account' });
      if (draft && req.method === 'POST') {
        const logoFile = require('../scripts/logo').logoFile(id);
        return sendJson(res, 200, await require('../scripts/brand').draftBrand(profile, { logoFile: profile.logo && fs.existsSync(logoFile) ? logoFile : null }));
      }
      if (!draft && req.method === 'PUT') return sendJson(res, 200, channelSetup.saveBrand(id, body));
      return sendJson(res, 405, { error: 'Method not allowed' });
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message, errors: err.errors });
    }
  }

  if (pathname === '/api/voices' && req.method === 'GET') {
    const { VOICES, STYLE } = require('../scripts/video/voice');
    loadDotEnv();
    return sendJson(res, 200, { voices: VOICES, defaultVoice: process.env.VIDEO_TTS_VOICE || 'Rami', defaultStyle: STYLE });
  }
  // A short spoken sample in a voice and delivery, for the account wizard (one small Gemini request, cached).
  if (pathname === '/api/channels/voice-preview' && req.method === 'POST') {
    if (!isSameOriginRequest(req)) return sendJson(res, 403, { error: 'Only accepted from Studio.' });
    try {
      loadDotEnv();
      const body = await readJsonBody(req);
      const voice = String(body.voice || '').trim();
      if (voice && !/^(?:[A-Za-z]{2,30}|voice_[A-Za-z0-9_-]{3,60})$/.test(voice)) return sendJson(res, 400, { error: 'Choose a voice from the list.' });
      const file = await require('../scripts/video/voice').previewVoice({ voice, style: String(body.style || '').slice(0, 400), text: String(body.text || '').slice(0, 300) });
      const data = fs.readFileSync(file);
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': data.length, 'Cache-Control': 'no-store' });
      return res.end(data);
    } catch (err) {
      return sendJson(res, 502, { error: err.message });
    }
  }
  if (pathname === '/api/channels/source-preview' && req.method === 'POST') {
    if (!isSameOriginRequest(req)) return sendJson(res, 403, { error: 'Only accepted from Studio.' });
    try {
      const body = await readJsonBody(req);
      const items = await sources.fetchSourceItems(body.url);
      return sendJson(res, 200, { url: sources.normalizeUrl(body.url), count: items.length, items: items.slice(0, 8) });
    } catch (err) {
      return sendJson(res, err.status || 502, { error: err.message });
    }
  }
  const wizardMatch = pathname.match(/^\/api\/channels(?:\/(draft)|\/([a-z][a-z0-9-]{1,30})(?:\/(instagram))?)?$/);
  if (wizardMatch && req.method !== 'GET') {
    if (!isSameOriginRequest(req)) return sendJson(res, 403, { error: 'Account changes are only accepted from Studio.' });
    const [, draft, id, instagram] = wizardMatch;
    try {
      const body = await readJsonBody(req);
      loadDotEnv();
      if (draft && req.method === 'POST') return sendJson(res, 200, await channelSetup.draftProfile(body));
      if (!id && req.method === 'POST') return sendJson(res, 201, channelSetup.saveProfile(body));
      if (id && !instagram && req.method === 'PUT') return sendJson(res, 200, channelSetup.saveProfile({ ...body, id }, { update: true }));
      if (id && instagram && req.method === 'POST') return sendJson(res, 200, await channelSetup.connectInstagram(id, body, { graphBase: GRAPH_API_BASE }));
      return sendJson(res, 405, { error: 'Method not allowed' });
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message, errors: err.errors });
    }
  }
  if (wizardMatch?.[3] && req.method === 'GET') return sendJson(res, 200, channelSetup.instagramStatus(wizardMatch[2]));

  // An account's own TikTok developer app (key, secret, redirect address). The secret is never sent back.
  const tiktokAppMatch = pathname.match(/^\/api\/channels\/([a-z][a-z0-9-]{1,30})\/tiktok-app$/);
  if (tiktokAppMatch) {
    const id = tiktokAppMatch[1];
    if (!channels.getChannel(id) || id === channels.DEFAULT_CHANNEL) return sendJson(res, 400, { error: 'WE, HUMANITY uses the TikTok app in .env.' });
    if (req.method === 'GET') {
      const app = channels.tiktokApp(id);
      return sendJson(res, 200, { own: app.own, clientKey: app.own ? app.clientKey : '', secret: app.own ? channels.masked(app.clientSecret) : '', redirectUri: app.own ? app.redirectUri : '' });
    }
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
    if (!isSameOriginRequest(req)) return sendJson(res, 403, { error: 'Only accepted from Studio.' });
    const body = await readJsonBody(req);
    const clientKey = String(body.clientKey || '').trim();
    const clientSecret = String(body.clientSecret || '').trim() || channels.readSecrets()[id]?.tiktokApp?.clientSecret || '';
    const redirectUri = String(body.redirectUri || '').trim();
    if (!/^[A-Za-z0-9]{8,64}$/.test(clientKey)) return sendJson(res, 400, { error: 'Paste the app\'s Client key from the TikTok developer portal.' });
    if (clientSecret.length < 16) return sendJson(res, 400, { error: 'Paste the app\'s Client secret.' });
    if (!/^https:\/\/[^\s]+$/.test(redirectUri)) return sendJson(res, 400, { error: 'The redirect address must start with https:// and match the one registered in the app.' });
    channels.saveSecrets(id, { tiktokApp: { clientKey, clientSecret, redirectUri } });
    return sendJson(res, 200, { own: true, clientKey, secret: channels.masked(clientSecret), redirectUri });
  }

  if (req.method === 'GET' && pathname === '/api/channels') {
    return sendJson(res, 200, { defaultChannel: channels.DEFAULT_CHANNEL, channels: channels.listChannels() });
  }
  const channelGet = req.method === 'GET' && pathname.match(/^\/api\/channels\/([a-z][a-z0-9-]{1,30})(\/prompt)?$/);
  if (channelGet) {
    const profile = channels.getChannel(channelGet[1]);
    if (!profile) return sendJson(res, 404, { error: 'Unknown account' });
    if (!channelGet[2]) return sendJson(res, 200, profile);
    // n8n fetches /prompt for each story: the text its prompts need, nothing about the accounts.
    // WF1 adds ?source=1: an account with a content source then gets its current items to choose from.
    const prompt = channels.promptProfile(profile);
    if (url.searchParams.get('source') === '1' && profile.source?.url) {
      try {
        prompt.text.sourceBlock = sources.sourceBlock(profile.source.url, await sources.fetchSourceItems(profile.source.url));
      } catch (err) {
        return sendJson(res, 502, { error: `Could not read ${profile.name}'s content source (${profile.source.url}): ${err.message}` });
      }
    }
    return sendJson(res, 200, prompt);
  }

  // Which account a pipeline run is for: the one picked in Studio, or for the daily scheduled run,
  // the scheduled accounts in turn (one per day, so every workflow in that run agrees).
  if (req.method === 'GET' && pathname === '/api/pipeline/channel') {
    let channel = currentPipelineRun?.channel;
    if (!channel) {
      const daily = channels.listChannels().filter((c) => (c.schedule || 'daily') === 'daily');
      const day = Math.floor(Date.now() / 86400000);
      channel = daily.length ? daily[day % daily.length].id : channels.DEFAULT_CHANNEL;
    }
    return sendJson(res, 200, { channel });
  }

  if (req.method === 'POST' && pathname === '/api/pipeline/trigger') {
    const body = await readJsonBody(req);
    const result = triggerPipeline(body);
    if (result.error) return sendJson(res, result.status, { error: result.error });
    return sendJson(res, result.status, { run: result.run });
  }

  if (req.method === 'POST' && pathname === '/api/pipeline/stop') {
    const result = stopPipeline();
    if (result.error) return sendJson(res, result.status, { error: result.error });
    return sendJson(res, result.status, { run: result.run });
  }

  const exportMatch = req.method === 'GET' && pathname.match(/^\/api\/stories\/([^/]+)\/export\.zip$/);
  if (exportMatch) {
    const story = getStories().find((s) => s.storyId === exportMatch[1]);
    if (!story) return sendJson(res, 404, { error: 'Story not found' });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-export-'));
    try {
      const files = [];
      for (const s of story.slides) {
        const src = path.join(RENDERS_DIR, s.filename);
        const destName = `slide_${String(s.slideIndex).padStart(2, '0')}.png`;
        const dest = path.join(tmpDir, destName);
        fs.copyFileSync(src, dest);
        files.push(dest);
      }
      const captionsText = [
        `TITLE: ${story.title}`,
        `PILLAR: ${story.pillar}`,
        '',
        '=== INSTAGRAM CAPTION ===',
        story.instagramCaption || '',
        '',
        '=== LINKEDIN CAPTION ===',
        story.linkedinCaption || '',
        '',
        '=== X THREAD (1/2) ===',
        story.xThread?.post1 || '',
        '',
        '=== X THREAD (2/2) ===',
        story.xThread?.post2 || '',
        '',
        '=== IMAGE CREDITS ===',
        ...(story.credits || []),
        '',
      ].join('\n');
      const captionsPath = path.join(tmpDir, 'captions.txt');
      fs.writeFileSync(captionsPath, captionsText, 'utf8');
      files.push(captionsPath);

      const zipPath = path.join(tmpDir, 'carousel.zip');
      execFileSync('/usr/bin/zip', ['-j', '-q', zipPath, ...files]);
      const zipBuf = fs.readFileSync(zipPath);
      const slug = (story.title || story.storyId).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || story.storyId;

      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': zipBuf.length,
        'Content-Disposition': `attachment; filename="${slug}-carousel.zip"`,
        'Cache-Control': 'no-store',
      });
      return res.end(zipBuf);
    } catch (err) {
      return sendJson(res, 500, { error: err.message || 'Export failed' });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  // Stats status for one account (?channel=), as the Performance tab shows it.
  const statusChannel = url.searchParams.get('channel') || channels.DEFAULT_CHANNEL;
  if (pathname === '/api/performance/status' && req.method === 'GET') {
    return sendJson(res, 200, { auto: PERFORMANCE_AUTO, running: Boolean(performanceRun), ...(performance.readStatus().channels?.[statusChannel] || {}) });
  }
  if (pathname === '/api/performance/refresh' && req.method === 'POST') {
    if (!isSameOriginRequest(req)) return sendJson(res, 403, { error: 'Only accepted from Studio.' });
    const status = await collectPerformance();
    return sendJson(res, 200, { auto: PERFORMANCE_AUTO, ...(status.channels?.[statusChannel] || {}), ...(status.error ? { error: status.error } : {}) });
  }

  const performanceMatch = req.method === 'POST' && pathname.match(/^\/api\/stories\/([^/]+)\/performance$/);
  if (performanceMatch) {
    const cleanId = String(performanceMatch[1] || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const story = getStories().find((item) => item.storyId === cleanId);
    if (!story) return sendJson(res, 404, { error: 'Story not found' });

    const body = await readJsonBody(req);
    const platform = String(body.platform || '').toLowerCase();
    const captureWindow = String(body.window || '').toLowerCase();
    if (!['instagram', 'tiktok'].includes(platform)) {
      return sendJson(res, 400, { error: 'Platform must be Instagram or TikTok' });
    }
    if (!['24h', '7d'].includes(captureWindow)) {
      return sendJson(res, 400, { error: 'Checkpoint must be 24h or 7d' });
    }

    const hookStyle = String(body.hookStyle || '');
    if (hookStyle && !Object.hasOwn(PERFORMANCE_HOOK_LABELS, hookStyle)) {
      return sendJson(res, 400, { error: 'Choose a valid cover hook style' });
    }
    const metrics = {};
    for (const field of ['reach', 'likes', 'comments', 'saves', 'shares', 'profileVisits', 'follows']) {
      const raw = body[field];
      if (raw === null || raw === undefined || raw === '') {
        metrics[field] = null;
        continue;
      }
      const value = Number(raw);
      if (!Number.isSafeInteger(value) || value < 0) {
        return sendJson(res, 400, { error: `${field} must be a non-negative whole number` });
      }
      metrics[field] = value;
    }
    if (metrics.reach === null) {
      return sendJson(res, 400, { error: 'Reach / video views is required' });
    }

    const metaPath = path.join(RENDERS_DIR, `${cleanId}.meta.json`);
    let meta = {};
    if (fs.existsSync(metaPath)) {
      try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {}
    }
    const now = new Date().toISOString();
    const snapshots = Array.isArray(meta.performanceSnapshots) ? meta.performanceSnapshots : [];
    const existingIndex = snapshots.findIndex((item) =>
      item.platform === platform && item.window === captureWindow
    );
    const previous = existingIndex >= 0 ? snapshots[existingIndex] : null;
    const snapshot = {
      platform,
      window: captureWindow,
      ...metrics,
      hookStyle: hookStyle || null,
      notes: String(body.notes || '').trim().slice(0, 500),
      capturedAt: previous?.capturedAt || now,
      updatedAt: now,
    };
    if (existingIndex >= 0) snapshots[existingIndex] = snapshot;
    else snapshots.push(snapshot);
    meta.performanceSnapshots = snapshots;
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');

    return sendJson(res, 200, {
      ok: true,
      snapshot,
      rates: {
        saveRate: snapshot.reach > 0 && snapshot.saves !== null ? snapshot.saves / snapshot.reach : null,
        shareRate: snapshot.reach > 0 && snapshot.shares !== null ? snapshot.shares / snapshot.reach : null,
        followRate: snapshot.reach > 0 && snapshot.follows !== null ? snapshot.follows / snapshot.reach : null,
      },
    });
  }

  const approveMatch = req.method === 'POST' && pathname.match(/^\/api\/stories\/([^/]+)\/approve$/);
  if (approveMatch) {
    const cleanId = String(approveMatch[1] || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const story = getStories().find((s) => s.storyId === cleanId);
    if (!story) return sendJson(res, 404, { error: 'Story not found' });

    const metaPath = path.join(RENDERS_DIR, `${cleanId}.meta.json`);
    let meta = {};
    if (fs.existsSync(metaPath)) {
      try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {}
    }
    meta.approved = true;
    meta.approvedAt = new Date().toISOString();
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');

    let airtableSynced = false;
    const pat = process.env.AIRTABLE_PAT || process.env.AIRTABLE_API_KEY || '';
    if (pat) {
      try {
        const atRes = await fetch(`https://api.airtable.com/v0/appgMOSrdu95bw0nf/tblPgv6MsUEMNnvCn/${encodeURIComponent(cleanId)}`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${pat}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: { Status: 'Approved' } }),
        });
        airtableSynced = atRes.ok;
      } catch {}
    }
    return sendJson(res, 200, { ok: true, approved: true, approvedAt: meta.approvedAt, airtableSynced });
  }

  const videoMatch = pathname.match(/^\/api\/stories\/(rec[A-Za-z0-9]{10,20})\/video(?:\/([a-z-]+))?$/);
  if (videoMatch) {
    const [, storyId, action] = videoMatch;
    if ((req.method === 'GET' || req.method === 'HEAD') && action === 'file') {
      const slug = String(readVideoMeta(storyId).title || storyId).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || storyId;
      return serveVideo(req, res, videoState.videoPath(storyId), url.searchParams.has('download') ? `${slug}.mp4` : null);
    }
    if (req.method === 'GET' && !action) return sendJson(res, 200, getVideoStatus(storyId));
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
    if (!isSameOriginRequest(req)) return sendJson(res, 403, { error: 'Video actions are only accepted from Studio.' });
    if (!getStories().some((s) => s.storyId === storyId)) return sendJson(res, 404, { error: 'Story not found' });
    const body = await readJsonBody(req);
    if (!action) {
      const result = startVideo(storyId);
      return sendJson(res, result.status, result.error ? { error: result.error } : { ok: true, ...getVideoStatus(storyId) });
    }
    if (action === 'stop') {
      const result = stopVideo(storyId);
      return sendJson(res, result.status, result.error ? { error: result.error } : { ok: true });
    }
    if (action === 'approve') {
      const result = approveVideo(storyId);
      return sendJson(res, result.approved ? 200 : 409, result.approved ? { ok: true } : { error: result.message });
    }
    if (action === 'publish-instagram' || action === 'publish-tiktok') {
      try {
        const result = await publishVideo(storyId, action.slice('publish-'.length), { again: body.again === true, confirmNotPosted: body.confirmNotPosted === true, resend: body.resend === true });
        return sendJson(res, result.ok ? 200 : 409, result);
      } catch (err) {
        return sendJson(res, 502, { error: err.message || 'Sending the video failed' });
      }
    }
    return sendJson(res, 404, { error: 'Not found' });
  }

  const deleteStoryMatch = req.method === 'DELETE' && pathname.match(/^\/api\/stories\/([^/]+)$/);
  if (deleteStoryMatch) {
    const cleanId = String(deleteStoryMatch[1] || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanId) return sendJson(res, 400, { error: 'Invalid story ID' });
    if (videoState.currentState(cleanId)?.status === 'running' || isPublishing(cleanId)) {
      return sendJson(res, 409, { error: 'A video is being made or sent for this story. Stop it or wait before deleting.' });
    }
    let deletedCount = 0;
    if (fs.existsSync(RENDERS_DIR)) {
      for (const file of fs.readdirSync(RENDERS_DIR)) {
        if (file === `${cleanId}.meta.json` || file === `${cleanId}.video.json` || file.startsWith(`${cleanId}_slide_`) || file.startsWith(`${cleanId}_video.`)) {
          try {
            fs.unlinkSync(path.join(RENDERS_DIR, file));
            deletedCount += 1;
          } catch {}
        }
      }
    }
    if (fs.existsSync(ASSETS_DIR)) {
      for (const file of fs.readdirSync(ASSETS_DIR)) {
        if (file.startsWith(`${cleanId}_slide_`)) {
          try { fs.unlinkSync(path.join(ASSETS_DIR, file)); } catch {}
        }
      }
    }
    if (deletedCount === 0) return sendJson(res, 404, { error: 'Story not found' });
    return sendJson(res, 200, { ok: true, storyId: cleanId, deletedFiles: deletedCount });
  }

  const rerenderMatch = req.method === 'POST' && pathname.match(/^\/api\/stories\/([^/]+)\/rerender$/);
  if (rerenderMatch) {
    const result = rerenderStory(rerenderMatch[1]);
    if (result.error) return sendJson(res, result.status, { error: result.error });
    return sendJson(res, result.status, { run: result.run });
  }

  const publishIgMatch = req.method === 'POST' && pathname.match(/^\/api\/stories\/([^/]+)\/publish-instagram$/);
  if (publishIgMatch) {
    const cleanId = String(publishIgMatch[1] || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const hasSlides = fs.existsSync(RENDERS_DIR) && fs.readdirSync(RENDERS_DIR).some((f) => f.startsWith(`${cleanId}_slide_`));
    if (!hasSlides) return sendJson(res, 404, { error: 'Story slides not found' });
    try {
      const body = await readJsonBody(req);
      if (body && (body.instagramCaption || body.title)) {
        const metaPath = path.join(RENDERS_DIR, `${cleanId}.meta.json`);
        let meta = {};
        if (fs.existsSync(metaPath)) {
          try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {}
        }
        if (body.title && !meta.title) meta.title = body.title;
        // The account the story belongs to, as WF4 read it from the story (absent for WE, HUMANITY).
        if (body.channel && channels.getChannel(body.channel) && !meta.channel) meta.channel = body.channel;
        if (body.pillar && !meta.pillar) meta.pillar = body.pillar;
        if (body.instagramCaption && !meta.instagramCaption) meta.instagramCaption = body.instagramCaption;
        if (body.linkedinCaption && !meta.linkedinCaption) meta.linkedinCaption = body.linkedinCaption;
        if (body.xThread && !meta.xThread) meta.xThread = body.xThread;
        if (Array.isArray(body.credits) && !meta.credits) meta.credits = body.credits;
        if (Array.isArray(body.slides) && !meta.slides) meta.slides = body.slides;
        // Copy of the latest render: `slides` above keeps the first one even after Re-style.
        if (Array.isArray(body.slides) && body.slides.length) meta.renderedSlides = body.slides;
        if (Array.isArray(body.recommendedMusic) && body.recommendedMusic.length) {
          meta.recommendedMusic = body.recommendedMusic;
        }
        if (!meta.renderedAt) meta.renderedAt = new Date().toISOString();
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
      }
      const result = await publishStoryToInstagram(cleanId, { force: Boolean(body.force) });
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 500, { error: err.message || 'Instagram publish failed' });
    }
  }

  // TikTok connection per account (?channel=); each account has its own token file.
  const tiktokChannel = channels.getChannel(url.searchParams.get('channel') || channels.DEFAULT_CHANNEL)?.id || channels.DEFAULT_CHANNEL;
  if (req.method === 'GET' && pathname === '/api/tiktok/status') {
    loadDotEnv();
    const tok = readTikTokToken(channels.credentials(tiktokChannel).tiktokTokenFile);
    const app = channels.tiktokApp(tiktokChannel);
    // Permissions .env asks for that the saved token was not granted: reconnecting adds them.
    const granted = String(tok?.scope || '').split(/[,\s]+/);
    const wanted = String(process.env.TIKTOK_SCOPES || '').split(/[,\s]+/).filter(Boolean);
    return sendJson(res, 200, {
      configured: Boolean(app.clientKey && app.clientSecret),
      ownApp: app.own,
      connected: Boolean(tok && tok.access_token),
      missingScopes: tok?.access_token ? wanted.filter((s) => !granted.includes(s)) : [],
    });
  }

  if (req.method === 'GET' && pathname === '/api/tiktok/auth') {
    try {
      const app = channels.tiktokApp(tiktokChannel);
      const redirectUri = app.redirectUri || process.env.TIKTOK_REDIRECT_URI || `http://127.0.0.1:${PORT}/api/tiktok/callback`;
      const state = crypto.randomBytes(12).toString('hex');
      const authUrl = getTikTokAuthUrl(redirectUri, state, { tokenFile: channels.credentials(tiktokChannel).tiktokTokenFile, app });
      res.writeHead(302, { Location: authUrl });
      return res.end();
    } catch (err) {
      return sendJson(res, 500, { error: err.message || 'TikTok auth URL failed' });
    }
  }

  if (req.method === 'GET' && pathname === '/api/tiktok/callback') {
    const code = url.searchParams.get('code');
    const errDesc = url.searchParams.get('error_description') || url.searchParams.get('error');
    if (errDesc || !code) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<p>TikTok authorization failed: ${errDesc || 'Missing code'}</p><p><a href="/">Back to Studio</a></p>`);
    }
    try {
      const redirectUri = process.env.TIKTOK_REDIRECT_URI || `http://127.0.0.1:${PORT}/api/tiktok/callback`;
      const state = url.searchParams.get('state') || '';
      await exchangeTikTokCode(code, redirectUri, state);
      res.writeHead(302, { Location: '/' });
      return res.end();
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<p>TikTok token exchange failed: ${err.message}</p><p><a href="/">Back to Studio</a></p>`);
    }
  }

  const publishTtMatch = req.method === 'POST' && pathname.match(/^\/api\/stories\/([^/]+)\/publish-tiktok$/);
  if (publishTtMatch) {
    const cleanId = String(publishTtMatch[1] || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const hasSlides = fs.existsSync(RENDERS_DIR) && fs.readdirSync(RENDERS_DIR).some((f) => f.startsWith(`${cleanId}_slide_`));
    if (!hasSlides) return sendJson(res, 404, { error: 'Story slides not found' });
    try {
      const body = await readJsonBody(req);
      const result = await publishStoryToTikTok(cleanId, { force: Boolean(body.force) });
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 500, { error: err.message || 'TikTok publish failed' });
    }
  }

  if (req.method === 'GET' && pathname.startsWith('/renders/')) {
    const rel = path.basename(pathname);
    return serveFile(res, path.join(RENDERS_DIR, rel));
  }

  if (req.method === 'GET') {
    const safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const target = path.resolve(PUBLIC_DIR, safeRel);
    if (!target.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    return serveFile(res, target);
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, STUDIO_HOST, () => {
  console.log(`WE, HUMANITY Studio listening on http://127.0.0.1:${PORT}`);
  if (STUDIO_HOST !== '127.0.0.1') console.log(`On your phone (same network): ${lanUrls().join(' or ') || 'no network address found'}  (access code in Studio's phone button)`);
  if (PERFORMANCE_AUTO) {
    setTimeout(collectPerformance, 2 * 60 * 1000).unref();
    setInterval(collectPerformance, 60 * 60 * 1000).unref();
  }
});
