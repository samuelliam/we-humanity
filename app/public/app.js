const runPipelineBtn = document.getElementById('run-pipeline-btn');
const pipelineBadgeEl = document.getElementById('pipeline-status-badge');
const pipelineBarEl = document.getElementById('pipeline-bar');
const pipelineSummaryEl = document.getElementById('pipeline-summary');
const pipelineRunnerWarningEl = document.getElementById('pipeline-runner-warning');
const pipelineLastCompletedEl = document.getElementById('pipeline-last-completed');
const pipelineRecoveryEl = document.getElementById('pipeline-recovery');
const pipelineRecoveryNoteEl = document.getElementById('pipeline-recovery-note');
const pipelineOpenN8nEl = document.getElementById('pipeline-open-n8n');
const pipelineErrorDetailsEl = document.getElementById('pipeline-error-details');
const pipelineErrorLogEl = document.getElementById('pipeline-error-log');
const stageListEl = document.getElementById('stage-list');
const storyListEl = document.getElementById('story-list');
const storyCountEl = document.getElementById('story-count');
const refreshBtn = document.getElementById('refresh-btn');
const emptyStateEl = document.getElementById('empty-state');
const previewContainerEl = document.getElementById('preview-container');

const storyPillarEl = document.getElementById('story-pillar');
const storyTitleEl = document.getElementById('story-title');
const storySubmetaEl = document.getElementById('story-submeta');
const igPillarSubEl = document.getElementById('ig-pillar-sub');
const igSlideCounterEl = document.getElementById('ig-slide-counter');
const igFullscreenBtn = document.getElementById('ig-fullscreen-btn');
const igCaptionEl = document.getElementById('ig-caption');
const liCaptionEl = document.getElementById('li-caption');
const xPost1El = document.getElementById('x-post-1');
const xPost2El = document.getElementById('x-post-2');
const slideFilesListEl = document.getElementById('slide-files-list');
const musicListEl = document.getElementById('music-list');
const flowScenesListEl = document.getElementById('flow-scenes-list');
const copyAllFlowScenesBtn = document.getElementById('copy-all-flow-scenes-btn');
const creditsListEl = document.getElementById('credits-list');
const performanceFormEl = document.getElementById('performance-form');
const performancePlatformEl = document.getElementById('performance-platform');
const performanceWindowEl = document.getElementById('performance-window');
const performanceHookEl = document.getElementById('performance-hook');
const performanceReachLabelEl = document.getElementById('performance-reach-label');
const performanceSavesLabelEl = document.getElementById('performance-saves-label');
const performanceFeedbackEl = document.getElementById('performance-feedback');
const performanceSnapshotsEl = document.getElementById('performance-snapshots');
const performanceInsightsEl = document.getElementById('performance-insights');
const savePerformanceBtn = document.getElementById('save-performance-btn');
const performanceAutoStatusEl = document.getElementById('performance-auto-status');
const performanceRefreshBtn = document.getElementById('performance-refresh-btn');
const liThumbStripEl = document.getElementById('li-thumb-strip');
const xThumbStripEl = document.getElementById('x-thumb-strip');

const trackEl = document.getElementById('ig-carousel-track');
const markersEl = document.getElementById('ig-carousel-markers');
const statusEl = document.getElementById('ig-carousel-status');
const prevBtn = document.querySelector('.carousel-btn[data-direction="previous"]');
const nextBtn = document.querySelector('.carousel-btn[data-direction="next"]');

const lightboxEl = document.getElementById('slide-lightbox');
const lightboxTitleEl = document.getElementById('lightbox-title');
const lightboxImgEl = document.getElementById('lightbox-img');
const lightboxDownloadEl = document.getElementById('lightbox-download');
const lightboxNativeFsBtn = document.getElementById('lightbox-native-fs');
const lightboxPrevBtn = document.getElementById('lightbox-prev');
const lightboxNextBtn = document.getElementById('lightbox-next');
const lightboxCloseBtn = document.getElementById('lightbox-close');

let stories = []; // the selected account's stories
let allStories = [];
let channelProfiles = [];
let currentChannel = localStorage.getItem('channel') || 'wehumanity';
const channelSelectEl = document.getElementById('channel-select');
const currentProfile = () => channelProfiles.find((c) => c.id === currentChannel) || null;
let selectedStoryId = null;
let pollTimer = null;
let uiTickTimer = null;
let lastPipelineData = null;
let lastPipelineFetchedAt = 0;
let lightboxSlides = [];
let lightboxIndex = 0;

// --- Copy button (modern-web-guidance: Invoker Commands + fallback) ---
const copyTimers = new WeakMap();
let lastCopyMessage = '';

function legacyCopy(text) {
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
  }
}

function reportCopy(button, ok) {
  const tip = button.nextElementSibling;
  clearTimeout(copyTimers.get(button));
  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');
  let message = ok ? 'Copied' : 'Copy failed';
  if (message === lastCopyMessage) message += '\u00A0';
  lastCopyMessage = message;
  tip.textContent = '';
  void button.offsetWidth;
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  requestAnimationFrame(() => {
    tip.textContent = message;
  });
  copyTimers.set(button, setTimeout(() => {
    button.removeAttribute('data-copied');
    button.removeAttribute('data-failed');
    tip.textContent = '';
  }, 2000));
}

async function handleCopy(button, target) {
  const text = target.matches('input, textarea') ? target.value : target.innerText.trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    reportCopy(button, true);
  } catch {
    if (legacyCopy(text)) {
      reportCopy(button, true);
    } else {
      reportCopy(button, false);
    }
  }
}

document.addEventListener('command', (event) => {
  if (event.command.startsWith('--copy')) handleCopy(event.source, event.target);
}, true);

if (!('CommandEvent' in window)) {
  document.addEventListener('click', (event) => {
    const button = event.target.closest('button[command^="--copy"]');
    if (!button) return;
    const target = document.getElementById(button.getAttribute('commandfor'));
    if (target) handleCopy(button, target);
  });
}

// --- Tabs (modern-web-guidance: focusgroup + hidden=until-found + beforematch) ---
const tabs = [...document.querySelectorAll('.tablist [role="tab"]')];
const panels = [...document.querySelectorAll('.tabpanels-stack > [role="tabpanel"]')];

function selectTab(selectedTab) {
  tabs.forEach((tab, idx) => {
    const isSelected = tab === selectedTab;
    tab.ariaSelected = String(isSelected);
    tab.toggleAttribute('focusgroupstart', isSelected);
    const panel = panels[idx];
    if (isSelected) {
      panel.removeAttribute('hidden');
      panel.setAttribute('tabindex', '0');
    } else {
      panel.setAttribute('hidden', 'until-found');
      panel.removeAttribute('tabindex');
    }
  });
  selectedTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

tabs.forEach((tab) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('focus', () => selectTab(tab));
});

panels.forEach((panel, idx) => {
  panel.addEventListener('beforematch', () => selectTab(tabs[idx]));
});

// --- Carousel (modern-web-guidance: scroll snap + rAF + scrollend/debounce) ---
let settledIndex = 0;
let pendingIndex = null;
let rafId = null;
let fallbackTimer = null;

function getSlideIndexFromScroll() {
  const width = trackEl.clientWidth;
  if (!width) return 0;
  const maxIdx = Math.max(0, trackEl.children.length - 1);
  return Math.max(0, Math.min(maxIdx, Math.round(trackEl.scrollLeft / width)));
}

function updateMarkers(activeIdx) {
  const buttons = [...markersEl.querySelectorAll('button')];
  buttons.forEach((btn, idx) => {
    btn.setAttribute('aria-current', idx === activeIdx ? 'true' : 'false');
  });
  const total = trackEl.children.length || 1;
  igSlideCounterEl.textContent = `${activeIdx + 1} / ${total}`;
}

function updateNavButtons(activeIdx) {
  const count = trackEl.children.length;
  prevBtn.disabled = activeIdx <= 0;
  nextBtn.disabled = activeIdx >= count - 1;
}

function scrollToSlide(index) {
  const count = trackEl.children.length;
  if (!count) return;
  const clamped = Math.max(0, Math.min(count - 1, index));
  pendingIndex = clamped;
  updateMarkers(clamped);
  const slide = trackEl.children[clamped];
  trackEl.scrollTo({ left: slide.offsetLeft, behavior: 'smooth' });
}

function onScrollSettled() {
  const current = getSlideIndexFromScroll();
  pendingIndex = null;
  updateMarkers(current);
  updateNavButtons(current);
  if (current !== settledIndex) {
    settledIndex = current;
    statusEl.textContent = `Slide ${current + 1} of ${trackEl.children.length}`;
  }
}

trackEl.addEventListener('scroll', () => {
  if (pendingIndex !== null) return;
  if (rafId === null) {
    rafId = requestAnimationFrame(() => {
      rafId = null;
      updateMarkers(getSlideIndexFromScroll());
    });
  }
  if (!('onscrollend' in window)) {
    clearTimeout(fallbackTimer);
    fallbackTimer = setTimeout(onScrollSettled, 120);
  }
}, { passive: true });

if ('onscrollend' in window) {
  trackEl.addEventListener('scrollend', onScrollSettled);
}

prevBtn.addEventListener('click', () => {
  const base = pendingIndex !== null ? pendingIndex : getSlideIndexFromScroll();
  scrollToSlide(base - 1);
});

nextBtn.addEventListener('click', () => {
  const base = pendingIndex !== null ? pendingIndex : getSlideIndexFromScroll();
  scrollToSlide(base + 1);
});

trackEl.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    const base = pendingIndex !== null ? pendingIndex : getSlideIndexFromScroll();
    scrollToSlide(base - 1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    const base = pendingIndex !== null ? pendingIndex : getSlideIndexFromScroll();
    scrollToSlide(base + 1);
  }
});

// --- Lightbox (<dialog>) ---
function renderLightbox() {
  const slide = lightboxSlides[lightboxIndex];
  if (!slide) return;
  lightboxTitleEl.textContent = `Slide ${lightboxIndex + 1} of ${lightboxSlides.length} — ${slide.filename}`;
  lightboxImgEl.src = slide.url;
  lightboxImgEl.alt = slide.alt || `Slide ${lightboxIndex + 1}`;
  lightboxDownloadEl.href = slide.url;
  lightboxDownloadEl.download = slide.filename;
  lightboxPrevBtn.disabled = lightboxIndex <= 0;
  lightboxNextBtn.disabled = lightboxIndex >= lightboxSlides.length - 1;
}

function openLightbox(slides, index) {
  lightboxSlides = slides;
  lightboxIndex = Math.max(0, Math.min(slides.length - 1, index));
  renderLightbox();
  if (!lightboxEl.open) lightboxEl.showModal();
}

lightboxPrevBtn.addEventListener('click', () => {
  if (lightboxIndex > 0) {
    lightboxIndex -= 1;
    renderLightbox();
  }
});

lightboxNextBtn.addEventListener('click', () => {
  if (lightboxIndex < lightboxSlides.length - 1) {
    lightboxIndex += 1;
    renderLightbox();
  }
});

function closeLightbox() {
  if (document.fullscreenElement === lightboxEl) {
    document.exitFullscreen().catch(() => {});
  }
  lightboxEl.close();
}

lightboxCloseBtn.addEventListener('click', closeLightbox);
lightboxEl.addEventListener('click', (event) => {
  if (event.target === lightboxEl) closeLightbox();
});
lightboxEl.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowLeft') lightboxPrevBtn.click();
  else if (event.key === 'ArrowRight') lightboxNextBtn.click();
});

lightboxNativeFsBtn.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement === lightboxEl) {
      await document.exitFullscreen();
    } else if (lightboxEl.requestFullscreen) {
      await lightboxEl.requestFullscreen();
    }
  } catch {
    // Browser blocked fullscreen; lightbox modal remains open
  }
});

document.addEventListener('fullscreenchange', () => {
  lightboxNativeFsBtn.textContent = document.fullscreenElement === lightboxEl
    ? 'Exit Fullscreen'
    : 'True Fullscreen';
});

