'use strict';

const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const logo = require('./logo');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

function account() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logo-'));
  fs.writeFileSync(path.join(dir, 'foodlore.json'), JSON.stringify({id: 'foodlore', name: 'Food Lore', handle: 'food.lore', description: 'a series about food', pillars: ['P'], subThemes: [{name: 'S', examples: 'e'}]}));
  return dir;
}

test('a logo is generated as a square image, kept as an option, then chosen', async () => {
  const dir = account();
  let sent;
  const fetchImpl = async (url, options) => {
    sent = {url, body: JSON.parse(options.body), key: options.headers['x-goog-api-key']};
    return {ok: true, json: async () => ({candidates: [{content: {parts: [{text: 'here'}, {inlineData: {mimeType: 'image/png', data: PNG.toString('base64')}}]}}]})};
  };
  const {candidate} = await logo.generateLogo('foodlore', {style: 'a steaming bowl', fetchImpl, key: 'k', model: 'img', dir, resize: false});
  assert.match(sent.url, /models\/img:generateContent$/);
  assert.strictEqual(sent.key, 'k');
  assert.deepStrictEqual(sent.body.generationConfig.imageConfig, {aspectRatio: '1:1'});
  assert.match(sent.body.contents[0].parts[0].text, /"Food Lore"[\s\S]*No words[\s\S]*a steaming bowl/);
  assert.ok(logo.candidateFile(candidate, {dir}));
  assert.strictEqual(logo.candidateFile('../../etc/passwd', {dir}), null, 'only names it made are served');

  const {candidate: other} = await logo.generateLogo('foodlore', {fetchImpl, key: 'k', dir, resize: false});
  assert.deepStrictEqual(logo.useLogo('foodlore', candidate, {dir}), {logo: 'foodlore.logo.png'});
  assert.deepStrictEqual(fs.readFileSync(logo.logoFile('foodlore', {dir})), PNG);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'foodlore.json'), 'utf8')).logo, 'foodlore.logo.png');
  assert.strictEqual(logo.candidateFile(other, {dir}), null, 'the other options are cleared');
  assert.throws(() => logo.useLogo('foodlore', other, {dir}), /expired/);
});

test('missing account, key or image give clear messages', async () => {
  const dir = account();
  await assert.rejects(logo.generateLogo('nobody', {key: 'k', dir}), /Save the account first/);
  await assert.rejects(logo.generateLogo('foodlore', {key: '', dir}), /GEMINI_API_KEY/);
  const noImage = async () => ({ok: true, json: async () => ({candidates: [{content: {parts: [{text: 'sorry'}]}}]})});
  await assert.rejects(logo.generateLogo('foodlore', {fetchImpl: noImage, key: 'k', dir, resize: false}), /no image/);
});
