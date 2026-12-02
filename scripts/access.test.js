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
  assert.match(ok.cookie, /^studio_access=[a-f0-9]{64}; Max-Age=\d+; Path=\/; HttpOnly; SameSite=Strict$/);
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