igFullscreenBtn.addEventListener('click', () => {
  if (!lightboxSlides.length) return;
  const idx = pendingIndex !== null ? pendingIndex : getSlideIndexFromScroll();
  openLightbox(lightboxSlides, idx);
});

// --- Data & rendering ---
function formatTime(iso) {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function summarizeError(raw) {
  if (!raw) return 'Pipeline encountered an error.';
  const text = String(raw).trim();
  const cmdIdx = text.indexOf('Command failed:');
  const beforeCmd = cmdIdx > 0 ? text.slice(0, cmdIdx).trim() : text;
  const lines = beforeCmd.split('\n').map((l) => l.trim()).filter(Boolean);
  const meaningful = [...lines].reverse().find((l) => !l.startsWith('at ') && !l.startsWith('_modules/')) || lines[lines.length - 1] || text;
  return meaningful.length > 160 ? meaningful.slice(0, 157) + '…' : meaningful;
}

function formatDuration(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function getEffectiveDuration(stage) {
  if (!stage.durationSec) return null;
  if (stage.state !== 'running' && stage.state !== 'stalled') return stage.durationSec;
  const extra = Math.max(0, Math.floor((Date.now() - lastPipelineFetchedAt) / 1000));
  return stage.durationSec + extra;
}

function renderPipeline(data) {
  const running = Boolean(data.running);
  const stalled = Boolean(data.stalled);
  const stages = data.stages || [];
  const active = stages.find((s) => s.state === 'running' || s.state === 'stalled') || null;
  const completedCount = stages.filter((s) => s.state === 'success' || s.state === 'skipped').length;
  const hasError = stages.some((s) => s.state === 'error') || data.run?.status === 'error';
  const runnerAvailable = data.runner?.available !== false;

  const activeSec = active ? getEffectiveDuration(active) : null;
  const activeTimeTag = activeSec ? ` (${formatDuration(activeSec)})` : '';
  runPipelineBtn.disabled = running || !runnerAvailable;
  runPipelineBtn.textContent = running
    ? (stalled
      ? `Stalled ${active?.code || ''} · ${active?.label || ''}${activeTimeTag}`
      : active ? `Running ${active.code} · ${active.label}${activeTimeTag}…` : 'Starting Pipeline…')
    : !runnerAvailable ? 'Waiting for n8n Runner' : 'Generate Story & Carousel';

  const stateKey = stalled ? 'stalled' : running ? 'running' : hasError ? 'error' : completedCount === stages.length && stages.length ? 'done' : 'idle';
  if (stopPipelineBtn) stopPipelineBtn.hidden = !running;

  pipelineBadgeEl.dataset.state = stateKey;
  pipelineBadgeEl.textContent = stalled
    ? 'Stalled'
    : running ? (active ? active.code : 'Running')
      : data.run?.status === 'stopped' ? 'Stopped'
        : hasError ? 'Error' : stateKey === 'done' ? 'Done' : !runnerAvailable ? 'Runner Offline' : 'Ready';
  pipelineBarEl.max = stages.length || 4;
  pipelineBarEl.value = completedCount + (active ? 0.45 : 0);
  pipelineSummaryEl.dataset.error = hasError ? 'true' : 'false';
  pipelineSummaryEl.dataset.warning = stalled ? 'true' : 'false';

  pipelineRunnerWarningEl.hidden = !data.runner?.warning;
  pipelineRunnerWarningEl.textContent = data.runner?.warning || '';
  pipelineLastCompletedEl.hidden = !data.lastCompletedStep;
  pipelineLastCompletedEl.textContent = data.lastCompletedStep
    ? `Last completed: ${[data.lastCompletedStep.stage, data.lastCompletedStep.label].filter(Boolean).join(' · ')}`
    : '';
  pipelineRecoveryEl.hidden = !data.recovery?.available;
  pipelineRecoveryNoteEl.textContent = data.recovery?.message || '';
  if (data.recovery?.url) pipelineOpenN8nEl.href = data.recovery.url;
  if (data.recovery?.executionId) pipelineOpenN8nEl.textContent = `Inspect execution ${data.recovery.executionId} in n8n`;

  if (stalled) {
    pipelineSummaryEl.textContent = active?.detail || 'This stage has stopped showing progress. Inspect its n8n execution before retrying.';
    pipelineErrorDetailsEl.hidden = true;
  } else if (running) {
    if (active) {
      pipelineSummaryEl.textContent = active.detail
        ? `${active.code} (${active.label}): ${active.detail}`
        : `Running ${active.code} (${active.label})…`;
    } else {
      pipelineSummaryEl.textContent = 'Starting pipeline…';
    }
    pipelineErrorDetailsEl.hidden = true;
  } else if (hasError) {
    const rawErr = data.run?.error || 'Pipeline encountered an error.';
    pipelineSummaryEl.textContent = summarizeError(rawErr);
    if (rawErr.length > 120 || rawErr.includes('\n')) {
      pipelineErrorLogEl.textContent = rawErr;
      pipelineErrorDetailsEl.hidden = false;
    } else {
      pipelineErrorDetailsEl.hidden = true;
    }
  } else if (data.run?.finishedAt) {
    pipelineSummaryEl.textContent = `Last run finished at ${formatTime(data.run.finishedAt)}.`;
    pipelineErrorDetailsEl.hidden = true;
  } else if (completedCount === stages.length && stages.length) {
    pipelineSummaryEl.textContent = 'Latest pipeline run completed.';
    pipelineErrorDetailsEl.hidden = true;
  } else {
    pipelineSummaryEl.textContent = runnerAvailable ? 'Ready to run WF2 → WF3c → WF4.' : 'Start n8n and wait for its JavaScript runner before running the pipeline.';
    pipelineErrorDetailsEl.hidden = true;
  }

  stageListEl.replaceChildren();
  for (const stage of stages) {
    const li = document.createElement('li');
    li.className = 'stage-item';
    li.dataset.state = stage.state;

    const row = document.createElement('div');
    row.className = 'stage-row';
    const name = document.createElement('span');
    name.className = 'status-dot';
    name.dataset.status = stage.state;
    name.textContent = `${stage.code} · ${stage.label}`;
    const meta = document.createElement('span');
    meta.className = 'stage-meta';
    const sec = getEffectiveDuration(stage);
    if (sec) {
      const duration = document.createElement('span');
      duration.className = 'stage-duration';
      duration.textContent = formatDuration(sec);
      meta.appendChild(duration);
    }
    const state = document.createElement('span');
    state.className = 'stage-state';
    state.textContent = stage.state === 'success' ? 'Done' : stage.state === 'stopped' ? 'Stopped' : stage.state;
    meta.appendChild(state);
    row.append(name, meta);
    li.appendChild(row);

    if (stage.startedAt) {
      const time = document.createElement('span');
      time.className = 'stage-time';
      time.textContent = `Started ${formatTime(stage.startedAt)}`;
      li.appendChild(time);
    }
    if (stage.executionId) {
      const execution = document.createElement('span');
      execution.className = 'stage-execution-id';
      execution.textContent = `n8n execution ${stage.executionId}`;
      li.appendChild(execution);
    }
    if (stage.detail) {
      const detail = document.createElement('p');
      detail.className = 'stage-detail';
      detail.textContent = stage.detail;
      li.appendChild(detail);
    }
    stageListEl.appendChild(li);
  }

  if (running && !pollTimer) {
    pollTimer = setInterval(loadAll, 1500);
  } else if (!running && pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  if (running && !uiTickTimer) {
    uiTickTimer = setInterval(() => {
      if (lastPipelineData?.running) renderPipeline(lastPipelineData);
    }, 1000);
  } else if (!running && uiTickTimer) {
    clearInterval(uiTickTimer);
    uiTickTimer = null;
  }
}
function renderStoryList() {
  storyCountEl.textContent = String(stories.length);
  storyListEl.innerHTML = '';
  for (const story of stories) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'story-btn';
    btn.setAttribute('aria-current', story.storyId === selectedStoryId ? 'true' : 'false');
    const slideWord = story.slides.length === 1 ? 'slide' : 'slides';
    btn.innerHTML = `
      <strong>${story.title}</strong>
      <span>${story.slides.length} ${slideWord} · ${formatTime(story.renderedAt)}</span>
    `;
    btn.addEventListener('click', () => {
      selectedStoryId = story.storyId;
      renderStoryList();
      renderSelectedStory();
      // On a phone the story sits below the list: jump to it.
      if (window.matchMedia('(max-width: 900px)').matches) previewContainerEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    li.appendChild(btn);
    storyListEl.appendChild(li);
  }
}

const performanceHookLabels = {
  'artifact-mystery': 'Artifact mystery',
  'constraint-first': 'Constraint first',
  counterintuitive: 'Counterintuitive fact',
  'design-lesson': 'Design lesson',
  other: 'Other',
};

function formatMetricCount(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat().format(value) : '—';
}

function formatMetricRate(count, reach) {
  if (!Number.isFinite(count) || !Number.isFinite(reach) || reach <= 0) return '—';
  return `${((count / reach) * 100).toFixed(1)}%`;
}

function medianValue(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function renderPerformancePanel(story) {
  if (!performanceFormEl) return;
  const platform = performancePlatformEl.value || 'instagram';
  const captureWindow = performanceWindowEl.value || '24h';
  const snapshots = Array.isArray(story?.performanceSnapshots) ? story.performanceSnapshots : [];
  const current = snapshots.find((item) => item.platform === platform && item.window === captureWindow) || null;
  const setMetric = (name, value) => {
    const input = performanceFormEl.elements.namedItem(name);
    if (input) input.value = value === null || value === undefined ? '' : String(value);
  };

  performanceReachLabelEl.textContent = platform === 'tiktok' ? 'Video views' : 'Reach';
  performanceSavesLabelEl.textContent = platform === 'tiktok' ? 'Favorites / saves' : 'Saves';
  performanceFormEl.querySelectorAll('input, select, textarea, button[type="submit"]').forEach((el) => {
    el.disabled = !story;
  });
  setMetric('reach', current?.reach);
  for (const name of ['likes', 'comments', 'saves', 'shares', 'profileVisits', 'follows']) {
    setMetric(name, current?.[name]);
  }
  performanceHookEl.value = current?.hookStyle || '';
  performanceFormEl.elements.namedItem('notes').value = current?.notes || '';
  savePerformanceBtn.textContent = current ? 'Update snapshot' : 'Save metrics';
  if (!performanceFeedbackEl.dataset.error) performanceFeedbackEl.textContent = '';

  performanceSnapshotsEl.replaceChildren();
  const orderedSnapshots = [...snapshots].sort((a, b) => {
    const platformOrder = { instagram: 0, tiktok: 1 };
    return (platformOrder[a.platform] - platformOrder[b.platform]) || (a.window === '24h' ? -1 : 1);
  });
  if (!orderedSnapshots.length) {
    const empty = document.createElement('p');
    empty.className = 'performance-insights';
    empty.textContent = 'No checkpoints recorded for this story yet.';
    performanceSnapshotsEl.appendChild(empty);
  }
  for (const item of orderedSnapshots) {
    const card = document.createElement('article');
    card.className = 'performance-snapshot';
    const header = document.createElement('header');
    const title = document.createElement('strong');
    const kind = item.format ? ` ${item.format === 'reel' ? 'Reel' : 'carousel'}` : '';
    title.textContent = `${item.platform === 'tiktok' ? 'TikTok' : 'Instagram'}${kind} · ${item.window === '24h' ? '24 hours' : '7 days'}${item.source === 'auto' ? ' · auto' : ''}`;
    const time = document.createElement('time');
    time.textContent = formatTime(item.updatedAt || item.capturedAt);
    header.append(title, time);
    card.appendChild(header);

    const metrics = document.createElement('dl');
    metrics.className = 'performance-metric-list';
    const reachLabel = item.platform === 'tiktok' ? 'Views' : 'Reach';
    const savesLabel = item.platform === 'tiktok' ? 'Favorites' : 'Saves';
    const values = [
      [reachLabel, formatMetricCount(item.reach)],
      ['Likes', formatMetricCount(item.likes)],
      ['Comments', formatMetricCount(item.comments)],
      [savesLabel, `${formatMetricCount(item.saves)} · ${formatMetricRate(item.saves, item.reach)}`],
      ['Shares', `${formatMetricCount(item.shares)} · ${formatMetricRate(item.shares, item.reach)}`],
      ['Follows', `${formatMetricCount(item.follows)} · ${formatMetricRate(item.follows, item.reach)}`],
    ];
    if (Number.isFinite(item.views) && item.platform === 'instagram') values.splice(1, 0, ['Views', formatMetricCount(item.views)]);
    if (Number.isFinite(item.avgWatchSeconds)) values.push(['Avg watch', `${item.avgWatchSeconds}s`]);
    for (const [label, value] of values) {
      const pair = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      pair.append(dt, dd);
      metrics.appendChild(pair);
    }
    card.appendChild(metrics);
    if (item.hookStyle) {
      const hook = document.createElement('p');
      hook.className = 'performance-snapshot-note';
      hook.textContent = `Hook: ${performanceHookLabels[item.hookStyle] || item.hookStyle}`;
      card.appendChild(hook);
    }
    if (item.notes) {
      const note = document.createElement('p');
      note.className = 'performance-snapshot-note';
      note.textContent = item.notes;
      card.appendChild(note);
    }
    performanceSnapshotsEl.appendChild(card);
  }

  const observations = stories.flatMap((item) => {
    const snapshot = (item.performanceSnapshots || []).find((entry) =>
      entry.platform === platform && entry.window === captureWindow && Number(entry.reach) > 0
    );
    return snapshot ? [{ story: item, snapshot }] : [];
  });
  if (observations.length < 3) {
    performanceInsightsEl.textContent = `${observations.length} post${observations.length === 1 ? '' : 's'} with this checkpoint recorded. Add metrics for at least 3 posts before drawing performance conclusions.`;
    return;
  }

  const saveRates = observations.filter(({ snapshot }) => Number.isFinite(snapshot.saves)).map(({ snapshot }) => snapshot.saves / snapshot.reach);
  const shareRates = observations.filter(({ snapshot }) => Number.isFinite(snapshot.shares)).map(({ snapshot }) => snapshot.shares / snapshot.reach);
  const insightParts = [`${observations.length} posts`];
  if (saveRates.length) insightParts.push(`median save rate ${formatMetricRate(medianValue(saveRates), 1)}`);
  if (shareRates.length) insightParts.push(`median share rate ${formatMetricRate(medianValue(shareRates), 1)}`);

  const hookGroups = new Map();
  const pillarGroups = new Map();
  for (const { story, snapshot } of observations) {
    const hook = snapshot.hookStyle;
    const counts = [snapshot.saves, snapshot.shares]
      .filter(Number.isFinite)
    if (!counts.length) continue;
    const rate = counts.reduce((sum, count) => sum + count, 0) / snapshot.reach;
    if (hook) {
      if (!hookGroups.has(hook)) hookGroups.set(hook, []);
      hookGroups.get(hook).push(rate);
    }
    if (story?.pillar) {
      if (!pillarGroups.has(story.pillar)) pillarGroups.set(story.pillar, []);
      pillarGroups.get(story.pillar).push(rate);
    }
  }
  const hookLeaders = [...hookGroups.entries()]
    .filter(([, rates]) => rates.length >= 3)
    .map(([hook, rates]) => ({ label: `cover hook: ${performanceHookLabels[hook] || hook}`, rate: medianValue(rates), count: rates.length }))
    .sort((a, b) => b.rate - a.rate);
  const pillarLeaders = [...pillarGroups.entries()]
    .filter(([, rates]) => rates.length >= 3)
    .map(([pillar, rates]) => ({ label: `pillar: ${pillar}`, rate: medianValue(rates), count: rates.length }))
    .sort((a, b) => b.rate - a.rate);
  const leaders = [...hookLeaders, ...pillarLeaders].sort((a, b) => b.rate - a.rate);
  if (leaders.length) {
    const leader = leaders[0];
    insightParts.push(`strongest ${leader.label} signal (n=${leader.count})`);
  } else {
    insightParts.push('tag a hook style on 3 posts to compare cover approaches');
  }
  performanceInsightsEl.textContent = `${insightParts.join(' · ')}. Descriptive only; use as a guide, not a rule.`;
}

function renderSelectedStory() {
  const story = stories.find((s) => s.storyId === selectedStoryId) || stories[0];
  if (!story) {
    emptyStateEl.hidden = false;
    previewContainerEl.hidden = true;
    renderPerformancePanel(null);
    return;
  }
  emptyStateEl.hidden = true;
  previewContainerEl.hidden = false;
  renderPerformancePanel(story);
  showVideo(story.storyId);

  storyPillarEl.textContent = story.pillar || 'WE, HUMANITY';
  storyTitleEl.textContent = story.title;
  storySubmetaEl.textContent = `Story ID: ${story.storyId} · Rendered ${formatTime(story.renderedAt)}${story.approved ? ' · Approved' : ''}${story.instagramPublished ? ' · Published to IG' : ''}`;
  if (exportZipBtn) {
    exportZipBtn.href = `/api/stories/${encodeURIComponent(story.storyId)}/export.zip`;
  }
  if (approveStoryBtn) {
    approveStoryBtn.textContent = story.approved ? 'Approved ✓' : story.approvalStale ? 'Approve Again' : 'Approve';
    approveStoryBtn.title = story.approvalStale ? 'Slides changed after the last approval' : '';
    approveStoryBtn.classList.toggle('btn-approved', Boolean(story.approved));
    approveStoryBtn.disabled = Boolean(story.approved);
  }
  if (publishIgBtn) {
    publishIgBtn.textContent = story.instagramPublished ? 'Published to IG ✓' : 'Publish to IG';
    publishIgBtn.classList.toggle('btn-approved', Boolean(story.instagramPublished));
    publishIgBtn.disabled = Boolean(story.instagramPublished) || !story.approved;
    publishIgBtn.title = story.instagramPermalink
      ? `Published: ${story.instagramPermalink}`
      : !story.approved
        ? 'Approve this story before publishing'
        : `Upload slides to Firebase Storage and publish carousel to @${currentProfile()?.handle || 'by.wehumanity'}`;
  }
  if (publishTtBtn) {
    publishTtBtn.textContent = story.tiktokPublished ? 'Sent to TikTok ✓' : 'Send to TikTok';
    publishTtBtn.classList.toggle('btn-approved', Boolean(story.tiktokPublished));
    publishTtBtn.disabled = Boolean(story.tiktokPublished);
  }
  igPillarSubEl.textContent = story.pillar || 'Design & Engineering';

  igCaptionEl.textContent = story.instagramCaption || '(No Instagram caption recorded)';
  liCaptionEl.textContent = story.linkedinCaption || '(No LinkedIn caption recorded)';
  xPost1El.textContent = story.xThread?.post1 || '(No X post 1 recorded)';
  xPost2El.textContent = story.xThread?.post2 || '(No X post 2 recorded)';

  // Carousel slides & markers
  trackEl.innerHTML = '';
  markersEl.innerHTML = '';
  slideFilesListEl.innerHTML = '';
  if (musicListEl) musicListEl.innerHTML = '';
  if (flowScenesListEl) flowScenesListEl.innerHTML = '';
  liThumbStripEl.innerHTML = '';
  xThumbStripEl.innerHTML = '';

  const total = story.slides.length;
  const storyLightboxSlides = story.slides.map((s, i) => ({
    url: s.url,
    filename: s.filename,
    alt: `${story.title} — slide ${i + 1}`,
  }));
  lightboxSlides = storyLightboxSlides;

  story.slides.forEach((slide, idx) => {
    const slideEl = document.createElement('div');
    slideEl.className = 'carousel-slide';
    slideEl.setAttribute('role', 'group');
    slideEl.setAttribute('aria-roledescription', 'slide');
    slideEl.setAttribute('aria-label', `${idx + 1} of ${total}`);
    slideEl.dataset.markerName = `Go to slide ${idx + 1}`;
    const img = document.createElement('img');
    img.src = slide.url;
    img.alt = `${story.title} — slide ${idx + 1}`;
    img.addEventListener('click', () => openLightbox(storyLightboxSlides, idx));
    slideEl.appendChild(img);
    trackEl.appendChild(slideEl);

    const marker = document.createElement('button');
    marker.type = 'button';
    marker.setAttribute('aria-label', `Go to slide ${idx + 1}`);
    marker.setAttribute('aria-current', idx === 0 ? 'true' : 'false');
    marker.addEventListener('click', () => scrollToSlide(idx));
    markersEl.appendChild(marker);

    const fileLi = document.createElement('li');
    const kb = Math.round(slide.sizeBytes / 1024);
    fileLi.innerHTML = `<a href="${slide.url}" target="_blank" rel="noopener">${slide.filename}</a> <span>${kb} KB</span>`;
    slideFilesListEl.appendChild(fileLi);

    const thumb1 = document.createElement('img');
    thumb1.src = slide.url;
    thumb1.alt = `${story.title} slide ${idx + 1}`;
    thumb1.addEventListener('click', () => openLightbox(storyLightboxSlides, idx));
    liThumbStripEl.appendChild(thumb1);

    const thumb2 = thumb1.cloneNode();
    thumb2.addEventListener('click', () => openLightbox(storyLightboxSlides, idx));
    xThumbStripEl.appendChild(thumb2);
  });

  if (musicListEl) {
    const tracks = Array.isArray(story.recommendedMusic) ? story.recommendedMusic : [];
    for (const item of tracks) {
      const trackName = typeof item === 'string' ? item : (item.track || '');
      const vibe = typeof item === 'object' && item.vibe ? item.vibe : 'Instrumental / ambient';
      if (!trackName) continue;
      const li = document.createElement('li');
      const metaDiv = document.createElement('div');
      metaDiv.className = 'music-meta';
      const titleSpan = document.createElement('span');
      titleSpan.className = 'music-track';
      titleSpan.textContent = trackName;
      const vibeSpan = document.createElement('span');
      vibeSpan.className = 'music-vibe';
      vibeSpan.textContent = vibe;
      metaDiv.appendChild(titleSpan);
      metaDiv.appendChild(vibeSpan);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn-secondary music-copy-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(trackName);
          copyBtn.textContent = 'Copied!';
          setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1400);
        } catch {}
      });

      li.appendChild(metaDiv);
      li.appendChild(copyBtn);
      musicListEl.appendChild(li);
    }
  }

  if (flowScenesListEl) {
    const scenes = Array.isArray(story.flowScenes) ? story.flowScenes : [];
    const formatFlowScene = (sc) => `Scene ${sc.sceneIndex}: ${sc.prompt}\nVoiceover/Narration Line: ${sc.narration}`;

    if (copyAllFlowScenesBtn) {
      copyAllFlowScenesBtn.disabled = scenes.length === 0;
      copyAllFlowScenesBtn.onclick = async () => {
        if (!scenes.length) return;
        try {
          await navigator.clipboard.writeText(scenes.map(formatFlowScene).join('\n\n'));
          copyAllFlowScenesBtn.textContent = 'Copied All!';
          setTimeout(() => { copyAllFlowScenesBtn.textContent = 'Copy All Scenes'; }, 1500);
        } catch {}
      };
    }

    for (const scene of scenes) {
      const card = document.createElement('div');
      card.className = 'flow-scene-card';

      const head = document.createElement('div');
      head.className = 'flow-scene-head';
      const titleSpan = document.createElement('span');
      titleSpan.className = 'flow-scene-title';
      titleSpan.textContent = `Scene ${scene.sceneIndex} · ${scene.label}`;
      const copySceneBtn = document.createElement('button');
      copySceneBtn.type = 'button';
      copySceneBtn.className = 'btn btn-secondary music-copy-btn';
      copySceneBtn.textContent = 'Copy Scene';
      copySceneBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(formatFlowScene(scene));
          copySceneBtn.textContent = 'Copied!';
          setTimeout(() => { copySceneBtn.textContent = 'Copy Scene'; }, 1400);
        } catch {}
      });
      head.appendChild(titleSpan);
      head.appendChild(copySceneBtn);
      card.appendChild(head);

      const promptBlock = document.createElement('div');
      promptBlock.className = 'flow-scene-block';
      const promptLabelRow = document.createElement('div');
      promptLabelRow.className = 'flow-scene-label';
      promptLabelRow.innerHTML = '<span>Google Flow Video Prompt (9:16)</span>';
      const copyPromptBtn = document.createElement('button');
      copyPromptBtn.type = 'button';
      copyPromptBtn.className = 'btn btn-secondary music-copy-btn';
      copyPromptBtn.textContent = 'Copy Prompt';
      copyPromptBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(scene.prompt);
          copyPromptBtn.textContent = 'Copied!';
          setTimeout(() => { copyPromptBtn.textContent = 'Copy Prompt'; }, 1400);
        } catch {}
      });
      promptLabelRow.appendChild(copyPromptBtn);
      const promptText = document.createElement('p');
      promptText.className = 'flow-scene-text';
      promptText.textContent = scene.prompt;
      promptBlock.appendChild(promptLabelRow);
      promptBlock.appendChild(promptText);
      card.appendChild(promptBlock);

      const narBlock = document.createElement('div');
      narBlock.className = 'flow-scene-block';
      const narLabelRow = document.createElement('div');
      narLabelRow.className = 'flow-scene-label';
      narLabelRow.innerHTML = '<span>Voiceover / Narration Line</span>';
      const copyNarBtn = document.createElement('button');
      copyNarBtn.type = 'button';
      copyNarBtn.className = 'btn btn-secondary music-copy-btn';
      copyNarBtn.textContent = 'Copy Script';
      copyNarBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(scene.narration);
          copyNarBtn.textContent = 'Copied!';
          setTimeout(() => { copyNarBtn.textContent = 'Copy Script'; }, 1400);
        } catch {}
      });
      narLabelRow.appendChild(copyNarBtn);
      const narText = document.createElement('p');
      narText.className = 'flow-scene-text';
      narText.textContent = scene.narration;
      narBlock.appendChild(narLabelRow);
      narBlock.appendChild(narText);
      card.appendChild(narBlock);

      flowScenesListEl.appendChild(card);
    }
  }

  creditsListEl.innerHTML = '';
  if (story.credits.length) {
    for (const credit of story.credits) {
      const li = document.createElement('li');
      li.textContent = credit;
      creditsListEl.appendChild(li);
    }
  } else {
    const li = document.createElement('li');
    li.textContent = 'Credits embedded in rendered slides.';
    creditsListEl.appendChild(li);
  }

  settledIndex = 0;
  pendingIndex = null;
  trackEl.scrollLeft = 0;
  statusEl.textContent = '';
  updateMarkers(0);
  updateNavButtons(0);
}

