import {Track} from 'remotion';
import {MinardScene} from './MinardScene';

export const VIDEO_FPS = 30;
export const VIDEO_WIDTH = 1080;
export const VIDEO_HEIGHT = 1920;
export const VIDEO_DURATION = 720;

export const MinardTikTok = () => {
  return (
    <Track name="Minard video scenes">
      <MinardScene
        name="01 · Chart identification"
        from={0}
        durationInFrames={120}
        sceneType="cover"
        step={1}
        eyebrow="CHARLES MINARD · 1869"
        headline={"How to read Minard's\ncampaign map"}
        body="Napoleon's Russian campaign · 1812–1813"
        detail="422,000 men at the starting point marked on the chart."
      />
      <MinardScene
        name="02 · Full chart"
        from={120}
        durationInFrames={150}
        sceneType="overview"
        step={2}
        eyebrow="THE COMPLETE FIGURE"
        headline="One graphic, multiple variables"
        body="Troop strength, route, direction, dates and temperature."
        detail="Published by Minard in 1869."
      />
      <MinardScene
        name="03 · Ribbon encoding"
        from={270}
        durationInFrames={150}
        sceneType="bands"
        step={3}
        eyebrow="01 · TROOP STRENGTH"
        headline="Ribbon width represents troop numbers"
        body="Tan marks the advance. Black marks the retreat."
        detail="Wider bands represent larger recorded forces."
      />
      <MinardScene
        name="04 · Temperature plot"
        from={420}
        durationInFrames={150}
        sceneType="temperature"
        step={4}
        eyebrow="02 · TEMPERATURE"
        headline="Temperature is plotted below the route"
        body="Vertical guides align readings with positions along the retreat."
        detail="The lower graph shows temperatures below zero on the Réaumur scale."
      />
      <MinardScene
        name="05 · Summary"
        from={570}
        durationInFrames={150}
        sceneType="summary"
        step={5}
        eyebrow="INFORMATION DESIGN"
        headline="Route, scale and climate in one figure"
        body="Minard relates troop strength, geography, direction, dates and temperature."
        detail="Follow for concise design-history explainers."
      />
    </Track>
  );
};
