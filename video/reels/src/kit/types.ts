import type React from 'react';

export type BriefImage = {
  file: string;
  width: number;
  height: number;
  subject: string;
  aiGenerated: boolean;
  license: string;
  credit: string;
  creditShort: string;
};

export type BriefSlide = {
  index: number;
  heading: string;
  body: string;
  cta: string;
  image: BriefImage;
};

export type Brief = {
  version: 1;
  storyId: string;
  title: string;
  pillar: string;
  slides: BriefSlide[];
};

/** One chapter per slide, in slide order. The kit adds the frame, progress bar and fades. */
export type Chapter = {
  slide: number;
  seconds: number;
  Component: React.FC;
};
