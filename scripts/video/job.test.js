'use strict';

// Job, agent-fallback and publishing rules. Runs on copies in a temp folder with the network stubbed
// and no credentials, so nothing real can be generated, uploaded or posted.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

async function run() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-video-'));

  {
    // Chrome is run from a copy outside ~/Documents, made once per version.
    const {chromeOutsideDocuments} = require('./render');
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-chrome-'));
    const source = path.join(base, 'src');
    const home = path.join(base, 'home');
    assert.strictEqual(chromeOutsideDocuments({source, home}), null, 'no Chrome downloaded: Remotion finds its own');
    const exe = path.join(source, '1.0', 'mac-arm64', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell');
    fs.mkdirSync(path.dirname(exe), {recursive: true});
    fs.writeFileSync(exe, 'v1');
    const copy = chromeOutsideDocuments({source, home});
    assert.strictEqual(copy, path.join(home, '1.0', 'mac-arm64', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'));
    assert.strictEqual(fs.readFileSync(copy, 'utf8'), 'v1');
    fs.writeFileSync(exe, 'v2');
    chromeOutsideDocuments({source, home});
    assert.strictEqual(fs.readFileSync(copy, 'utf8'), 'v1', 'a finished copy is not made again');
    fs.rmSync(base, {recursive: true, force: true});
  }
  const saved = {fetch: global.fetch, env: {...process.env}};
  const calls = [];
  let respond = () => { throw new Error('network blocked in tests'); };
  global.fetch = async (url, options = {}) => { calls.push(`${options.method || 'GET'} ${url}`); return respond(String(url), options); };
  process.env.VIDEO_RENDERS_DIR = path.join(tmp, 'renders');
  for (const key of ['IG_ACCESS_TOKEN', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET']) delete process.env[key];
  try {
    fs.mkdirSync(path.join(tmp, 'renders'));
    fs.cpSync(path.resolve(__dirname, '..'), path.join(tmp, 'scripts'), {recursive: true});
    fs.mkdirSync(path.join(tmp, 'video'));
    fs.symlinkSync(path.resolve(__dirname, '..', '..', 'video', 'reels'), path.join(tmp, 'video', 'reels'));
    const load = (p) => require(path.join(tmp, 'scripts', p));
    const {claudeUnavailable, agentEnv, OPENCODE_CONFIG} = load('video/agents');
    const {runJob} = load('video/job');
    const state = load('video/state');
    const {sourceHash, creditShort, copyText, sameSource, storyReady, sha256: hash} = load('video/brief');
    {
      const m = {title: 'T', pillar: 'P', slides: [{slideIndex: 1, heading: 'H', body: 'B'}], approvedAt: '2026-01-02T00:00:00.000Z'};
      assert.ok(sameSource(m, sourceHash(m)));
      assert.ok(sameSource(m, hash(JSON.stringify(['T', 'P', m.slides, m.approvedAt]))), 'videos made before slides became optional stay valid');
      assert.ok(!sameSource({...m, slides: [{slideIndex: 1, heading: 'X', body: 'B'}]}, sourceHash(m)));
      assert.ok(storyReady(m) && !storyReady({title: 'T'}), 'a video needs slide copy, not an approval');
    }
    const ig = load('instagram-publisher');
    const tiktok = load('tiktok-publisher');
    const pub = load('video-publisher');

    // Which Claude failures hand over to the backup.
    const err = (result, extra = {}) => ({is_error: true, subtype: 'success', result, ...extra});
    for (const r of [err('Not logged in · Please run /login'), err('Claude usage limit reached'), err("You've hit your limit · resets 3pm"), err("You've hit your session limit"), err('Credit balance is too low'), err('x', {api_error_status: 429}), err('x', {api_error_status: 401})]) assert.strictEqual(claudeUnavailable(r), true, r.result);
    for (const r of [null, {is_error: false, result: 'usage limit reached'}, err('Something broke'), err('x', {subtype: 'error_max_budget_usd'}), err('usage limit', {subtype: 'error_during_execution'}), err('x', {api_error_status: 500}), err(`${'story '.repeat(100)} limit reached`)]) assert.strictEqual(claudeUnavailable(r), false);
    const env = agentEnv();
    assert.ok(!Object.keys(env).some((k) => /IG_|TIKTOK|FIREBASE|N8N|AIRTABLE|ANTHROPIC|CLAUDE/.test(k)), 'agents must not receive project secrets');
    for (const k of ['*', 'bash', 'webfetch', 'external_directory']) assert.strictEqual(OPENCODE_CONFIG.permission[k], 'deny');

    // Older carousels' teaser openers are dropped from the video, on screen and in the voice.
    assert.strictEqual(copyText('Discover how Persian master builders used raw clay towers.', 600), 'Persian master builders used raw clay towers.');
    assert.strictEqual(copyText('Wind towers cooled homes.', 600), 'Wind towers cooled homes.');

    // Credits.
    assert.strictEqual(creditShort({'AI Generated': true}), 'AI illustration');
    assert.strictEqual(creditShort({Credit: '"A, b" by Jo Bloggs via Wikimedia Commons (u), licensed under CC BY 4.0 (u).', License: 'CC BY 4.0'}), 'Jo Bloggs · CC BY 4.0');
    assert.strictEqual(creditShort({Credit: '"A" by X Y, public domain, via Wikimedia Commons (u).', License: 'Public domain'}), 'X Y · Public domain');
    assert.throws(() => creditShort({Credit: 'unparseable', License: 'CC BY-SA 4.0'}), /named author/);
    assert.throws(() => creditShort({License: 'CC0'}), /no image credit/);

    const id = 'rec12345678901234';
    const R = path.join(tmp, 'renders');
    const meta = (extra = {}) => fs.writeFileSync(path.join(R, `${id}.meta.json`), JSON.stringify({title: 'T', instagramCaption: 'Cap', slides: [{slideIndex: 1, heading: 'H', body: 'B'}], approved: true, approvedAt: '2026-01-02T00:00:00.000Z', ...extra}));
    const readMeta = () => JSON.parse(fs.readFileSync(path.join(R, `${id}.meta.json`), 'utf8'));
    const slides = (when = '2026-01-01T00:00:00Z') => [1, 2].forEach((n) => { const f = path.join(R, `${id}_slide_${n}.png`); fs.writeFileSync(f, 'x'); fs.utimesSync(f, new Date(when), new Date(when)); });
    meta(); slides();

    // Job flow with stubbed agents, checks and renderer.
    const brief = JSON.parse(fs.readFileSync(path.join(tmp, 'video', 'reels', 'fixtures', 'shophouse', 'brief.json'), 'utf8'));
    let n = 0;
    const job = async ({claude, openCode, checks = [[]], claudeSpy = [], narrate = async () => null, probeInfo = {}}) => {
      const jobId = `video-test-${String(++n).padStart(8, '0')}`;
      state.writeState(id, {jobId, status: 'running', startedAt: new Date().toISOString(), publishes: {tiktok: {status: 'posted', sha256: 'old'}}});
      const log = [];
      let c = 0;
      await runJob(id, jobId, {
        prepareBrief: async () => ({brief: JSON.parse(JSON.stringify(brief)), sourceHash: sourceHash(readMeta())}),
        narrate,
        runClaude: async (a) => { log.push('claude'); claudeSpy.push(a.prompt); return {agent: 'claude', model: 'm', costUsd: 0.1, ...(claude ? claude(log.length) : {ok: true})}; },
        runOpenCode: async () => { log.push('opencode'); return {agent: 'opencode', model: 'o', ...(openCode ? openCode(log.length) : {ok: true})}; },
        examine: async () => ({errors: checks[Math.min(c++, checks.length - 1)], source: 'SRC', labels: ['Warm air'], stats: []}),
        render: async (dir) => { const f = path.join(dir, 'v.mp4'); fs.writeFileSync(f, 'VIDEO'); log.push('render'); return [{type: 'video', output: f}]; },
        probe: () => ({codec_name: 'h264', width: 1080, height: 1920, r_frame_rate: '30/1', duration: 30, audio: false, ...probeInfo}),
        poster: () => undefined,
      });
      return {log: log.join(','), state: state.readState(id)};
    };
    let r = await job({});
    assert.strictEqual(r.log, 'claude,render');
    assert.strictEqual(r.state.status, 'ready');
    assert.ok(!r.state.approved, 'a new video is never approved');
    assert.strictEqual(r.state.publishes.tiktok.sha256, 'old', 'earlier publish records survive');
    const spy = [];
    r = await job({checks: [['overlap'], []], claudeSpy: spy});
    assert.strictEqual(r.log, 'claude,claude,render');
    assert.match(spy[1], /1\. overlap/);
    r = await job({checks: [['bad']]});
    assert.strictEqual(r.log, 'claude,claude,claude', 'one draft and two repairs, then stop');
    assert.strictEqual(r.state.status, 'failed');
    assert.deepStrictEqual(r.state.checks, ['bad']);
    const limit = () => ({ok: false, unavailable: true, error: 'limit'});
    r = await job({claude: limit, checks: [['bad'], []]});
    assert.strictEqual(r.log, 'claude,opencode,opencode,render', 'the backup keeps the job once Claude is out');
    assert.strictEqual(r.state.agent, 'opencode');
    r = await job({claude: () => ({ok: false, unavailable: false, error: 'weird'})});
    assert.strictEqual(r.log, 'claude', 'an unclear failure must not use the backup');
    assert.match(r.state.error, /weird/);
    r = await job({claude: limit, openCode: () => ({ok: false, error: 'no model'})});
    assert.match(r.state.error, /Claude is unavailable.*no model/);

    // Narration: timings reach the brief, a narrated video must have sound, and a voice failure stops the job.
    const voiced = {voice: 'Rami', model: 'm', newClips: 2, slides: brief.slides.map((s) => ({index: s.index, narration: {heading: {file: 'h.wav', start: 0.3, seconds: 2}, minSeconds: 3}}))};
    let seen;
    r = await job({narrate: async () => voiced, probeInfo: {audio: true}, checks: [[]]});
    assert.strictEqual(r.state.status, 'ready');
    assert.deepStrictEqual(r.state.narration, {voice: 'Rami', model: 'm', newClips: 2});
    r = await job({narrate: async () => voiced, probeInfo: {audio: false}});
    assert.match(r.state.error, /not as expected/, 'a narrated video without sound must fail');
    r = await job({narrate: async () => { throw new Error('Narration needs GEMINI_API_KEY'); }});
    assert.match(r.state.error, /GEMINI_API_KEY/);
    assert.strictEqual(r.log, '', 'no agent runs when the voice fails');
    await runJob(id, (state.writeState(id, {jobId: 'video-test-seen0000', status: 'running', startedAt: new Date().toISOString()}), 'video-test-seen0000'), {
      prepareBrief: async () => ({brief: JSON.parse(JSON.stringify(brief)), sourceHash: 'x'}), narrate: async () => voiced,
      runClaude: async () => ({agent: 'claude', ok: true}),
      examine: async (a) => { seen = a.brief; return {errors: ['stop'], source: ''}; },
    });
    assert.strictEqual(seen.slides[0].narration.minSeconds, 3, 'the agent sees the narration timings');

    // A browser crash is never sent to the agent to repair; the scene is kept for a free retry.
    const {isCrash} = load('video/render');
    for (const m of ['Protocol error (Runtime.callFunctionOn): Target closed.', 'Navigation failed because browser has disconnected!']) assert.ok(isCrash(m), m);
    for (const m of ['Stat 5 does not appear in slide 2.', 'Cannot find module']) assert.ok(!isCrash(m), m);
    const crashed = async () => { throw Object.assign(new Error('Rendering crashed twice'), {renderCrashed: true}); };
    let agentCalls = 0;
    const crashJob = async (extra) => {
      const jobId = `video-test-crash${String(++n).padStart(4, '0')}`;
      state.writeState(id, {jobId, status: 'running', startedAt: new Date().toISOString()});
      await runJob(id, jobId, {
        prepareBrief: async () => ({brief: JSON.parse(JSON.stringify(brief)), sourceHash: sourceHash(readMeta())}), narrate: async () => null,
        runClaude: async () => { agentCalls += 1; return {agent: 'claude', ok: true}; },
        render: async (dir) => { const f = path.join(dir, 'v.mp4'); fs.writeFileSync(f, 'VIDEO'); return [{type: 'video', output: f}]; },
        probe: () => ({codec_name: 'h264', width: 1080, height: 1920, r_frame_rate: '30/1', duration: 30, audio: false}), poster: () => undefined,
        ...extra,
      });
      return state.readState(id);
    };
    let st = await crashJob({examine: crashed});
    assert.strictEqual(agentCalls, 1, 'one agent call, no repair rounds for a crash');
    assert.strictEqual(st.renderCrashed, true);
    assert.strictEqual(st.status, 'failed');
    agentCalls = 0;
    st = await crashJob({reuseScene: 'SAVED', examine: async (a) => ({errors: [], source: fs.readFileSync(path.join(a.agent, 'Scene.tsx'), 'utf8'), labels: [], stats: []})});
    assert.strictEqual(agentCalls, 0, 'a saved scene that passes is rendered with no agent call');
    assert.strictEqual(st.status, 'ready');
    assert.strictEqual(fs.readFileSync(state.scenePath(id), 'utf8'), 'SAVED');
    agentCalls = 0;
    let checksRun = 0;
    st = await crashJob({reuseScene: 'SAVED', examine: async () => ({errors: checksRun++ ? [] : ['real problem'], source: 'S', labels: [], stats: []})});
    assert.strictEqual(agentCalls, 1, 'a saved scene with a real problem gets one repair');
    assert.strictEqual(st.status, 'ready');

    // A job whose process is gone is reported as failed, not as running for ever.
    state.writeState(id, {jobId: 'video-test-gone0000', pid: 999999, status: 'running', startedAt: '2026-01-01T00:00:00Z'});
    assert.strictEqual(state.runningJob(), null);
    assert.strictEqual(state.readState(id).status, 'failed');

    // Publishing.
    process.env.IG_ACCESS_TOKEN = 'test-token';
    const fresh = async () => { slides(); meta(); await job({}); const s = state.readState(id); delete s.publishes; state.writeState(id, s); };
    const ask = async (platform, options) => pub.publishVideo(id, platform, options);
    const all = {again: true, confirmNotPosted: true, force: true};
    await fresh(); calls.length = 0;
    for (const p of ['instagram', 'tiktok']) assert.strictEqual((await ask(p, all)).reason, 'not_approved');
    assert.strictEqual(pub.approveVideo(id).approved, true);
    meta({approved: false, approvedAt: ''});
    assert.strictEqual(pub.videoApproval(id).approved, true, 'the carousel needs no approval for its video');
    meta({approvedAt: '2026-01-04T00:00:00.000Z'});
    assert.strictEqual(pub.videoApproval(id).approved, true, 'approving the carousel later keeps the video');
    meta({renderedSlides: [{slideIndex: 1, heading: 'New', body: 'B'}]});
    assert.strictEqual((await ask('instagram', all)).reason, 'story_changed', 'new copy voids the video');
    meta();
    fs.writeFileSync(state.videoPath(id), 'TAMPERED');
    assert.strictEqual((await ask('tiktok', all)).reason, 'file_changed');
    assert.strictEqual(pub.approveVideo(id).approved, false);
    await fresh();
    assert.strictEqual((await ask('tiktok', all)).reason, 'not_approved', 'a regenerated video needs approving again');
    assert.strictEqual(calls.length, 0, 'nothing may touch the network before approval');

    // Play Meta's side.
    ig.loadServiceAccount = () => ({project_id: 'test'});
    ig.getGoogleAccessToken = async () => 'g';
    let uploads = 0;
    let deletes = 0;
    ig.uploadBufferToFirebaseStorage = async () => { uploads += 1; return 'https://files.test/v.mp4'; };
    ig.deleteFromFirebaseStorage = async () => { deletes += 1; };
    const reply = (body, status = 200) => ({ok: status < 400, status, json: async () => body});
    let publishReply;
    const meta_ = (url) => {
      if (/media_publish/.test(url)) return publishReply();
      if (/\/media$/.test(url)) return reply({id: 'container'});
      if (/fields=status_code/.test(url)) return reply({status_code: 'FINISHED'});
      if (/fields=permalink/.test(url)) return reply({permalink: 'https://ig.test/r'});
      throw new Error(`unexpected ${url}`);
    };
    const publishCalls = () => calls.filter((c) => /media_publish/.test(c)).length;
    respond = meta_;
    const ready = async () => { await fresh(); assert.strictEqual(pub.approveVideo(id).approved, true); calls.length = 0; };

    await ready();
    publishReply = () => reply({id: 'm1'});
    const [first, second] = await Promise.all([ask('instagram'), ask('instagram')]);
    assert.strictEqual(first.permalink, 'https://ig.test/r');
    assert.strictEqual(second.inProgress, true, 'a double click posts once');
    const repeat = await ask('instagram', all);
    assert.strictEqual(repeat.needsConfirmation, 'resend', 'the same video is posted again only on its own yes');
    assert.strictEqual(publishCalls(), 1);
    assert.strictEqual((await ask('instagram', {resend: true})).status, 'posted', 'resending works once confirmed');
    assert.strictEqual(publishCalls(), 2);
    assert.strictEqual(uploads, deletes, 'the temporary upload is removed');

    // A new version of an already posted video needs a second yes.
    await job({}).then(() => undefined);
    const regenerated = state.readState(id);
    state.writeState(id, {...regenerated, video: {...regenerated.video}, publishes: {instagram: {status: 'posted', sha256: 'older'}}});
    pub.approveVideo(id);
    assert.strictEqual((await ask('instagram')).needsConfirmation, 'again');
    assert.strictEqual((await ask('instagram', {again: true})).status, 'posted');

    // Instagram refuses (today's request limit): a plain failure, one call, safe to try later.
    await ready();
    publishReply = () => reply({error: {message: 'Application request limit reached'}}, 400);
    await assert.rejects(ask('instagram'), /request limit/);
    assert.strictEqual(publishCalls(), 1, 'no automatic retry');
    assert.strictEqual(state.readState(id).publishes.instagram.status, 'failed');
    assert.strictEqual(uploads, deletes, 'the temporary upload is removed after a failure too');
    publishReply = () => reply({id: 'm2'});
    assert.strictEqual((await ask('instagram')).status, 'posted');

    // A dropped connection is retried on safe steps (creating the Reel), never on the publish call itself.
    await ready();
    let drops = 1;
    respond = (url) => {
      if (/\/media$/.test(url) && drops-- > 0) throw new TypeError('fetch failed', {cause: {code: 'ECONNRESET'}});
      return meta_(url);
    };
    publishReply = () => reply({id: 'm3'});
    assert.strictEqual((await ask('instagram')).status, 'posted', 'a dropped connection while creating the Reel is retried');
    respond = meta_;
    const net = ig.netFetch;
    let tries = 0;
    const savedFetch = global.fetch;
    global.fetch = async () => { tries += 1; throw new TypeError('fetch failed', {cause: {code: 'ETIMEDOUT'}}); };
    await assert.rejects(net('https://storage.googleapis.com/x', {}, {pauseMs: 1}), /storage\.googleapis\.com \(ETIMEDOUT\) after 4 tries/);
    assert.strictEqual(tries, 4, 'three retries, then a clear error with the real cause');
    global.fetch = savedFetch;

    // The reply is lost, or the server errors: the Reel may be live, so do not repost without a person's say-so.
    for (const lost of [() => { throw new TypeError('fetch failed'); }, () => reply({error: {message: 'oops'}}, 500)]) {
      await ready();
      publishReply = lost;
      calls.length = 0;
      await assert.rejects(ask('instagram'));
      assert.strictEqual(publishCalls(), 1, 'the publish call is never retried automatically');
      assert.strictEqual(state.readState(id).publishes.instagram.status, 'unknown');
      calls.length = 0;
      assert.strictEqual((await ask('instagram', {again: true})).needsConfirmation, 'confirmNotPosted');
      assert.strictEqual(publishCalls(), 0);
    }
    // Studio died between asking and hearing back.
    await ready();
    state.writeState(id, {...state.readState(id), publishes: {instagram: {status: 'publishing', sha256: state.readState(id).video.sha256}}});
    assert.strictEqual((await ask('instagram')).needsConfirmation, 'confirmNotPosted');

    // TikTok: always the inbox endpoint, even in DIRECT_POST mode.
    process.env.TIKTOK_POST_MODE = 'DIRECT_POST';
    tiktok.getValidTikTokAccessToken = async () => 't';
    tiktok.pollTikTokStatus = async () => 'SEND_TO_USER_INBOX';
    respond = (url) => (/inbox\/video\/init/.test(url) ? reply({data: {publish_id: 'p', upload_url: 'https://upload.test/'}, error: {code: 'ok'}}) : reply({}));
    await ready();
    assert.strictEqual((await ask('tiktok')).tiktokStatus, 'SEND_TO_USER_INBOX');
    assert.ok(calls.every((c) => /inbox\/video\/init|upload\.test/.test(c)), calls.join());
    await ready();
    respond = () => reply({error: {code: 'scope_not_authorized', message: 'no scope'}}, 401);
    await assert.rejects(ask('tiktok'), /no scope/);
    assert.strictEqual(state.readState(id).publishes.tiktok.status, 'failed');

    // The caption is the story text only: no credit list or AI notes, within Instagram's limit.
    meta({instagramCaption: 'x'.repeat(4000)});
    const text = pub.caption(id, {credits: [{aiGenerated: false, credit: 'CREDIT LINE'}, {aiGenerated: true}], narration: {}});
    assert.ok(text.length === 2200 && !/CREDIT LINE|AI illustrations|AI voice/.test(text));
    console.log('Video job, fallback and publishing checks passed.');
  } finally {
    global.fetch = saved.fetch;
    for (const key of Object.keys(process.env)) if (!(key in saved.env)) delete process.env[key];
    Object.assign(process.env, saved.env);
    fs.rmSync(tmp, {recursive: true, force: true});
  }
}

module.exports = {run};
if (require.main === module) run().catch((err) => { console.error(err); process.exit(1); });