const subthemeSelectEl = document.getElementById('subtheme-select');
const customSubjectInputEl = document.getElementById('custom-subject-input');
const eraSelectEl = document.getElementById('era-select');
const rerenderBtn = document.getElementById('rerender-btn');
const stopPipelineBtn = document.getElementById('stop-pipeline-btn');
const approveStoryBtn = document.getElementById('approve-story-btn');
const publishIgBtn = document.getElementById('publish-ig-btn');
const publishTtBtn = document.getElementById('publish-tt-btn');
const connectTiktokBtn = document.getElementById('connect-tiktok-btn');
const exportZipBtn = document.getElementById('export-zip-btn');
const deleteStoryBtn = document.getElementById('delete-story-btn');

async function triggerPipeline() {
  runPipelineBtn.disabled = true;
  runPipelineBtn.textContent = 'Starting…';
  const payload = {
    channel: currentChannel,
    subTheme: subthemeSelectEl ? subthemeSelectEl.value : '',
    era: eraSelectEl ? eraSelectEl.value : '',
    subject: customSubjectInputEl ? customSubjectInputEl.value.trim() : '',
  };
  try {
    const res = await fetch('/api/pipeline/trigger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      pipelineBadgeEl.dataset.state = 'error';
      pipelineBadgeEl.textContent = 'Error';
      pipelineSummaryEl.dataset.error = 'true';
      pipelineSummaryEl.textContent = err.error || 'Failed to trigger pipeline.';
      runPipelineBtn.disabled = false;
      runPipelineBtn.textContent = 'Generate Story & Carousel';
      return;
    }
  } catch (err) {
    pipelineBadgeEl.dataset.state = 'error';
    pipelineBadgeEl.textContent = 'Error';
    pipelineSummaryEl.dataset.error = 'true';
    pipelineSummaryEl.textContent = err.message || 'Network error triggering pipeline.';
    runPipelineBtn.disabled = false;
    runPipelineBtn.textContent = 'Generate Story & Carousel';
    return;
  }
  await loadAll();
}

