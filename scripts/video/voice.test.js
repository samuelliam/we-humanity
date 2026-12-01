'use strict';

// Narration: request shape, voice lookup, WAV handling, caching and failures, with the network stubbed.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

async function run() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-voice-'));
  const saved = {fetch: global.fetch, env: {...process.env}};
  const calls = [];
  // A real WAV from ffmpeg, so normalising and measuring run for real.
  const ffmpeg = process.env.FFMPEG_BIN || '/opt/homebrew/bin/ffmpeg';
  require('child_process').execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=1.5', '-ar', '24000', '-ac', '1', path.join(tmp, 'tone.wav')]);
  const pcm = fs.readFileSync(path.join(tmp, 'tone.wav')).subarray(44);
  let voices = [{id: 'voice_rami01', displayName: 'Rami', persona: 'Narrator'}];
  let reply = () => ({steps: [{type: 'model_output', content: [{type: 'audio', mime_type: 'audio/l16;rate=24000', data: pcm.toString('base64')}]}]});
  global.fetch = async (url, options = {}) => {
    calls.push({url: String(url), body: options.body ? JSON.parse(options.body) : null, key: options.headers?.['x-goog-api-key']});
    const body = /\/voices\?/.test(url) ? {voices} : reply();
    return {ok: !body.error, status: body.error ? body.error.code || 400 : 200, json: async () => body};
  };
  try {
    process.env.VIDEO_RENDERS_DIR = path.join(tmp, 'renders');
    fs.mkdirSync(process.env.VIDEO_RENDERS_DIR);
    for (const k of ['VIDEO_TTS_VOICE', 'VIDEO_TTS_MODEL', 'VIDEO_NARRATION']) delete process.env[k];
    for (const f of ['state.js', 'voice.js']) fs.copyFileSync(path.join(__dirname, f), path.join(tmp, f));
    const voice = require(path.join(tmp, 'voice.js'));
    const slides = [
      {index: 1, heading: 'A **bold** idea', body: 'It worked.', cta: ''},
      {index: 2, heading: 'Last', body: 'The end.', cta: 'Follow @by.wehumanity'},
    ];
    const pub = path.join(tmp, 'public');
    fs.mkdirSync(pub);

    delete process.env.GEMINI_API_KEY;
    await assert.rejects(voice.narrate(slides, {publicDir: pub}), /GEMINI_API_KEY/);
    process.env.VIDEO_NARRATION = 'off';
    assert.strictEqual(await voice.narrate(slides, {publicDir: pub}), null, 'off means silent, with no calls');
    delete process.env.VIDEO_NARRATION;
    assert.strictEqual(calls.length, 0);

    process.env.GEMINI_API_KEY = 'test-key';
    const result = await voice.narrate(slides, {publicDir: pub});
    assert.strictEqual(result.voiceId, 'voice_rami01');
    const speech = calls.filter((c) => /interactions$/.test(c.url));
    assert.strictEqual(speech.length, 2, 'one take per slide; the handle CTA is not spoken');
    const first = speech[0].body;
    assert.strictEqual(first.model, 'gemini-3.8-flash-tts');
    assert.strictEqual(first.input[0].content[0].text, 'A bold idea. It worked.', 'the approved words in one take, without highlight marks');
    assert.strictEqual(speech[1].body.input[0].content[0].text, 'Last. The end. Follow We, Humanity for more stories like this.', 'a handle CTA is not spoken');
    assert.strictEqual(first.input[0].content[0].annotations[0].type, 'speech_metadata');
    assert.match(first.input[0].content[0].annotations[0].style, /narrat/i, 'delivery goes in style, not in the text');
    assert.deepStrictEqual(first.generation_config.speech_config, [{voice: 'voice_rami01'}]);
    assert.deepStrictEqual(first.response_format, {type: 'audio'});
    assert.ok(calls.every((c) => c.key === 'test-key' && !c.url.includes('test-key')), 'the key travels in a header, never in the URL');
    const n1 = result.slides[0].narration;
    assert.strictEqual(n1.heading.start, 0.1);
    assert.ok(Math.abs(n1.audio.seconds - 1.5) < 0.1, `measured ${n1.audio.seconds}`);
    assert.ok(n1.body.start >= n1.heading.start + n1.heading.seconds, 'the body follows the heading');
    assert.ok(Math.abs(n1.body.start + n1.body.seconds - (0.1 + n1.audio.seconds)) < 0.02, 'the body ends with the take');
    assert.ok(n1.minSeconds >= n1.audio.start + n1.audio.seconds);
    assert.ok(!result.slides[1].narration.cta);
    assert.ok(result.slides[1].narration.outro, 'the last slide ends with the follow invitation');
    assert.ok(!result.slides[0].narration.outro, 'only the last slide has it');

    // Each account speaks its own outro; VIDEO_OUTRO still overrides it, and an empty outro leaves it out.
    const lastText = async (options) => {
      const before = calls.length;
      await voice.narrate(slides, {publicDir: pub, ...options});
      return calls.slice(before).filter((c) => /interactions$/.test(c.url)).map((c) => c.body.input[0].content[0].text).find((t) => t.startsWith('Last.'));
    };
    assert.strictEqual(await lastText({outro: 'Follow Food Lore for more.'}), 'Last. The end. Follow Food Lore for more.');
    assert.strictEqual(await lastText({outro: ''}), 'Last. The end.');
    // An account's own voice and delivery go into the request; without them, the defaults as before.
    const before = calls.length;
    await voice.narrate(slides, {publicDir: pub, voice: 'Puck', style: 'Upbeat tech-news host.'});
    const own = calls.slice(before).filter((c) => /interactions$/.test(c.url));
    assert.deepStrictEqual(own[0].body.generation_config.speech_config, [{voice: 'Puck'}]);
    assert.strictEqual(own[0].body.input[0].content[0].annotations[0].style, 'Upbeat tech-news host.');
    const mark = calls.length;
    await voice.narrate(slides, {publicDir: pub});
    assert.strictEqual(calls.slice(mark).filter((c) => /interactions$/.test(c.url)).length, 0, "WE, HUMANITY's takes are still cached: its voice and style did not change");
    assert.ok(voice.VOICES.some((v) => v.name === 'Rami') && voice.VOICES.length > 20);

    process.env.VIDEO_OUTRO = 'Thanks for watching.';
    assert.strictEqual(await lastText({outro: 'Follow Food Lore for more.'}), 'Last. The end. Thanks for watching.');
    delete process.env.VIDEO_OUTRO;
    assert.ok(fs.existsSync(path.join(pub, n1.audio.file)));

    // The split between heading and body is the pause nearest the expected point.
    assert.deepStrictEqual(voice.splitPoints(10, [[1, 1.2], [3.9, 4.4], [8, 8.3]], [40, 60]), [[3.9, 4.4]]);
    assert.deepStrictEqual(voice.splitPoints(10, [], [50, 50]), [[5, 5]], 'no pause: split at the expected point');
    assert.deepStrictEqual(voice.splitPoints(10, [[9.5, 9.8]], [50, 50]), [[5, 5]], 'a far pause is not trusted');

    // Cached: making the video again costs no new speech, and the voice is looked up once.
    calls.length = 0;
    const again = await voice.narrate(slides, {publicDir: pub});
    assert.strictEqual(calls.length, 0);
    assert.strictEqual(again.newClips, 0);

    // A changed word is spoken again; nothing else is.
    await voice.narrate([{...slides[0], body: 'It worked well.'}, slides[1]], {publicDir: pub});
    assert.strictEqual(calls.length, 1);

    // Voice lookup failures name what was found instead of guessing.
    process.env.VIDEO_TTS_VOICE = 'Nobody';
    voices = [];
    await assert.rejects(voice.narrate(slides, {publicDir: pub}), /not found/);
    process.env.VIDEO_TTS_VOICE = 'Twin';
    voices = [{id: 'voice_a', displayName: 'Twin'}, {id: 'voice_b', displayName: 'Twin'}];
    await assert.rejects(voice.narrate(slides, {publicDir: pub}), /ambiguous.*voice_a.*voice_b/);
    process.env.VIDEO_TTS_VOICE = 'Charon';
    calls.length = 0;
    reply = () => ({error: {message: 'quota exceeded'}});
    await assert.rejects(voice.narrate(slides, {publicDir: pub}), /quota exceeded/);
    assert.ok(!calls.some((c) => /voices\?/.test(c.url)), 'prebuilt voices need no lookup');
    reply = () => ({outputs: [{type: 'text', text: 'sorry'}]});
    await assert.rejects(voice.narrate(slides, {publicDir: pub}), /no audio/);

    // Rate limits: wait as Gemini says and retry; pace calls under the per-minute limit. A fake clock, so no real waiting.
    let clock = 0;
    const waits = [];
    voice.timing.now = () => clock;
    voice.timing.sleep = async (ms) => { waits.push(ms); clock += ms; };
    const limited = (n) => { let left = n; return () => (left-- > 0 ? {error: {code: 429, message: 'Rate limit exceeded (limit: 10 requests per minute on Tier 1). Please retry in 3s'}} : {steps: [{type: 'model_output', content: [{type: 'audio', mime_type: 'audio/l16;rate=24000', data: pcm.toString('base64')}]}]}); };
    process.env.VIDEO_TTS_VOICE = 'Charon';
    const waited = [];
    reply = limited(2);
    const fresh = (word) => [{index: 1, heading: `Rate ${word}`, body: `Limit ${word}.`, cta: ''}];
    await voice.narrate(fresh('a'), {publicDir: pub, onWait: (sec) => waited.push(sec)});
    assert.ok(waits.length >= 2 && waits[0] >= 4000, `waited as told: ${waits}`);
    assert.ok(waited.length >= 2, 'the job hears about each wait');
    reply = limited(100);
    calls.length = 0;
    await assert.rejects(voice.narrate(fresh('b'), {publicDir: pub}), /429.*kept refusing/);
    assert.strictEqual(calls.length, 6, 'gives up after six tries');
    assert.strictEqual(voice.retryAfter({headers: {get: () => '7'}}, {}), 7);
    assert.strictEqual(voice.retryAfter({}, {error: {details: [{retryDelay: '12s'}]}}), 12);
    // Pacing: with 8 a minute, the ninth new clip inside one minute waits for the window to clear.
    reply = limited(0);
    waits.length = 0;
    clock += 120000;
    process.env.VIDEO_TTS_PER_MINUTE = '8';
    await voice.narrate([1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({index: i, heading: `Paced ${i}`, body: `Clip ${i}.`, cta: ''})), {publicDir: pub});
    assert.strictEqual(waits.length, 1, `one wait to stay under the limit: ${waits}`);

    assert.strictEqual(voice.withoutTeaser('Discover how colonial Singapore shophouses engineered breezes.'), 'Colonial Singapore shophouses engineered breezes.');
    assert.strictEqual(voice.withoutTeaser('See how an overlooked patent solved it.'), 'An overlooked patent solved it.');
    assert.strictEqual(voice.withoutTeaser('Builders discover how to cool rooms.'), 'Builders discover how to cool rooms.', 'only an opening teaser is dropped');
    assert.strictEqual(voice.toWav(Buffer.from('RIFFxxxx'), '').toString(), 'RIFFxxxx');
    assert.strictEqual(voice.speakableCta('Follow for design history'), 'Follow for design history');
    assert.strictEqual(voice.speakableCta('Visit www.example.com'), '');
    console.log('Narration checks passed.');
  } finally {
    global.fetch = saved.fetch;
    for (const key of Object.keys(process.env)) if (!(key in saved.env)) delete process.env[key];
    Object.assign(process.env, saved.env);
    fs.rmSync(tmp, {recursive: true, force: true});
  }
}

module.exports = {run};
if (require.main === module) run().catch((err) => { console.error(err); process.exit(1); });
