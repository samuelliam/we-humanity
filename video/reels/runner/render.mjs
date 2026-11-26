// Renders one prepared job folder. Started by the job runner inside the macOS sandbox
// (see runner/sandbox.sb.txt): no network beyond this process, no access to repo secrets.
// usage: node render.mjs <jobDir> stills <frame,frame,...> | qa | video
import {bundle} from '@remotion/bundler';
import {renderFrames, renderMedia, renderStill, selectComposition} from '@remotion/renderer';
import fs from 'node:fs';
import path from 'node:path';

const [jobDir, mode, list] = process.argv.slice(2);
const out = path.join(jobDir, 'out');
const emit = (event) => console.log('@@' + JSON.stringify(event));
const chromiumOptions = {flags: {'host-resolver-rules': 'MAP * ~NOTFOUND , EXCLUDE localhost'}};
// Each parallel frame is a Chrome tab; under memory pressure Chrome's helpers crash at start-up.
const concurrency = Math.max(1, Number(process.env.VIDEO_RENDER_CONCURRENCY) || 2);

try {
  const serveUrl = await bundle({
    entryPoint: path.join(jobDir, 'src', 'index.ts'),
    publicDir: path.join(jobDir, 'public'),
    outDir: path.join(jobDir, 'bundle'),
    enableCaching: false,
  });
  const base = {
    serveUrl,
    chromiumOptions,
    // A copy outside ~/Documents (see scripts/video/render.js); macOS may refuse Chrome's helpers there.
    browserExecutable: process.env.BROWSER_EXECUTABLE || null,
    timeoutInMilliseconds: 60000,
    onBrowserLog: (log) => log.type === 'error' && emit({type: 'browser-error', text: log.text.slice(0, 500)}),
  };
  const composition = await selectComposition({...base, id: 'Story'});
  const {durationInFrames, fps, width, height} = composition;
  emit({type: 'composition', durationInFrames, fps, width, height});
  fs.mkdirSync(out, {recursive: true});
  if (mode === 'stills') {
    for (const frame of list.split(',').map(Number)) {
      const output = path.join(out, `f${frame}.jpg`);
      await renderStill({...base, composition, frame, output, imageFormat: 'jpeg', jpegQuality: 85});
      emit({type: 'still', frame, output});
    }
  } else if (mode === 'qa') {
    const seen = new Map();
    await renderFrames({
      ...base, composition, inputProps: {qa: true}, imageFormat: 'jpeg', everyNthFrame: 15, concurrency, outputDir: path.join(out, 'qa'),
      onStart: () => undefined, onFrameUpdate: () => undefined,
      onBrowserLog: (log) => {
        if (log.text.startsWith('@@QA')) {
          const data = JSON.parse(log.text.slice(4));
          if (data.frame % 15 === 0) seen.set(data.frame, data);
        } else if (log.type === 'error') emit({type: 'browser-error', text: log.text.slice(0, 500)});
      },
    });
    const file = path.join(out, 'qa.json');
    fs.writeFileSync(file, JSON.stringify([...seen.values()].sort((a, b) => a.frame - b.frame)));
    emit({type: 'qa', file, frames: seen.size});
  } else {
    let last = -1;
    const output = path.join(out, 'video.mp4');
    const started = Date.now();
    await renderMedia({
      ...base, composition, codec: 'h264', crf: 18, concurrency, audioCodec: 'aac', audioBitrate: '160k', outputLocation: output, imageFormat: 'jpeg',
      licenseKey: 'free-license', isProduction: false,
      onProgress: ({progress}) => {
        const pct = Math.floor(progress * 100);
        if (pct >= last + 5) emit({type: 'progress', pct: (last = pct)});
      },
    });
    emit({type: 'video', output, seconds: Math.round((Date.now() - started) / 1000)});
  }
  process.exit(0);
} catch (err) {
  emit({type: 'error', text: String(err?.message || err).slice(0, 2000)});
  process.exit(1);
}
