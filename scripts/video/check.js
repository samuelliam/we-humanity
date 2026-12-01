'use strict';

// Checks on agent-written scenes. `checkSource` runs before any of the code executes (safety);
// `checkQa` judges what the rendered page actually showed (text, layout, reading time).
// Neither is the security boundary: scenes also render inside runner/sandbox.sb.txt.

const fs = require('fs');
const path = require('path');

const REELS_DIR = path.resolve(__dirname, '..', '..', 'video', 'reels');
const ts = () => require(path.join(REELS_DIR, 'node_modules', 'typescript'));

const FPS = 30;
const MIN_SECONDS = 25;
const MAX_SECONDS = 90;
const MAX_CHAPTER_SECONDS = 20;
/** Silence allowed after a chapter's narration (the last chapter may hold its call to action longer). */
const MAX_SLACK = 0.3;
const MAX_LAST_SLACK = 0.4;
/** The opening picture must cover at least this share of the screen (HERO does; CARD does not). */
const HOOK_AREA = 0.36;
const MAX_SOURCE_BYTES = 60 * 1024;
const WORDS_PER_SECOND = 5.5;
const QA_STEP = 15;

const IMPORTS = {
  react: new Set(['default', 'useMemo']),
  remotion: new Set(['AbsoluteFill', 'Easing', 'Sequence', 'interpolate', 'interpolateColors', 'random', 'spring', 'useCurrentFrame']),
  './kit': null,
};
const REACT_MEMBERS = new Set(['FC', 'Fragment', 'ReactNode', 'CSSProperties', 'SVGProps', 'useMemo', 'ReactElement']);
const GLOBALS = new Set(['Math', 'Array', 'Number', 'Object', 'undefined', 'NaN', 'Infinity', 'Record', 'Readonly', 'Partial', 'Pick', 'Omit']);
const MEMBERS = {
  Object: new Set(['entries', 'keys', 'values']),
  Array: new Set(['from', 'isArray']),
  Number: new Set(['isFinite', 'isNaN']),
};
const BANNED_NAMES = new Set([
  'constructor', '__proto__', 'prototype', 'fetch', 'eval', 'Function', 'window', 'document', 'globalThis', 'self', 'navigator',
  'location', 'localStorage', 'sessionStorage', 'indexedDB', 'require', 'module', 'process', 'XMLHttpRequest', 'WebSocket',
  'EventSource', 'Worker', 'dangerouslySetInnerHTML', 'innerHTML', 'ref', 'Reflect', 'Proxy', 'Symbol', 'Date', 'crypto',
  'performance', 'setTimeout', 'setInterval', 'requestAnimationFrame', 'postMessage', 'delayRender', 'continueRender', 'staticFile',
  'createElement', 'ownerDocument', 'defaultView', 'getRootNode', 'call', 'apply', 'bind',
]);
const ELEMENTS = new Set([
  'div', 'span', 'svg', 'g', 'path', 'rect', 'circle', 'line', 'ellipse', 'polygon', 'polyline', 'defs', 'linearGradient',
  'radialGradient', 'stop', 'clipPath', 'mask', 'filter', 'feGaussianBlur', 'feOffset', 'feBlend', 'pattern', 'marker',
]);

