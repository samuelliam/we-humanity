'use strict';

const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const access = require('./access');

const fileIn = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'access-')), '.studio-access.json');

test('a code is created once, kept private, and easy to type', () => {
  const file = fileIn();
  const first = access.settings(file);
  assert.match(first.code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.deepStrictEqual(access.settings(file), first, 'the same code on every start');
  assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
});

test('the right code signs a device in; the cookie is what is checked afterwards', () => {
  const file = fileIn();
  const {code} = access.settings(file);
  assert.match(access.signIn('WRONG123', '1.1.1.1', {file}).error, /not right/);
  const ok = access.signIn(code.toLowerCase().replace(/(....)/, '$1 '), '1.1.1.1', {file});
  assert.match(ok.cookie, /^studio_access=[a-f0-9]{64}; Max-Age=\d+; Path=\/; HttpOnly; SameSite=Lax$/);
  const value = ok.cookie.split(';')[0];
  assert.strictEqual(access.signedIn({headers: {cookie: `x=1; ${value}`}}, {file}), true);
  assert.strictEqual(access.signedIn({headers: {cookie: `${value.slice(0, -1)}0`}}, {file}), false);
  assert.strictEqual(access.signedIn({headers: {}}, {file}), false);
});

test('guessing is limited to ten tries per ten minutes', () => {
  const file = fileIn();
  const {code} = access.settings(file);
  for (let i = 0; i < 10; i++) access.signIn('NOPE', '9.9.9.9', {file, now: 1000});
  assert.match(access.signIn(code, '9.9.9.9', {file, now: 2000}).error, /Too many/);
  assert.ok(access.signIn(code, '9.9.9.9', {file, now: 1000 + 11 * 60 * 1000}).cookie, 'allowed again later');
});

test('no code on an iPhone hotspot, but only when this Mac is on one too', () => {
  const mac = ['127.0.0.1', '172.20.10.4'];
  assert.strictEqual(access.onHotspot('172.20.10.1', mac), true, 'the iPhone itself');
  assert.strictEqual(access.onHotspot('::ffff:172.20.10.3', mac), true);
  assert.strictEqual(access.onHotspot('172.20.10.15', mac), false, 'outside the hotspot range');
  assert.strictEqual(access.onHotspot('192.168.1.20', mac), false, 'home Wi-Fi still needs the code');
  assert.strictEqual(access.onHotspot('172.20.10.1', ['127.0.0.1', '192.168.1.5']), false, 'a lookalike address on another network is not trusted');
});

test('a connection that arrived through the hotspot connection is trusted, by IPv4 or IPv6', () => {
  const interfaces = {
    lo0: [{family: 'IPv4', address: '127.0.0.1'}],
    en0: [{family: 'IPv4', address: '172.20.10.4'}, {family: 'IPv6', address: 'fe80::1c2b:aaaa:bbbb:cccc'}],
    en5: [{family: 'IPv4', address: '192.168.1.5'}],
  };
  assert.strictEqual(access.arrivedViaHotspot('172.20.10.4', interfaces), true);
  assert.strictEqual(access.arrivedViaHotspot('::ffff:172.20.10.4', interfaces), true);
  assert.strictEqual(access.arrivedViaHotspot('fe80::1c2b:aaaa:bbbb:cccc%en0', interfaces), true, 'the phone reaching the Mac by name over IPv6');
  assert.strictEqual(access.arrivedViaHotspot('192.168.1.5', interfaces), false, 'home Wi-Fi still needs the code');
  assert.strictEqual(access.arrivedViaHotspot('172.20.10.4', {en0: [{family: 'IPv4', address: '10.0.0.4'}]}), false, 'no hotspot, no trust');
});
