'use strict';

// Starts video/reels/runner/render.mjs for a prepared folder, inside the render sandbox.

const os = require('os');
const path = require('path');
const {spawn, execFileSync} = require('child_process');
const {REELS_DIR} = require('./check');

const FFPROBE = process.env.FFPROBE_BIN || '/opt/homebrew/bin/ffprobe';
const FFMPEG = process.env.FFMPEG_BIN || '/opt/homebrew/bin/ffmpeg';

function render(dir, mode, {onEvent = () => undefined, onSpawn, timeoutMs = 10 * 60 * 1000} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/sandbox-exec', [
      '-D', `USER_HOME=${os.homedir()}`, '-D', `REELS_DIR=${REELS_DIR}`, '-f', path.join(REELS_DIR, 'runner', 'sandbox.sb.txt'),
      process.execPath, path.join(REELS_DIR, 'runner', 'render.mjs'), dir, mode,
    ], {cwd: REELS_DIR, env: {HOME: dir, PATH: '/usr/local/bin:/usr/bin:/bin', TMPDIR: os.tmpdir(), LANG: 'en_US.UTF-8'}, stdio: ['ignore', 'pipe', 'pipe'], detached: true});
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

module.exports = {render, probe, poster};