function checkSource(source, {slideCount, projectDir, minSeconds = {}} = {}) {
  const errors = [];
  if (Buffer.byteLength(source) > MAX_SOURCE_BYTES) return [`Scene.tsx is larger than ${MAX_SOURCE_BYTES / 1024} KB.`];
  const t = ts();
  const K = t.SyntaxKind;
  const file = t.createSourceFile('Scene.tsx', source, t.ScriptTarget.ES2020, true, t.ScriptKind.TSX);
  const at = (node) => `line ${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}`;
  const fail = (node, text) => errors.push(`${at(node)}: ${text}`);
  if (file.parseDiagnostics.length) {
    return file.parseDiagnostics.slice(0, 5).map((d) => `Syntax error, line ${file.getLineAndCharacterOfPosition(d.start).line + 1}: ${t.flattenDiagnosticMessageText(d.messageText, ' ')}`);
  }
  if (/@ts-(ignore|expect-error|nocheck)/.test(source)) errors.push('TypeScript checks must not be switched off.');

  // Every name the file declares; anything else must be an allowed global.
  const declared = new Set();
  const collect = (node) => {
    if (node.name && t.isIdentifier(node.name) && !t.isPropertyAssignment(node) && !t.isPropertySignature(node) && !t.isPropertyAccessExpression(node) && !t.isJsxAttribute(node)) declared.add(node.name.text);
    if (t.isImportClause(node) && node.name) declared.add(node.name.text);
    t.forEachChild(node, collect);
  };
  collect(file);
  for (const name of declared) if (GLOBALS.has(name)) errors.push(`"${name}" must not be redeclared.`);

  const bannedSyntax = {
    [K.WhileStatement]: 'while loops', [K.DoStatement]: 'do loops', [K.ForStatement]: 'for loops (use array methods)', [K.ForInStatement]: 'for-in loops',
    [K.NewExpression]: '"new"', [K.ClassDeclaration]: 'classes', [K.ClassExpression]: 'classes', [K.AwaitExpression]: 'await', [K.YieldExpression]: 'generators',
    [K.ThisKeyword]: '"this"', [K.DeleteExpression]: 'delete', [K.TaggedTemplateExpression]: 'tagged templates', [K.MetaProperty]: 'import.meta',
    [K.AnyKeyword]: 'the "any" type', [K.UnknownKeyword]: 'the "unknown" type', [K.NonNullExpression]: 'non-null assertions', [K.WithStatement]: 'with',
    [K.TypeAssertionExpression]: 'type assertions', [K.ExportAssignment]: 'default exports', [K.ExportDeclaration]: 're-exports', [K.ImportEqualsDeclaration]: 'import =',
    [K.ModuleDeclaration]: 'declare/namespace', [K.RegularExpressionLiteral]: 'regular expressions', [K.TryStatement]: 'try/catch', [K.LabeledStatement]: 'labels',
  };

  const visit = (node) => {
    if (bannedSyntax[node.kind]) fail(node, `${bannedSyntax[node.kind]} not allowed.`);
    if (t.isFunctionLike(node) && (node.modifiers || []).some((m) => m.kind === K.AsyncKeyword)) fail(node, 'async functions not allowed.');
    if (node.modifiers && node.modifiers.some((m) => m.kind === K.DeclareKeyword)) fail(node, 'declare not allowed.');
    if (t.isAsExpression(node) && !(t.isTypeReferenceNode(node.type) && node.type.getText(file) === 'const')) fail(node, 'type assertions not allowed (only "as const").');

    if (t.isImportDeclaration(node)) {
      const from = node.moduleSpecifier.text;
      if (!Object.hasOwn(IMPORTS, from)) fail(node, `import from "${from}" not allowed; use react, remotion or ./kit.`);
      else if (IMPORTS[from]) {
        const clause = node.importClause;
        const names = [];
        if (clause?.name) names.push('default');
        if (clause?.namedBindings) {
          if (t.isNamespaceImport(clause.namedBindings)) names.push('*');
          else for (const el of clause.namedBindings.elements) names.push((el.propertyName || el.name).text);
        }
        for (const name of names) if (!IMPORTS[from].has(name)) fail(node, `"${name}" from "${from}" not allowed.`);
      } else if (node.importClause?.namedBindings && t.isNamespaceImport(node.importClause.namedBindings)) fail(node, 'import * not allowed.');
      return;
    }
    if (t.isCallExpression(node) && node.expression.kind === K.ImportKeyword) fail(node, 'dynamic import not allowed.');

    if (t.isIdentifier(node)) {
      if (BANNED_NAMES.has(node.text)) fail(node, `"${node.text}" not allowed.`);
      const p = node.parent;
      const isMemberName = (t.isPropertyAccessExpression(p) && p.name === node) || (t.isPropertyAssignment(p) && p.name === node)
        || (t.isPropertySignature(p) && p.name === node) || t.isJsxAttribute(p) || (t.isQualifiedName(p) && p.right === node)
        || (t.isBindingElement(p) && p.propertyName === node);
      const isTag = (t.isJsxOpeningElement(p) || t.isJsxSelfClosingElement(p) || t.isJsxClosingElement(p)) && p.tagName === node;
      if (!isMemberName && !isTag && !declared.has(node.text) && !GLOBALS.has(node.text) && node.text !== 'const') fail(node, `unknown name "${node.text}".`);
    }
    if (t.isPropertyAccessExpression(node) || t.isQualifiedName(node)) {
      const base = (t.isQualifiedName(node) ? node.left : node.expression).getText(file);
      const name = (t.isQualifiedName(node) ? node.right : node.name).text;
      if (base === 'Math' && name === 'random') fail(node, 'Math.random not allowed; use random(seed) from remotion.');
      if (base === 'React' && !REACT_MEMBERS.has(name)) fail(node, `React.${name} not allowed.`);
      if (MEMBERS[base] && !MEMBERS[base].has(name)) fail(node, `${base}.${name} not allowed.`);
    }
    if (t.isIdentifier(node) && ['Object', 'Array', 'Math', 'Number', 'React'].includes(node.text)) {
      const p = node.parent;
      const ok = (t.isPropertyAccessExpression(p) && p.expression === node) || (t.isQualifiedName(p) && p.left === node) || t.isImportClause(p)
        || (t.isTypeReferenceNode(p) && node.text === 'Array') || (t.isPropertyAccessExpression(p) && p.name === node);
      if (!ok) fail(node, `"${node.text}" can only be used as ${node.text}.something.`);
    }
    if (t.isComputedPropertyName(node)) fail(node, 'computed property names not allowed.');
    if (t.isStringLiteralLike(node) || t.isTemplateHead?.(node) || t.isTemplateMiddle?.(node) || t.isTemplateTail?.(node) || t.isJsxText(node)) {
      const text = node.text;
      if (/:\/\/|^\/\/|javascript:|data:|url\((?!#)|@import|expression\(/i.test(text)) fail(node, 'URLs and CSS imports not allowed.');
      for (const word of ['constructor', '__proto__', 'prototype', 'innerHTML']) if (text.includes(word)) fail(node, `"${word}" not allowed in text.`);
    }
    if (t.isJsxOpeningElement(node) || t.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(file);
      if (/^[a-z]/.test(tag) && !ELEMENTS.has(tag)) fail(node, `<${tag}> not allowed.${['text', 'tspan', 'p', 'h1', 'h2'].includes(tag) ? ' Use Copy, Stat or Label for words.' : ''}`);
      for (const attr of node.attributes.properties) {
        if (!t.isJsxAttribute(attr)) continue;
        const name = attr.name.getText(file);
        if (/^on[A-Z]/.test(name) || /^data-/.test(name) || ['href', 'xlinkHref', 'src', 'srcSet', 'className', 'action', 'formAction'].includes(name)) fail(attr, `attribute "${name}" not allowed.`);
      }
    }
    if (t.isJsxText(node) && node.text.trim()) {
      const tag = t.isJsxElement(node.parent) ? node.parent.openingElement.tagName.getText(file) : '';
      if (tag !== 'Label') fail(node, 'words may only appear through Copy, Stat or Label.');
    }
    t.forEachChild(node, visit);
  };
  visit(file);

  // `export const chapters` must be a plain literal so its timing is known without running it.
  const exported = [];
  let chapters = null;
  for (const stmt of file.statements) {
    if (!(stmt.modifiers || []).some((m) => m.kind === K.ExportKeyword)) continue;
    if (!t.isVariableStatement(stmt)) { fail(stmt, 'only "chapters" may be exported.'); continue; }
    for (const d of stmt.declarationList.declarations) {
      exported.push(d.name.getText(file));
      if (d.name.getText(file) === 'chapters' && d.initializer && t.isArrayLiteralExpression(d.initializer)) chapters = d.initializer;
    }
  }
  if (!chapters || exported.length !== 1) errors.push('Export exactly one thing: const chapters: Chapter[] = [ ...literal objects... ].');
  else {
    const rows = chapters.elements.map((el) => {
      if (!t.isObjectLiteralExpression(el) || el.properties.length !== 3) return null;
      const get = (k) => el.properties.find((p) => t.isPropertyAssignment(p) && p.name.getText(file) === k)?.initializer;
      const [slide, seconds, comp] = [get('slide'), get('seconds'), get('Component')];
      if (!slide || !seconds || !comp || !t.isNumericLiteral(slide) || !t.isNumericLiteral(seconds) || !t.isIdentifier(comp)) return null;
      return {slide: Number(slide.text), seconds: Number(seconds.text)};
    });
    if (rows.includes(null)) errors.push('Each chapter must be {slide: 1, seconds: 7, Component: Name} with plain numbers.');
    else {
      const order = rows.map((r) => r.slide).join(',');
      const want = Array.from({length: slideCount ?? rows.length}, (_, i) => i + 1).join(',');
      if (order !== want) errors.push(`Chapters must cover slides ${want} in order (found ${order}).`);
      for (const r of rows) {
        if (r.seconds < 3 || r.seconds > MAX_CHAPTER_SECONDS) errors.push(`Chapter ${r.slide} lasts ${r.seconds}s; keep each between 3 and ${MAX_CHAPTER_SECONDS} seconds.`);
        if (minSeconds[r.slide] && r.seconds < minSeconds[r.slide]) errors.push(`Chapter ${r.slide} lasts ${r.seconds}s but its narration needs at least ${minSeconds[r.slide]}s (narration.minSeconds).`);
        const slack = r.slide === rows.length ? MAX_LAST_SLACK : MAX_SLACK;
        if (minSeconds[r.slide] && r.seconds > minSeconds[r.slide] + slack + 1e-9) errors.push(`Chapter ${r.slide} lasts ${r.seconds}s but its narration ends at ${minSeconds[r.slide]}s; silence loses viewers, so make it at most ${Math.round((minSeconds[r.slide] + slack) * 10) / 10}s.`);
      }
      const total = rows.reduce((sum, r) => sum + r.seconds, 0);
      if (total < MIN_SECONDS || total > MAX_SECONDS) errors.push(`The video lasts ${total.toFixed(1)}s; it must be ${MIN_SECONDS}–${MAX_SECONDS}s.`);
    }
  }
  if (!errors.length && projectDir) errors.push(...checkTypes(projectDir));
  return [...new Set(errors)].slice(0, 25);
}

/** Type check, plus: obj[key] is only allowed when key is a number, so names cannot be built at run time. */
function checkTypes(projectDir) {
  const t = ts();
  const scene = path.join(projectDir, 'src', 'Scene.tsx');
  const raw = t.readConfigFile(path.join(projectDir, 'tsconfig.json'), t.sys.readFile).config;
  const parsed = t.parseJsonConfigFileContent(raw, t.sys, projectDir);
  const program = t.createProgram([path.join(projectDir, 'src', 'index.ts')], {...parsed.options, noEmit: true, noUnusedLocals: false});
  const checker = program.getTypeChecker();
  const file = program.getSourceFile(scene) || program.getSourceFile(fs.realpathSync(scene));
  const line = (pos) => file.getLineAndCharacterOfPosition(pos).line + 1;
  const errors = t.getPreEmitDiagnostics(program, file).slice(0, 12)
    .map((d) => `line ${line(d.start || 0)}: ${t.flattenDiagnosticMessageText(d.messageText, ' ').slice(0, 300)}`);
  const visit = (node) => {
    if (t.isElementAccessExpression(node)) {
      const type = checker.getTypeAtLocation(node.argumentExpression);
      if (!(type.flags & t.TypeFlags.NumberLike)) errors.push(`line ${line(node.getStart())}: index [${node.argumentExpression.getText()}] must be a number; use .property instead.`);
    }
    t.forEachChild(node, visit);
  };
  visit(file);
  return errors;
}

const hit = (a, b, pad = 4) => a.x + pad < b.x + b.w && b.x + pad < a.x + a.w && a.y + pad < b.y + b.h && b.y + pad < a.y + a.h;

function checkQa(frames, brief, chapterFrames) {
  const problems = new Map();
  const add = (key, frame, text) => { if (!problems.has(key)) problems.set(key, `at ${(frame / FPS).toFixed(1)}s: ${text}`); };
  const total = chapterFrames.reduce((a, b) => a + b, 0);
  const expected = Math.ceil(total / QA_STEP);
  if (frames.length < expected - 1) return {errors: [`Only ${frames.length} of ${expected} sampled frames rendered.`], labels: [], stats: []};
  const bounds = [0];
  for (const n of chapterFrames) bounds.push(bounds[bounds.length - 1] + n);
  const visible = new Map();
  const labels = new Set();
  const stats = new Set();

  // The first frame decides whether people stop scrolling, and is often the thumbnail.
  const first = frames.find((f) => f.frame === 0);
  if (first) {
    const ready = (kinds) => first.items.some((i) => kinds.includes(i.kind) && i.opacity >= 0.9);
    if (!first.items.some((i) => i.kind === 'copy' && i.ref === 's1.heading' && i.opacity >= 0.9)) add('hook', 0, 'the slide 1 heading must be fully on screen from the very first frame (at={0}, no entrance).');
    if (!ready(['photo', 'panel'])) add('hook image', 0, 'a photo or drawing must be fully on screen from the very first frame (at={0}).');
    else if (!first.items.some((i) => ['photo', 'panel'].includes(i.kind) && i.opacity >= 0.9 && i.w * i.h >= HOOK_AREA * 1080 * 1920)) add('hook size', 0, 'the opening picture is too small to stop the scroll; use {...HERO} for it and {...HERO_TEXT} for the slide 1 words.');
  }
  for (const {frame, items, stray} of frames) {
    const nearCut = bounds.some((b) => Math.abs(frame - b) <= 12);
    for (const text of stray) add(`stray ${text}`, frame, `"${text}" is on screen outside Copy, Stat and Label.`);
    const shown = items.filter((i) => i.kind !== 'frame' && i.opacity >= 0.5);
    const words = shown.filter((i) => ['copy', 'label', 'stat'].includes(i.kind));
    if (!nearCut && !shown.length) add(`blank ${Math.floor(frame / 30)}`, frame, 'nothing is on screen.');
    for (const i of shown) {
      const name = `${i.kind} ${i.ref}`;
      if (i.kind === 'label') labels.add(i.ref);
      if (i.kind === 'stat') stats.add(i.ref);
      if (i.kind === 'photo' || i.kind === 'panel') {
        if (i.x < 0 || i.y < 0 || i.x + i.w > 1080 || i.y + i.h > 1920) add(`edge ${name}`, frame, `${name} runs off the screen.`);
        continue;
      }
      const where = `it covers x ${i.x}–${i.x + i.w}, y ${i.y}–${i.y + i.h}`;
      if (i.x < 96 || i.x + i.w > 984 || i.y < 330 || i.y + i.h > 1574) add(`safe ${name}`, frame, `${name} leaves the safe area (x 100–980, y 340–1570): ${where}.`);
      else if (i.x + i.w > 904 && i.y + i.h > 880 && i.y < 1640) add(`rail ${name}`, frame, `${name} runs under the TikTok/Instagram buttons (right of x 900 between y 880 and 1640): ${where}.`);
      if (i.clipped || i.wide) add(`clip ${name}`, frame, `${name} is cut off by its container.`);
    }
    for (let a = 0; a < words.length; a++) for (let b = a + 1; b < words.length; b++) {
      if (hit(words[a], words[b])) add(`hit ${words[a].ref}|${words[b].ref}`, frame, `${words[a].kind} "${words[a].ref}" overlaps ${words[b].kind} "${words[b].ref}".`);
    }
    for (const credit of items.filter((i) => i.kind === 'credit' && i.opacity >= 0.5)) {
      for (const w of words) if (hit(credit, w)) add(`credit ${credit.ref}|${w.ref}`, frame, `${w.kind} "${w.ref}" covers the image credit.`);
    }
    for (const i of shown) {
      if (i.kind !== 'copy') continue;
      const [, index, field] = String(i.ref).match(/^s(\d+)\.(\w+)$/) || [];
      const want = brief.slides.find((s) => s.index === Number(index))?.[field];
      if (!want || i.text !== want.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()) add(`text ${i.ref}`, frame, `${i.ref} does not match the approved text.`);
    }
    for (const i of items) if (i.kind === 'copy' && i.opacity >= 0.9) visible.set(i.ref, (visible.get(i.ref) || 0) + QA_STEP / FPS);
  }

  const errors = [...problems.values()];
  for (const [i, slide] of brief.slides.entries()) {
    for (const field of ['heading', 'body', 'cta']) {
      if (!slide[field]) continue;
      const clip = slide.narration?.[field];
      if (clip) {
        // Narrated: the words must be on screen while they are being spoken.
        const from = bounds[i] + Math.ceil((clip.start + 0.2) * FPS);
        const to = bounds[i] + Math.floor((clip.start + clip.seconds - 0.2) * FPS);
        const due = frames.filter((f) => f.frame >= from && f.frame <= to);
        const ref = `s${slide.index}.${field}`;
        const shownWhile = due.filter((f) => f.items.some((x) => x.kind === 'copy' && x.ref === ref && x.opacity >= 0.9)).length;
        if (due.length && shownWhile < due.length * 0.8) {
          const at = (bounds[i] / FPS + clip.start).toFixed(1);
          errors.push(`Slide ${slide.index} ${field} is spoken from ${at}s for ${clip.seconds}s but is on screen for only ${Math.round((shownWhile / due.length) * 100)}% of that time; show it while it is spoken.`);
        }
        continue;
      }
      const need = Math.max(0.5, slide[field].replace(/\*/g, '').split(/\s+/).length / WORDS_PER_SECOND);
      const got = visible.get(`s${slide.index}.${field}`) || 0;
      if (!got) errors.push(`Slide ${slide.index} ${field} never appears.`);
      else if (got + 0.5 < need) errors.push(`Slide ${slide.index} ${field} is readable for about ${got.toFixed(1)}s; it needs ${need.toFixed(1)}s.`);
    }
  }
  return {errors: errors.slice(0, 20), labels: [...labels], stats: [...stats]};
}

module.exports = {checkSource, checkTypes, checkQa, MIN_SECONDS, MAX_SECONDS, MAX_CHAPTER_SECONDS, REELS_DIR};
