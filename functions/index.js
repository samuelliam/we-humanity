'use strict';

const { onRequest } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getStorage } = require('firebase-admin/storage');

initializeApp();

const MEDIA_PATH = /^\/tiktok-media\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_.-]+\.(?:png|jpe?g))$/i;

exports.tiktokMedia = onRequest({ region: 'us-central1', memory: '512MiB' }, async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.set('Allow', 'GET, HEAD');
    return res.status(405).send('Method not allowed');
  }

  const match = req.path.match(MEDIA_PATH);
  if (!match) {
    return res.status(404).send('Not found');
  }

  const [, storyId, filename] = match;
  const file = getStorage().bucket().file(`tiktok/${storyId}/${filename}`);

  try {
    const [exists] = await file.exists();
    if (!exists) {
      return res.status(404).send('Not found');
    }
    const [buffer] = await file.download();
    const contentType = /\.png$/i.test(filename) ? 'image/png' : 'image/jpeg';
    res.set('Content-Type', contentType);
    res.set('Cache-Control', 'public, max-age=300');
    return res.status(200).send(buffer);
  } catch (err) {
    console.error('tiktokMedia failed', err);
    return res.status(500).send('Media unavailable');
  }
});
