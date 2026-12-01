import React from 'react';
import type {Brief, BriefSlide} from './types';

const BriefContext = React.createContext<Brief | null>(null);
export const BriefProvider = BriefContext.Provider;

export const useBrief = (): Brief => {
  const brief = React.useContext(BriefContext);
  if (!brief) throw new Error('Kit components must be rendered inside a chapter.');
  return brief;
};

/** When each field of a slide is spoken, in chapter seconds; null for silent videos. */
export const useNarration = (index: number) => {
  const narration = useSlide(index).narration;
  if (!narration) return null;
  const clip = (c?: {start: number; seconds: number}) => (c ? {start: c.start, end: c.start + c.seconds} : null);
  return {heading: clip(narration.heading), body: clip(narration.body), cta: clip(narration.cta), outro: clip(narration.outro), minSeconds: narration.minSeconds};
};

export const useSlide = (index: number): BriefSlide => {
  const slide = useBrief().slides.find((s) => s.index === index);
  if (!slide) throw new Error(`The brief has no slide ${index}.`);
  return slide;
};
