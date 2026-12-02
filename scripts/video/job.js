#!/usr/bin/env node
'use strict';

// One video job: brief → agent → checks → repairs → render. Studio starts this detached, so it
// survives a Studio restart; all progress is in renders/<storyId>.video.json.
// usage: node scripts/video/job.js <storyId> <jobId>

const fs = require('fs');
const os = require('os');
const path = require('path');
const {loadDotEnv} = require('../instagram-publisher');
const {checkSource, checkQa, REELS_DIR} = require('./check');
const {prepareBrief, readMeta, sameSource, sha256} = require('./brief');
const {runClaude, runOpenCode} = require('./agents');
const {renderWithRetry, isCrash, probe, poster} = require('./render');
const {narrate} = require('./voice');
const {STORY_ID, readState, writeState, videoPath, posterPath, scenePath} = require('./state');

const MAX_REPAIRS = 2;
const CRASH_MESSAGE = "Rendering crashed twice; this isn't the video's code. Press Retry render (no AI cost); if it keeps happening, check Console for chrome-headless-shell crash reports.";
const EXAMPLE = path.join(REELS_DIR, 'fixtures', 'shophouse');

const TASK = 'Read AGENT_GUIDE.md first, then brief.json, every image in previews/, kit/ and example/. Then write Scene.tsx for the story in brief.json by editing the existing placeholder file. Edit no other file.';
const repairTask = (errors) => `Your Scene.tsx failed these automatic checks. Reread AGENT_GUIDE.md where needed and fix every one by editing Scene.tsx only. Keep what already works.\n\n${errors.map((e, i) => `${i + 1}. ${e}`).join('\n')}`;

function prepareFolders(work, brief) {
  const agent = path.join(work, 'agent');
  const build = path.join(work, 'build');
  const copy = (from, to) => fs.cpSync(from, to, {recursive: true});
  copy(path.join(REELS_DIR, 'src', 'kit'), path.join(agent, 'kit'));
  copy(EXAMPLE, path.join(agent, 'example'));
  fs.copyFileSync(path.join(REELS_DIR, 'AGENT_GUIDE.md'), path.join(agent, 'AGENT_GUIDE.md'));
  fs.writeFileSync(path.join(agent, 'brief.json'), JSON.stringify(brief, null, 1));
  fs.writeFileSync(path.join(agent, 'Scene.tsx'), "import type {Chapter} from './kit';\n\nexport const chapters: Chapter[] = [];\n");
  copy(path.join(REELS_DIR, 'src'), path.join(build, 'src'));
  fs.writeFileSync(path.join(build, 'src', 'brief.json'), JSON.stringify(brief));
  for (const f of ['tsconfig.json', 'package.json']) fs.copyFileSync(path.join(REELS_DIR, f), path.join(build, f));
  fs.symlinkSync(path.join(REELS_DIR, 'node_modules'), path.join(build, 'node_modules'));
  return {agent, build};
}

/** Returns the problems with the agent's scene, plus what a reviewer should look at. */
async function examine({agent, build, brief, onSpawn, draw = renderWithRetry}) {
  const scene = path.join(agent, 'Scene.tsx');
  if (fs.lstatSync(scene).isSymbolicLink()) return {errors: ['Scene.tsx must be a plain file.'], source: ''};
  const source = fs.readFileSync(scene, 'utf8');
  // Security rules first: nothing is copied into the build folder until they pass.
  const minSeconds = Object.fromEntries(brief.slides.map((s) => [s.index, s.narration?.minSeconds || 0]));
  const unsafe = checkSource(source, {slideCount: brief.slides.length, minSeconds});
  if (unsafe.length) return {errors: unsafe, source};
  fs.writeFileSync(path.join(build, 'src', 'Scene.tsx'), source);
  const typed = checkSource(source, {slideCount: brief.slides.length, projectDir: build, minSeconds});
  if (typed.length) return {errors: typed, source};
  try {
    const events = await draw(build, 'qa', {onSpawn});
    const frames = JSON.parse(fs.readFileSync(events.find((e) => e.type === 'qa').file, 'utf8'));
    const seconds = [...source.slice(source.indexOf('export const chapters')).matchAll(/seconds:\s*([\d.]+)/g)].map((m) => Math.round(Number(m[1]) * 30));
    return {...checkQa(frames, brief, seconds), source};
  } catch (err) {
    if (err.crash || isCrash(err.message)) throw Object.assign(new Error(CRASH_MESSAGE), {renderCrashed: true, detail: String(err.message).slice(0, 1500)});
    return {errors: [`The video failed to render: ${err.message.split('\n')[0].slice(0, 500)}`], source};
  }
}

