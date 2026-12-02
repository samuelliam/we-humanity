const assert = require('assert');
const m = require('./licence-filter.js');
const sample = require('./sample-commons.json');

// Licence normalisation
assert.strictEqual(m.normaliseLicence('CC BY-SA 4.0'), 'CC BY-SA');
assert.strictEqual(m.normaliseLicence('CC BY 2.0'), 'CC BY');
assert.strictEqual(m.normaliseLicence('CC BY-NC-SA 3.0'), null);
assert.strictEqual(m.normaliseLicence('CC BY-ND 4.0'), null);
assert.strictEqual(m.normaliseLicence('CC0'), 'CC0');
assert.strictEqual(m.normaliseLicence('Public domain'), 'Public domain');
assert.strictEqual(m.normaliseLicence('PD-old-70'), 'Public domain');
assert.strictEqual(m.normaliseLicence('All rights reserved'), null);
assert.strictEqual(m.normaliseLicence(''), null);

// Parse + filter each sample page
const pages = Object.values(sample.query.pages);
const parsed = pages.map(m.parseCommonsPage);
const byId = Object.fromEntries(parsed.map((c) => [c.pageid, c]));

assert.strictEqual(byId[101].artist, 'Jane Doe', 'HTML stripped from artist');
assert.strictEqual(m.filterCandidate(byId[101]).pass, true);
assert.strictEqual(m.filterCandidate(byId[102]).pass, false, 'NC licence rejected');
assert.match(m.filterCandidate(byId[102]).reasons.join(), /licence not allowed/);
assert.strictEqual(m.filterCandidate(byId[103]).pass, false, 'too small rejected');
assert.match(m.filterCandidate(byId[103]).reasons.join(), /too small/);
assert.strictEqual(m.filterCandidate(byId[104]).pass, false, 'PDF rejected');
assert.match(m.filterCandidate(byId[104]).reasons.join(), /not a supported image type/);

// Ranking: CC0 first, then by width
const ranked = m.filterAndRank(parsed);
assert.deepStrictEqual(ranked.map((c) => c.pageid), [105, 101], 'CC0 ranked above CC BY-SA');

// Credit string
const c101 = m.buildCredit(byId[101]);
assert.match(c101, /"Braun T3 pocket radio.jpg" by Jane Doe/);
assert.match(c101, /CC BY-SA/);
assert.match(c101, /creativecommons\.org\/licenses\/by-sa\/4\.0/);
assert.match(c101, /commons\.wikimedia\.org\/wiki\/File:Braun_T3_pocket_radio\.jpg/);
assert.match(c101, /no other changes/);
assert.match(m.buildCredit(byId[105]), /CC0/);
assert.match(m.buildCredit(byId[103]), /by Unknown author, public domain/);

// Missing imageinfo
assert.strictEqual(m.parseCommonsPage({ pageid: 9, title: 'x' }).ok, false);

const pano = m.filterCandidate({
  ok: true,
  isImage: true,
  licence: 'Public domain',
  pageUrl: 'https://commons.wikimedia.org/wiki/File:Scroll.jpg',
  downloadUrl: 'https://upload.wikimedia.org/scroll.jpg',
  width: 1280,
  height: 171,
});
assert.strictEqual(pano.pass, false, 'Expected 1280x171 panoramic image to be rejected');

console.log('All tests passed. Accepted, ranked:', ranked.map((c) => c.title));

// Live-data variants and entity decoding.
assert.strictEqual(m.normaliseLicence('CC BY-SA 3.0 de'), 'CC BY-SA');
assert.strictEqual(m.normaliseLicence('cc-by-sa-4.0'), 'CC BY-SA');
assert.strictEqual(m.normaliseLicence('pd'), 'Public domain');
const entityPage = JSON.parse(JSON.stringify(pages[0]));
entityPage.imageinfo[0].extmetadata.Artist = {value:'<b>A &amp; B</b> &quot;Studio&quot; &#39;One&#39; &nbsp; &#x26;'};
assert.strictEqual(m.parseCommonsPage(entityPage).artist, 'A & B "Studio" \'One\' &');
const missingURL = {...byId[101], licenseUrl:''};
assert.ok(!m.buildCredit(missingURL).includes('()'), 'missing licence URL omitted');
assert.ok(m.buildCredit(byId[101]).includes(byId[101].licenseUrl), 'licence URL retained');
const wrongObject = {...byId[101], title:'File:Braun SK 61.jpg'};
assert.strictEqual(m.filterCandidate(wrongObject).pass,true,'identity must be checked by candidate-selection stage');
console.log('Entity, licence URL and live-variant checks passed.');

// Slide token extraction, whole-word vs digit-token relevance, and rankForSlide.
const tokens = m.slideTokens({ subject: 'Braun T3 pocket radio', search_queries: ['Braun T3', 'Dieter Rams T3'] });
assert.ok(tokens.includes('braun') && tokens.includes('t3') && tokens.includes('radio'), 'extracts words and alphanumeric model codes');
assert.ok(!tokens.includes('a') && !tokens.includes('the'), 'excludes stop words');

