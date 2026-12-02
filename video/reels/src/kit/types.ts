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

/** One spoken clip; `start` is seconds from the start of the chapter. */
export type NarrationClip = {file: string; start: number; seconds: number};
/** When a part of the text is spoken; `file` only in older briefs. */
export type NarrationPart = {file?: string; start: number; seconds: number};

export type BriefSlide = {
  index: number;
  heading: string;
  body: string;
  cta: string;
  image: BriefImage;
  /** Present when the video is narrated: the chapter must last at least minSeconds. */
  narration?: {
    /** One take for the whole slide. Older briefs have a file per part instead. */
    audio?: NarrationClip;
    heading?: NarrationPart; body?: NarrationPart; cta?: NarrationPart;
    /** The spoken invitation to follow, at the end of the last slide. */
    outro?: NarrationPart;
    minSeconds: number;
  };
};

export type Brief = {
  version: 1;
  storyId: string;
  title: string;
  pillar: string;
  /** The account the video is for; the kit draws its name in the header. */
  /** palette, headingFont and bodyFont come from the account's brand guide; the kit applies them itself. */
  brand?: {name: string; handle: string; outro?: string; voice?: string; voiceStyle?: string; palette?: Record<string, string>; headingFont?: string; bodyFont?: string};
  slides: BriefSlide[];
};

/** One chapter per slide, in slide order. The kit adds the frame, progress bar and fades. */
export type Chapter = {
  slide: number;
  seconds: number;
  Component: React.FC;
};
