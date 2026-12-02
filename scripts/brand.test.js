'use strict';

const test = require('node:test');
const assert = require('assert');
const brand = require('./brand');

const guide = () => ({colors: {dark: '#10202A', light: '#F4F1E8', text: '#14181C', muted: '#5C6670', accent: '#22C3B0', accentDeep: '#E2612B'}, headingFont: 'Futura', bodyFont: 'Avenir Next', tone: ['playful'], dos: ['Use the robot'], donts: ['No clutter']});

test('a guide is checked: colours, fonts and readable text', () => {
  assert.deepStrictEqual(brand.validateBrand(guide()), []);
  assert.match(brand.validateBrand({...guide(), colors: {...guide().colors, accent: 'teal'}}).join(), /Accent colour/);
  assert.match(brand.validateBrand({...guide(), headingFont: 'Comic Sans'}).join(), /heading font/);
  assert.match(brand.validateBrand({...guide(), colors: {...guide().colors, text: '#DDDDDD'}}).join(), /contrast/);
  assert.ok(brand.contrast('#000000', '#FFFFFF') > 20);
});

test('the guide becomes a carousel theme and a video palette', () => {
  const r = brand.renderBrand({brand: guide()});
  assert.deepStrictEqual(Object.keys(r.theme).sort(), ['accentOnDark', 'accentOnLight', 'bg', 'cardBg', 'cardBorder', 'isDarkCard', 'surfaceBody', 'surfaceMuted', 'surfaceText']);
  assert.strictEqual(r.theme.bg, '#10202A');
  assert.strictEqual(r.theme.accentOnDark, '#22C3B0');
  assert.strictEqual(r.palette.paper, '#F4F1E8');
  assert.strictEqual(r.palette.rust, '#E2612B');
  for (const key of ['paper', 'paperBright', 'tray', 'ink', 'body', 'muted', 'line', 'rust', 'ochre', 'tan', 'black', 'white']) assert.match(r.palette[key], /^#[0-9A-F]{6}$/, key);
  assert.match(r.headingFont, /^Futura/);
  assert.strictEqual(brand.renderBrand({}), null, 'no guide: the renderers keep their own look');
  assert.strictEqual(brand.renderBrand({brand: {...guide(), headingFont: 'x'}}), null, 'an invalid guide is never used');
  assert.strictEqual(brand.mix('#000000', '#FFFFFF', 0.5), '#808080');
});

test('the AI draft is cleaned, fonts kept to the list and text kept readable', async () => {
  let sent;
  const fetchImpl = async (url, options) => {
    sent = JSON.parse(options.body);
    return {ok: true, json: async () => ({candidates: [{content: {parts: [{text: JSON.stringify({colors: {dark: '#10202a', light: '#F4F1E8', text: '#EEEEEE', muted: '#5C6670', accent: '#22C3B0', accentDeep: '#E2612B'}, headingFont: 'Comic Sans', bodyFont: 'Avenir Next', tone: ['playful', 'bright'], dos: ['a'], donts: ['b']})}]}}]})};
  };
  const draft = await brand.draftBrand({name: 'Tiny Robot News', handle: 'tinyrobotnews', description: 'a series about tech'}, {fetchImpl, key: 'k'});
  assert.match(sent.contents[0].parts[0].text, /Tiny Robot News[\s\S]*Futura \(sans\)/);
  assert.strictEqual(draft.colors.dark, '#10202A');
  assert.strictEqual(draft.headingFont, 'Georgia', 'a font outside the list falls back');
  assert.strictEqual(draft.colors.text, '#161616', 'unreadable text colour is replaced');
  assert.deepStrictEqual(brand.validateBrand(draft), []);
});
