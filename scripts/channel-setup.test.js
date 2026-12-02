'use strict';

const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const setup = require('./channel-setup');
const channels = require('./channels');

const reply = (status, body) => ({ok: status < 400, status, json: async () => body});

test('the AI draft becomes a valid profile, starting with no daily schedule', async () => {
  let sent;
  const fetchImpl = async (url, options) => {
    sent = {url, options, body: JSON.parse(options.body)};
    return reply(200, {candidates: [{content: {parts: [{text: '```json\n' + JSON.stringify({
      description: 'a series about how dishes travelled the world.', pillars: ['Origins'],
      subThemes: [{name: 'Spices', examples: 'pepper, saffron'}, {name: 'Bread', examples: 'naan, sourdough'}, {name: 'Sweets', examples: 'halva'}],
      outro: 'Follow Food Lore for more stories like this.', voice: 'Sulafat', voiceStyle: 'Warm kitchen storyteller.', prompt: {voice: 'Voice: warm.', lessonNoun: 'kitchen lesson', unknownKey: 'dropped'},
    }) + '\n```'}]}}]});
  };
  const draft = await setup.draftProfile({name: 'Food Lore', handle: '@food.lore', niche: 'How dishes and ingredients travelled'}, {fetchImpl, key: 'k', model: 'm'});
  assert.match(sent.url, /models\/m:generateContent$/);
  assert.strictEqual(sent.options.headers['x-goog-api-key'], 'k', 'the key travels in a header');
  assert.match(sent.body.contents[0].parts[0].text, /Food Lore[\s\S]*How dishes/);
  assert.deepStrictEqual([draft.id, draft.handle, draft.description, draft.schedule], ['foodlore', 'food.lore', 'a series about how dishes travelled the world', 'off']);
  assert.deepStrictEqual(draft.prompt, {voice: 'Voice: warm.', lessonNoun: 'kitchen lesson'});
  assert.deepStrictEqual([draft.voice, draft.voiceStyle], ['Sulafat', 'Warm kitchen storyteller.']);
  assert.match(sent.body.contents[0].parts[0].text, /Puck \(upbeat\)/, 'the draft chooses from the real voices');
  assert.deepStrictEqual(channels.validateProfile(draft), []);
  await assert.rejects(setup.draftProfile({name: 'x', handle: 'y', niche: 'short'}, {fetchImpl, key: 'k'}), /niche/);
  await assert.rejects(setup.draftProfile({name: 'Food', handle: 'f', niche: 'a long enough niche'}, {fetchImpl, key: ''}), /GEMINI_API_KEY/);
});

test('saving a profile keeps only profile fields and refuses duplicates and WE, HUMANITY', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'channel-save-'));
  const profile = {id: 'foodlore', name: 'Food Lore', handle: 'food.lore', description: 'a series about food', pillars: ['Origins'],
    subThemes: [{name: 'Spices', examples: 'pepper'}], outro: '', prompt: {voice: 'Voice: warm.', saveLine: ''}, token: 'SECRET-SHOULD-NOT-SAVE', schedule: 'daily'};
  const saved = setup.saveProfile(profile, {dir});
  const onDisk = fs.readFileSync(path.join(dir, 'foodlore.json'), 'utf8');
  assert.ok(!onDisk.includes('SECRET'), 'a token can never end up in a profile file');
  assert.deepStrictEqual(saved.prompt, {voice: 'Voice: warm.'}, 'empty fields fall back to defaults');
  assert.strictEqual(saved.accounts.tiktok.tokenFile, '.tiktok-token.foodlore.json');
  assert.throws(() => setup.saveProfile(profile, {dir}), /already exists/);
  assert.strictEqual(setup.saveProfile({...profile, name: 'Food Lore 2'}, {dir, update: true}).name, 'Food Lore 2');
  assert.throws(() => setup.saveProfile({...profile, id: 'wehumanity'}, {dir}), /WE, HUMANITY/);
  assert.throws(() => setup.saveProfile({...profile, id: 'other', pillars: []}, {dir}), /category/);
});

test('Instagram is tested before it is saved, and the token is never shown back', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'channel-ig-'));
  const secretsFile = path.join(dir, '.channel-secrets.json');
  fs.writeFileSync(path.join(channels.CHANNELS_DIR, 'zztestig.json'), JSON.stringify({id: 'zztestig', name: 'Test IG', handle: 'test.ig', description: 'a series about tests', pillars: ['P'], subThemes: [{name: 'S', examples: 'e'}]}));
  try {
    const calls = [];
    const good = async (url) => { calls.push(url); return url.includes('/me/permissions') ? reply(200, {data: [{permission: 'instagram_manage_insights', status: 'granted'}, {permission: 'instagram_content_publish', status: 'granted'}]}) : reply(200, {username: 'food.lore', id: '178'}); };
    const result = await setup.connectInstagram('zztestig', {userId: '17841400000000001', token: 'EAAtesttoken-abcdefghijk-9876'}, {fetchImpl: good, graphBase: 'https://g', secretsFile});
    assert.deepStrictEqual(result, {username: 'food.lore', insights: true, publish: true, masked: '••••9876'});
    assert.ok(calls.every((u) => u.startsWith('https://g/')));
    assert.deepStrictEqual(setup.instagramStatus('zztestig', {secretsFile}).masked, '••••9876');
    assert.ok(!JSON.stringify(setup.instagramStatus('zztestig', {secretsFile})).includes('EAAtest'), 'the status never includes the token');

    const bad = async () => reply(400, {error: {message: 'Malformed access token EAAother-token-1234567890'}});
    await assert.rejects(setup.connectInstagram('zztestig', {userId: '17841400000000001', token: 'EAAother-token-1234567890'}, {fetchImpl: bad, graphBase: 'https://g', secretsFile}),
      (err) => /did not accept/.test(err.message) && !err.message.includes('EAAother'), 'the error never repeats the token');
    assert.strictEqual(channels.readSecrets(secretsFile).zztestig.instagram.token, 'EAAtesttoken-abcdefghijk-9876', 'a failed test keeps the working token');
    await assert.rejects(setup.connectInstagram('wehumanity', {userId: '1', token: 'x'}, {fetchImpl: good, graphBase: 'https://g', secretsFile}), /added account/);
  } finally {
    fs.rmSync(path.join(channels.CHANNELS_DIR, 'zztestig.json'), {force: true});
  }
});
