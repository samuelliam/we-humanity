import React from 'react';
import {
  AbsoluteFill,
  CanvasImage,
  Easing,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

const COLORS = {
  paper: '#F4F0E8',
  paperBright: '#FBF9F3',
  tray: '#F1EADC',
  ink: '#1B1A17',
  body: '#3E3A33',
  muted: '#6B655C',
  line: '#D9D1C2',
  rust: '#9C4D27',
  ochre: '#C89B59',
  ribbonTan: '#D9BC8F',
  black: '#171714',
  white: '#FFFDF8',
};

const clamp = {
  extrapolateLeft: 'clamp' as const,
  extrapolateRight: 'clamp' as const,
};

const easeOut = Easing.out(Easing.cubic);
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (value: number) => value * value * (3 - 2 * value);

const LEFT = 72;
const CONTENT_W = 888;
const STAGE_TOP = 300;
const STAGE_H = 620;
const MAP_W = CONTENT_W;
const MAP_H = 424;
const TRAY_TOP = 424;
const TRAY_H = 196;

type Chapter = {
  eyebrow: string;
  headline: string;
  body: string;
  view: string;
};

const CHAPTERS: Chapter[] = [
  {
    eyebrow: 'CHARLES MINARD · 1869',
    headline: "How to read Minard's\ncampaign map",
    body: "Napoleon's Russian campaign, 1812–1813. The chart tracks troop strength, route, direction, dates and temperature.",
    view: 'FULL FIGURE',
  },
  {
    eyebrow: '01 · THE ADVANCE',
    headline: 'Ribbon width shows\ntroop strength',
    body: 'Tan marks the advance toward Moscow. The band narrows as the army loses men.',
    view: 'ADVANCE · TAN',
  },
  {
    eyebrow: '02 · THE RETREAT',
    headline: 'Black marks the return\nfrom Moscow',
    body: 'The retreat band is narrower still. The lower graph plots temperature along the route.',
    view: 'RETREAT · BLACK',
  },
  {
    eyebrow: '03 · THE ENCODING',
    headline: 'Five variables,\none figure',
    body: 'Width for strength, color for direction, position for place, labels for dates, and a lower line for temperature.',
    view: 'ENCODING',
  },
  {
    eyebrow: 'INFORMATION DESIGN',
    headline: 'One chart, read\nin layers',
    body: 'Charles Minard, 1869. Public domain, Wikimedia Commons. Follow for concise design-history explainers.',
    view: 'SUMMARY',
  },
];

const STARTS = [0, 150, 330, 510, 660];
const ENDS = [150, 330, 510, 660, 780];
const TOTAL = 780;

const activeChapter = (frame: number) => {
  for (let i = STARTS.length - 1; i >= 0; i--) {
    if (frame >= STARTS[i]) return i;
  }
  return 0;
};

const chapterOpacity = (frame: number, index: number) => {
  const start = STARTS[index];
  const end = ENDS[index];
  if (index === 0) {
    return interpolate(frame, [0, 6, end - 5, end - 1], [0, 1, 1, 0], clamp);
  }
  if (index === CHAPTERS.length - 1) {
    return interpolate(frame, [start - 1, start + 5, TOTAL + 1, TOTAL + 2], [0, 1, 1, 1], clamp);
  }
  return interpolate(frame, [start - 1, start + 5, end - 5, end - 1], [0, 1, 1, 0], clamp);
};

type Camera = {scale: number; x: number; y: number};

const fullCamera: Camera = {scale: 1, x: 0, y: 0};

const focusCamera = (fx: number, fy: number, scale: number): Camera => ({
  scale,
  x: MAP_W / 2 - fx * MAP_W * scale,
  y: MAP_H / 2 - fy * MAP_H * scale,
});

const CAMERA_KEYS: {frame: number; camera: Camera}[] = [
  {frame: 0, camera: fullCamera},
  {frame: 112, camera: fullCamera},
  {frame: 158, camera: focusCamera(0.6, 0.5, 1.8)},
  {frame: 300, camera: focusCamera(0.6, 0.5, 1.88)},
  {frame: 346, camera: focusCamera(0.44, 0.44, 1.9)},
  {frame: 404, camera: focusCamera(0.44, 0.46, 1.98)},
  {frame: 448, camera: focusCamera(0.58, 0.98, 2.05)},
  {frame: 480, camera: focusCamera(0.58, 0.98, 2.05)},
  {frame: 520, camera: fullCamera},
  {frame: TOTAL, camera: fullCamera},
];

const clampCamera = (camera: Camera): Camera => {
  const minX = MAP_W - MAP_W * camera.scale;
  const minY = MAP_H - MAP_H * camera.scale;
  return {
    scale: camera.scale,
    x: Math.min(0, Math.max(minX, camera.x)),
    y: Math.min(0, Math.max(minY, camera.y)),
  };
};

const cameraAt = (frame: number): Camera => {
  for (let i = 0; i < CAMERA_KEYS.length - 1; i++) {
    const from = CAMERA_KEYS[i];
    const to = CAMERA_KEYS[i + 1];
    if (frame >= from.frame && frame <= to.frame) {
      const progress = smooth((frame - from.frame) / Math.max(1, to.frame - from.frame));
      return clampCamera({
        scale: from.camera.scale + (to.camera.scale - from.camera.scale) * progress,
        x: from.camera.x + (to.camera.x - from.camera.x) * progress,
        y: from.camera.y + (to.camera.y - from.camera.y) * progress,
      });
    }
  }
  return clampCamera(CAMERA_KEYS[CAMERA_KEYS.length - 1].camera);
};

type Rect = {x: number; y: number; w: number; h: number};

const FULL_RECT: Rect = {x: 12, y: 12, w: MAP_W - 24, h: MAP_H - 24};

const RECT_KEYS: {frame: number; rect: Rect}[] = [
  {frame: 0, rect: FULL_RECT},
  {frame: 112, rect: FULL_RECT},
  {frame: 158, rect: {x: 168, y: 46, w: 552, h: 332}},
  {frame: 300, rect: {x: 168, y: 46, w: 552, h: 332}},
  {frame: 346, rect: {x: 150, y: 76, w: 588, h: 296}},
  {frame: 404, rect: {x: 150, y: 76, w: 588, h: 296}},
  {frame: 440, rect: FULL_RECT},
  {frame: TOTAL, rect: FULL_RECT},
];

const rectAt = (frame: number): Rect => {
  for (let i = 0; i < RECT_KEYS.length - 1; i++) {
    const from = RECT_KEYS[i];
    const to = RECT_KEYS[i + 1];
    if (frame >= from.frame && frame <= to.frame) {
      const progress = smooth((frame - from.frame) / Math.max(1, to.frame - from.frame));
      return {
        x: from.rect.x + (to.rect.x - from.rect.x) * progress,
        y: from.rect.y + (to.rect.y - from.rect.y) * progress,
        w: from.rect.w + (to.rect.w - from.rect.w) * progress,
        h: from.rect.h + (to.rect.h - from.rect.h) * progress,
      };
    }
  }
  return RECT_KEYS[RECT_KEYS.length - 1].rect;
};

const Header: React.FC<{frame: number}> = ({frame}) => {
  const active = activeChapter(frame);

  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: LEFT,
          top: 150,
          width: CONTENT_W,
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
        }}
      >
        <span style={{fontSize: 19, fontWeight: 700, letterSpacing: 2.4}}>
          WE, HUMANITY
          <span style={{color: COLORS.muted, fontWeight: 600, letterSpacing: 1.8}}>
            {'  ·  FORM & FUNCTION'}
          </span>
        </span>
        <span
          style={{
            fontSize: 16,
            fontWeight: 700,
            letterSpacing: 2,
            color: COLORS.muted,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {String(active + 1).padStart(2, '0')} / 05
        </span>
      </div>
      <div
        style={{
          position: 'absolute',
          left: LEFT,
          top: 186,
          width: CONTENT_W,
          display: 'flex',
          gap: 6,
        }}
      >
        {STARTS.map((start, index) => {
          const fill = clamp01((frame - start) / (ENDS[index] - start));
          return (
            <div
              key={start}
              style={{
                flex: 1,
                height: 4,
                borderRadius: 2,
                backgroundColor: 'rgba(27,26,23,0.10)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${fill * 100}%`,
                  height: '100%',
                  borderRadius: 2,
                  backgroundColor: COLORS.rust,
                }}
              />
            </div>
          );
        })}
      </div>
    </>
  );
};