const falseBraun = { ...byId[101], pageid: 201, title: 'File:Zdenka Braunerova painting.jpg', description: 'Oil painting', licence: 'Public domain', width: 3000 };
const realT3 = { ...byId[101], pageid: 202, title: 'File:Braun T3 pocket radio.jpg', description: 'Designed by Dieter Rams', licence: 'CC BY-SA', width: 1200 };
const widerT3 = { ...byId[101], pageid: 203, title: 'File:Braun T3 pocket radio.jpg', description: 'Designed by Dieter Rams', licence: 'CC BY-SA', width: 2400 };

assert.strictEqual(m.relevance(falseBraun, tokens), 0, 'braun must not match Braunerova');
assert.strictEqual(m.relevance({ ...byId[101], title: 'File:Braun SK 4.jpg', description: '' }, ['braun', 'sk4']), 2, 'digit token sk4 matches SK 4');

const slideRanked = m.rankForSlide([falseBraun, realT3, widerT3], tokens);
assert.deepStrictEqual(slideRanked.map((c) => c.pageid), [203, 202], 'drops 0-hit PD scan and ranks relevance then width');

const zeroHitFallback = m.rankForSlide([falseBraun], ['zzzqqq']);
assert.deepStrictEqual(zeroHitFallback.map((c) => c.pageid), [201], 'keeps passed candidates when all have 0 hits');
console.log('Relevance and slide ranking checks passed.');

// Openverse Tier 2 parser, licence normalisation, and credit builder.
assert.strictEqual(m.normaliseOpenverseLicence('cc0'), 'CC0');
assert.strictEqual(m.normaliseOpenverseLicence('pdm'), 'Public domain');
assert.strictEqual(m.normaliseOpenverseLicence('by'), 'CC BY');
assert.strictEqual(m.normaliseOpenverseLicence('by-sa'), 'CC BY-SA');
assert.strictEqual(m.normaliseOpenverseLicence('by-nc'), null);

const ovItem = {
  id: 'ov-uuid-1',
  title: 'Braun T3 Transistor Radio',
  url: 'https://example.org/braun-t3.jpg',
  foreign_landing_url: 'https://museum.example.org/items/t3',
  thumbnail: 'https://api.openverse.org/v1/images/ov-uuid-1/thumb/',
  width: 1600,
  height: 1200,
  filetype: 'jpg',
  license: 'by-sa',
  license_version: '4.0',
  license_url: 'https://creativecommons.org/licenses/by-sa/4.0/',
  creator: 'Museum Archive',
  source: 'smithsonian',
  tags: [{ name: 'braun' }, { name: 'radio' }],
};
const ovParsed = m.parseOpenversePage(ovItem);
assert.strictEqual(ovParsed.ok, true);
assert.strictEqual(ovParsed.mime, 'image/jpeg');
assert.strictEqual(ovParsed.licence, 'CC BY-SA');
assert.strictEqual(ovParsed.licenceRaw, 'CC BY-SA 4.0');
assert.strictEqual(m.filterCandidate(ovParsed).pass, true);
const ovCredit = m.buildCredit(ovParsed);
assert.match(ovCredit, /"Braun T3 Transistor Radio" by Museum Archive via smithsonian/);
assert.match(ovCredit, /CC BY-SA 4\.0/);

const ovNc = m.parseOpenversePage({ ...ovItem, id: 'ov-nc', license: 'by-nc' });
assert.strictEqual(m.filterCandidate(ovNc).pass, false, 'Openverse NC rejected');
console.log('Openverse fallback checks passed.');

// Guard against retired text model models/gemini-2.5-flash in workflow definitions.
const fs = require('fs');
const path = require('path');
for (const file of fs.readdirSync(path.join(__dirname, 'n8n')).filter((f) => /^WF.*\.json$/.test(f))) {
  const raw = fs.readFileSync(path.join(__dirname, 'n8n', file), 'utf8');
  assert.ok(!/gemini-2\.5-flash(?!-image)/.test(raw), `${file} must not use retired gemini-2.5-flash text model`);
}
console.log('Workflow Gemini model guard passed.');

