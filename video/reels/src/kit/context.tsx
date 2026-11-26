import React from 'react';
import type {Brief, BriefSlide} from './types';

const BriefContext = React.createContext<Brief | null>(null);
export const BriefProvider = BriefContext.Provider;

export const useBrief = (): Brief => {
  const brief = React.useContext(BriefContext);
  if (!brief) throw new Error('Kit components must be rendered inside a chapter.');
  return brief;
};

export const useSlide = (index: number): BriefSlide => {
  const slide = useBrief().slides.find((s) => s.index === index);
  if (!slide) throw new Error(`The brief has no slide ${index}.`);
  return slide;
};
