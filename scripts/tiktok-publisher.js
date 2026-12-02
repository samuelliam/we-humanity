#!/usr/bin/env node
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  netFetch,
  loadDotEnv,
  loadServiceAccount,
  getGoogleAccessToken,
  uploadBufferToFirebaseStorage,
  deleteFromFirebaseStorage,
} = require('./instagram-publisher');

const ROOT_DIR = path.resolve(__dirname, '..');
const RENDERS_DIR = path.join(ROOT_DIR, 'renders');
const TOKEN_PATH = path.join(ROOT_DIR, '.tiktok-token.json');
const TIKTOK_API_BASE = 'https://open.tiktokapis.com/v2';
const MEDIA_BASE_URL = (process.env.TIKTOK_MEDIA_BASE_URL || 'https://bywehumanity.web.app').replace(/\/+$/, '');
const POLL_ATTEMPTS = 30;

const inFlightTikTok = new Set();
const channels = require('./channels');

/** A TikTok connection. Each account has its own token file; WE, HUMANITY's is .tiktok-token.json. */
function readTikTokToken(file = TOKEN_PATH) {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function saveTikTokToken(data, file = TOKEN_PATH, clientKey = process.env.TIKTOK_CLIENT_KEY || '') {
  const saved = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    open_id: data.open_id,
    scope: data.scope,
    // Which TikTok app this sign-in belongs to, so a refresh uses the same app.
    client_key: clientKey,
    expires_at: Date.now() + Math.max(60, Number(data.expires_in || 86400) - 120) * 1000,
    updated_at: new Date().toISOString(),
  };
  fs.writeFileSync(file, JSON.stringify(saved, null, 2), { encoding: 'utf8', mode: 0o600 });
  return saved;
}

const pendingPkce = new Map();

function generatePkcePair() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

const pendingSignIn = new Map();

/**
 * Starts a sign-in through `app` (an account's own TikTok app, or WE, HUMANITY's from .env); the token is
 * saved to `tokenFile`, so each account keeps its own connection.
 */