// WF4 must avoid scanning embedded image payloads and preserve AI music picks end-to-end.
const wf4 = JSON.parse(fs.readFileSync(path.join(__dirname, 'n8n', 'WF4-social-carousel-publish.json'), 'utf8'));
const renderCode = wf4.nodes.find((node) => node.name === 'Render Carousel Slides').parameters.jsCode;
const publishBody = wf4.nodes.find((node) => node.name === 'Publish Instagram Carousel').parameters.jsonBody;
const serverCode = fs.readFileSync(path.join(__dirname, 'app', 'server.js'), 'utf8');
assert.ok(renderCode.includes('svg.replace(/href="data:[^"]*"/g'), 'overlap scan must exclude embedded image payloads');
assert.ok(renderCode.includes('checkSvgOverlaps(svgForOverlapCheck)'), 'overlap scan must use the sanitized SVG');
assert.ok(renderCode.includes('recommendedMusic: Array.isArray(polished?.recommended_music)'), 'WF4 must expose AI music picks');
assert.ok(publishBody.includes('recommendedMusic:'), 'WF4 must pass AI music picks to the Studio');
assert.ok(serverCode.includes('meta.recommendedMusic = body.recommendedMusic'), 'Studio must persist AI music picks');
assert.ok(serverCode.includes('recommendedMusic: Array.isArray(j.recommendedMusic)'), 'Studio must load AI music picks from WF4');
console.log('Render performance and AI music handoff checks passed.');

// Studio pipeline monitoring and recovery safeguards.
const studioServer = fs.readFileSync(path.join(__dirname, 'app', 'server.js'), 'utf8');
const studioApp = fs.readFileSync(path.join(__dirname, 'app', 'public', 'app.js'), 'utf8');
assert.ok(studioServer.includes('STALL_THRESHOLDS_SEC'), 'pipeline stages must have stall thresholds');
assert.ok(studioServer.includes('lastCompletedStep'), 'pipeline status must expose the last completed step');
assert.ok(studioServer.includes('getJavaScriptRunnerHealth'), 'pipeline must check JavaScript runner availability');
assert.ok(studioServer.includes('timeout: 45 * 60 * 1000'), 'long workflows must not be killed by the old 8-minute timeout');
assert.ok(studioApp.includes("s.state === 'stalled'") && studioApp.includes("const stateKey = stalled ? 'stalled'"), 'Studio must recognize and render a stalled stage state');
assert.ok(studioApp.includes('Inspect execution ${data.recovery.executionId} in n8n'), 'Studio must point failed runs to n8n recovery');
console.log('Pipeline health and recovery checks passed.');

// Manual performance snapshots feed only sufficiently sized 7-day aggregates into WF1.
const wf1 = JSON.parse(fs.readFileSync(path.join(__dirname, 'n8n', 'WF1-research-story-backlog.json'), 'utf8'));
const wf1DiscoveryCode = wf1.nodes.find((node) => node.name === 'Build Discovery Prompt').parameters.jsCode;
assert.ok(studioServer.includes('performanceSnapshots'), 'stories must expose saved performance snapshots');
assert.ok(studioServer.includes('/performance$/'), 'Studio must provide a per-story performance endpoint');
assert.ok(studioServer.includes('observations.length < 3'), 'WF1 performance signals must require at least 3 posts');
assert.ok(studioServer.includes("item.window === '7d'"), 'WF1 must use the 7-day checkpoint for learning');
assert.ok(wf1DiscoveryCode.includes('runOpts.performanceContext'), 'WF1 must read the Studio performance context');
assert.ok(wf1DiscoveryCode.includes('performanceContext,'), 'WF1 prompt must receive aggregate performance context');
assert.ok(studioApp.includes('/performance`'), 'Studio must save snapshots through the performance endpoint');
console.log('Post-performance feedback checks passed.');

