'use strict';

// Sends an approved story video to Instagram (Reel) or TikTok (inbox draft).
// Nothing is uploaded without a current video approval; `again` and `confirmNotPosted` never skip it.

const fs = require('fs');
const path = require('path');
const ig = require('./instagram-publisher');
const tiktok = require('./tiktok-publisher');
const {carouselApproval, readMeta, sourceHash, sha256} = require('./video/brief');
const {currentState, readState, writeState, videoPath} = require('./video/state');

const inFlight = new Set();

const MESSAGES = {
  no_video: 'There is no finished video for this story.',
  story_changed: 'The story changed after this video was made. Approve the carousel and generate the video again.',
  not_approved: 'Approve this video in Studio first.',
  file_changed: 'The video file is missing or changed after approval. Generate it again.',
};

/** Whether the video on disk is the one a person approved, for the story as it stands now. */
function videoApproval(storyId, state = currentState(storyId)) {
  const no = (reason) => ({approved: false, reason, message: MESSAGES[reason]});
  if (state?.status !== 'ready' || !state.video?.sha256) return no('no_video');
  const meta = readMeta(storyId);
  if (!carouselApproval(storyId, meta).approved || sourceHash(meta) !== state.sourceHash) return no('story_changed');
  if (state.approved !== true || state.approvedSha256 !== state.video.sha256) return no('not_approved');
  return {approved: true, reason: null, message: null};
}

function readVideo(storyId, state) {
  try {
    const data = fs.readFileSync(videoPath(storyId));
    return sha256(data) === state.video.sha256 ? data : null;
  } catch { return null; }
}

function approveVideo(storyId) {
  const state = currentState(storyId);
  const check = videoApproval(storyId, state);
  if (!check.approved && check.reason !== 'not_approved') return check;
  if (!readVideo(storyId, state)) return {approved: false, reason: 'file_changed', message: MESSAGES.file_changed};
  writeState(storyId, {...state, approved: true, approvedSha256: state.video.sha256, approvedAt: new Date().toISOString()});
  return {approved: true, reason: null, message: null};
}

function caption(storyId, state) {
  const meta = readMeta(storyId);
  const credits = (state.credits || []).filter((c) => !c.aiGenerated).map((c) => c.credit);
  const ai = [
    ...((state.credits || []).some((c) => c.aiGenerated) ? ['Some images are AI illustrations.'] : []),
    ...(state.narration ? ['Narration: AI voice.'] : []),
  ];
  const tail = [...(credits.length ? [`Image credits:\n${credits.join('\n')}`] : []), ...ai].join('\n\n');
  const text = String(meta.instagramCaption || meta.title || 'WE, HUMANITY');
  if (!tail) return text.slice(0, 2200);
  // Credits are a licence condition, so it is the story text that gives way.
  return `${text.slice(0, Math.max(0, 2198 - tail.length)).trimEnd()}\n\n${tail}`.slice(0, 2200);
}

async function postReel({storyId, state, data, mark}) {
  const token = process.env.IG_ACCESS_TOKEN || '';
  if (!token) throw new Error('Missing IG_ACCESS_TOKEN in environment or .env');
  const user = encodeURIComponent(process.env.IG_USER_ID || ig.DEFAULT_IG_USER_ID);
  const account = ig.loadServiceAccount();
  const bucket = process.env.FIREBASE_STORAGE_BUCKET || `${account.project_id}.firebasestorage.app`;
  const googleToken = await ig.getGoogleAccessToken(account);
  const objectPath = `reels/${storyId}/${state.video.sha256.slice(0, 16)}.mp4`;
  const url = await ig.uploadBufferToFirebaseStorage({accessToken: googleToken, bucket, objectPath, contentType: 'video/mp4', buffer: data});
  try {
    const container = await ig.graphPost(`/${user}/media`, {media_type: 'REELS', video_url: url, caption: caption(storyId, state), share_to_feed: true, access_token: token});
    await ig.waitForContainerReady(container.id, token, 60, module.exports.POLL_MS);
    mark('publishing'); // from here a lost reply may still mean the Reel is live
    let published;
    try {
      published = await ig.graphPost(`/${user}/media_publish`, {creation_id: container.id, access_token: token}, {retry: false});
    } catch (err) {
      if (!err.rejected) err.unknown = true;
      throw err;
    }
    let permalink = null;
    try {
      const res = await ig.netFetch(`${ig.GRAPH_API_BASE}/${encodeURIComponent(published.id)}?fields=permalink&access_token=${encodeURIComponent(token)}`);
      permalink = (await res.json()).permalink || null;
    } catch { /* the Reel is posted; the link is optional */ }
    return {id: published.id, permalink};
  } finally {
    await ig.deleteFromFirebaseStorage({accessToken: googleToken, bucket, objectPath}).catch(() => undefined);
  }
}