function getTikTokAuthUrl(redirectUri, state, { tokenFile = TOKEN_PATH, app } = {}) {
  loadDotEnv();
  const use = app || { clientKey: process.env.TIKTOK_CLIENT_KEY || '', clientSecret: process.env.TIKTOK_CLIENT_SECRET || '' };
  const clientKey = use.clientKey;
  if (!clientKey) throw new Error('Missing TIKTOK_CLIENT_KEY in .env');
  const { verifier, challenge } = generatePkcePair();
  pendingPkce.set(state, verifier);
  pendingSignIn.set(state, { tokenFile, app: use, redirectUri });
  const params = new URLSearchParams({
    client_key: clientKey,
    scope: process.env.TIKTOK_SCOPES || 'user.info.basic,video.upload,video.publish',
    response_type: 'code',
    redirect_uri: redirectUri,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
}

async function exchangeTikTokCode(code, redirectUri, state) {
  loadDotEnv();
  const codeVerifier = state ? pendingPkce.get(state) : null;
  const pending = (state && pendingSignIn.get(state)) || {};
  if (state) { pendingPkce.delete(state); pendingSignIn.delete(state); }
  const tokenFile = pending.tokenFile || TOKEN_PATH;
  const clientKey = pending.app?.clientKey || process.env.TIKTOK_CLIENT_KEY || '';
  const clientSecret = pending.app?.clientSecret || process.env.TIKTOK_CLIENT_SECRET || '';
  if (pending.redirectUri) redirectUri = pending.redirectUri;
  if (!clientKey || !clientSecret) {
    throw new Error('Missing TIKTOK_CLIENT_KEY or TIKTOK_CLIENT_SECRET in .env');
  }

  const formParams = {
    client_key: clientKey,
    client_secret: clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  };
  if (codeVerifier) {
    formParams.code_verifier = codeVerifier;
  }

  const res = await fetch(`${TIKTOK_API_BASE}/oauth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(formParams),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error || !data.access_token) {
    throw new Error(`TikTok OAuth failed: ${data.error_description || data.error || res.status}`);
  }
  return saveTikTokToken(data, tokenFile, clientKey);
}

async function getValidTikTokAccessToken(file = TOKEN_PATH) {
  loadDotEnv();
  const tok = readTikTokToken(file);
  if (!tok || !tok.access_token) {
    throw new Error('TikTok is not connected for this account. Click "Connect TikTok" in the Studio first.');
  }
  if (tok.expires_at && Date.now() < tok.expires_at) {
    return tok.access_token;
  }
  if (!tok.refresh_token) return tok.access_token;

  // Refresh through the app this sign-in came from (an account's own app, or WE, HUMANITY's).
  const app = channels.tiktokAppByKey(tok.client_key);
  const clientKey = app.clientKey;
  const clientSecret = app.clientSecret;
  const res = await fetch(`${TIKTOK_API_BASE}/oauth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: tok.refresh_token,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`TikTok token refresh failed: ${data.error_description || data.error || res.status}`);
  }
  return saveTikTokToken(data, file, clientKey).access_token;
}

function getSlideFiles(storyId) {
  if (!fs.existsSync(RENDERS_DIR)) return [];
  const prefix = `${storyId}_slide_`;
  return fs
    .readdirSync(RENDERS_DIR)
    .filter((f) => f.startsWith(prefix) && /\.(png|jpe?g)$/i.test(f))
    .map((f) => {
      const m = f.match(/_slide_(\d+)\.(png|jpe?g)$/i);
      return { filename: f, slideIndex: Number(m[1]), ext: m[2].toLowerCase() };
    })
    .sort((a, b) => a.slideIndex - b.slideIndex);
}

async function pollTikTokStatus(publishId, accessToken) {
  for (let i = 0; i < POLL_ATTEMPTS; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const res = await netFetch(`${TIKTOK_API_BASE}/post/publish/status/fetch/`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({ publish_id: publishId }),
    });
    const data = await res.json().catch(() => ({}));
    const status = data?.data?.status;
    if (status === 'PUBLISH_COMPLETE' || status === 'SEND_TO_USER_INBOX') {
      return status;
    }
    if (status === 'FAILED') {
      throw new Error(`TikTok publish failed: ${data?.data?.fail_reason || JSON.stringify(data)}`);
    }
  }
  return 'PROCESSING';
}

async function removeTikTokMedia({ accessToken, bucket, uploadedPaths }) {
  await Promise.allSettled(
    uploadedPaths.map((objectPath) => deleteFromFirebaseStorage({ accessToken, bucket, objectPath }))
  );
}

/**
 * Uploads rendered slides to Firebase Storage, serves them from the verified
 * https://bywehumanity.web.app/tiktok-media/ path (see functions/index.js), and pushes a
 * Photo Carousel to TikTok (defaults to MEDIA_UPLOAD / Inbox Drafts; set TIKTOK_POST_MODE=DIRECT_POST for direct publish).
 */