// Research images and their metadata live in private Firebase Storage manifests;
// Airtable remains the story/backlog system rather than receiving one Asset write per slide.
const {
  getPrivateStorySlideObjectPath,
  getPrivateStoryManifestObjectPath,
  uploadPrivateStorageObject,
} = require('./scripts/instagram-publisher.js');
assert.strictEqual(getPrivateStorySlideObjectPath('rec12345678901234', 'run-abc12345', 2), 'stories/rec12345678901234/runs/run-abc12345/slides/2/image');
assert.strictEqual(getPrivateStoryManifestObjectPath('rec12345678901234'), 'stories/rec12345678901234/manifest.json');
assert.throws(() => getPrivateStorySlideObjectPath('../public', 'run-abc12345', 2), /Invalid Airtable Story record ID/);
assert.throws(() => getPrivateStorySlideObjectPath('rec12345678901234', 'run-abc12345', 8), /Slide Index/);
assert.ok(!uploadPrivateStorageObject.toString().includes('firebaseStorageDownloadTokens'), 'research assets must not receive permanent public download tokens');
const wf3cRaw = JSON.parse(fs.readFileSync(path.join(__dirname, 'n8n', 'WF3c-research-slide-images.json'), 'utf8'));
const wf3c = Array.isArray(wf3cRaw) ? wf3cRaw[0] : wf3cRaw;
const wf3cAssetBuilder = wf3c.nodes.find((node) => node.name === 'Build Assets Record');
const wf3cFirebaseUpload = wf3c.nodes.find((node) => node.name === 'Upload Slide Image to Firebase Storage');
assert.strictEqual(wf3c.nodes.find((node) => node.name === 'Save File'), undefined, 'WF3c must not stage research images on the local filesystem');
assert.strictEqual(wf3c.nodes.find((node) => node.name === 'Read Saved Image'), undefined, 'WF3c must keep downloaded image bytes in memory');
assert.strictEqual(wf3c.connections['Successful Image Downloads'].main[0][0].node, 'Build Assets Record');
assert.ok(wf3cAssetBuilder.parameters.jsCode.includes('const s=x.json;'), 'Asset builder must use the verified incoming binary item');
assert.strictEqual(wf3c.nodes.find((node) => node.name === 'Create Asset'), undefined, 'WF3c must avoid per-slide Airtable Asset creates');
assert.ok(wf3cFirebaseUpload.parameters.url.endsWith('/api/storage/story-slides'), 'WF3c must upload slide images through the private Firebase bridge');
assert.ok(wf3cFirebaseUpload.parameters.jsonBody.includes('storageUpload.file'), 'WF3c must send image bytes to private storage');
assert.ok(wf3c.nodes.some((node) => node.name === 'Build Firebase Manifest'), 'WF3c must prepare a single per-story asset manifest');
assert.ok(wf3c.nodes.some((node) => node.name === 'Commit Firebase Manifest'), 'WF3c must commit the manifest only after image uploads are verified');
assert.ok(wf3c.connections['Resolve Carousel Profile'].main[0][0].node === 'Fetch Existing Firebase Manifest', 'WF3c must reuse a committed manifest after resolving the editorial profile');
const wf4Download = wf4.nodes.find((node) => node.name === 'Download Asset Image');
const wf4ValidateCode = wf4.nodes.find((node) => node.name === 'Validate & Build Carousel Payload').parameters.jsCode;
assert.ok(wf4.nodes.some((node) => node.name === 'Fetch Firebase Manifest'), 'WF4 must load per-story slide metadata from Firebase');
assert.ok(wf4Download.parameters.url.includes('/api/storage/objects?path='), 'WF4 must download private Firebase objects by manifest path');
assert.ok(wf4Download.parameters.url.includes('$json.File'), 'WF4 must continue to support legacy Airtable attachment records');
assert.ok(wf4.nodes.some((node) => node.name === 'Select Asset Source'), 'WF4 must converge the Firebase and legacy asset paths');
assert.ok(wf4ValidateCode.includes('Missing image attachments for slide(s)'), 'WF4 must stop if neither Storage nor a legacy File attachment provides an image');
assert.ok(serverCode.includes('Storage access is restricted to this machine'), 'Private Storage endpoints must accept loopback requests only');
assert.ok(serverCode.includes('MAX_FIREBASE_ASSET_BYTES'), 'Private Storage endpoint must enforce an upload-size limit');
assert.ok(serverCode.includes('/api/storage/story-slides') && serverCode.includes('/api/storage/manifests'), 'Studio must provide authenticated image and manifest routes for WF3c');
console.log('Private Firebase asset storage checks passed.');

// Reversible factual carousel profile: newly researched stories use four slides
// with neutral explanatory copy; "legacy" returns both workflows to their old prompts.
const editorialProfile = JSON.parse(fs.readFileSync(path.join(__dirname, 'config', 'carousel-profile.json'), 'utf8'));
assert.strictEqual(editorialProfile.mode, 'legacy', 'The workflow should currently use the previous 4–7-slide editorial profile');
const wf3cProfileReader = wf3c.nodes.find((node) => node.name === 'Read Carousel Profile');
const wf3cProfileResolver = wf3c.nodes.find((node) => node.name === 'Resolve Carousel Profile');
const wf3cPlanPrompt = wf3c.nodes.find((node) => node.name === 'Build Planning Prompt').parameters.jsCode;
const wf3cPlanValidator = wf3c.nodes.find((node) => node.name === 'Validate Plan').parameters.jsCode;
assert.ok(wf3cProfileReader && wf3cProfileReader.onError === 'continueRegularOutput', 'WF3c must safely fall back if the profile file is unavailable');
assert.ok(wf3cProfileResolver.parameters.jsCode.includes("'legacy'"), 'WF3c must default to the legacy profile if the config is missing or invalid');
assert.strictEqual(wf3c.connections['Get Next Story'].main[0][0].node, 'Read Carousel Profile', 'WF3c must read the profile before planning assets');
assert.ok(wf3cPlanPrompt.includes('Plan exactly 4 slides') && wf3cPlanPrompt.includes('editorialMode'), 'WF3c factual mode must plan exactly four assets');
assert.ok(wf3cPlanPrompt.includes('Plan between 4 and 7 slides'), 'WF3c must retain the previous 4–7-slide planning mode for rollback');
assert.ok(wf3cPlanValidator.includes('slides.length !== 4') && wf3cPlanValidator.includes('slides.length > 7'), 'WF3c must validate both factual and legacy slide-count rules');

