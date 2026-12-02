'use strict';

// Starts video/reels/runner/render.mjs for a prepared folder, inside the render sandbox.

const fs = require('fs');
const os = require('os');
const path = require('path');
const {spawn, execFileSync} = require('child_process');
const {REELS_DIR} = require('./check');

const FFPROBE = process.env.FFPROBE_BIN || '/opt/homebrew/bin/ffprobe';
const FFMPEG = process.env.FFMPEG_BIN || '/opt/homebrew/bin/ffmpeg';

const CHROME_SOURCE = path.join(REELS_DIR, 'node_modules', '.remotion', 'chrome-headless-shell');
const CHROME_HOME = path.join(os.homedir(), 'Library', 'Caches', 'we-humanity', 'chrome-headless-shell');

/**
 * Chrome must run from outside ~/Documents. macOS protects that folder, and Chrome's helper processes
 * count as their own app, so at times they are refused their own files and abort at start-up
 * (InitializeICU), which Remotion reports as "Target closed". A copy in ~/Library/Caches avoids it.
 * Returns the Chrome to use, or null to let Remotion find its own (e.g. not yet downloaded).
 */
function chromeOutsideDocuments({source = CHROME_SOURCE, home = CHROME_HOME} = {}) {
  let version;
  try { version = fs.readdirSync(source).filter((v) => !v.startsWith('.')).sort().pop(); } catch { return null; }
  if (!version) return null;
  const relative = path.join(version, 'mac-arm64', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell');
  if (!fs.existsSync(path.join(source, relative))) return null;
  const target = path.join(home, relative);
  if (!fs.existsSync(path.join(home, version, '.complete'))) {
    fs.rmSync(path.join(home, version), {recursive: true, force: true});
    fs.mkdirSync(home, {recursive: true});
    execFileSync('/usr/bin/ditto', [path.join(source, version), path.join(home, version)], {timeout: 120000});
    fs.writeFileSync(path.join(home, version, '.complete'), '');
  }
  return target;
}

function render(dir, mode, {onEvent = () => undefined, onSpawn, timeoutMs = 10 * 60 * 1000} = {}) {
  return new Promise((resolve, reject) => {
    let chrome = null;
    try { chrome = chromeOutsideDocuments(); } catch { /* fall back to Remotion's own copy */ }
    const child = spawn('/usr/bin/sandbox-exec', [
      '-D', `USER_HOME=${os.homedir()}`, '-D', `REELS_DIR=${REELS_DIR}`, '-D', `CHROME_DIR=${CHROME_HOME}`, '-f', path.join(REELS_DIR, 'runner', 'sandbox.sb.txt'),
      process.execPath, path.join(REELS_DIR, 'runner', 'render.mjs'), dir, mode,
    ], {cwd: REELS_DIR, env: {HOME: dir, PATH: '/usr/local/bin:/usr/bin:/bin', TMPDIR: os.tmpdir(), LANG: 'en_US.UTF-8', ...(chrome ? {BROWSER_EXECUTABLE: chrome} : {}), ...(process.env.VIDEO_RENDER_CONCURRENCY ? {VIDEO_RENDER_CONCURRENCY: process.env.VIDEO_RENDER_CONCURRENCY} : {})}, stdio: ['ignore', 'pipe', 'pipe'], detached: true});
    onSpawn?.(child);
    const events = [];
    let buffer = '';
    let stderr = '';
    const killGroup = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } };
    const timer = setTimeout(() => { events.push({type: 'error', text: 'Rendering timed out.'}); killGroup(); }, timeoutMs);
    child.stdout.on('data', (d) => {
      buffer += d;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('@@')) continue;
        try { const event = JSON.parse(line.slice(2)); events.push(event); onEvent(event); } catch { /* ignore */ }
      }
    });
    child.stderr.on('data', (d) => { if (stderr.length < 20000) stderr += d; });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      killGroup(); // no browser may outlive its render
      const error = events.find((e) => e.type === 'error');
      if (code === 0 && !error) return resolve(events);
      const err = new Error(error?.text || stderr.trim().slice(-800) || `Rendering failed (${code}).`);
      err.events = events;
      reject(err);
    });
  });
}

function probe(file) {
  const out = JSON.parse(execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt', '-show_entries', 'format=duration', '-of', 'json', file], {encoding: 'utf8', timeout: 30000}));
  const video = out.streams.find((s) => s.codec_type === 'video') || {};
  return {...video, duration: Number(out.format.duration), audio: out.streams.some((s) => s.codec_type === 'audio')};
}

function poster(file, output, second) {
  execFileSync(FFMPEG, ['-v', 'error', '-y', '-ss', String(second), '-i', file, '-frames:v', '1', '-vf', 'scale=540:-2', output], {timeout: 30000});
}

/** The browser itself died: a fault of this machine (usually memory), not of the scene's code. */
const isCrash = (message) => /target closed|browser has disconnected|navigation failed because browser|session closed|browser (?:process )?(?:crashed|exited)|page crashed|SIGABRT/i.test(String(message || ''));

/** Renders, and if the browser crashes, waits and tries once more. */
async function renderWithRetry(dir, mode, options = {}, {attempts = 2, pauseMs = 5000} = {}) {
  for (let i = 1; ; i++) {
    try {
      return await render(dir, mode, options);
    } catch (err) {
      if (!isCrash(err.message) || i >= attempts) throw Object.assign(err, {crash: isCrash(err.message)});
      await new Promise((r) => setTimeout(r, pauseMs));
    }
  }
}

module.exports = {chromeOutsideDocuments, render, renderWithRetry, isCrash, probe, poster};