const ViewLabel: React.FC<{frame: number}> = ({frame}) => (
  <div style={{position: 'absolute', left: LEFT, top: 252, width: CONTENT_W, height: 26}}>
    {CHAPTERS.map((chapter, index) => (
      <div
        key={chapter.view}
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          opacity: chapterOpacity(frame, index),
        }}
      >
        <span style={{width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.rust}} />
        <span
          style={{
            fontSize: 14,
            fontWeight: 700,
            letterSpacing: 1.8,
            color: COLORS.muted,
          }}
        >
          {`VIEW ${String(index + 1).padStart(2, '0')} · ${chapter.view}`}
        </span>
      </div>
    ))}
  </div>
);

const Bracket: React.FC<{rect: Rect; opacity: number}> = ({rect, opacity}) => {
  const arm = 28;
  const thickness = 3;
  const corners = [
    {x: rect.x, y: rect.y, hx: 1, vy: 1},
    {x: rect.x + rect.w, y: rect.y, hx: -1, vy: 1},
    {x: rect.x, y: rect.y + rect.h, hx: 1, vy: -1},
    {x: rect.x + rect.w, y: rect.y + rect.h, hx: -1, vy: -1},
  ];

  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: rect.x,
          top: rect.y,
          width: rect.w,
          height: rect.h,
          border: `1px solid ${COLORS.rust}`,
          opacity: opacity * 0.32,
          borderRadius: 2,
        }}
      />
      {corners.map((corner, index) => (
        <React.Fragment key={index}>
          <div
            style={{
              position: 'absolute',
              left: corner.hx === 1 ? corner.x : corner.x - arm,
              top: corner.vy === 1 ? corner.y : corner.y - thickness,
              width: arm,
              height: thickness,
              backgroundColor: COLORS.rust,
              boxShadow: '0 0 0 1px rgba(251,249,243,0.55)',
              opacity,
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: corner.hx === 1 ? corner.x : corner.x - thickness,
              top: corner.vy === 1 ? corner.y : corner.y - arm,
              width: thickness,
              height: arm,
              backgroundColor: COLORS.rust,
              boxShadow: '0 0 0 1px rgba(251,249,243,0.55)',
              opacity,
            }}
          />
        </React.Fragment>
      ))}
    </>
  );
};