async function rerenderCurrentStory() {
  if (!selectedStoryId || !rerenderBtn) return;
  rerenderBtn.disabled = true;
  rerenderBtn.textContent = 'Re-styling…';
  try {
    const res = await fetch(`/api/stories/${encodeURIComponent(selectedStoryId)}/rerender`, { method: 'POST' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      pipelineBadgeEl.dataset.state = 'error';
      pipelineBadgeEl.textContent = 'Error';
      pipelineSummaryEl.dataset.error = 'true';
      pipelineSummaryEl.textContent = err.error || 'Failed to re-style carousel.';
    }
  } catch (err) {
    pipelineBadgeEl.dataset.state = 'error';
    pipelineBadgeEl.textContent = 'Error';
    pipelineSummaryEl.dataset.error = 'true';
    pipelineSummaryEl.textContent = err.message || 'Network error re-styling carousel.';
  } finally {
    rerenderBtn.disabled = false;
    rerenderBtn.textContent = 'Re-style Carousel';
  }
  await loadAll();
}

if (rerenderBtn) {
  rerenderBtn.addEventListener('click', rerenderCurrentStory);
}

if (approveStoryBtn) {
  approveStoryBtn.addEventListener('click', async () => {
    if (!selectedStoryId) return;
    approveStoryBtn.disabled = true;
    approveStoryBtn.textContent = 'Approving…';
    try {
      const res = await fetch(`/api/stories/${encodeURIComponent(selectedStoryId)}/approve`, { method: 'POST' });
      if (res.ok) await loadAll();
    } finally {
      approveStoryBtn.disabled = false;
    }
  });
}

if (publishIgBtn) {
  publishIgBtn.addEventListener('click', async () => {
    if (!selectedStoryId) return;
    publishIgBtn.disabled = true;
    publishIgBtn.textContent = 'Publishing…';
    try {
      const res = await fetch(`/api/stories/${encodeURIComponent(selectedStoryId)}/publish-instagram`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        pipelineBadgeEl.dataset.state = 'error';
        pipelineBadgeEl.textContent = 'IG Error';
        pipelineSummaryEl.dataset.error = 'true';
        pipelineSummaryEl.textContent = data.error || 'Failed to publish to Instagram.';
        publishIgBtn.disabled = false;
        publishIgBtn.textContent = 'Publish to IG';
        return;
      }
      if (data.approvalRequired) {
        pipelineBadgeEl.dataset.state = 'error';
        pipelineBadgeEl.textContent = 'Needs approval';
        pipelineSummaryEl.dataset.error = 'true';
        pipelineSummaryEl.textContent = data.message || 'Approve this story in Studio first.';
        await loadAll();
        return;
      }
      pipelineBadgeEl.dataset.state = 'done';
      pipelineBadgeEl.textContent = 'Published';
      pipelineSummaryEl.dataset.error = 'false';
      pipelineSummaryEl.textContent = data.permalink
        ? `Published to @${currentProfile()?.handle || 'by.wehumanity'}: ${data.permalink}`
        : `Published carousel to @${currentProfile()?.handle || 'by.wehumanity'}.`;
      await loadAll();
    } catch (err) {
      pipelineBadgeEl.dataset.state = 'error';
      pipelineBadgeEl.textContent = 'IG Error';
      pipelineSummaryEl.dataset.error = 'true';
      pipelineSummaryEl.textContent = err.message || 'Network error publishing to Instagram.';
      publishIgBtn.disabled = false;
      publishIgBtn.textContent = 'Publish to IG';
    }
  });
}

if (publishTtBtn) {
  publishTtBtn.addEventListener('click', async () => {
    if (!selectedStoryId) return;
    publishTtBtn.disabled = true;
    publishTtBtn.textContent = 'Sending…';
    try {
      const res = await fetch(`/api/stories/${encodeURIComponent(selectedStoryId)}/publish-tiktok`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        pipelineBadgeEl.dataset.state = 'error';
        pipelineBadgeEl.textContent = 'TikTok Error';
        pipelineSummaryEl.dataset.error = 'true';
        pipelineSummaryEl.textContent = data.error || 'Failed to send to TikTok.';
        publishTtBtn.disabled = false;
        publishTtBtn.textContent = 'Send to TikTok';
        return;
      }
      pipelineBadgeEl.dataset.state = 'done';
      pipelineBadgeEl.textContent = 'TikTok Sent';
      pipelineSummaryEl.dataset.error = 'false';
      pipelineSummaryEl.textContent = `Sent carousel to TikTok (${data.status || 'INBOX'}).`;
      await loadAll();
    } catch (err) {
      pipelineBadgeEl.dataset.state = 'error';
      pipelineBadgeEl.textContent = 'TikTok Error';
      pipelineSummaryEl.dataset.error = 'true';
      pipelineSummaryEl.textContent = err.message || 'Network error sending to TikTok.';
      publishTtBtn.disabled = false;
      publishTtBtn.textContent = 'Send to TikTok';
    }
  });
}

/** The TikTok button for the selected account: Connect, Reconnect (missing permissions) or connected. */
async function checkTikTokConnection() {
  if (!connectTiktokBtn) return;
  const authHref = `/api/tiktok/auth?channel=${encodeURIComponent(currentChannel)}`;
  connectTiktokBtn.href = authHref;
  connectTiktokBtn.textContent = 'Connect TikTok';
  connectTiktokBtn.title = '';
  connectTiktokBtn.classList.remove('btn-approved');
  try {
    const res = await fetch(`/api/tiktok/status?channel=${encodeURIComponent(currentChannel)}`);
    const data = await res.json().catch(() => ({}));
    if (data.configured && !data.connected) {
      connectTiktokBtn.hidden = false;
    } else if (data.connected && data.missingScopes?.length) {
      connectTiktokBtn.hidden = false;
      connectTiktokBtn.textContent = 'Reconnect TikTok';
      connectTiktokBtn.title = `Reconnect to grant: ${data.missingScopes.join(', ')}`;
    } else if (data.connected) {
      connectTiktokBtn.hidden = false;
      connectTiktokBtn.textContent = 'TikTok ✓';
      connectTiktokBtn.removeAttribute('href');
      connectTiktokBtn.classList.add('btn-approved');
    }
  } catch {}
}
checkTikTokConnection();

if (deleteStoryBtn) {
  deleteStoryBtn.addEventListener('click', async () => {
    if (!selectedStoryId) return;
    const story = stories.find((s) => s.storyId === selectedStoryId);
    const label = story ? `"${story.title}"` : selectedStoryId;
    if (!window.confirm(`Delete rendered carousel for ${label}?`)) return;
    deleteStoryBtn.disabled = true;
    deleteStoryBtn.textContent = 'Deleting…';
    try {
      const res = await fetch(`/api/stories/${encodeURIComponent(selectedStoryId)}`, { method: 'DELETE' });
      if (res.ok) {
        selectedStoryId = null;
        await loadAll();
      } else {
        const err = await res.json().catch(() => ({}));
        pipelineBadgeEl.dataset.state = 'error';
        pipelineBadgeEl.textContent = 'Error';
        pipelineSummaryEl.dataset.error = 'true';
        pipelineSummaryEl.textContent = err.error || 'Failed to delete story.';
      }
    } catch (err) {
      pipelineBadgeEl.dataset.state = 'error';
      pipelineBadgeEl.textContent = 'Error';
      pipelineSummaryEl.dataset.error = 'true';
      pipelineSummaryEl.textContent = err.message || 'Network error deleting story.';
    } finally {
      deleteStoryBtn.disabled = false;
      deleteStoryBtn.textContent = 'Delete';
    }
  });
}

async function stopPipeline() {
  if (!stopPipelineBtn) return;
  stopPipelineBtn.disabled = true;
  stopPipelineBtn.textContent = 'Stopping…';
  try {
    await fetch('/api/pipeline/stop', { method: 'POST' });
  } catch {} finally {
    stopPipelineBtn.disabled = false;
    stopPipelineBtn.textContent = 'Stop Run';
  }
  await loadAll();
}

function clearPerformanceFeedback() {
  if (!performanceFeedbackEl) return;
  performanceFeedbackEl.textContent = '';
  performanceFeedbackEl.dataset.error = 'false';
}

if (performancePlatformEl) {
  performancePlatformEl.addEventListener('change', () => {
    clearPerformanceFeedback();
    renderPerformancePanel(stories.find((story) => story.storyId === selectedStoryId) || stories[0] || null);
  });
}

if (performanceWindowEl) {
  performanceWindowEl.addEventListener('change', () => {
    clearPerformanceFeedback();
    renderPerformancePanel(stories.find((story) => story.storyId === selectedStoryId) || stories[0] || null);
  });
}

if (performanceFormEl) {
  performanceFormEl.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!selectedStoryId) return;
    clearPerformanceFeedback();
    const payload = Object.fromEntries(new FormData(performanceFormEl).entries());
    for (const field of ['reach', 'likes', 'comments', 'saves', 'shares', 'profileVisits', 'follows']) {
      const raw = payload[field];
      if (raw === '' || raw === undefined) {
        payload[field] = null;
        continue;
      }
      const value = Number(raw);
      if (!Number.isSafeInteger(value) || value < 0) {
        performanceFeedbackEl.textContent = `${field} must be a non-negative whole number.`;
        performanceFeedbackEl.dataset.error = 'true';
        return;
      }
      payload[field] = value;
    }
    if (payload.reach === null) {
      performanceFeedbackEl.textContent = 'Enter reach (Instagram) or video views (TikTok) to calculate rates.';
      performanceFeedbackEl.dataset.error = 'true';
      return;
    }

    savePerformanceBtn.disabled = true;
    savePerformanceBtn.textContent = 'Saving…';
    try {
      const res = await fetch(`/api/stories/${encodeURIComponent(selectedStoryId)}/performance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save performance metrics.');
      await loadAll();
      performanceFeedbackEl.textContent = `${payload.platform === 'tiktok' ? 'TikTok' : 'Instagram'} ${payload.window} checkpoint saved.`;
      performanceFeedbackEl.dataset.error = 'false';
    } catch (err) {
      performanceFeedbackEl.textContent = err.message || 'Could not save performance metrics.';
      performanceFeedbackEl.dataset.error = 'true';
    } finally {
      savePerformanceBtn.disabled = false;
      const story = stories.find((item) => item.storyId === selectedStoryId);
      const exists = (story?.performanceSnapshots || []).some((item) =>
        item.platform === performancePlatformEl.value && item.window === performanceWindowEl.value
      );
      savePerformanceBtn.textContent = exists ? 'Update snapshot' : 'Save metrics';
    }
  });
}

const videoEls = Object.fromEntries(
  ['player', 'empty', 'status', 'progress', 'generate-btn', 'stop-btn', 'approve-btn', 'download-btn', 'tt-btn', 'ig-btn', 'feedback', 'review', 'review-list', 'credits', 'caption', 'problems', 'problem-list']
    .map((name) => [name, document.getElementById(`video-${name}`)])
);
let videoStoryId = null;
let videoTimer = null;
let videoBusy = false;

function videoFeedback(text, isError = false) {
  videoEls.feedback.textContent = text;
  videoEls.feedback.dataset.error = String(isError);
}

function fillList(el, lines) {
  el.replaceChildren(...lines.map((line) => Object.assign(document.createElement('li'), { textContent: line })));
}

function videoSent(record, name) {
  if (record?.status === 'posted') return `${name} ✓`;
  return null;
}

function renderVideo(v) {
  const ready = v.status === 'ready';
  const running = v.status === 'running';
  const cost = (v.attempts || []).reduce((sum, a) => sum + (a.costUsd || 0), 0);
  const messages = {
    none: v.storyReady ? 'No video yet.' : 'This story has no slide copy yet; run its carousel step first.',
    running: `${v.stage || 'Working'}…`,
    failed: `Not made: ${v.error || 'unknown problem'}`,
    stopped: 'Stopped.',
  };
  let status = messages[v.status] || '';
  if (ready) {
    status = v.stale
      ? 'The story changed after this video was made. Approve the carousel and generate again.'
      : v.approved ? 'Approved. Ready to download or send.' : 'Ready for review. Watch it to the end before approving.';
    status += ` ${v.video.durationSec}s · ${(v.video.bytes / 1e6).toFixed(1)} MB · ${v.narration ? `narrated by Gemini (${v.narration.voice})` : 'silent'} · made by ${v.agent}${cost ? ` (about $${cost.toFixed(2)} at API rates)` : ''}.`;
  } else if (v.busyWith && !running) status += ' Another video is being made.';
  videoEls.status.textContent = status;
  videoEls.status.dataset.error = String(v.status === 'failed' || Boolean(v.stale));

  videoEls.progress.hidden = !running;
  if (running && v.progress) videoEls.progress.value = v.progress;
  else videoEls.progress.removeAttribute('value');

  const src = ready ? v.url : '';
  if (videoEls.player.getAttribute('src') !== src) {
    if (src) videoEls.player.setAttribute('src', src);
    else {
      videoEls.player.removeAttribute('src');
      videoEls.player.load();
    }
  }
  videoEls.player.hidden = !ready;
  videoEls.empty.hidden = ready;
  videoEls.empty.textContent = running ? 'Making the video' : 'No video to show';

  const usable = ready && !v.stale;
  videoEls['generate-btn'].hidden = running;
  videoEls['generate-btn'].textContent = v.canRetryRender ? 'Retry render (no AI cost)' : ready || v.status === 'failed' || v.status === 'stopped' ? 'Generate Again' : 'Generate Video';
  videoEls['generate-btn'].className = `btn ${usable ? 'btn-secondary' : 'btn-primary'}`;
  videoEls['generate-btn'].disabled = videoBusy || !v.canGenerate;
  videoEls['stop-btn'].hidden = !running;
  videoEls['stop-btn'].disabled = videoBusy;
  videoEls['approve-btn'].hidden = !usable;
  videoEls['approve-btn'].disabled = videoBusy || v.approved;
  videoEls['approve-btn'].textContent = v.approved ? 'Approved ✓' : 'Approve Video';
  videoEls['download-btn'].hidden = !ready;
  videoEls['download-btn'].href = ready ? `${v.url}&download=1` : '#';
  for (const [key, platform, label, sent] of [['tt-btn', 'tiktok', 'Send to TikTok', 'Sent to TikTok'], ['ig-btn', 'instagram', 'Publish Reel', 'Reel published']]) {
    const record = v.publishes?.[platform];
    const same = record?.status === 'posted' && record.sha256 === v.video?.sha256;
    videoEls[key].hidden = !usable;
    videoEls[key].disabled = videoBusy || !v.approved;
    videoEls[key].textContent = same ? `${videoSent(record, sent)} · Send again` : label;
    videoEls[key].title = v.approved ? (same ? 'Already sent; click to send it again' : '') : 'Approve the video first';
  }

  videoEls.review.hidden = !ready;
  if (ready) {
    const labels = (v.labels || []).map((l) => `Caption written by the AI: “${l}”`);
    const stats = (v.stats || []).map((s) => `Number shown (slide ${s.replace(/^s(\d+): /, '$1): ')}`);
    const ai = (v.credits || []).filter((c) => c.aiGenerated).map((c) => c.slide);
    fillList(videoEls['review-list'], [
      ...labels, ...stats,
      ...(ai.length ? [`AI illustrations on slide${ai.length > 1 ? 's' : ''} ${ai.join(', ')}: check that no invented sign, date or lettering is readable.`] : []),
      'Drawings show only what the text says.',
      ...(v.narration ? ['Listen to the narration: every word right, names pronounced well, no skipped words.'] : []),
    ]);
    fillList(videoEls.credits, (v.credits || []).map((c) => `${c.slide}. ${c.credit}`));
    videoEls.caption.textContent = v.caption || '';
  }
  const problems = v.status === 'failed' ? v.checks || [] : [];
  videoEls.problems.hidden = !problems.length;
  fillList(videoEls['problem-list'], problems);
}

async function refreshVideo() {
  clearTimeout(videoTimer);
  const storyId = videoStoryId;
  if (!storyId) return;
  try {
    const res = await fetch(`/api/stories/${encodeURIComponent(storyId)}/video`);
    if (res.ok && storyId === videoStoryId) {
      const v = await res.json();
      if (storyId !== videoStoryId) return;
      renderVideo(v);
      if (v.status === 'running' || v.busyWith) videoTimer = setTimeout(refreshVideo, 3000);
    }
  } catch {
    videoTimer = setTimeout(refreshVideo, 10000);
  }
}

function showVideo(storyId) {
  if (!videoEls.status) return;
  if (videoStoryId !== storyId) {
    videoStoryId = storyId;
    videoFeedback('');
  }
  if (!/^rec[A-Za-z0-9]{10,20}$/.test(storyId)) return;
  refreshVideo();
}

async function videoAction(action, body = {}) {
  const storyId = videoStoryId;
  const res = await fetch(`/api/stories/${encodeURIComponent(storyId)}/video${action ? `/${action}` : ''}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (data.needsConfirmation && !body[data.needsConfirmation] && confirm(data.message)) {
    return videoAction(action, { ...body, [data.needsConfirmation]: true });
  }
  if (!res.ok) throw new Error(data.error || data.message || 'That did not work.');
  return data;
}

function onVideoClick(key, before, action, done) {
  videoEls[key]?.addEventListener('click', async () => {
    if (!videoStoryId || videoBusy) return;
    if (before && !before()) return;
    const storyId = videoStoryId;
    videoBusy = true;
    videoEls[key].disabled = true;
    videoFeedback('Working…');
    try {
      const data = await videoAction(action);
      if (storyId === videoStoryId) videoFeedback(done(data));
    } catch (err) {
      if (storyId === videoStoryId) videoFeedback(err.message, true);
    } finally {
      videoBusy = false;
      refreshVideo();
    }
  });
}

onVideoClick('generate-btn', () => videoEls['generate-btn'].textContent !== 'Generate Again' || confirm('Make a new video? It replaces the current one and needs approving again.'), '', () => 'Started. This usually takes several minutes; you can leave this page.');
onVideoClick('stop-btn', null, 'stop', () => 'Stopping…');
onVideoClick('approve-btn', null, 'approve', () => 'Approved.');
// "Send again" skips this first question; Studio's own resend question follows instead.
const resending = (key) => videoEls[key].textContent.endsWith('Send again');
onVideoClick('tt-btn', () => resending('tt-btn') || confirm('Send this video to your TikTok inbox as a draft? Copy the caption below and paste it when you post.'), 'publish-tiktok', () => 'Sent. Open TikTok on your phone to finish the draft.');
onVideoClick('ig-btn', () => resending('ig-btn') || confirm(`Publish this Reel to @${currentProfile()?.handle || 'by.wehumanity'} now? It is public straight away and has no music.`), 'publish-instagram', (d) => (d.permalink ? `Published: ${d.permalink}` : 'Published.'));

if (stopPipelineBtn) {
  stopPipelineBtn.addEventListener('click', stopPipeline);
}

async function loadAll() {
  const [pipeRes, stRes] = await Promise.all([
    fetch('/api/pipeline'),
    fetch('/api/stories'),
  ]);
  if (pipeRes.ok) {
    lastPipelineData = await pipeRes.json();
    lastPipelineFetchedAt = Date.now();
    renderPipeline(lastPipelineData);
  }
  if (stRes.ok) {
    const stData = await stRes.json();
    allStories = stData.stories || [];
    stories = allStories.filter((s) => (s.channel || 'wehumanity') === currentChannel);
    if ((!selectedStoryId || !stories.some((s) => s.storyId === selectedStoryId)) && stories.length) {
      selectedStoryId = stories[0].storyId;
    }
    renderStoryList();
    renderSelectedStory();
  }
}

function renderPerformanceStatus(data) {
  if (!performanceAutoStatusEl) return;
  const ig = data?.instagram;
  let text;
  if (data && data.auto === false) text = 'Automatic stats are off (PERFORMANCE_AUTO in .env).';
  else if (!ig?.ranAt) text = 'Instagram stats will be checked within a few minutes of Studio starting, then hourly.';
  else if (ig.error) text = `Instagram stats not collected: ${ig.error}`;
  else text = `Instagram checked ${formatTime(ig.ranAt)}: ${ig.collected} new checkpoint${ig.collected === 1 ? '' : 's'}${ig.errors?.length ? `, ${ig.errors.length} post${ig.errors.length === 1 ? '' : 's'} failed` : ''}.`;
  const tk = data?.tiktok;
  if (tk?.ranAt) {
    if (tk.error) text += ` TikTok stats not collected: ${tk.error}`;
    else {
      text += ` TikTok: ${tk.collected} new checkpoint${tk.collected === 1 ? '' : 's'}, ${tk.matched} video${tk.matched === 1 ? '' : 's'} matched to stories`;
      if (tk.unmatched) text += `, ${tk.unmatched} not matched (their captions don't name a story)`;
      if (tk.account) text += `. ${formatMetricCount(tk.account.followers)} followers, ${formatMetricCount(tk.account.likes)} likes`;
      text += '.';
    }
  }
  performanceAutoStatusEl.textContent = text;
  performanceAutoStatusEl.classList.toggle('is-error', Boolean(ig?.error || tk?.error));
}

async function loadPerformanceStatus() {
  try {
    const res = await fetch(`/api/performance/status?channel=${encodeURIComponent(currentChannel)}`);
    if (res.ok) renderPerformanceStatus(await res.json());
  } catch { /* shown on the next check */ }
}

performanceRefreshBtn?.addEventListener('click', async () => {
  performanceRefreshBtn.disabled = true;
  performanceAutoStatusEl.textContent = 'Checking Instagram and TikTok…';
  try {
    const res = await fetch(`/api/performance/refresh?channel=${encodeURIComponent(currentChannel)}`, { method: 'POST' });
    renderPerformanceStatus(await res.json());
    await loadAll();
  } catch {
    performanceAutoStatusEl.textContent = 'Could not reach Studio.';
  } finally {
    performanceRefreshBtn.disabled = false;
  }
});
loadPerformanceStatus();
setInterval(loadPerformanceStatus, 60 * 1000);

/** Fills a select with a channel's options, keeping its first ("any") option and the current choice when it still exists. */
function fillOptions(select, items) {
  if (!select) return;
  const keep = select.value;
  const first = select.options[0];
  select.replaceChildren(first);
  for (const { value, label } of items) select.add(new Option(label, value));
  select.value = [...select.options].some((o) => o.value === keep) ? keep : '';
}

function applyChannel() {
  const profile = currentProfile();
  if (!profile) return;
  if (subthemeSelectEl) {
    subthemeSelectEl.options[0].textContent = `Auto-rotate (all ${profile.subThemes.length} themes)`;
    fillOptions(subthemeSelectEl, profile.subThemes.map((t) => ({ value: t.name, label: t.name })));
  }
  fillOptions(eraSelectEl, profile.eras || []);
  document.title = `${profile.name} — Content Studio`;
  // The account's logo, or its initials (WE, HUMANITY -> WH) when it has none.
  const mark = document.querySelector('.brand-mark');
  if (mark) {
    if (profile.logo) {
      const img = new Image();
      img.alt = '';
      img.src = `/api/channels/${encodeURIComponent(profile.id)}/logo?v=${Date.now()}`;
      mark.replaceChildren(img);
    } else {
      mark.textContent = profile.name.split(/[^A-Za-z0-9]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'WH';
    }
  }
  const previewHandle = document.getElementById('ig-preview-handle');
  if (previewHandle) previewHandle.textContent = profile.handle;
  const heading = document.querySelector('.studio-header h1');
  if (heading) heading.textContent = `${profile.name} Studio`;
  stories = allStories.filter((s) => (s.channel || 'wehumanity') === currentChannel);
  if (!stories.some((s) => s.storyId === selectedStoryId)) selectedStoryId = stories[0]?.storyId || null;
  renderStoryList();
  renderSelectedStory();
  checkTikTokConnection();
  loadPerformanceStatus();
}

async function loadChannels() {
  try {
    const res = await fetch('/api/channels');
    if (!res.ok) return;
    const data = await res.json();
    channelProfiles = data.channels || [];
    if (!channelProfiles.some((c) => c.id === currentChannel)) currentChannel = data.defaultChannel;
    channelSelectEl.replaceChildren(...channelProfiles.map((c) => new Option(c.name, c.id)));
    channelSelectEl.add(new Option('＋ Add account…', '__add'));
    channelSelectEl.add(new Option('Logo…', '__logo'));
    channelSelectEl.add(new Option('Brand guide…', '__brand'));
    channelSelectEl.add(new Option('Account settings…', '__settings'));
    channelSelectEl.value = currentChannel;
    applyChannel();
  } catch { /* Studio keeps showing the default account */ }
}

channelSelectEl?.addEventListener('change', () => {
  const choice = channelSelectEl.value;
  if (choice === '__add' || choice === '__settings' || choice === '__logo' || choice === '__brand') {
    channelSelectEl.value = currentChannel;
    if (choice === '__logo') openLogoDialog();
    else if (choice === '__brand') openBrandDialog();
    else openWizard(choice === '__settings' ? currentProfile() : null);
    return;
  }
  currentChannel = choice;
  localStorage.setItem('channel', currentChannel);
  applyChannel();
});
loadChannels();

// ---------------------------------------------------------------- Add account wizard
const wizardEl = document.getElementById('account-wizard');
const wz = (id) => document.getElementById(id);
const PROMPT_FIELDS = [
  ['voice', 'Writing voice'], ['narrativeArc', 'Story arc'], ['rememberFocus', 'The takeaway each story ends on'], ['briefFocus', 'What each story brief covers'],
  ['sourcing', 'Where subjects should be documented'], ['rotationExample', 'Example of varying sub-themes (optional)'], ['copyPointOfView', 'Carousel point of view'],
  ['lessonNoun', 'Name for the final slide\'s lesson'], ['disciplineExamples', 'Disciplines named in captions'], ['creatorsOpinion', 'Opinion asked for in captions'],
  ['saveLine', 'Save prompt in captions'], ['designIdentity', 'Visual identity phrase'], ['ctaFallback', 'Fallback closing question'], ['fallbackHashtags', 'Fallback hashtags'],
];
const wizard = { step: 1, profile: null, editing: false };

wz('wz-prompt-fields').replaceChildren(...PROMPT_FIELDS.map(([key, label]) => {
  const field = document.createElement('label');
  field.className = 'control-field';
  const span = document.createElement('span');
  span.textContent = label;
  const area = document.createElement('textarea');
  area.rows = 2;
  area.id = `wz-p-${key}`;
  field.append(span, area);
  return field;
}));

function wizardMessage(text, error = false) {
  wz('wizard-msg').textContent = text || '';
  wz('wizard-msg').classList.toggle('is-error', error);
}

function showWizardStep(step) {
  wizard.step = step;
  wizardEl.querySelectorAll('.wizard-step').forEach((el) => { el.hidden = Number(el.dataset.step) !== step; });
  [...wz('wizard-steps').children].forEach((li, i) => {
    li.classList.toggle('is-current', i + 1 === step);
    li.classList.toggle('is-done', i + 1 < step);
  });
  wz('wizard-back').disabled = step === 1;
  wz('wizard-next').hidden = step === 6;
  wz('wizard-next').disabled = step <= 2;
  wizardMessage('');
  if (step === 4) { wz('wz-tt-connect').href = `/api/tiktok/auth?channel=${encodeURIComponent(wizard.profile.id)}`; loadTikTokApp(); }
  if (step === 3) loadWizardInstagram();
  if (step === 6) renderWizardSummary();
}

function fillProfileForm(p) {
  wz('wz-id').value = p.id || '';
  wz('wz-id').disabled = wizard.editing;
  wz('wz-description').value = p.description || '';
  wz('wz-pillars').value = (p.pillars || []).join('\n');
  wz('wz-subthemes').value = (p.subThemes || []).map((t) => `${t.name}: ${t.examples}`).join('\n');
  wz('wz-eras').value = (p.eras || []).map((e) => e.label).join('\n');
  if (p.source?.url) wz('wz-source').value = p.source.url;
  loadVoices().then(() => { wz('wz-voice').value = p.voice || ''; });
  wz('wz-voice-style').value = p.voiceStyle || '';
  wz('wz-outro').value = p.outro ?? `Follow ${p.name} for more stories like this.`;
  wz('wz-schedule').value = p.schedule === 'daily' ? 'daily' : 'off';
  for (const [key] of PROMPT_FIELDS) wz(`wz-p-${key}`).value = p.prompt?.[key] || '';
}

function readProfileForm() {
  const lines = (id) => wz(id).value.split('\n').map((l) => l.trim()).filter(Boolean);
  const prompt = {};
  for (const [key] of PROMPT_FIELDS) {
    const value = wz(`wz-p-${key}`).value;
    if (value.trim() || key === 'rotationExample') prompt[key] = key === 'rotationExample' ? value : value.trim();
  }
  return {
    id: wz('wz-id').value.trim(), name: wz('wz-name').value.trim(), handle: wz('wz-handle').value.trim().replace(/^@/, ''),
    description: wz('wz-description').value.trim(),
    pillars: lines('wz-pillars'),
    subThemes: lines('wz-subthemes').map((l) => { const i = l.indexOf(':'); return i > 0 ? { name: l.slice(0, i).trim(), examples: l.slice(i + 1).trim() } : { name: l, examples: '' }; }),
    eras: lines('wz-eras').map((label) => ({ value: label, label })),
    outro: wz('wz-outro').value.trim(),
    schedule: wz('wz-schedule').value,
    ...(wz('wz-source').value.trim() ? { source: { url: wz('wz-source').value.trim() } } : {}),
    ...(wz('wz-voice').value ? { voice: wz('wz-voice').value } : {}),
    ...(wz('wz-voice-style').value.trim() ? { voiceStyle: wz('wz-voice-style').value.trim() } : {}),
    prompt,
  };
}

async function wizardFetch(url, options = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function openWizard(profile) {
  wizard.editing = Boolean(profile);
  if (profile && profile.id === 'wehumanity') {
    alert('WE, HUMANITY is set up in its own files (.env and channels/wehumanity.json). Account settings are for accounts added here.');
    return;
  }
  wizard.profile = profile || null;
  wz('wizard-title').textContent = profile ? `${profile.name}: account settings` : 'Add an account';
  wz('wz-name').value = profile?.name || '';
  wz('wz-handle').value = profile?.handle || '';
  wz('wz-niche').value = '';
  wz('wz-source').value = profile?.source?.url || '';
  wz('wz-source-result').textContent = '';
  wz('wz-ig-user').value = '';
  wz('wz-ig-token').value = '';
  wz('wz-ig-result').textContent = '';
  wz('wz-tt-result').textContent = '';
  wz('wz-airtable').checked = Boolean(localStorage.getItem('airtableChannelField'));
  if (profile) fillProfileForm(profile);
  wizardEl.showModal();
  showWizardStep(profile ? 2 : 1);
}

wz('wizard-close').addEventListener('click', () => wizardEl.close());
wz('wizard-back').addEventListener('click', () => showWizardStep(Math.max(1, wizard.step - 1)));
wz('wizard-next').addEventListener('click', () => {
  if (wizard.step === 5 && !wz('wz-airtable').checked) {
    wizardMessage('Add the Channel field first, or tick the box once it exists. Without it, new stories are saved as WE, HUMANITY.', true);
    return;
  }
  showWizardStep(wizard.step + 1);
});
wz('wz-airtable').addEventListener('change', () => {
  if (wz('wz-airtable').checked) localStorage.setItem('airtableChannelField', '1'); else localStorage.removeItem('airtableChannelField');
});

wz('wz-draft').addEventListener('click', async () => {
  const button = wz('wz-draft');
  button.disabled = true;
  wizardMessage('Drafting the profile with Gemini…');
  try {
    const draft = await wizardFetch('/api/channels/draft', { method: 'POST', body: JSON.stringify({ name: wz('wz-name').value, handle: wz('wz-handle').value, niche: wz('wz-niche').value, source: wz('wz-source').value }) });
    fillProfileForm(draft);
    showWizardStep(2);
    wizardMessage('Draft ready. Read it through and edit anything before saving.');
  } catch (err) {
    wizardMessage(err.message, true);
  } finally {
    button.disabled = false;
  }
});

let voicesLoaded = null;
/** The narrator dropdown: the default first, then every voice with its character. */
function loadVoices() {
  voicesLoaded ||= wizardFetch('/api/voices').then((data) => {
    const select = wz('wz-voice');
    select.replaceChildren(new Option(`Default (${data.defaultVoice}, as WE, HUMANITY)`, ''), ...data.voices.map((v) => new Option(`${v.name} (${v.hint})`, v.name)));
    wz('wz-voice-style').placeholder = data.defaultStyle;
  }).catch(() => { voicesLoaded = null; });
  return voicesLoaded;
}

wz('wz-voice-preview').addEventListener('click', async () => {
  const button = wz('wz-voice-preview');
  const result = wz('wz-voice-result');
  button.disabled = true;
  result.classList.remove('is-error');
  result.textContent = 'Recording a short sample…';
  try {
    const name = wz('wz-name').value.trim() || 'this account';
    const res = await fetch('/api/channels/voice-preview', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voice: wz('wz-voice').value, style: wz('wz-voice-style').value, text: `This is ${name}. Here is the story everyone is talking about today, and why it matters.` }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Preview failed (${res.status})`);
    const audio = wz('wz-voice-audio');
    if (audio.src) URL.revokeObjectURL(audio.src);
    audio.src = URL.createObjectURL(await res.blob());
    audio.hidden = false;
    await audio.play().catch(() => undefined);
    result.textContent = '';
  } catch (err) {
    result.textContent = err.message;
    result.classList.add('is-error');
  } finally {
    button.disabled = false;
  }
});

wz('wz-source-test').addEventListener('click', async () => {
  const result = wz('wz-source-result');
  result.classList.remove('is-error');
  result.textContent = 'Reading the source…';
  try {
    const data = await wizardFetch('/api/channels/source-preview', { method: 'POST', body: JSON.stringify({ url: wz('wz-source').value }) });
    wz('wz-source').value = data.url;
    result.textContent = `Found ${data.count} items. Top ones: ${data.items.slice(0, 4).map((i) => `“${i.title}”`).join(', ')}.`;
  } catch (err) {
    result.textContent = err.message;
    result.classList.add('is-error');
  }
});

wz('wz-manual').addEventListener('click', () => {
  const name = wz('wz-name').value.trim();
  if (!name || !wz('wz-handle').value.trim()) { wizardMessage('Give the account a name and a handle first.', true); return; }
  fillProfileForm({ id: name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '').slice(0, 30), name, subThemes: [], pillars: [] });
  showWizardStep(2);
});

wz('wz-save').addEventListener('click', async () => {
  const button = wz('wz-save');
  button.disabled = true;
  try {
    const profile = readProfileForm();
    const saved = wizard.editing
      ? await wizardFetch(`/api/channels/${encodeURIComponent(wizard.profile.id)}`, { method: 'PUT', body: JSON.stringify(profile) })
      : await wizardFetch('/api/channels', { method: 'POST', body: JSON.stringify(profile) });
    wizard.profile = saved;
    wizard.editing = true;
    await loadChannels();
    showWizardStep(3);
    wizardMessage(`Saved ${saved.name}.`);
  } catch (err) {
    wizardMessage(err.message, true);
  } finally {
    button.disabled = false;
  }
});

// ---- Brand guide (its own window: Brand guide… in the account picker)
const brandDialogEl = document.getElementById('brand-dialog');
const bd = (id) => document.getElementById(id);
let brandOptions = null;
let brandProfile = null;

async function loadBrandOptions() {
  if (brandOptions) return brandOptions;
  brandOptions = await wizardFetch('/api/brand/options');
  bd('brand-colors').replaceChildren(...brandOptions.roles.map((role) => {
    const row = document.createElement('label');
    row.className = 'brand-color';
    const swatch = document.createElement('input');
    swatch.type = 'color';
    swatch.id = `brand-c-${role.key}`;
    const hex = document.createElement('input');
    hex.id = `brand-h-${role.key}`;
    hex.maxLength = 7;
    hex.spellcheck = false;
    const text = document.createElement('span');
    text.innerHTML = '<strong></strong><small></small>';
    text.querySelector('strong').textContent = role.label;
    text.querySelector('small').textContent = role.hint;
    swatch.addEventListener('input', () => { hex.value = swatch.value.toUpperCase(); renderBrandPreview(); });
    hex.addEventListener('input', () => { if (/^#[0-9a-f]{6}$/i.test(hex.value)) { swatch.value = hex.value; renderBrandPreview(); } });
    row.append(swatch, hex, text);
    return row;
  }));
  for (const id of ['brand-heading-font', 'brand-body-font']) {
    bd(id).replaceChildren(...brandOptions.fonts.map((f) => { const o = new Option(`${f.name} (${f.kind})`, f.name); o.style.fontFamily = f.stack; return o; }));
    bd(id).addEventListener('change', renderBrandPreview);
  }
  return brandOptions;
}

function fillBrandForm(b) {
  for (const role of brandOptions.roles) {
    const value = (b.colors?.[role.key] || '#888888').toUpperCase();
    bd(`brand-c-${role.key}`).value = value;
    bd(`brand-h-${role.key}`).value = value;
  }
  bd('brand-heading-font').value = b.headingFont || 'Georgia';
  bd('brand-body-font').value = b.bodyFont || 'Helvetica Neue';
  bd('brand-tone').value = (b.tone || []).join(', ');
  bd('brand-dos').value = (b.dos || []).join('\n');
  bd('brand-donts').value = (b.donts || []).join('\n');
  renderBrandPreview();
}

function readBrandForm() {
  return {
    colors: Object.fromEntries(brandOptions.roles.map((r) => [r.key, bd(`brand-h-${r.key}`).value.trim()])),
    headingFont: bd('brand-heading-font').value, bodyFont: bd('brand-body-font').value,
    tone: bd('brand-tone').value.split(',').map((t) => t.trim()).filter(Boolean),
    dos: bd('brand-dos').value.split('\n').map((t) => t.trim()).filter(Boolean),
    donts: bd('brand-donts').value.split('\n').map((t) => t.trim()).filter(Boolean),
  };
}

const fontOf = (name) => brandOptions.fonts.find((f) => f.name === name)?.stack || 'serif';

function renderBrandPreview() {
  if (!brandOptions || !brandProfile) return;
  const b = readBrandForm();
  const c = b.colors;
  const preview = document.querySelector('.brand-preview');
  for (const [key, value] of Object.entries(c)) preview.style.setProperty(`--b-${key}`, value);
  preview.style.setProperty('--b-heading', fontOf(b.headingFont));
  preview.style.setProperty('--b-body', fontOf(b.bodyFont));
  const category = (brandProfile.pillars?.[0] || '').toUpperCase();
  document.querySelector('.bp-cover-label').textContent = `${category} · ${brandProfile.name.toUpperCase()}`;
  document.querySelector('.bp-card-handle').textContent = `@${brandProfile.handle}`;
  document.querySelector('.bp-video-name').textContent = brandProfile.name.toUpperCase();
}

async function openBrandDialog() {
  brandProfile = currentProfile();
  if (!brandProfile) return;
  bd('brand-title').textContent = `${brandProfile.name}: brand guide`;
  bd('brand-msg').textContent = brandProfile.brand ? '' : 'No guide yet: this shows WE, HUMANITY\'s look as a start. Draft one with AI or edit it.';
  bd('brand-msg').classList.remove('is-error');
  await loadBrandOptions();
  fillBrandForm(brandProfile.brand || brandOptions.weHumanityLook);
  brandDialogEl.showModal();
}

bd('brand-close').addEventListener('click', () => brandDialogEl.close());
bd('brand-from-wh').addEventListener('click', () => fillBrandForm(brandOptions.weHumanityLook));
bd('brand-tone').addEventListener('input', renderBrandPreview);

bd('brand-draft').addEventListener('click', async () => {
  const button = bd('brand-draft');
  button.disabled = true;
  bd('brand-msg').classList.remove('is-error');
  bd('brand-msg').textContent = brandProfile.logo ? 'Drafting a guide from the account and its logo…' : 'Drafting a guide from the account…';
  try {
    fillBrandForm(await wizardFetch(`/api/channels/${encodeURIComponent(brandProfile.id)}/brand/draft`, { method: 'POST', body: '{}' }));
    bd('brand-msg').textContent = 'Draft ready. Adjust anything, then save.';
  } catch (err) {
    bd('brand-msg').textContent = err.message;
    bd('brand-msg').classList.add('is-error');
  } finally {
    button.disabled = false;
  }
});

bd('brand-save').addEventListener('click', async () => {
  const button = bd('brand-save');
  button.disabled = true;
  bd('brand-msg').classList.remove('is-error');
  try {
    const saved = await wizardFetch(`/api/channels/${encodeURIComponent(brandProfile.id)}/brand`, { method: 'PUT', body: JSON.stringify(readBrandForm()) });
    brandProfile = { ...brandProfile, brand: saved };
    await loadChannels();
    bd('brand-msg').textContent = 'Saved. New carousels and videos for this account use it.';
  } catch (err) {
    bd('brand-msg').textContent = err.message;
    bd('brand-msg').classList.add('is-error');
  } finally {
    button.disabled = false;
  }
});

/** A one-page brand guide to keep or share: logo, colours, fonts, tone and rules. */
bd('brand-download').addEventListener('click', async () => {
  const b = readBrandForm();
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  let logo = '';
  if (brandProfile.logo) {
    const blob = await fetch(`/api/channels/${encodeURIComponent(brandProfile.id)}/logo`).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
    if (blob) logo = await new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(blob); });
  }
  const swatches = brandOptions.roles.map((r) => `<div class="sw"><div class="chip" style="background:${b.colors[r.key]}"></div><strong>${esc(r.label)}</strong><code>${esc(b.colors[r.key])}</code><small>${esc(r.hint)}</small></div>`).join('');
  const list = (items) => (items.length ? `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '<p>—</p>');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(brandProfile.name)} brand guide</title><style>
body{margin:0;font-family:${fontOf(b.bodyFont)};color:${b.colors.text};background:${b.colors.light};line-height:1.5}
main{max-width:860px;margin:0 auto;padding:48px 28px}h1,h2{font-family:${fontOf(b.headingFont)};margin:0 0 12px}h1{font-size:44px}h2{font-size:24px;margin-top:40px}
.top{display:flex;gap:24px;align-items:center}.top img{width:120px;height:120px;border-radius:50%;object-fit:cover}.muted{color:${b.colors.muted}}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:16px}.sw{display:grid;gap:4px}.chip{height:72px;border-radius:12px;border:1px solid rgba(0,0,0,.12)}
code{font-size:14px}small{color:${b.colors.muted}}.type{padding:20px;border-radius:12px;background:${b.colors.dark};color:${b.colors.light}}
.type .h{font-family:${fontOf(b.headingFont)};font-size:34px}.type .acc{color:${b.colors.accent};font-weight:700}
</style></head><body><main><div class="top">${logo ? `<img src="${logo}" alt="">` : ''}<div><h1>${esc(brandProfile.name)}</h1><p class="muted">@${esc(brandProfile.handle)} · ${esc(brandProfile.description || '')}</p></div></div>
<h2>Colours</h2><div class="grid">${swatches}</div>
<h2>Type</h2><div class="type"><div class="h">${esc(b.headingFont)}: headings</div><p>${esc(b.bodyFont)}: body text, with <span class="acc">accent highlights</span>.</p></div>
<h2>Tone</h2><p>${esc(b.tone.join(', ') || '—')}</p><h2>Do</h2>${list(b.dos)}<h2>Don't</h2>${list(b.donts)}
</main></body></html>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  a.download = `${brandProfile.id}-brand-guide.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

// ---- Account logo (its own window: click the logo in the header, or Logo… in the account picker)
const logoDialogEl = document.getElementById('logo-dialog');
const logoOptions = [];
let logoProfile = null;

function openLogoDialog() {
  logoProfile = currentProfile();
  if (!logoProfile) return;
  document.getElementById('logo-title').textContent = `${logoProfile.name}: logo`;
  wz('wz-logo-result').textContent = '';
  wz('wz-logo-result').classList.remove('is-error');
  renderLogoOptions();
  logoDialogEl.showModal();
}
document.getElementById('brand-logo-btn').addEventListener('click', openLogoDialog);
document.getElementById('logo-close').addEventListener('click', () => logoDialogEl.close());

function logoTile(src, label, actions) {
  const tile = document.createElement('figure');
  tile.className = 'logo-tile';
  const img = new Image();
  img.src = src;
  img.alt = label;
  const caption = document.createElement('figcaption');
  caption.append(label, ...actions);
  tile.append(img, caption);
  return tile;
}

function renderLogoOptions() {
  const id = logoProfile.id;
  const tiles = [];
  if (logoProfile.logo) {
    const download = document.createElement('a');
    download.href = `/api/channels/${encodeURIComponent(id)}/logo`;
    download.download = `${id}-logo.png`;
    download.className = 'btn btn-secondary';
    download.textContent = 'Download';
    tiles.push(logoTile(`/api/channels/${encodeURIComponent(id)}/logo?v=${Date.now()}`, 'Current logo', [download]));
  }
  for (const option of logoOptions.filter((o) => o.id === id)) {
    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'btn btn-primary';
    use.textContent = 'Use this logo';
    use.addEventListener('click', async () => {
      use.disabled = true;
      try {
        await wizardFetch(`/api/channels/${encodeURIComponent(id)}/logo`, { method: 'POST', body: JSON.stringify({ candidate: option.candidate }) });
        logoProfile = { ...logoProfile, logo: `${id}.logo.png` };
        logoOptions.splice(0, logoOptions.length);
        await loadChannels();
        renderLogoOptions();
        wz('wz-logo-result').textContent = 'Logo saved. Download it to use as the profile picture on TikTok and Instagram.';
      } catch (err) {
        wz('wz-logo-result').textContent = err.message;
        use.disabled = false;
      }
    });
    tiles.push(logoTile(option.url, 'Option', [use]));
  }
  wz('wz-logo-options').replaceChildren(...tiles);
}

wz('wz-logo-generate').addEventListener('click', async () => {
  const button = wz('wz-logo-generate');
  const result = wz('wz-logo-result');
  button.disabled = true;
  result.classList.remove('is-error');
  result.textContent = 'Drawing a logo… (about 10–20 seconds)';
  try {
    const option = await wizardFetch(`/api/channels/${encodeURIComponent(logoProfile.id)}/logo/generate`, { method: 'POST', body: JSON.stringify({ style: wz('wz-logo-style').value }) });
    logoOptions.unshift({ ...option, id: logoProfile.id });
    result.textContent = '';
    renderLogoOptions();
  } catch (err) {
    result.textContent = err.message;
    result.classList.add('is-error');
  } finally {
    button.disabled = false;
  }
});

async function loadWizardInstagram() {
  try {
    const status = await wizardFetch(`/api/channels/${encodeURIComponent(wizard.profile.id)}/instagram`);
    wz('wz-ig-result').textContent = status.connected ? `Connected: @${status.username} (token ${status.masked}). Paste a new token only to replace it.` : 'Not connected yet.';
    wz('wizard-next').disabled = false;
  } catch { /* shown when tested */ }
}

wz('wz-ig-test').addEventListener('click', async () => {
  const button = wz('wz-ig-test');
  button.disabled = true;
  wz('wz-ig-result').classList.remove('is-error');
  wz('wz-ig-result').textContent = 'Checking with Instagram…';
  try {
    const result = await wizardFetch(`/api/channels/${encodeURIComponent(wizard.profile.id)}/instagram`, { method: 'POST', body: JSON.stringify({ userId: wz('wz-ig-user').value, token: wz('wz-ig-token').value }) });
    wz('wz-ig-token').value = '';
    const notes = [result.publish ? 'can publish' : 'cannot publish yet (add instagram_content_publish)', result.insights ? 'can read stats' : 'cannot read stats yet (add instagram_manage_insights)'];
    wz('wz-ig-result').textContent = `Connected to @${result.username} (token ${result.masked}): ${notes.join(', ')}.`;
  } catch (err) {
    wz('wz-ig-result').textContent = err.message;
    wz('wz-ig-result').classList.add('is-error');
  } finally {
    button.disabled = false;
  }
});

async function loadTikTokApp() {
  try {
    const app = await wizardFetch(`/api/channels/${encodeURIComponent(wizard.profile.id)}/tiktok-app`);
    wz('wz-tt-key').value = app.clientKey || '';
    wz('wz-tt-secret').value = '';
    wz('wz-tt-secret').placeholder = app.secret ? `Saved (${app.secret}); paste only to replace` : '';
    wz('wz-tt-redirect').value = app.redirectUri || '';
    wz('wz-tt-app').open = app.own;
    wz('wz-tt-app-result').textContent = app.own ? 'Using this account\'s own TikTok app.' : 'Using WE, HUMANITY\'s TikTok app.';
  } catch { /* shown when saved */ }
}

wz('wz-tt-app-save').addEventListener('click', async () => {
  const result = wz('wz-tt-app-result');
  result.classList.remove('is-error');
  try {
    const app = await wizardFetch(`/api/channels/${encodeURIComponent(wizard.profile.id)}/tiktok-app`, { method: 'POST', body: JSON.stringify({ clientKey: wz('wz-tt-key').value, clientSecret: wz('wz-tt-secret').value, redirectUri: wz('wz-tt-redirect').value }) });
    wz('wz-tt-secret').value = '';
    wz('wz-tt-secret').placeholder = `Saved (${app.secret}); paste only to replace`;
    result.textContent = 'Saved. Now use Connect TikTok: it signs in through this app.';
  } catch (err) {
    result.textContent = err.message;
    result.classList.add('is-error');
  }
});

wz('wz-tt-check').addEventListener('click', async () => {
  try {
    const status = await wizardFetch(`/api/tiktok/status?channel=${encodeURIComponent(wizard.profile.id)}`);
    wz('wz-tt-result').classList.toggle('is-error', !status.connected);
    wz('wz-tt-result').textContent = !status.connected ? 'Not connected yet. Use Connect TikTok, then check again.'
      : status.missingScopes?.length ? `Connected, but missing: ${status.missingScopes.join(', ')}. Reconnect to grant them (stats need video.list and user.info.stats).`
        : 'Connected, with every permission Studio asks for.';
  } catch (err) {
    wz('wz-tt-result').textContent = err.message;
  }
});

async function renderWizardSummary() {
  const id = wizard.profile.id;
  const [ig, tt] = await Promise.all([
    wizardFetch(`/api/channels/${encodeURIComponent(id)}/instagram`).catch(() => ({})),
    wizardFetch(`/api/tiktok/status?channel=${encodeURIComponent(id)}`).catch(() => ({})),
  ]);
  const rows = [
    ['Profile saved', true],
    [ig.connected ? `Instagram: @${ig.username}` : 'Instagram: not connected', Boolean(ig.connected)],
    [tt.connected ? `TikTok connected${tt.missingScopes?.length ? ` (missing ${tt.missingScopes.join(', ')})` : ''}` : 'TikTok: not connected', Boolean(tt.connected)],
    [wz('wz-airtable').checked ? 'Airtable Channel field: added' : 'Airtable Channel field: not confirmed', wz('wz-airtable').checked],
  ];
  wz('wz-summary').replaceChildren(...rows.map(([text, ok]) => {
    const li = document.createElement('li');
    li.textContent = `${ok ? '✓' : '✗'} ${text}`;
    return li;
  }));
}

wz('wz-switch').addEventListener('click', async () => {
  currentChannel = wizard.profile.id;
  localStorage.setItem('channel', currentChannel);
  wizardEl.close();
  await loadChannels();
});

// ---- Phones: a floating button back to the story list once it has scrolled out of view
const toStoriesBtn = document.getElementById('to-stories-btn');
if (toStoriesBtn && 'IntersectionObserver' in window) {
  let seen = true;
  new IntersectionObserver(([entry]) => {
    seen = entry.isIntersecting || entry.boundingClientRect.top > 0;
    toStoriesBtn.hidden = seen;
  }).observe(storyListEl);
  toStoriesBtn.addEventListener('click', () => storyListEl.closest('.panel-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
}

// ---- Open Studio on your phone (the button shows only on the Mac)
const phoneBtn = document.getElementById('phone-btn');
const phoneDialog = document.getElementById('phone-dialog');
fetch('/api/phone-access').then((r) => (r.ok ? r.json() : null)).then((info) => {
  if (!info) return;
  phoneBtn.hidden = false;
  phoneBtn.addEventListener('click', () => {
    const body = document.getElementById('phone-body');
    const p = (html) => { const el = document.createElement('p'); el.innerHTML = html; return el; };
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    if (!info.enabled) {
      body.replaceChildren(
        p('Studio only accepts this Mac right now. To open it on your phone, add this line to <code>.env</code> and restart Studio:'),
        p('<code>STUDIO_HOST=0.0.0.0</code>'),
        p('Then connect the Mac and the phone to the same network (for example the iPhone\'s Personal Hotspot).'));
    } else {
      const [named, ...numbers] = info.urls;
      body.replaceChildren(
        p('Connect this Mac and your phone to the same network (for example the iPhone\'s Personal Hotspot), then open on the phone:'),
        ...(named ? [p(`<strong class="phone-url">${esc(named)}</strong>`), p('Use this one and bookmark it (or Add to Home Screen): it is this Mac\'s name, so it stays the same when the network changes.')] : [p('No network address found. Is the Mac connected to Wi-Fi or the hotspot?')]),
        ...(numbers.length ? [p(`If that doesn't open, try: ${numbers.map((u) => esc(u)).join(' or ')}`)] : []),
        info.hotspot
          ? p('This Mac is on an iPhone hotspot: your phone opens Studio without a code.')
          : p(`On this network your phone asks once for the access code: <strong class="phone-code">${esc(info.code)}</strong> (none is needed on your iPhone hotspot).`),
        p('If macOS asks whether node may accept incoming connections, choose Allow.'));
    }
    phoneDialog.showModal();
  });
}).catch(() => undefined);
document.getElementById('phone-close').addEventListener('click', () => phoneDialog.close());

runPipelineBtn.addEventListener('click', triggerPipeline);
refreshBtn.addEventListener('click', loadAll);
loadAll();