const wf4ProfileReader = wf4.nodes.find((node) => node.name === 'Read Carousel Profile');
const wf4ProfileResolver = wf4.nodes.find((node) => node.name === 'Resolve Carousel Profile');
const wf4CopyPrompt = wf4.nodes.find((node) => node.name === 'Build Copy Prompt').parameters.jsCode;
const wf4DesignPrompt = wf4.nodes.find((node) => node.name === 'Build Design Prompt').parameters.jsCode;
const wf4RenderCode = wf4.nodes.find((node) => node.name === 'Render Carousel Slides').parameters.jsCode;
assert.ok(wf4ProfileReader && wf4ProfileReader.onError === 'continueRegularOutput', 'WF4 must safely fall back if the profile file is unavailable');
assert.ok(wf4ProfileResolver.parameters.jsCode.includes("'legacy'"), 'WF4 must default to the legacy profile if the config is missing or invalid');
assert.strictEqual(wf4.connections['Fetch Approved Stories'].main[0][0].node, 'Read Carousel Profile', 'WF4 must read the profile before building copy and design prompts');
assert.ok(wf4CopyPrompt.includes('neutral, instructional voice') && wf4CopyPrompt.includes('narrative arc'), 'WF4 factual copy must explicitly use neutral explanatory language');
assert.ok(wf4CopyPrompt.includes('if (profile.mode ===') && wf4CopyPrompt.includes('high-retention'), 'WF4 must retain the old copy prompt as a reversible fallback');
assert.ok(wf4CopyPrompt.includes('short 3–6 word phrase only'), 'Factual CTA prompt must keep final-slide calls to action short');
assert.ok(wf4DesignPrompt.includes('Editorial mode: neutral factual explainer'), 'WF4 factual design must prioritize clear annotated visuals');
const runPlanningPrompt = new Function('$json', wf3c.nodes.find((node) => node.name === 'Build Planning Prompt').parameters.jsCode);
const factualPlanPrompt = runPlanningPrompt({ Title: 'Test Map', editorialMode: 'factual-explainer-4' })[0].json.planningPrompt;
const legacyPlanPrompt = runPlanningPrompt({ Title: 'Test Map', editorialMode: 'legacy' })[0].json.planningPrompt;
assert.ok(factualPlanPrompt.includes('Plan exactly 4 slides'), 'Factual WF3c prompt must request four slides');
assert.ok(legacyPlanPrompt.includes('Plan between 4 and 7 slides'), 'Legacy WF3c prompt must remain available');
const profileLookup = (mode) => () => ({ first: () => ({ json: { mode } }) });
const runPlanValidation = new Function('$input', '$', wf3cPlanValidator);
const validPlan = Array.from({ length: 4 }, (_, i) => ({
  slide_index: i + 1,
  subject: `Subject ${i + 1}`,
  slide_type: i === 0 ? 'cover' : 'detail',
  search_queries: [`subject ${i + 1}`, `archive subject ${i + 1}`],
}));
assert.strictEqual(runPlanValidation({ first: () => ({ json: { slides: validPlan } }) }, profileLookup('factual-explainer-4')).length, 4);
assert.throws(() => runPlanValidation({ first: () => ({ json: { slides: validPlan.slice(0, 3) } }) }, profileLookup('factual-explainer-4')), /exactly 4 slides/);
const runCopyPrompt = new Function('$input', '$', wf4CopyPrompt);
const factualCopy = runCopyPrompt(
  { first: () => ({ json: { story: { Title: 'Test Map' }, assets: validPlan.map((slide, i) => ({ 'Slide Index': i + 1, Name: slide.subject })) } }) },
  profileLookup('factual-explainer-4'),
)[0].json.copyPrompt;
assert.ok(factualCopy.includes('neutral, instructional voice') && factualCopy.includes('exactly 4 slides'), 'Factual WF4 prompt must generate neutral four-slide copy');
assert.ok(factualCopy.includes('short 3–6 word phrase only'), 'Factual WF4 prompt must keep questions out of the slide CTA');
assert.ok(wf4RenderCode.includes('function wrapCtaLines') && wf4RenderCode.includes('wrapCtaLines(cleanCta, 48, 2)'), 'WF4 must wrap or safely truncate long CTA text in rendered pills');

