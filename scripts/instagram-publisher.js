#!/usr/bin/env node
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const RENDERS_DIR = path.join(ROOT_DIR, 'renders');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets');
const DEFAULT_IG_USER_ID = '17841414022297284';

/** The Instagram account a story posts to, from its channel. Throws when that channel has none. */
function instagramAccount(meta) {
  const channels = require('./channels');
  const id = channels.channelOf(meta);
  const { instagram } = channels.credentials(id);
  if (id === channels.DEFAULT_CHANNEL) {
    if (!instagram.token) throw new Error('Missing IG_ACCESS_TOKEN in environment or .env');
    return { userId: instagram.userId || DEFAULT_IG_USER_ID, token: instagram.token };
  }
  if (!instagram.token || !instagram.userId) throw new Error(`The account "${id}" has no Instagram connection yet. Add it in Studio's account settings.`);
  return instagram;
}
const GRAPH_API_BASE = 'https://graph.facebook.com/v21.0';

const inFlightPublishes = new Set();

/**
 * fetch that retries when the connection itself fails ("fetch failed": reset, timeout, DNS), which
 * happens now and then on this network. HTTP error replies are returned as usual, never retried here.
 * Use only for requests that are safe to send twice.
 */
async function netFetch(url, options = {}, { retries = 3, pauseMs = 2000 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, options);
    } catch (err) {
      const cause = err.cause?.code || err.cause?.message || err.message;
      if (attempt > retries) {
        throw Object.assign(new Error(`Network error reaching ${new URL(url).host} (${cause}) after ${attempt} tries.`), { network: true });
      }
      await new Promise((r) => setTimeout(r, pauseMs * attempt));
    }
  }
}

/**
 * Loads KEY=VALUE pairs from `<ROOT_DIR>/.env` into `process.env` without overwriting existing env vars.
 */
function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!Object.prototype.hasOwnProperty.call(process.env, key)) {
      process.env[key] = val;
    }
  }
}

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function loadServiceAccount() {
  const inlineJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (inlineJson) {
    return JSON.parse(inlineJson);
  }
  const configuredPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || path.join(ROOT_DIR, 'firebase-service-account.json');
  const resolved = path.isAbsolute(configuredPath) ? configuredPath : path.resolve(ROOT_DIR, configuredPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(
      `Firebase service account JSON not found at ${resolved}. Download it from Firebase Console (Project Settings -> Service accounts) and set FIREBASE_SERVICE_ACCOUNT_PATH or save it as firebase-service-account.json.`
    );
  }
  return JSON.parse(fs.readFileSync(resolved, 'utf8'));
}

async function getGoogleAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: serviceAccount.client_email,
      scope: 'https://www.googleapis.com/auth/devstorage.read_write',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  );
  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = signer
    .sign(serviceAccount.private_key, 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const res = await netFetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`Google OAuth token exchange failed: ${data.error_description || data.error || res.status}`);
  }
  return data.access_token;
}

/**
 * Uploads a local PNG/JPEG buffer to Firebase Storage via the GCS JSON multipart upload API
 * with a `firebaseStorageDownloadTokens` UUID and returns its public HTTPS download URL.
 */
async function uploadBufferToFirebaseStorage({ accessToken, bucket, objectPath, contentType, buffer }) {
  const downloadToken = crypto.randomUUID();
  const boundary = `----whBoundary${crypto.randomBytes(12).toString('hex')}`;
  const metadataJson = JSON.stringify({
    name: objectPath,
    contentType,
    metadata: {
      firebaseStorageDownloadTokens: downloadToken,
    },
  });

  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataJson}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const body = Buffer.concat([head, buffer, tail]);

  const uploadUrl = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=multipart`;
  const res = await netFetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
      'Content-Length': String(body.length),
    },
    body,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Firebase Storage upload failed (${res.status}): ${payload.error?.message || JSON.stringify(payload)}`);
  }

  return `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}?alt=media&token=${downloadToken}`;
}