async function publishStoryToTikTok(rawStoryId, options = {}) {
  loadDotEnv();
  const storyId = String(rawStoryId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!storyId) throw new Error('Invalid storyId');

  const { force = false } = options;
  const metaPath = path.join(RENDERS_DIR, `${storyId}.meta.json`);
  let meta = {};
  if (fs.existsSync(metaPath)) {
    try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {}
  }

  if (!force && meta.tiktokPublishId && (meta.tiktokPublished || meta.tiktokStatus === 'PROCESSING')) {
    return {
      ok: true,
      alreadyPublished: Boolean(meta.tiktokPublished),
      pending: !meta.tiktokPublished,
      storyId,
      publishId: meta.tiktokPublishId,
      status: meta.tiktokStatus || 'SENT',
      publishedAt: meta.tiktokPublishedAt || null,
    };
  }

  if (inFlightTikTok.has(storyId)) {
    return { ok: true, inProgress: true, storyId };
  }

  inFlightTikTok.add(storyId);
  let accessToken = null;
  let googleToken = null;
  let bucket = null;
  const uploadedPaths = [];
  try {
    accessToken = await getValidTikTokAccessToken(channels.credentials(channels.channelOf(meta)).tiktokTokenFile);
    const slides = getSlideFiles(storyId);
    if (slides.length < 2) {
      throw new Error(`TikTok carousels require at least 2 slides (found ${slides.length}).`);
    }

    const serviceAccount = loadServiceAccount();
    bucket = process.env.FIREBASE_STORAGE_BUCKET || `${serviceAccount.project_id}.firebasestorage.app`;
    googleToken = await getGoogleAccessToken(serviceAccount);

    const slideUrls = [];
    const jpegDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-tiktok-'));
    try {
      for (const slide of slides) {
        const jpegName = `${storyId}_slide_${slide.slideIndex}.jpg`;
        const jpegPath = path.join(jpegDir, jpegName);
        execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', path.join(RENDERS_DIR, slide.filename), '--out', jpegPath], { stdio: 'ignore' });
        const buffer = fs.readFileSync(jpegPath);
        const objectPath = `tiktok/${storyId}/${jpegName}`;
        await uploadBufferToFirebaseStorage({
          accessToken: googleToken,
          bucket,
          objectPath,
          contentType: 'image/jpeg',
          buffer,
        });
        uploadedPaths.push(objectPath);
        slideUrls.push(`${MEDIA_BASE_URL}/tiktok-media/${storyId}/${jpegName}`);
      }
    } finally {
      fs.rmSync(jpegDir, { recursive: true, force: true });
    }

    const postMode = (process.env.TIKTOK_POST_MODE || 'MEDIA_UPLOAD').toUpperCase();
    const title = String(meta.title || 'WE, HUMANITY').slice(0, 90);
    const description = String(meta.instagramCaption || meta.title || 'WE, HUMANITY').slice(0, 4000);

    const body = {
      post_info: {
        title,
        description,
        ...(postMode === 'DIRECT_POST'
          ? { privacy_level: process.env.TIKTOK_PRIVACY_LEVEL || 'SELF_ONLY', disable_comment: false, auto_add_music: true }
          : {}),
      },
      source_info: {
        source: 'PULL_FROM_URL',
        photo_cover_index: 0,
        photo_images: slideUrls,
      },
      post_mode: postMode,
      media_type: 'PHOTO',
    };

    const initRes = await fetch(`${TIKTOK_API_BASE}/post/publish/content/init/`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify(body),
    });
    const initData = await initRes.json().catch(() => ({}));
    if (!initRes.ok || (initData.error && initData.error.code !== 'ok') || !initData.data?.publish_id) {
      throw new Error(`TikTok init failed: ${initData.error?.message || JSON.stringify(initData)}`);
    }

    const publishId = initData.data.publish_id;
    const finalStatus = await pollTikTokStatus(publishId, accessToken);

    if (finalStatus !== 'PROCESSING') {
      await removeTikTokMedia({ accessToken: googleToken, bucket, uploadedPaths });
    }

    const publishedAt = new Date().toISOString();
    meta.tiktokPublished = finalStatus !== 'PROCESSING';
    meta.tiktokPublishId = publishId;
    meta.tiktokStatus = finalStatus;
    meta.tiktokPublishedAt = publishedAt;
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');

    return {
      ok: true,
      alreadyPublished: false,
      pending: finalStatus === 'PROCESSING',
      storyId,
      publishId,
      status: finalStatus,
      postMode,
      publishedAt,
    };
  } catch (err) {
    if (googleToken && bucket && uploadedPaths.length) {
      await removeTikTokMedia({ accessToken: googleToken, bucket, uploadedPaths });
    }
    throw err;
  } finally {
    inFlightTikTok.delete(storyId);
  }
}

module.exports = {
  getTikTokAuthUrl,
  exchangeTikTokCode,
  readTikTokToken,
  publishStoryToTikTok,
  getValidTikTokAccessToken,
  pollTikTokStatus,
  TIKTOK_API_BASE,
};
