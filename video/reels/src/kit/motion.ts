import {Easing, interpolate, useCurrentFrame} from 'remotion';
import {FPS} from './theme';

const clamp = {extrapolateLeft: 'clamp' as const, extrapolateRight: 'clamp' as const};
export const easeOut = Easing.out(Easing.cubic);
export const easeInOut = Easing.inOut(Easing.cubic);

/** Seconds since the chapter started. */
export const useSeconds = (): number => useCurrentFrame() / FPS;

/** 0 → 1 between two times (in seconds), eased. */
export const ramp = (t: number, from: number, to: number, easing = easeInOut): number =>
  interpolate(t, [from, to], [0, 1], {...clamp, easing});

/**
 * Fade in at `at`, and out again before `until` when it is given. At `at` 0 or less it is already
 * there with no entrance, so the first frame of the video is never blank.
 */
export const presence = (t: number, at: number, until?: number, fade = 0.4): number => {
  const enter = at <= 0 ? 1 : ramp(t, at, at + fade, easeOut);
  return until === undefined ? enter : Math.min(enter, 1 - ramp(t, until - fade, until));
};

export const mix = (a: number, b: number, p: number): number => a + (b - a) * p;
