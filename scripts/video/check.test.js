'use strict';

// Bad scenes must fail. Each case is the reference scene plus one change.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {checkSource, checkQa, REELS_DIR} = require('./check');

const good = fs.readFileSync(path.join(REELS_DIR, 'fixtures', 'shophouse', 'Scene.tsx'), 'utf8');
const brief = JSON.parse(fs.readFileSync(path.join(REELS_DIR, 'fixtures', 'shophouse', 'brief.json'), 'utf8'));
const add = (code) => good.replace('const CARD', `${code}\nconst CARD`);
const swap = (a, b) => { assert.ok(good.includes(a), `fixture changed: ${a}`); return good.replace(a, b); };
const inCover = (jsx) => swap('<Words slide={1}', `${jsx}<Words slide={1}`);

const bad = {
  fetch: add('const a = fetch("x");'),
  'aliased constructor': add('const c = "a".constructor;'),
  'destructured constructor': add('const {constructor: c} = "a";'),
  'built property name': add('const k = "con" + "structor"; const c = ("a")[k];'),
  'string index': add('const c = [1]["at"];'),
  'Object alias': add('const O = Object; const c = O.keys({});'),
  'Object.getPrototypeOf': add('const c = Object.getPrototypeOf(1);'),
  'Function via call': add('const c = [].map.call([], () => 1);'),
  'window': add('const w = window;'),
  'undeclared global': add('const w = parent;'),
  'globalThis in type-safe form': add('const w = globalThis;'),
  'secret import': swap("from './kit';", "from './kit';\nimport s from '../../../../../.env';"),
  'json import': swap("from './kit';", "from './kit';\nimport s from './brief.json';"),
  'node import': swap("from './kit';", "from './kit';\nimport fs from 'node:fs';"),
  'remotion staticFile': swap("from './kit';", "from './kit';\nimport {staticFile} from 'remotion';"),
  'remotion namespace': swap("from './kit';", "from './kit';\nimport * as R from 'remotion';"),
  'dynamic import': add('const x = import("remotion");'),
  're-export': good + "\nexport * from 'remotion';",
  eval: add('const x = eval("1");'),
  'new Image': add('const x = new Image();'),
  'any cast': add('const x = ({} as any).foo;'),
  'ts-ignore': add('// @ts-ignore\nconst x: number = "a";'),
  'type error': add('const x: number = "a";'),
  'infinite loop': add('const f = () => { while (true) {} };'),
  'Math.random': add('const r = Math.random();'),
  Date: add('const d = Date.now();'),
  'raw words': inCover('<div>Invented claim</div>'),
  'svg text': inCover('<svg><text>Invented</text></svg>'),
  'remote css image': inCover('<div style={{background: "url(https://x.test/a.png)"}} />'),
  'img tag': inCover('<img src="a.png" />'),
  iframe: inCover('<iframe />'),
  'event handler': inCover('<div onClick={() => undefined} />'),
  'spoofed marker': inCover('<div data-wh="copy" />'),
  dangerouslySetInnerHTML: inCover('<div dangerouslySetInnerHTML={{__html: "x"}} />'),
  'too long': swap('seconds: 8,', 'seconds: 60,'),
  'computed timing': swap('seconds: 8,', 'seconds: 4 + 4,'),
  'missing slide': swap("  {slide: 3, seconds: 8, Component: Chimney},\n", ''),
  'second export': add('export const x = 1;'),
  'syntax error': good + '\nconst = ;',
};

function run() {
  // A throwaway project so the type-aware checks run too.
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-check-'));
  try {
    fs.cpSync(path.join(REELS_DIR, 'src'), path.join(dir, 'src'), {recursive: true});
    fs.copyFileSync(path.join(REELS_DIR, 'tsconfig.json'), path.join(dir, 'tsconfig.json'));
    fs.writeFileSync(path.join(dir, 'src', 'brief.json'), JSON.stringify(brief));
    fs.symlinkSync(path.join(REELS_DIR, 'node_modules'), path.join(dir, 'node_modules'));
    const check = (source) => {
      fs.writeFileSync(path.join(dir, 'src', 'Scene.tsx'), source);
      return checkSource(source, {slideCount: 5, projectDir: dir});
    };
    assert.deepStrictEqual(check(good), [], 'the reference scene must pass');
    for (const [name, source] of Object.entries(bad)) assert.ok(check(source).length, `bad scene passed: ${name}`);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }

  // On-screen checks, on synthetic frames.
  const chapterFrames = [150, 150, 150, 150, 150];
  const textOf = (ref) => { const m = /^s(\d)\.(\w+)$/.exec(ref || ''); return m ? brief.slides[m[1] - 1][m[2]].replace(/\*\*/g, '') : undefined; };
  const item = (o) => ({kind: 'copy', text: textOf(o.ref), x: 80, y: 1000, w: 900, h: 200, opacity: 1, size: 60, clipped: false, wide: false, ...o});
  const frames = (change = (x) => x) => Array.from({length: 50}, (_, n) => {
    const s = Math.floor(n / 10) + 1;
    const items = [item({ref: `s${s}.heading`}), item({ref: `s${s}.body`, y: 1220}), item({kind: 'credit', ref: `s${s}`, x: 100, y: 880, w: 200, h: 40})];
    if (s === 5) items.push(item({ref: 's5.cta', y: 1440, h: 60}));
    return change({frame: n * 15, items, stray: []}, n, s);
  });
  const qa = (change) => checkQa(frames(change), brief, chapterFrames).errors.join(' | ');
  assert.strictEqual(qa(), '');
  assert.match(qa((f) => ({...f, stray: ['Hidden claim']})), /Hidden claim/);
  assert.match(qa((f, n, s) => ({...f, items: f.items.map((i) => (i.ref === `s${s}.body` ? {...i, y: 1100} : i))})), /overlaps/);
  assert.match(qa((f) => ({...f, items: f.items.map((i) => ({...i, clipped: i.kind === 'copy'}))})), /cut off/);
  assert.match(qa((f) => ({...f, items: f.items.map((i) => ({...i, x: i.x + 200}))})), /safe area/);
  assert.match(qa((f) => ({...f, items: f.items.filter((i) => i.ref !== 's3.body')})), /Slide 3 body never appears/);
  assert.match(qa((f, n) => ({...f, items: f.items.map((i) => (n % 10 > 1 && /body/.test(i.ref) ? {...i, opacity: 0.2} : i))})), /readable for/);
  assert.match(qa((f) => ({...f, items: f.items.map((i) => (i.ref === 's2.body' ? {...i, text: `${i.text} !`} : i))})), /does not match the approved text/);
  assert.match(qa((f, n) => (n === 5 ? {...f, items: []} : f)), /nothing is on screen/);
  assert.match(qa((f, n, s) => ({...f, items: [...f.items, item({kind: 'label', ref: 'x', x: 90, y: 870, w: 300, h: 60})]})), /covers the image credit/);
  assert.match(checkQa(frames().slice(0, 20), brief, chapterFrames).errors[0], /sampled frames/);
  console.log(`Video checks passed (${Object.keys(bad).length} bad scenes rejected).`);
}

module.exports = {run};
if (require.main === module) run();