const ScanLine: React.FC<{frame: number; rect: Rect}> = ({frame, rect}) => {
  let progress = 0;
  let direction = 1;
  let opacity = 0;

  if (frame >= 168 && frame <= 300) {
    progress = (frame - 168) / 132;
    direction = 1;
    opacity = Math.sin(Math.PI * progress) * 0.85;
  } else if (frame >= 352 && frame <= 430) {
    progress = (frame - 352) / 78;
    direction = -1;
    opacity = Math.sin(Math.PI * progress) * 0.85;
  }

  if (opacity <= 0) return null;

  const span = rect.w - 28;
  const x = direction === 1 ? rect.x + 14 + progress * span : rect.x + rect.w - 14 - progress * span;

  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: x,
          top: rect.y + 12,
          width: 2,
          height: rect.h - 24,
          opacity,
          background: `linear-gradient(to bottom, rgba(156,77,39,0), ${COLORS.rust}, rgba(156,77,39,0))`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: x - 5,
          top: rect.y + rect.h / 2 - 6,
          width: 12,
          height: 12,
          borderRadius: 6,
          backgroundColor: COLORS.rust,
          border: `2px solid ${COLORS.white}`,
          opacity,
        }}
      />
    </>
  );
};

const TrayLabel: React.FC<{children: React.ReactNode; style?: React.CSSProperties}> = ({
  children,
  style,
}) => (
  <span
    style={{
      fontSize: 14,
      fontWeight: 700,
      letterSpacing: 1.6,
      color: COLORS.muted,
      ...style,
    }}
  >
    {children}
  </span>
);