const renderSlides = new Function('$input', '$', wf4RenderCode);
const renderAssets = Array.from({ length: 4 }, (_, i) => ({
  'Slide Index': i + 1,
  Name: `Map detail ${i + 1}`,
  Credit: 'Charles Minard',
  License: 'Public domain',
  imageBase64: 'aGVsbG8=',
  imageMime: 'image/png',
}));
const renderPayload = {
  storyId: 'rec12345678901234',
  title: 'Test Map',
  pillar: 'Form and function',
  story: { id: 'rec12345678901234', Title: 'Test Map', Pillar: 'Form and function', Glance: 'A factual overview.', Remember: 'A concise takeaway.' },
  assets: renderAssets,
  xThread: { post1: 'Test map', post2: 'Factual takeaway' },
};
const longCta = 'Follow for concise explainers on design history. Which historical interface should we explain next?';
const renderCopy = {
  slides: Array.from({ length: 4 }, (_, i) => ({ slide_index: i + 1, headline: `Map detail ${i + 1}`, body: 'A concise factual explanation.' })),
  cta: longCta,
  instagram_caption: 'Test Map, information design history.',
  linkedin_caption: 'Test Map.',
  x_post_1: 'Test Map.',
  x_post_2: 'A factual takeaway.',
};
const renderDesign = { theme_palette: 'archival-warm', slides: [] };
const renderLookup = (payload, copy) => (name) => ({
  first: () => ({ json: name === 'Validate & Build Carousel Payload' ? payload : copy }),
});
const photoRender = renderSlides(
  { first: () => ({ json: renderDesign }) },
  renderLookup(renderPayload, renderCopy),
);
const finalPhotoSvg = photoRender[3].json.svg;
assert.ok(finalPhotoSvg.includes('height="74" rx="37"'), 'Photo CTA pill must expand vertically for wrapped copy');
const photoCtaIndex = finalPhotoSvg.lastIndexOf('<rect x="0" y="0" width="');
const photoCtaGroup = finalPhotoSvg.slice(photoCtaIndex, finalPhotoSvg.indexOf('</g>', photoCtaIndex));
const photoCtaLines = [...photoCtaGroup.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((match) => match[1]);
assert.strictEqual(photoCtaLines.length, 2, 'Long photo CTA must render on two lines');
assert.ok(photoCtaLines.every((line) => line.length <= 48), 'Photo CTA lines must stay within the pill width');
const cardPayload = { ...renderPayload, assets: renderAssets.map((asset) => ({ ...asset, imageBase64: '' })) };
const cardRender = renderSlides(
  { first: () => ({ json: renderDesign }) },
  renderLookup(cardPayload, renderCopy),
);
const finalCardSvg = cardRender[3].json.svg;
assert.ok(finalCardSvg.includes('height="74" rx="37"'), 'Card CTA pill must also expand vertically for wrapped copy');
console.log('Reversible factual carousel profile checks passed.');

// Gemini may return its valid per-slide decisions as either an object or a bare JSON array.
const wf3cWorkflow = Array.isArray(JSON.parse(fs.readFileSync(path.join(__dirname, 'n8n', 'WF3c-research-slide-images.json'), 'utf8')))
  ? JSON.parse(fs.readFileSync(path.join(__dirname, 'n8n', 'WF3c-research-slide-images.json'), 'utf8'))[0]
  : JSON.parse(fs.readFileSync(path.join(__dirname, 'n8n', 'WF3c-research-slide-images.json'), 'utf8'));
const applyChoiceCode = wf3cWorkflow.nodes.find((node) => node.name === 'Apply Choice').parameters.jsCode;
const runApplyChoice = new Function('$input', '$', applyChoiceCode);
const choiceSlides = [{
  slide_index: 1,
  subject: 'Museum artifact',
  candidates: [{ pageid: 123, downloadUrl: 'https://upload.wikimedia.org/example.jpg' }]
}];
const arrayChoiceResponse = [{
  slide_index: 1,
  chosen_pageid: 123,
  confidence: 'high',
  reason: 'The image shows the requested artifact.'
}];
const applyInput = { first: () => ({ json: { content: { parts: [{ text: JSON.stringify(arrayChoiceResponse) }] } } }) };
const applyLookup = () => ({ first: () => ({ json: { slides: choiceSlides } }) });
const appliedChoices = runApplyChoice(applyInput, applyLookup);
assert.strictEqual(appliedChoices[0].json.chosen.pageid, 123, 'WF3c must parse Gemini bare-array JSON responses');
assert.strictEqual(appliedChoices[0].json.result, 'selected', 'WF3c must preserve the selected candidate after array parsing');
console.log('Gemini array-response parsing checks passed.');

// Reuse linked Stories from the backlog and bypass story generation entirely.
const wf2Raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'n8n', 'WF2-draft-story.json'), 'utf8'));
const wf2 = Array.isArray(wf2Raw) ? wf2Raw[0] : wf2Raw;
const backlogStoryGate = wf2.nodes.find((node) => node.name === 'Backlog Has Existing Story?');
const passExistingBacklogStory = wf2.nodes.find((node) => node.name === 'Pass Existing Backlog Story to WF3c');
const markReusedBacklog = wf2.nodes.find((node) => node.name === 'Mark Reused Backlog Used');
assert.ok(backlogStoryGate && backlogStoryGate.parameters.conditions.conditions[0].leftValue.includes('$json.Stories'), 'WF2 must detect a Story already linked from the backlog item');
assert.strictEqual(wf2.connections['Has Backlog Item'].main[0][0].node, 'Backlog Has Existing Story?', 'WF2 must check existing linked Stories before drafting');
assert.strictEqual(wf2.connections['Backlog Has Existing Story?'].main[0][0].node, 'Pass Existing Backlog Story to WF3c', 'WF2 must route linked Stories around drafting');
assert.strictEqual(wf2.connections['Pass Existing Backlog Story to WF3c'].main[0][0].node, 'Mark Reused Backlog Used', 'WF2 must mark a reused backlog item before image research');
assert.ok(passExistingBacklogStory.parameters.jsCode.includes('skippedStoryGeneration: true'), 'WF2 must mark that the drafting model was intentionally skipped');
assert.ok(wf2.nodes.find((node) => node.name === 'Reuse Existing Story').parameters.jsCode.includes('backlogId'), 'WF2 title-match fallback must carry the backlog record ID');
assert.strictEqual(wf2.connections['Reuse Existing Story'].main[0][0].node, 'Mark Reused Backlog Used', 'WF2 title-match reuse must also mark its backlog item used');
assert.strictEqual(markReusedBacklog.parameters.operation, 'update', 'WF2 must update, not create, the backlog record on reuse');
assert.strictEqual(markReusedBacklog.parameters.columns.value.id, '={{ $json.backlogId }}', 'WF2 must update the backlog row by its own record ID');
assert.strictEqual(markReusedBacklog.parameters.columns.value.Status, 'used', 'WF2 must mark skipped-generation backlog items used');
assert.strictEqual(wf2.connections['Mark Reused Backlog Used'].main[0][0].node, 'Trigger WF3c Image Research', 'WF2 must hand off after marking the backlog used');
console.log('Existing backlog Story bypass checks passed.');

