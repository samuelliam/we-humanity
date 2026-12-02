import React from 'react';
import {AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame} from 'remotion';
import {BriefProvider} from './context';
import {Qa} from './Qa';
import {COLORS, FONTS, FPS, applyBrand} from './theme';
import type {Brief, Chapter} from './types';

const FADE = 8;

export const chapterFrames = (chapters: Chapter[]) => chapters.map((c) => Math.round(c.seconds * FPS));

const Fade: React.FC<{frames: number; first: boolean; last: boolean; children: React.ReactNode}> = ({
  frames, first, last, children,
}) => {
  const f = useCurrentFrame();
  const enter = first ? 1 : Math.min(1, (f + 1) / FADE);
  const exit = last ? 1 : Math.min(1, (frames - f) / FADE);
  return <AbsoluteFill style={{opacity: Math.min(enter, exit)}}>{children}</AbsoluteFill>;
};

/** Plays a chapter's narration clips; scenes never handle audio themselves. */
const Voice: React.FC<{brief: Brief; slide: number}> = ({brief, slide}) => {
  const narration = brief.slides.find((s) => s.index === slide)?.narration;
  if (!narration) return null;
  return (
    <>
      {(narration.audio ? [narration.audio] : [narration.heading, narration.body, narration.cta]).map((clip) =>
        clip?.file ? (
          <Sequence key={clip.file} from={Math.round(clip.start * FPS)} durationInFrames={Math.ceil(clip.seconds * FPS) + 2} layout="none">
            <Audio src={staticFile(clip.file)} />
          </Sequence>
        ) : null,
      )}
    </>
  );
};

const Frame: React.FC<{brief: Brief; frames: number[]}> = ({brief, frames}) => {
  const f = useCurrentFrame();
  let start = 0;
  let active = 0;
  const bars = frames.map((n, i) => {
    const p = Math.min(1, Math.max(0, (f - start + 1) / n));
    if (f >= start) active = i;
    start += n;
    return p;
  });
  const text: React.CSSProperties = {fontFamily: FONTS.sans, fontSize: 28, fontWeight: 700, letterSpacing: 1.6};
  return (
    <div data-wh="frame" style={{position: 'absolute', inset: 0}}>
      <div style={{position: 'absolute', left: 100, right: 100, top: 250, display: 'flex', justifyContent: 'space-between'}}>
        <span style={{...text, color: COLORS.ink}}>
          {(brief.brand?.name || 'WE, HUMANITY').toUpperCase()}
          <span style={{color: COLORS.muted, fontWeight: 500}}>{`  ·  ${brief.pillar.toUpperCase()}`}</span>
        </span>
        <span style={{...text, color: COLORS.muted, fontVariantNumeric: 'tabular-nums'}}>
          {`${active + 1} / ${frames.length}`}
        </span>
      </div>
      <div style={{position: 'absolute', left: 100, right: 100, top: 300, display: 'flex', gap: 8}}>
        {bars.map((p, i) => (
          <div key={i} style={{flex: 1, height: 5, borderRadius: 3, background: 'rgba(27,26,23,0.12)', overflow: 'hidden'}}>
            <div style={{width: `${p * 100}%`, height: '100%', background: COLORS.rust}} />
          </div>
        ))}
      </div>
    </div>
  );
};

export const Reel: React.FC<{brief: Brief; chapters: Chapter[]}> = ({brief, chapters}) => {
  // The account's brand guide, if any, sets the palette and fonts before the chapters draw.
  const branded = applyBrand(brief.brand);
  const frames = chapterFrames(chapters);
  let from = 0;
  return (
    <BriefProvider value={brief}>
      <AbsoluteFill
        style={{
          background: branded
            ? `radial-gradient(120% 80% at 50% 24%, ${COLORS.paperBright} 0%, ${COLORS.paper} 58%, ${COLORS.tray} 100%)`
            : 'radial-gradient(120% 80% at 50% 24%, #FCFAF5 0%, #F4F0E8 58%, #ECE5D8 100%)',
          overflow: 'hidden',
        }}
      >
        <Qa>
        {chapters.map(({Component, slide}, i) => {
          const start = from;
          from += frames[i];
          return (
            <Sequence key={slide} from={start} durationInFrames={frames[i]} name={`Slide ${slide}`}>
              <Fade frames={frames[i]} first={i === 0} last={i === chapters.length - 1}>
                <Component />
              </Fade>
              <Voice brief={brief} slide={slide} />
            </Sequence>
          );
        })}
        <Frame brief={brief} frames={frames} />
        </Qa>
      </AbsoluteFill>
    </BriefProvider>
  );
};