async function deleteFromFirebaseStorage({ accessToken, bucket, objectPath }) {
  const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}`;
  await netFetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

function getPrivateAssetObjectPath(assetId) {
  const id = String(assetId || '');
  if (!/^rec[A-Za-z0-9]{10,20}$/.test(id)) {
    throw new Error('Invalid Airtable Asset record ID');
  }
  return `assets/${id}/image`;
}

async function getPrivateAssetObjectMetadata({ accessToken, bucket, objectPath }) {
  const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}`;
  const res = await netFetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Firebase Storage metadata lookup failed (${res.status}): ${payload.error?.message || 'Unknown error'}`);
  }
  return payload;
}

/**
 * Store a private workflow asset without creating a Firebase download token.
 * The Airtable Asset record ID is part of the object path, so an upload retry
 * is idempotent: an identical object is accepted, while different bytes are
 * never silently written over an existing Asset.
 */
async function uploadPrivateAssetToFirebaseStorage({
  accessToken,
  bucket,
  assetId,
  storyId,
  slideIndex,
  filename,
  contentType,
  buffer,
}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Firebase Storage upload requires a non-empty Buffer');
  }
  const objectPath = getPrivateAssetObjectPath(assetId);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const safeFilename = path.basename(String(filename || 'image'));
  const metadataJson = JSON.stringify({
    name: objectPath,
    contentType,
    metadata: {
      assetId: String(assetId),
      storyId: String(storyId || ''),
      slideIndex: String(slideIndex || ''),
      filename: safeFilename,
      sha256,
      storageProvider: 'firebase-storage',
    },
  });
  const boundary = `----whPrivateBoundary${crypto.randomBytes(12).toString('hex')}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataJson}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const body = Buffer.concat([head, buffer, tail]);
  const uploadUrl = new URL(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o`);
  uploadUrl.searchParams.set('uploadType', 'multipart');
  uploadUrl.searchParams.set('ifGenerationMatch', '0');

  const res = await netFetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
      'Content-Length': String(body.length),
    },
    body,
  });
  const payload = await res.json().catch(() => ({}));
  if (res.status === 412) {
    const existing = await getPrivateAssetObjectMetadata({ accessToken, bucket, objectPath });
    if (existing?.metadata?.sha256 === sha256) {
      return {
        assetId: String(assetId),
        objectPath,
        sha256,
        size: Number(existing.size || buffer.length),
        contentType: existing.contentType || contentType,
        generation: existing.generation || null,
        alreadyPresent: true,
      };
    }
    throw new Error('A different Firebase Storage object already exists for this Asset; refusing to overwrite it');
  }
  if (!res.ok) {
    throw new Error(`Firebase Storage private upload failed (${res.status}): ${payload.error?.message || 'Unknown error'}`);
  }
  return {
    assetId: String(assetId),
    objectPath,
    sha256,
    size: Number(payload.size || buffer.length),
    contentType: payload.contentType || contentType,
    generation: payload.generation || null,
    alreadyPresent: false,
  };
}

async function downloadPrivateAssetFromFirebaseStorage({ accessToken, bucket, assetId }) {
  const objectPath = getPrivateAssetObjectPath(assetId);
  const url = `https://storage.googleapis.com/download/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}?alt=media`;
  const res = await netFetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) {
    const err = new Error(`Firebase Storage image not found for Asset ${assetId}`);
    err.statusCode = 404;
    throw err;
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Firebase Storage download failed (${res.status}): ${detail.slice(0, 300) || 'Unknown error'}`);
  }
  return {
    buffer: Buffer.from(await res.arrayBuffer()),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
    size: Number(res.headers.get('content-length') || 0),
    objectPath,
  };
}

function getPrivateStorySlideObjectPath(storyId, runId, slideIndex) {
  const story = String(storyId || '');
  const run = String(runId || '');
  const index = Number(slideIndex);
  if (!/^rec[A-Za-z0-9]{10,20}$/.test(story)) throw new Error('Invalid Airtable Story record ID');
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(run)) throw new Error('Invalid Firebase image run ID');
  if (!Number.isInteger(index) || index < 1 || index > 7) throw new Error('Slide Index must be between 1 and 7');
  return `stories/${story}/runs/${run}/slides/${index}/image`;
}

function getPrivateStoryManifestObjectPath(storyId) {
  const story = String(storyId || '');
  if (!/^rec[A-Za-z0-9]{10,20}$/.test(story)) throw new Error('Invalid Airtable Story record ID');
  return `stories/${story}/manifest.json`;
}

function isAllowedPrivateStorageObjectPath(objectPath) {
  const value = String(objectPath || '');
  return /^stories\/rec[A-Za-z0-9]{10,20}\/runs\/[A-Za-z0-9_-]{8,80}\/slides\/[1-7]\/image$/.test(value)
    || /^stories\/rec[A-Za-z0-9]{10,20}\/manifest\.json$/.test(value);
}

async function getPrivateStorageObjectMetadata({ accessToken, bucket, objectPath }) {
  if (!isAllowedPrivateStorageObjectPath(objectPath)) throw new Error('Invalid private Firebase Storage object path');
  const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}`;
  const res = await netFetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (res.status === 404) return null;
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Firebase Storage object lookup failed (${res.status}): ${payload.error?.message || 'Unknown error'}`);
  }
  return payload;
}

async function uploadPrivateStorageObject({
  accessToken,
  bucket,
  objectPath,
  contentType,
  buffer,
  metadata = {},
  overwrite = false,
}) {
  if (!isAllowedPrivateStorageObjectPath(objectPath)) throw new Error('Invalid private Firebase Storage object path');
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new Error('Firebase Storage upload requires a non-empty Buffer');
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const customMetadata = Object.fromEntries(
    Object.entries(metadata).map(([key, value]) => [key, String(value)])
  );
  customMetadata.sha256 = sha256;
  const boundary = `----whManifestBoundary${crypto.randomBytes(12).toString('hex')}`;
  const metadataJson = JSON.stringify({ name: objectPath, contentType, metadata: customMetadata });
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataJson}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const body = Buffer.concat([head, buffer, tail]);
  const uploadUrl = new URL(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o`);
  uploadUrl.searchParams.set('uploadType', 'multipart');
  if (!overwrite) uploadUrl.searchParams.set('ifGenerationMatch', '0');

  const res = await netFetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
      'Content-Length': String(body.length),
    },
    body,
  });
  const payload = await res.json().catch(() => ({}));
  if (res.status === 412 && !overwrite) {
    const existing = await getPrivateStorageObjectMetadata({ accessToken, bucket, objectPath });
    if (existing?.metadata?.sha256 === sha256) {
      return {
        objectPath,
        sha256,
        size: Number(existing.size || buffer.length),
        contentType: existing.contentType || contentType,
        generation: existing.generation || null,
        alreadyPresent: true,
      };
    }
    throw new Error('A different Firebase Storage object already exists at this path; refusing to overwrite it');
  }
  if (!res.ok) {
    throw new Error(`Firebase Storage upload failed (${res.status}): ${payload.error?.message || 'Unknown error'}`);
  }
  return {
    objectPath,
    sha256,
    size: Number(payload.size || buffer.length),
    contentType: payload.contentType || contentType,
    generation: payload.generation || null,
    alreadyPresent: false,
  };
}

