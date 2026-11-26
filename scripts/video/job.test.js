'use strict';

// Job, agent-fallback and publishing rules. Runs on copies in a temp folder with the network stubbed
// and no credentials, so nothing real can be generated, uploaded or posted.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

async function run() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-video-'));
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
    const {sourceHash, creditShort} = load('video/brief');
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
    const job = async ({claude, openCode, checks = [[]], claudeSpy = []}) => {
      const jobId = `video-test-${String(++n).padStart(8, '0')}`;
      state.writeState(id, {jobId, status: 'running', startedAt: new Date().toISOString(), publishes: {tiktok: {status: 'posted', sha256: 'old'}}});
      const log = [];
      let c = 0;
      await runJob(id, jobId, {
        prepareBrief: async () => ({brief, sourceHash: sourceHash(readMeta())}),
        runClaude: async (a) => { log.push('claude'); claudeSpy.push(a.prompt); return {agent: 'claude', model: 'm', costUsd: 0.1, ...(claude ? claude(log.length) : {ok: true})}; },
        runOpenCode: async () => { log.push('opencode'); return {agent: 'opencode', model: 'o', ...(openCode ? openCode(log.length) : {ok: true})}; },
        examine: async () => ({errors: checks[Math.min(c++, checks.length - 1)], source: 'SRC', labels: ['Warm air'], stats: []}),
        render: async (dir) => { const f = path.join(dir, 'v.mp4'); fs.writeFileSync(f, 'VIDEO'); log.push('render'); return [{type: 'video', output: f}]; },
        probe: () => ({codec_name: 'h264', width: 1080, height: 1920, r_frame_rate: '30/1', duration: 30}),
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
    slides('2026-01-03T00:00:00Z');
    assert.strictEqual((await ask('instagram', all)).reason, 'story_changed', 're-styling the carousel voids the video');
    slides(); meta({approvedAt: '2026-01-04T00:00:00.000Z'});
    assert.strictEqual((await ask('instagram', all)).reason, 'story_changed', 're-approving voids the video');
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
    assert.strictEqual((await ask('instagram', all)).alreadyPublished, true, 'the same video is never posted twice');
    assert.strictEqual(publishCalls(), 1);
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

    // The reply is lost, or the server errors: the Reel may be live, so do not repost without a person's say-so.
    for (const lost of [() => { throw new TypeError('fetch failed'); }, () => reply({error: {message: 'oops'}}, 500)]) {
      await ready();
      publishReply = lost;
      await assert.rejects(ask('instagram'));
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

    // Captions keep the licence credits even when the story text is long.
    meta({instagramCaption: 'x'.repeat(4000)});
    const text = pub.caption(id, {credits: [{aiGenerated: false, credit: 'CREDIT LINE'}, {aiGenerated: true}]});
    assert.ok(text.length <= 2200 && text.includes('CREDIT LINE') && text.includes('AI illustrations'));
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