const MetricsTray: React.FC<{frame: number}> = ({frame}) => {
  const troops =
    frame <= 160
      ? 422000
      : frame <= 330
        ? Math.round(interpolate(frame, [160, 300], [422000, 100000], clamp) / 1000) * 1000
        : Math.round(interpolate(frame, [330, 470], [100000, 10000], clamp) / 1000) * 1000;
  const temperature = Math.round(interpolate(frame, [430, 488], [0, -30], clamp));
  const cold = Math.abs(temperature) / 30;

  const metaStyle: React.CSSProperties = {
    display: 'flex',
    justifyContent: 'space-between',
    marginTop: 7,
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 1,
    color: COLORS.muted,
  };

  return (
    <div style={{height: '100%', padding: '18px 24px', display: 'flex', gap: 26}}>
      <div style={{flex: 1.12, minWidth: 0}}>
        <TrayLabel>RECORDED TROOP STRENGTH</TrayLabel>
        <div style={{display: 'flex', alignItems: 'baseline', gap: 12, marginTop: 2}}>
          <span
            style={{
              fontFamily: 'Georgia, Times New Roman, serif',
              fontSize: 76,
              fontWeight: 700,
              lineHeight: 1,
              letterSpacing: -2,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {troops.toLocaleString('en-US')}
          </span>
          <span style={{fontSize: 16, fontWeight: 700, letterSpacing: 1.4, color: COLORS.muted}}>
            MEN
          </span>
        </div>
        <div
          style={{
            marginTop: 10,
            height: 8,
            borderRadius: 4,
            backgroundColor: 'rgba(27,26,23,0.10)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${(troops / 422000) * 100}%`,
              height: '100%',
              borderRadius: 4,
              backgroundColor: COLORS.rust,
            }}
          />
        </div>
        <div style={metaStyle}>
          <span>START · 422,000</span>
          <span>MOSCOW · 100,000</span>
        </div>
      </div>

      <div style={{width: 1, backgroundColor: COLORS.line}} />

      <div style={{flex: 0.88, minWidth: 0}}>
        <TrayLabel>TEMPERATURE · RÉAUMUR</TrayLabel>
        <div style={{display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 2}}>
          <span
            style={{
              fontFamily: 'Georgia, Times New Roman, serif',
              fontSize: 76,
              fontWeight: 700,
              lineHeight: 1,
              letterSpacing: -2,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {temperature === 0 ? '0' : `−${Math.abs(temperature)}`}
          </span>
          <span style={{fontSize: 20, fontWeight: 700, color: COLORS.muted}}>°R</span>
        </div>
        <div
          style={{
            position: 'relative',
            marginTop: 10,
            height: 8,
            borderRadius: 4,
            backgroundColor: 'rgba(27,26,23,0.10)',
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: -3,
              left: `calc(${(1 - cold) * 100}% - 7px)`,
              width: 14,
              height: 14,
              borderRadius: 7,
              backgroundColor: COLORS.rust,
              border: `3px solid ${COLORS.tray}`,
              boxSizing: 'content-box',
            }}
          />
        </div>
        <div style={metaStyle}>
          <span>−30° · 6 DEC 1812</span>
          <span>0°</span>
        </div>
      </div>
    </div>
  );
};

const ENCODING = [
  {key: 'WIDTH', value: 'Troop strength', color: COLORS.ribbonTan, kind: 'band' as const},
  {key: 'COLOR', value: 'Direction of march', color: COLORS.black, kind: 'band' as const},
  {key: 'LOWER LINE', value: 'Temperature', color: COLORS.rust, kind: 'line' as const},
];

const EncodingTray: React.FC<{frame: number; fps: number}> = ({frame, fps}) => (
  <div
    style={{
      height: '100%',
      padding: 16,
      display: 'grid',
      gridTemplateColumns: '1fr 1fr 1fr',
      gap: 14,
    }}
  >
    {ENCODING.map((item, index) => {
      const pop = spring({
        frame: frame - (494 + index * 4),
        fps,
        config: {damping: 200, mass: 0.8, stiffness: 120},
      });
      return (
        <div
          key={item.key}
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 12,
            padding: '0 18px',
            borderRadius: 14,
            border: `1px solid ${COLORS.line}`,
            backgroundColor: COLORS.paperBright,
            opacity: pop,
            transform: `translateY(${(1 - pop) * 16}px)`,
          }}
        >
          <span
            style={{
              position: 'absolute',
              right: 14,
              top: 12,
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: 1.4,
              color: COLORS.muted,
            }}
          >
            {`0${index + 1}`}
          </span>
          <span
            style={{
              width: 56,
              height: item.kind === 'line' ? 3 : 12,
              borderRadius: item.kind === 'line' ? 2 : 6,
              backgroundColor: item.color,
            }}
          />
          <span style={{fontSize: 18, fontWeight: 700, letterSpacing: 1.2}}>{item.key}</span>
          <span style={{fontSize: 16, color: COLORS.muted, lineHeight: 1.25}}>{item.value}</span>
        </div>
      );
    })}
  </div>
);

const SUMMARY_ITEMS = ['TROOP STRENGTH', 'ROUTE', 'DIRECTION', 'DATES', 'TEMPERATURE'];

const SummaryTray: React.FC<{frame: number}> = ({frame}) => {
  const reveal = interpolate(frame, [656, 668], [0, 1], {...clamp, easing: easeOut});

  return (
    <div
      style={{
        position: 'relative',
        height: '100%',
        opacity: reveal,
        transform: `translateY(${(1 - reveal) * 8}px)`,
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 26,
          right: 26,
          top: '50%',
          height: 1,
          backgroundColor: COLORS.line,
        }}
      />
      <div
        style={{
          position: 'relative',
          height: '100%',
          padding: '0 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        {SUMMARY_ITEMS.map((item) => (
          <div
            key={item}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              padding: '8px 10px',
              borderRadius: 20,
              backgroundColor: COLORS.tray,
            }}
          >
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: 5,
                backgroundColor: COLORS.rust,
              }}
            />
            <span style={{fontSize: 13, fontWeight: 700, letterSpacing: 1.1}}>{item}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const MinardVideo: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  const camera = cameraAt(frame);
  const rect = rectAt(frame);
  const edgeFade = clamp01((camera.scale - 1.03) / 0.45);
  const reveal = interpolate(frame, [6, 58], [0, 1], {...clamp, easing: easeOut});
  const stageIn = interpolate(frame, [0, 22], [0, 1], {...clamp, easing: easeOut});
  const stageLift = interpolate(frame, [0, 22], [18, 0], {...clamp, easing: easeOut});
  const bracketOpacity = interpolate(frame, [8, 40], [0, 0.9], clamp);

  const metricsOpacity = interpolate(frame, [0, 8, 484, 498], [0, 1, 1, 0], clamp);
  const encodingOpacity = interpolate(frame, [494, 510, 650, 656], [0, 1, 1, 0], clamp);
  const summaryOpacity = interpolate(frame, [656, 662, TOTAL, TOTAL + 1], [0, 1, 1, 1], clamp);

  return (
    <AbsoluteFill
      style={{
        background:
          'radial-gradient(120% 80% at 50% 24%, #FCFAF5 0%, #F4F0E8 58%, #ECE5D8 100%)',
        color: COLORS.ink,
        fontFamily: 'Arial, Helvetica, sans-serif',
        overflow: 'hidden',
      }}
    >
      <Header frame={frame} />
      <ViewLabel frame={frame} />

      <div
        style={{
          position: 'absolute',
          left: LEFT,
          top: STAGE_TOP,
          width: CONTENT_W,
          height: STAGE_H,
          borderRadius: 24,
          backgroundColor: COLORS.paperBright,
          border: `1px solid ${COLORS.line}`,
          boxShadow: '0 24px 60px rgba(46,38,24,0.10)',
          overflow: 'hidden',
          opacity: stageIn,
          transform: `translateY(${stageLift}px)`,
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: MAP_W,
            height: MAP_H,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: MAP_W,
              height: MAP_H,
              transformOrigin: '0 0',
              transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`,
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: 0,
                opacity: reveal,
                clipPath: `inset(0 ${(1 - reveal) * 100}% 0 0)`,
              }}
            >
              <CanvasImage
                src={staticFile('minard.png')}
                style={{width: '100%', height: '100%', objectFit: 'fill'}}
              />
            </div>
          </div>
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              height: 64,
              opacity: edgeFade,
              background:
                'linear-gradient(to bottom, rgba(251,249,243,1) 0%, rgba(251,249,243,1) 26%, rgba(251,249,243,0) 100%)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: 44,
              opacity: edgeFade,
              background:
                'linear-gradient(to top, rgba(251,249,243,1) 0%, rgba(251,249,243,0.9) 16%, rgba(251,249,243,0) 100%)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: 18,
              opacity: edgeFade,
              background:
                'linear-gradient(to right, rgba(251,249,243,0.9) 0%, rgba(251,249,243,0) 100%)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              right: 0,
              top: 0,
              bottom: 0,
              width: 18,
              opacity: edgeFade,
              background:
                'linear-gradient(to left, rgba(251,249,243,0.9) 0%, rgba(251,249,243,0) 100%)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              boxShadow: 'inset 0 0 46px rgba(40,32,18,0.06)',
            }}
          />
          <Bracket rect={rect} opacity={bracketOpacity} />
          <ScanLine frame={frame} rect={rect} />
        </div>

        <div
          style={{
            position: 'absolute',
            left: 0,
            top: TRAY_TOP,
            width: '100%',
            height: TRAY_H,
            backgroundColor: COLORS.tray,
            borderTop: `1px solid ${COLORS.line}`,
            overflow: 'hidden',
          }}
        >
          {metricsOpacity > 0 && (
            <div style={{position: 'absolute', inset: 0, opacity: metricsOpacity}}>
              <MetricsTray frame={frame} />
            </div>
          )}
          {encodingOpacity > 0 && (
            <div style={{position: 'absolute', inset: 0, opacity: encodingOpacity}}>
              <EncodingTray frame={frame} fps={fps} />
            </div>
          )}
          {summaryOpacity > 0 && (
            <div style={{position: 'absolute', inset: 0, opacity: summaryOpacity}}>
              <SummaryTray frame={frame} />
            </div>
          )}
        </div>
      </div>

      <div style={{position: 'absolute', left: LEFT, top: 996, width: CONTENT_W, height: 420}}>
        {CHAPTERS.map((chapter, index) => {
          const opacity = chapterOpacity(frame, index);
          if (opacity <= 0) return null;
          return (
            <div
              key={chapter.eyebrow}
              style={{
                position: 'absolute',
                inset: 0,
                opacity,
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: 19,
                  fontWeight: 700,
                  letterSpacing: 2.2,
                  color: COLORS.rust,
                }}
              >
                {chapter.eyebrow}
              </p>
              <h2
                style={{
                  margin: '18px 0 0',
                  fontFamily: 'Georgia, Times New Roman, serif',
                  fontSize: 58,
                  fontWeight: 700,
                  lineHeight: 1.06,
                  letterSpacing: -1.1,
                  whiteSpace: 'pre-line',
                }}
              >
                {chapter.headline}
              </h2>
              <p
                style={{
                  margin: '24px 0 0',
                  maxWidth: 860,
                  fontSize: 29,
                  lineHeight: 1.38,
                  color: COLORS.body,
                }}
              >
                {chapter.body}
              </p>
            </div>
          );
        })}
      </div>

      <div
        style={{
          position: 'absolute',
          left: LEFT,
          top: 1444,
          width: CONTENT_W,
          height: 1,
          backgroundColor: COLORS.line,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: LEFT,
          top: 1462,
          width: CONTENT_W,
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 14,
          fontWeight: 600,
          letterSpacing: 0.3,
          color: COLORS.muted,
        }}
      >
        <span>CHARLES MINARD · 1869 · PUBLIC DOMAIN</span>
        <span>@by.wehumanity</span>
      </div>
    </AbsoluteFill>
  );
};