// Instagram approval gate: run a copy of the publisher in an isolated folder (no .env, no
// credentials) with network access stubbed, so these checks can never publish anything.
(async () => {
  const os = require('os');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-approval-'));
  const realFetch = global.fetch;
  const realToken = process.env.IG_ACCESS_TOKEN;
  let networkCalls = 0;
  global.fetch = async () => { networkCalls += 1; throw new Error('network blocked in tests'); };
  delete process.env.IG_ACCESS_TOKEN;
  try {
    const renders = path.join(tmpRoot, 'renders');
    fs.mkdirSync(renders);
    fs.mkdirSync(path.join(tmpRoot, 'scripts'));
    const copy = path.join(tmpRoot, 'scripts', 'instagram-publisher.js');
    fs.copyFileSync(path.join(__dirname, 'scripts', 'instagram-publisher.js'), copy);
    const { publishStoryToInstagram, getApprovalState } = require(copy);
    const id = 'rec12345678901234';
    const renderedAt = new Date('2026-01-01T00:00:00Z');
    const writeSlides = (when) => [1, 2].forEach((n) => {
      const file = path.join(renders, `${id}_slide_${n}.png`);
      fs.writeFileSync(file, 'x');
      fs.utimesSync(file, when, when);
    });
    const writeMeta = (meta) => fs.writeFileSync(path.join(renders, `${id}.meta.json`), JSON.stringify(meta));
    const approved = { approved: true, approvedAt: '2026-01-01T01:00:00.000Z' };

    writeSlides(renderedAt);
    for (const meta of [{}, { approved: false }, { approved: 'true', approvedAt: approved.approvedAt }, { approved: true }]) {
      writeMeta(meta);
      for (const options of [{}, { force: true }]) {
        const result = await publishStoryToInstagram(id, options);
        assert.strictEqual(result.approvalRequired, true, `Must not publish with meta ${JSON.stringify(meta)}`);
        assert.strictEqual(result.reason, 'not_approved');
        assert.strictEqual(result.ok, false);
      }
    }
    fs.unlinkSync(path.join(renders, `${id}.meta.json`));
    assert.strictEqual((await publishStoryToInstagram(id)).approvalRequired, true, 'Missing metadata must not publish');

    writeMeta(approved);
    const rerendered = new Date('2026-01-01T02:00:00Z');
    fs.utimesSync(path.join(renders, `${id}_slide_2.png`), rerendered, rerendered);
    const stale = await publishStoryToInstagram(id, { force: true });
    assert.strictEqual(stale.reason, 'changed_since_approval', 'One re-rendered slide must invalidate the approval');
    assert.strictEqual(getApprovalState(approved, []).approved, false, 'A story without slides is not approved');

    // A current approval passes the gate and reaches the (deliberately absent) credential check.
    writeSlides(renderedAt);
    await assert.rejects(publishStoryToInstagram(id), /Missing IG_ACCESS_TOKEN/);

    // Already-published stories keep their idempotent response.
    writeMeta({ instagramPublished: true, instagramMediaId: '1' });
    assert.strictEqual((await publishStoryToInstagram(id)).alreadyPublished, true);
    assert.strictEqual(networkCalls, 0, 'Approval checks must not touch the network');
    console.log('Instagram approval gate checks passed.');
  } finally {
    global.fetch = realFetch;
    if (realToken !== undefined) process.env.IG_ACCESS_TOKEN = realToken;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
  // Specimen plate replaced the inset card: whole image, never cropped; old design plans still map to it.
  assert.ok(!wf4RenderCode.includes('layout === "inset_museum_card"'), 'the inset card layout is retired');
  assert.ok(wf4RenderCode.includes('inset_museum_card: "specimen_plate"'), 'old design plans must map to the specimen plate');
  assert.ok(wf4DesignPrompt.includes('"specimen_plate"') && !wf4DesignPrompt.includes('inset_museum_card'), 'the designer must be offered the specimen plate');
  const plateDesign = { text: JSON.stringify({ theme_palette: 'archival-warm', slides: ['cover_hero', 'inset_museum_card', 'split_top_photo', 'legacy_closing'].map((layout, i) => ({ slide_index: i + 1, layout })) }) };
  const plateRender = renderSlides({ first: () => ({ json: plateDesign }) }, renderLookup(renderPayload, renderCopy));
  assert.strictEqual(plateRender[1].json.layout, 'specimen_plate');
  assert.ok(plateRender[1].json.svg.includes('preserveAspectRatio="xMidYMid meet"'), 'the specimen plate must show the whole image');
  assert.deepStrictEqual(plateRender[1].json.layoutWarnings, [], 'the specimen plate must not overlap');

  // Teaser openers ("Discover how …") are banned in the copy prompts and stripped from rendered copy.
  assert.ok(wf4CopyPrompt.includes('Never open a headline, subtitle or body with a teaser phrase'), 'WF4 copy prompt must ban teaser openers');
  assert.ok(!wf4CopyPrompt.includes('what the reader will discover by swiping'), 'the subtitle rule must not invite "Discover how"');
  assert.ok(factualCopy.includes('Never open a headline, subtitle or body with a teaser phrase'), 'the factual profile must ban teaser openers too');
  const teaserCopy = { ...renderCopy, slides: renderCopy.slides.map((sl) => ({ ...sl, body: sl.slide_index === 1 ? 'Discover how colonial builders cooled homes without power.' : sl.body, headline: sl.slide_index === 2 ? 'See how the **airwell** worked' : sl.headline })) };
  const teaserRender = renderSlides({ first: () => ({ json: renderDesign }) }, renderLookup(renderPayload, teaserCopy));
  assert.strictEqual(teaserRender[0].json.slides[0].body, 'Colonial builders cooled homes without power.');
  assert.ok(teaserRender[0].json.slides[1].heading.startsWith('The **airwell**'), teaserRender[0].json.slides[1].heading);
  assert.ok(!/discover how|see how/i.test(teaserRender.map((r) => r.json.svg).join('')), 'no teaser opener may reach a slide');

  // WF5 makes videos for review only.
  const wf5 = JSON.parse(fs.readFileSync(path.join(__dirname, 'n8n', 'WF5-story-video.json'), 'utf8'));
  assert.strictEqual(wf5.active, false, 'WF5 must be exported inactive');
  assert.ok(!wf5.nodes.some((node) => /schedule|cron/i.test(node.type)), 'WF5 must not run on a schedule');
  assert.ok(!/publish-|\/approve/i.test(JSON.stringify(wf5.nodes.map((node) => node.parameters.url || ''))), 'WF5 must not publish or approve');
  for (const [from, outputs] of Object.entries(wf5.connections)) {
    for (const link of outputs.main.flat()) assert.ok(wf5.nodes.some((n) => n.name === link.node) && wf5.nodes.some((n) => n.name === from));
  }
  const pickStory = new Function('$', '$input', wf5.nodes.find((n) => n.name === 'Pick Approved Story').parameters.jsCode);
  const pickFrom = (stories, input) => pickStory(() => ({ isExecuted: Boolean(input), first: () => ({ json: input }) }), { first: () => ({ json: { stories } }) })[0]?.json.storyId;
  const row = (n, extra) => ({ storyId: `rec0000000000000${n}`, approved: true, videoStatus: null, title: 't', ...extra });
  assert.strictEqual(pickFrom([row(1, { approved: false }), row(2, { videoStatus: 'ready' }), row(3)]), row(3).storyId);
  assert.strictEqual(pickFrom([row(1, { approved: false })]), undefined, 'WF5 must skip unapproved stories');
  assert.strictEqual(pickFrom([row(1, { approved: false })], { storyId: row(1).storyId }), undefined, 'a named story still needs approval');

  if (fs.existsSync(path.join(__dirname, 'video', 'reels', 'node_modules'))) {
    require('./scripts/video/check.test').run();
    await require('./scripts/video/job.test').run();
    await require('./scripts/video/voice.test').run();
  } else {
    console.log('Video checks skipped: run npm install in video/reels.');
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