async function downloadPrivateStorageObject({ accessToken, bucket, objectPath }) {
  if (!isAllowedPrivateStorageObjectPath(objectPath)) throw new Error('Invalid private Firebase Storage object path');
  const url = `https://storage.googleapis.com/download/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}?alt=media`;
  const res = await netFetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (res.status === 404) {
    const err = new Error('Firebase Storage object not found');
    err.statusCode = 404;
    throw err;
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Firebase Storage download failed (${res.status}): ${detail.slice(0, 300) || 'Unknown error'}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  return {
    buffer,
    contentType: res.headers.get('content-type') || 'application/octet-stream',
    size: buffer.length,
    objectPath,
  };
}

function getSlideFiles(storyId) {
  if (!fs.existsSync(RENDERS_DIR)) return [];
  const prefix = `${storyId}_slide_`;
  const files = fs
    .readdirSync(RENDERS_DIR)
    .filter((f) => f.startsWith(prefix) && /\.(png|jpe?g)$/i.test(f))
    .map((f) => {
      const m = f.match(/_slide_(\d+)\.(png|jpe?g)$/i);
      return { filename: f, slideIndex: Number(m[1]), ext: m[2].toLowerCase() };
    })
    .sort((a, b) => a.slideIndex - b.slideIndex);
  return files;
}

/** `retry: false` for media_publish: if its reply is lost, the post may already be live. */
async function graphPost(endpoint, bodyObj, { retry = true } = {}) {
  const request = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bodyObj),
  };
  const res = retry ? await netFetch(`${GRAPH_API_BASE}${endpoint}`, request) : await fetch(`${GRAPH_API_BASE}${endpoint}`, request);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    // `rejected` means Instagram answered and refused, so nothing was created by this call.
    throw Object.assign(new Error(`Instagram API error on ${endpoint}: ${data.error?.message || res.status}`), {
      rejected: Boolean(data.error) && res.status < 500,
    });
  }
  return data;
}

