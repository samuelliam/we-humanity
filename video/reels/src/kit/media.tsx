import React from 'react';
import {Img, staticFile} from 'remotion';
import {useSlide} from './context';
import {easeInOut, mix, presence, ramp, useSeconds} from './motion';
import {COLORS, FONTS} from './theme';

/** Camera position: x and y (0–1) are the image point to centre; zoom 1 just covers the frame. */
export type CameraKey = {at: number; x: number; y: number; zoom: number};

type PhotoProps = {
  slide: number;
  x: number;
  y: number;
  width: number;
  height: number;
  camera: CameraKey[];
  radius?: number;
  at?: number;
  until?: number;
  tint?: number;
  children?: React.ReactNode;
};

const cameraAt = (keys: CameraKey[], t: number) => {
  if (!keys.length) throw new Error('Photo needs at least one camera key.');
  if (t <= keys[0].at) return keys[0];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t <= b.at) {
      const p = ramp(t, a.at, b.at, easeInOut);
      return {x: mix(a.x, b.x, p), y: mix(a.y, b.y, p), zoom: mix(a.zoom, b.zoom, p)};
    }
  }
  return keys[keys.length - 1];
};

/** A researched image in a moving frame. Its credit is always drawn; overlays go in children. */
export const Photo: React.FC<PhotoProps> = ({
  slide, x, y, width, height, camera, radius = 28, at = 0, until, tint = 0, children,
}) => {
  const t = useSeconds();
  const {image} = useSlide(slide);
  const cam = cameraAt(camera, t);
  const cover = Math.max(width / image.width, height / image.height) * Math.max(1, cam.zoom);
  const w = image.width * cover;
  const h = image.height * cover;
  const left = Math.min(0, Math.max(width - w, width / 2 - cam.x * w));
  const top = Math.min(0, Math.max(height - h, height / 2 - cam.y * h));
  return (
    <div
      data-wh="photo"
      data-wh-ref={`s${slide}`}
      style={{
        position: 'absolute', left: x, top: y, width, height, borderRadius: radius, overflow: 'hidden',
        opacity: presence(t, at, until), background: COLORS.tray,
        boxShadow: '0 24px 60px rgba(46,38,24,0.14)', border: `1px solid ${COLORS.line}`,
      }}
    >
      <Img src={staticFile(image.file)} style={{position: 'absolute', left, top, width: w, height: h, maxWidth: 'none'}} />
      {tint > 0 ? <div style={{position: 'absolute', inset: 0, background: COLORS.black, opacity: tint}} /> : null}
      {children}
      <div
        data-wh="credit"
        data-wh-ref={`s${slide}`}
        style={{
          // Kept inside the safe area, where tall phones do not crop it, even on a photo wider than CARD.
          position: 'absolute', left: Math.max(18, 100 - x), bottom: 18, padding: '7px 14px', borderRadius: 18,
          background: 'rgba(23,23,20,0.72)', color: COLORS.white, fontFamily: FONTS.sans, fontSize: 24, fontWeight: 500,
        }}
      >
        {image.creditShort}
      </div>
    </div>
  );
};

/** An empty paper card for drawings. */
export const Panel: React.FC<{
  x: number; y: number; width: number; height: number; at?: number; until?: number; children?: React.ReactNode;
}> = ({x, y, width, height, at = 0, until, children}) => {
  const t = useSeconds();
  return (
    <div
      data-wh="panel"
      data-wh-ref="panel"
      style={{
        position: 'absolute', left: x, top: y, width, height, borderRadius: 28, overflow: 'hidden',
        background: COLORS.paperBright, border: `1px solid ${COLORS.line}`,
        boxShadow: '0 24px 60px rgba(46,38,24,0.10)', opacity: presence(t, at, until),
      }}
    >
      {children}
    </div>
  );
};
