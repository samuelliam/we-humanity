'use strict';

const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {validateProfile, getChannel, listChannels, channelOf, DEFAULT_CHANNEL} = require('./channels');

const good = () => ({
  id: 'foodlore', name: 'Food Lore', handle: 'food.lore', description: 'a series about how dishes travelled',
  pillars: ['Origins'], subThemes: [{name: 'Spices', examples: 'pepper, saffron'}],
  eras: [{value: 'Ancient', label: 'Ancient'}], outro: 'Follow Food Lore.', schedule: 'off',
});

test('the WE, HUMANITY profile is valid and is the default', () => {
  const profile = getChannel(DEFAULT_CHANNEL);
  assert.ok(profile, 'channels/wehumanity.json loads');
  assert.deepStrictEqual(validateProfile(profile), []);
  assert.strictEqual(profile.subThemes.length, 4);
  assert.strictEqual(listChannels()[0].id, DEFAULT_CHANNEL);
});

test('profiles are checked before use', () => {
  assert.deepStrictEqual(validateProfile(good()), []);
  assert.match(validateProfile({...good(), id: 'Bad ID'}).join(), /account ID/);
  assert.match(validateProfile({...good(), handle: '@food'}).join(), /without the @/);
  assert.match(validateProfile({...good(), pillars: []}).join(), /category/);
  assert.match(validateProfile({...good(), subThemes: [{name: 'x'}]}).join(), /sub-theme/);
  assert.match(validateProfile({...good(), schedule: 'hourly'}).join(), /schedule/);
  assert.deepStrictEqual(validateProfile({...good(), voice: 'Puck', voiceStyle: 'Upbeat.'}), []);
  assert.match(validateProfile({...good(), voice: '../x'}).join(), /narrator voice/);
});

test('an unknown, invalid or mismatched profile is never used', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'channels-'));
  fs.writeFileSync(path.join(dir, 'foodlore.json'), JSON.stringify(good()));
  fs.writeFileSync(path.join(dir, 'broken.json'), JSON.stringify({...good(), id: 'broken', pillars: []}));
  fs.writeFileSync(path.join(dir, 'other.json'), JSON.stringify({...good(), id: 'foodlore'}));
  assert.strictEqual(getChannel('foodlore', {dir}).name, 'Food Lore');
  assert.strictEqual(getChannel('broken', {dir}), null);
  assert.strictEqual(getChannel('other', {dir}), null, "a file must hold its own channel");
  assert.strictEqual(getChannel('../etc/passwd', {dir}), null);
  assert.deepStrictEqual(listChannels({dir}).map((c) => c.id), ['foodlore']);
});

test('stories without a channel belong to WE, HUMANITY', () => {
  assert.strictEqual(channelOf({}), DEFAULT_CHANNEL);
  assert.strictEqual(channelOf({channel: 'foodlore'}), 'foodlore');
  assert.strictEqual(channelOf({channel: '../x'}), DEFAULT_CHANNEL);
});

const {saveSecrets, readSecrets, credentials, masked} = require('./channels');

test('secrets are stored per account, readable only by this user, and never borrowed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'channel-secrets-'));
  const file = path.join(dir, '.channel-secrets.json');
  saveSecrets('foodlore', {instagram: {userId: '42', token: 'tok-food-1234'}}, file);
  assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepStrictEqual(readSecrets(file).foodlore.instagram, {userId: '42', token: 'tok-food-1234'});
  assert.throws(() => saveSecrets('wehumanity', {instagram: {}}, file), /\.env/);

  const env = {IG_USER_ID: '1', IG_ACCESS_TOKEN: 'tok-wh'};
  assert.deepStrictEqual(credentials('wehumanity', {env, secretsFile: file}).instagram, {userId: '1', token: 'tok-wh'});
  assert.deepStrictEqual(credentials('foodlore', {env, secretsFile: file}).instagram, {userId: '42', token: 'tok-food-1234'});
  assert.deepStrictEqual(credentials('other', {env, secretsFile: file}).instagram, {userId: '', token: ''}, "an account without its own token gets none, not WE, HUMANITY's");
  assert.match(credentials('foodlore', {env, secretsFile: file, root: dir}).tiktokTokenFile, /\.tiktok-token\.foodlore\.json$/);
  assert.match(credentials('wehumanity', {env, secretsFile: file, root: dir}).tiktokTokenFile, /\/\.tiktok-token\.json$/);
  assert.strictEqual(masked('tok-food-1234'), '••••1234');
  assert.strictEqual(masked(''), '');
});

test("an account can sign in through its own TikTok app, or share WE, HUMANITY's", () => {
  const {tiktokApp, tiktokAppByKey} = require('./channels');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-app-'));
  const file = path.join(dir, '.channel-secrets.json');
  const env = {TIKTOK_CLIENT_KEY: 'whkey', TIKTOK_CLIENT_SECRET: 'whsecret', TIKTOK_REDIRECT_URI: 'https://wh/cb'};
  assert.deepStrictEqual(tiktokApp('foodlore', {env, secretsFile: file}), {own: false, clientKey: 'whkey', clientSecret: 'whsecret', redirectUri: 'https://wh/cb'});
  saveSecrets('foodlore', {tiktokApp: {clientKey: 'flkey', clientSecret: 'flsecret', redirectUri: 'https://fl/cb'}}, file);
  assert.deepStrictEqual(tiktokApp('foodlore', {env, secretsFile: file}), {own: true, clientKey: 'flkey', clientSecret: 'flsecret', redirectUri: 'https://fl/cb'});
  assert.strictEqual(tiktokApp('wehumanity', {env, secretsFile: file}).clientKey, 'whkey');
  assert.strictEqual(tiktokAppByKey('flkey', {env, secretsFile: file}).clientSecret, 'flsecret', 'a token refreshes through the app it came from');
  assert.strictEqual(tiktokAppByKey('whkey', {env, secretsFile: file}).clientSecret, 'whsecret');
  assert.strictEqual(tiktokAppByKey(undefined, {env, secretsFile: file}).clientKey, 'whkey', 'older sign-ins without a key are WE, HUMANITY\'s');
});
