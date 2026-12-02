import React from 'react';
import {Composition} from 'remotion';
import briefJson from './brief.json';
import {chapters} from './Scene';
import {chapterFrames, Reel} from './kit/Reel';
import {FPS, HEIGHT, WIDTH} from './kit/theme';
import type {Brief} from './kit/types';

const brief = briefJson as Brief;
const Story: React.FC = () => <Reel brief={brief} chapters={chapters} />;

export const Root: React.FC = () => (
  <Composition
    id="Story"
    component={Story}
    width={WIDTH}
    height={HEIGHT}
    fps={FPS}
    durationInFrames={chapterFrames(chapters).reduce((a, b) => a + b, 0)}
  />
);