async function postTikTokDraft({data, mark}) {
  if (data.length > 64 * 1024 * 1024) throw new Error('The video is larger than TikTok accepts in one upload (64 MB).');
  const token = await tiktok.getValidTikTokAccessToken();
  // The inbox endpoint only creates a draft; it cannot post publicly, whatever TIKTOK_POST_MODE is.
  const res = await ig.netFetch(`${tiktok.TIKTOK_API_BASE}/post/publish/inbox/video/init/`, {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8'},
    body: JSON.stringify({source_info: {source: 'FILE_UPLOAD', video_size: data.length, chunk_size: data.length, total_chunk_count: 1}}),
  });
  const init = await res.json().catch(() => ({}));
  if (!res.ok || (init.error && init.error.code !== 'ok') || !init.data?.publish_id || !init.data.upload_url) {
    throw new Error(`TikTok refused the draft: ${init.error?.message || res.status}`);
  }
  mark('publishing');
  try {
    const upload = await fetch(init.data.upload_url, {
      method: 'PUT',
      headers: {'Content-Type': 'video/mp4', 'Content-Length': String(data.length), 'Content-Range': `bytes 0-${data.length - 1}/${data.length}`},
      body: data,
    });
    if (!upload.ok) throw Object.assign(new Error(`TikTok upload failed (${upload.status}).`), {definite: upload.status < 500});
  } catch (err) {
    if (!err.definite) err.unknown = true;
    throw err;
  }
  let status;
  try { status = await tiktok.pollTikTokStatus(init.data.publish_id, token); } catch (err) {
    if (!/^TikTok publish failed/.test(err.message)) err.unknown = true;
    throw err;
  }
  return {id: init.data.publish_id, tiktokStatus: status};
}

async function publishVideo(storyId, platform, {again = false, confirmNotPosted = false} = {}) {
  const post = {instagram: postReel, tiktok: postTikTokDraft}[platform];
  if (!post) throw new Error('Unknown platform');
  ig.loadDotEnv();
  const key = `${storyId}:${platform}`;
  if (inFlight.has(key)) return {ok: true, inProgress: true, storyId, platform};
  const state = currentState(storyId);
  const earlier = state?.publishes?.[platform];
  if (earlier?.status === 'posted' && earlier.sha256 === state.video?.sha256) return {ok: true, alreadyPublished: true, storyId, platform, ...earlier};

  const approval = videoApproval(storyId, state);
  if (!approval.approved) return {ok: false, approvalRequired: true, storyId, platform, reason: approval.reason, message: approval.message};
  if (earlier?.status === 'posted' && !again) return {ok: false, needsConfirmation: 'again', storyId, platform, message: 'An earlier version of this video was already sent. Send the new one too?'};
  if (['unknown', 'publishing'].includes(earlier?.status) && !confirmNotPosted) {
    return {ok: false, needsConfirmation: 'confirmNotPosted', storyId, platform, message: `An earlier attempt may have reached ${platform === 'tiktok' ? 'TikTok' : 'Instagram'}. Check there first; send only if it is not there.`};
  }
  const data = readVideo(storyId, state);
  if (!data) return {ok: false, approvalRequired: true, storyId, platform, reason: 'file_changed', message: MESSAGES.file_changed};

  inFlight.add(key);
  const record = (entry) => {
    const latest = readState(storyId) || state;
    writeState(storyId, {...latest, publishes: {...latest.publishes, [platform]: {sha256: state.video.sha256, at: new Date().toISOString(), ...entry}}});
  };
  try {
    const result = await post({storyId, state, data, mark: (status) => record({status})});
    record({status: 'posted', ...result});
    return {ok: true, storyId, platform, status: 'posted', ...result};
  } catch (err) {
    record({status: err.unknown ? 'unknown' : 'failed', error: String(err.message).slice(0, 400)});
    throw err;
  } finally {
    inFlight.delete(key);
  }
}

const isPublishing = (storyId) => [...inFlight].some((key) => key.startsWith(`${storyId}:`));

module.exports = {publishVideo, approveVideo, videoApproval, caption, isPublishing, POLL_MS: 10000};