async function waitForContainerReady(containerId, accessToken, maxAttempts = 12, intervalMs = 2000) {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await netFetch(
      `${GRAPH_API_BASE}/${encodeURIComponent(containerId)}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`
    );
    const data = await res.json().catch(() => ({}));
    if (data.status_code === 'FINISHED') return;
    if (data.status_code === 'ERROR' || data.status_code === 'EXPIRED') {
      throw new Error(`Instagram media container ${containerId} failed: ${data.status || data.status_code}`);
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for Instagram container ${containerId} to finish processing.`);
}

function readStoryMeta(storyId) {
  const metaPath = path.join(RENDERS_DIR, `${storyId}.meta.json`);
  let meta = {};
  if (fs.existsSync(metaPath)) {
    try {
      meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {}
  }
  return { metaPath, meta };
}

/**
 * Decides whether a human approval covers the slides as they exist now. Re-rendering a
 * slide after approval makes the approval stale, because nobody has reviewed that version.
 * Anything missing or unreadable counts as not approved.
 */
function getApprovalState(meta, slideMtimesMs) {
  if (!meta || meta.approved !== true) return { approved: false, reason: 'not_approved' };
  const approvedAtMs = Date.parse(meta.approvedAt || '');
  const mtimes = Array.isArray(slideMtimesMs) ? slideMtimesMs : [];
  if (!Number.isFinite(approvedAtMs) || !mtimes.length) return { approved: false, reason: 'not_approved' };
  if (!mtimes.every((mtimeMs) => Number.isFinite(mtimeMs) && mtimeMs <= approvedAtMs)) {
    return { approved: false, reason: 'changed_since_approval' };
  }
  return { approved: true, reason: null };
}

const APPROVAL_MESSAGES = {
  not_approved: 'Not published: approve this story in Studio first.',
  changed_since_approval: 'Not published: the slides changed after approval. Review and approve them again in Studio.',
};

/**
 * Uploads rendered slides for `storyId` to Firebase Storage and publishes them as an
 * Instagram Carousel via the Meta Graph API. Idempotent unless `force` is true.
 * Requires a current human approval; `force` does not bypass it. Without one, nothing is
 * uploaded and the result has `approvalRequired: true`, so WF4 can finish normally.
 */
async function publishStoryToInstagram(rawStoryId, options = {}) {
  loadDotEnv();
  const storyId = String(rawStoryId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!storyId) throw new Error('Invalid storyId');

  const { force = false } = options;
  const { metaPath, meta } = readStoryMeta(storyId);

  if (!force && meta.instagramPublished && meta.instagramMediaId) {
    return {
      ok: true,
      alreadyPublished: true,
      storyId,
      mediaId: meta.instagramMediaId,
      permalink: meta.instagramPermalink || null,
      publishedAt: meta.instagramPublishedAt || null,
      slideUrls: meta.firebaseSlideUrls || [],
    };
  }

  const slides = getSlideFiles(storyId);
  const approval = getApprovalState(
    meta,
    slides.map((slide) => fs.statSync(path.join(RENDERS_DIR, slide.filename)).mtimeMs)
  );
  if (!approval.approved) {
    return {
      ok: false,
      published: false,
      approvalRequired: true,
      reason: approval.reason,
      message: APPROVAL_MESSAGES[approval.reason],
      storyId,
    };
  }

  if (inFlightPublishes.has(storyId)) {
    return { ok: true, inProgress: true, storyId };
  }

  inFlightPublishes.add(storyId);
  try {
    // The story's own account; an added account never falls back to WE, HUMANITY's.
    const account = instagramAccount(meta);
    const igAccessToken = account.token;
    const igUserId = account.userId;

    if (slides.length < 2) {
      throw new Error(`Instagram carousels require at least 2 rendered PNG/JPEG slides (found ${slides.length} for ${storyId}).`);
    }

    const serviceAccount = loadServiceAccount();
    const bucket = process.env.FIREBASE_STORAGE_BUCKET || `${serviceAccount.project_id}.firebasestorage.app`;
    const googleToken = await getGoogleAccessToken(serviceAccount);

    const slideUrls = [];
    const uploadedPaths = [];
    for (const slide of slides) {
      const filePath = path.join(RENDERS_DIR, slide.filename);
      const buffer = fs.readFileSync(filePath);
      const contentType = slide.ext === 'png' ? 'image/png' : 'image/jpeg';
      const objectPath = `carousels/${storyId}/${slide.filename}`;
      const publicUrl = await uploadBufferToFirebaseStorage({
        accessToken: googleToken,
        bucket,
        objectPath,
        contentType,
        buffer,
      });
      slideUrls.push(publicUrl);
      uploadedPaths.push(objectPath);
    }

    // Step 1: Create child containers for each slide
    const childIds = [];
    for (const imageUrl of slideUrls) {
      const child = await graphPost(`/${encodeURIComponent(igUserId)}/media`, {
        image_url: imageUrl,
        is_carousel_item: true,
        access_token: igAccessToken,
      });
      childIds.push(child.id);
    }

    for (const childId of childIds) {
      await waitForContainerReady(childId, igAccessToken);
    }

    // Step 2: Create parent carousel container
    const caption = String(meta.instagramCaption || meta.title || 'WE, HUMANITY').slice(0, 2200);
    const parent = await graphPost(`/${encodeURIComponent(igUserId)}/media`, {
      media_type: 'CAROUSEL',
      children: childIds,
      caption,
      access_token: igAccessToken,
    });
    await waitForContainerReady(parent.id, igAccessToken);

    // Step 3: Publish carousel
    const published = await graphPost(`/${encodeURIComponent(igUserId)}/media_publish`, {
      creation_id: parent.id,
      access_token: igAccessToken,
    }, { retry: false });

    // Clean up temporary Firebase Storage objects now that Meta has ingested the carousel
    await Promise.allSettled(
      uploadedPaths.map((objectPath) =>
        deleteFromFirebaseStorage({ accessToken: googleToken, bucket, objectPath })
      )
    );

    // Clean up temporary per-story raw assets in assets/ (preserves logo/shared files)
    if (fs.existsSync(ASSETS_DIR)) {
      for (const file of fs.readdirSync(ASSETS_DIR)) {
        if (file.startsWith(`${storyId}_slide_`)) {
          try { fs.unlinkSync(path.join(ASSETS_DIR, file)); } catch {}
        }
      }
    }

    let permalink = null;
    try {
      const permRes = await netFetch(
        `${GRAPH_API_BASE}/${encodeURIComponent(published.id)}?fields=permalink&access_token=${encodeURIComponent(igAccessToken)}`
      );
      const permData = await permRes.json().catch(() => ({}));
      if (permData.permalink) permalink = permData.permalink;
    } catch {}

    const publishedAt = new Date().toISOString();
    meta.instagramPublished = true;
    meta.instagramMediaId = published.id;
    meta.instagramPermalink = permalink;
    meta.instagramPublishedAt = publishedAt;
    meta.firebaseSlideUrls = slideUrls;
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');

    const pat = process.env.AIRTABLE_PAT || process.env.AIRTABLE_API_KEY || '';
    if (pat) {
      try {
        await fetch(`https://api.airtable.com/v0/appgMOSrdu95bw0nf/tblPgv6MsUEMNnvCn/${encodeURIComponent(storyId)}`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${pat}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: { Status: 'Published' } }),
        });
      } catch {}
    }

    return {
      ok: true,
      alreadyPublished: false,
      storyId,
      mediaId: published.id,
      permalink,
      publishedAt,
      slideUrls,
    };
  } finally {
    inFlightPublishes.delete(storyId);
  }
}

module.exports = {
  loadDotEnv,
  loadServiceAccount,
  getGoogleAccessToken,
  uploadBufferToFirebaseStorage,
  deleteFromFirebaseStorage,
  getPrivateAssetObjectPath,
  uploadPrivateAssetToFirebaseStorage,
  downloadPrivateAssetFromFirebaseStorage,
  getPrivateStorySlideObjectPath,
  getPrivateStoryManifestObjectPath,
  isAllowedPrivateStorageObjectPath,
  getPrivateStorageObjectMetadata,
  uploadPrivateStorageObject,
  downloadPrivateStorageObject,
  getApprovalState,
  graphPost,
  netFetch,
  waitForContainerReady,
  publishStoryToInstagram,
  DEFAULT_IG_USER_ID,
  instagramAccount,
  GRAPH_API_BASE,
};
