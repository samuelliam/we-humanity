'use strict';

const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const RENDERS_DIR = process.env.VIDEO_RENDERS_DIR || path.join(ROOT_DIR, 'renders');
const STORY_ID = /^rec[A-Za-z0-9]{10,20}$/;

const statePath = (storyId) => path.join(RENDERS_DIR, `${storyId}.video.json`);
const videoPath = (storyId) => path.join(RENDERS_DIR, `${storyId}_video.mp4`);
const posterPath = (storyId) => path.join(RENDERS_DIR, `${storyId}_video.jpg`);
const scenePath = (storyId) => path.join(RENDERS_DIR, `${storyId}_video.Scene.tsx`);

function readState(storyId) {
  try { return JSON.parse(fs.readFileSync(statePath(storyId), 'utf8')); } catch { return null; }
}

/** Replace the file in one step so a reader never sees half a file. */
function writeState(storyId, state) {
  const tmp = `${statePath(storyId)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, statePath(storyId));
  return state;
}

function jobAlive(state) {
  if (!state?.pid || !state.jobId) return false;
  try {
    return execFileSync('/bin/ps', ['-p', String(state.pid), '-o', 'command='], {encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore']}).includes(state.jobId);
  } catch { return false; }
}

/** Reads state, and turns a "running" job whose process is gone into a failure. */
function currentState(storyId) {
  const state = readState(storyId);
  if (state?.status !== 'running' || jobAlive(state)) return state;
  // A job that has only just been started may not be visible in ps yet.
  if (Date.now() - Date.parse(state.startedAt) < 5000) return state;
  const latest = readState(storyId);
  if (latest?.status !== 'running' || latest.jobId !== state.jobId) return latest;
  return writeState(storyId, {...latest, status: 'failed', finishedAt: new Date().toISOString(), error: 'The video job stopped unexpectedly. Generate it again.'});
}

function runningJob() {
  if (!fs.existsSync(RENDERS_DIR)) return null;
  for (const file of fs.readdirSync(RENDERS_DIR)) {
    const m = file.match(/^(rec[A-Za-z0-9]{10,20})\.video\.json$/);
    if (m && currentState(m[1])?.status === 'running') return m[1];
  }
  return null;
}

module.exports = {ROOT_DIR, RENDERS_DIR, STORY_ID, statePath, videoPath, posterPath, scenePath, readState, writeState, jobAlive, currentState, runningJob};