async function runJob(storyId, jobId, deps = {}) {
  const claude = deps.runClaude || runClaude;
  const openCode = deps.runOpenCode || runOpenCode;
  const prepare = deps.prepareBrief || prepareBrief;
  const speak = deps.narrate || narrate;
  const inspect = deps.examine || examine;
  const draw = deps.render || renderWithRetry;
  const work = path.join(fs.realpathSync(os.tmpdir()), 'wehumanity-reels', jobId);
  let child = null;
  let childIsGroup = false;
  let stopping = false;
  const onSpawn = (c, group) => { child = c; childIsGroup = Boolean(group); if (stopping) kill(); };
  const kill = () => { if (!child) return; try { process.kill(childIsGroup ? -child.pid : child.pid, 'SIGKILL'); } catch { /* gone */ } };
  const update = (patch) => {
    const state = readState(storyId);
    if (!state || state.jobId !== jobId) throw Object.assign(new Error('superseded'), {superseded: true});
    return writeState(storyId, {...state, ...patch});
  };
  const onTerm = () => { stopping = true; kill(); };
  process.on('SIGTERM', onTerm);
  const halt = () => { if (stopping) throw Object.assign(new Error('Stopped by you.'), {stopped: true}); };

  try {
    update({pid: process.pid, stage: 'Collecting the approved story'});
    const publicDir = path.join(work, 'build', 'public');
    const previewDir = path.join(work, 'agent', 'previews');
    for (const dir of [publicDir, previewDir]) fs.mkdirSync(dir, {recursive: true});
    const {brief, sourceHash: source} = await prepare(storyId, {publicDir, previewDir});
    update({stage: 'Recording the narration'});
    const voice = await speak(brief.slides, {
      publicDir,
      outro: brief.brand?.outro,
      voice: brief.brand?.voice,
      style: brief.brand?.voiceStyle,
      onClip: (n) => update({stage: `Recording the narration (${n} new clip${n === 1 ? '' : 's'})`}),
      onWait: (s) => update({stage: `Waiting ${s}s for Gemini's rate limit (narration)`}),
    });
    halt();
    if (voice) for (const s of brief.slides) s.narration = voice.slides.find((v) => v.index === s.index).narration;
    update({narration: voice ? {voice: voice.voice, model: voice.model, newClips: voice.newClips} : null});
    const {agent, build} = prepareFolders(work, brief);
    update({sourceHash: source, title: brief.title, credits: brief.slides.map((s) => ({slide: s.index, aiGenerated: s.image.aiGenerated, credit: s.image.aiGenerated ? 'AI illustration' : s.image.credit}))});
    const attempts = [];
    let useBackup = false;
    let result = null;
    // Retrying after a crash: check the scene that was already written before paying an agent again.
    if (deps.reuseScene) {
      fs.writeFileSync(path.join(agent, 'Scene.tsx'), deps.reuseScene);
      update({stage: 'Checking the saved video (no AI cost)', attempts});
      result = await inspect({agent, build, brief, onSpawn: (c) => onSpawn(c, true)});
      halt();
      attempts.push({round: 'saved scene', agent: 'none', model: null, costUsd: 0, error: null, checks: result.errors});
      update({attempts});
    }
    for (let round = deps.reuseScene ? 1 : 0; round <= MAX_REPAIRS && !(result && !result.errors.length); round++) {
      halt();
      const prompt = round === 0 ? TASK : repairTask(result.errors);
      const ask = async (runner, name) => {
        update({stage: round === 0 ? `${name} is writing the video` : `${name} is fixing problems (${round} of ${MAX_REPAIRS})`, attempts});
        const before = fs.readFileSync(path.join(agent, 'Scene.tsx'), 'utf8');
        const reply = await runner({cwd: agent, prompt, configDir: path.join(work, 'opencode'), onSpawn: (c) => onSpawn(c, false)});
        halt();
        attempts.push({round, agent: reply.agent, model: reply.model, costUsd: reply.costUsd ?? null, error: reply.error || null, checks: []});
        // A run that died part-way may leave a half-written file: start the next agent from the last whole one.
        if (!reply.ok) fs.writeFileSync(path.join(agent, 'Scene.tsx'), before);
        return reply;
      };
      let reply = useBackup ? await ask(openCode, 'OpenCode') : await ask(claude, 'Claude');
      if (!reply.ok && reply.unavailable && !useBackup) {
        useBackup = true;
        const why = reply.error;
        reply = await ask(openCode, 'OpenCode');
        if (!reply.ok) throw new Error(`Claude is unavailable (${why}) and the backup failed: ${reply.error}`);
      }
      if (!reply.ok) throw new Error(`${reply.agent === 'claude' ? 'Claude' : 'OpenCode'}: ${reply.error}`);
      update({stage: 'Checking the video', attempts});
      result = await inspect({agent, build, brief, onSpawn: (c) => onSpawn(c, true)});
      halt();
      attempts[attempts.length - 1].checks = result.errors;
      update({attempts});
    }
    if (result.errors.length) {
      fs.writeFileSync(scenePath(storyId), result.source);
      throw Object.assign(new Error(`The video still fails ${result.errors.length} check${result.errors.length === 1 ? '' : 's'} after ${MAX_REPAIRS} repairs.`), {checks: result.errors});
    }

    update({stage: 'Rendering', progress: 0});
    const events = await draw(build, 'video', {onSpawn: (c) => onSpawn(c, true), onEvent: (e) => e.type === 'progress' && update({progress: e.pct})});
    halt();
    const rendered = events.find((e) => e.type === 'video').output;
    const info = (deps.probe || probe)(rendered);
    if (info.codec_name !== 'h264' || info.width !== 1080 || info.height !== 1920 || info.r_frame_rate !== '30/1' || info.duration < 24.9 || info.duration > 90.1 || (voice && !info.audio)) {
      throw new Error(`The rendered file is not as expected: ${JSON.stringify(info)}`);
    }
    // The story may have been re-approved or re-styled while the video was being made.
    const meta = readMeta(storyId);
    if (!deps.prepareBrief && !sameSource(meta, source)) throw new Error('The story copy changed while its video was being made. Generate it again.');
    const data = fs.readFileSync(rendered);
    fs.copyFileSync(rendered, `${videoPath(storyId)}.tmp`);
    fs.renameSync(`${videoPath(storyId)}.tmp`, videoPath(storyId));
    fs.writeFileSync(scenePath(storyId), result.source);
    try { (deps.poster || poster)(videoPath(storyId), posterPath(storyId), 2); } catch { /* optional */ }
    const writer = attempts.filter((a) => !a.error).map((a) => a.agent);
    update({
      status: 'ready', stage: 'Ready for review', progress: 100, finishedAt: new Date().toISOString(), error: null, checks: [],
      agent: [...new Set(writer)].join(' + '), labels: result.labels, stats: result.stats,
      video: {sha256: sha256(data), bytes: data.length, durationSec: Math.round(info.duration * 10) / 10, renderedAt: new Date().toISOString()},
    });
  } catch (err) {
    if (err.superseded) return;
    try {
      if (err.renderCrashed) fs.writeFileSync(scenePath(storyId), fs.readFileSync(path.join(work, 'agent', 'Scene.tsx'), 'utf8'));
    } catch { /* nothing to keep */ }
    try {
      update({
        renderCrashed: Boolean(err.renderCrashed),
        errorDetail: err.detail || null,
        status: stopping || err.stopped ? 'stopped' : 'failed', finishedAt: new Date().toISOString(),
        error: stopping || err.stopped ? 'Stopped by you.' : String(err.message || err).slice(0, 800), checks: err.checks || [],
      });
    } catch { /* superseded */ }
  } finally {
    process.off('SIGTERM', onTerm);
    if (!process.env.VIDEO_KEEP_WORK) fs.rmSync(work, {recursive: true, force: true});
  }
}

module.exports = {runJob, examine, prepareFolders, MAX_REPAIRS};

if (require.main === module) {
  const [storyId, jobId, flag] = process.argv.slice(2);
  if (!STORY_ID.test(storyId || '') || !/^video-[a-z0-9-]{8,60}$/.test(jobId || '')) {
    console.error('usage: node scripts/video/job.js <storyId> <jobId>');
    process.exit(2);
  }
  loadDotEnv();
  const reuseScene = flag === '--reuse-scene' && fs.existsSync(scenePath(storyId)) ? fs.readFileSync(scenePath(storyId), 'utf8') : null;
  runJob(storyId, jobId, reuseScene ? {reuseScene} : {}).then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
}
