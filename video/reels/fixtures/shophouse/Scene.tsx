import React from 'react';
import {Copy, COLORS, Label, mix, Panel, Photo, presence, ramp, Stat, useSeconds} from './kit';
import type {Chapter} from './kit';

const CARD = {x: 80, y: 270, width: 920, height: 660};
const TEXT = {x: 80, y: 990, width: 920};
const TURN = 3.2;

const Words: React.FC<{slide: number; size?: number; end: number}> = ({slide, size, end}) => (
  <>
    <Copy slide={slide} field="heading" size={size} at={0.15} until={TURN} {...TEXT} />
    <Copy slide={slide} field="body" size={50} at={TURN} until={end} {...TEXT} />
  </>
);

const Cover: React.FC = () => (
  <>
    <Photo
      slide={1}
      {...CARD}
      camera={[
        {at: 0, x: 0.5, y: 0.36, zoom: 1},
        {at: 6.4, x: 0.49, y: 0.42, zoom: 1.75},
      ]}
    />
    <Words slide={1} end={6.6} />
  </>
);

const Plot: React.FC = () => {
  const t = useSeconds();
  const grow = ramp(t, TURN + 0.3, TURN + 1.9);
  const neighbours = [0, 1, 2, 3, 4, 5];
  return (
    <svg width={920} height={660} style={{position: 'absolute', inset: 0}}>
      {neighbours.map((i) => {
        const p = ramp(t, TURN + i * 0.08, TURN + 0.5 + i * 0.08);
        const mine = i === 2;
        return (
          <g key={i} opacity={p}>
            <rect
              x={70}
              y={60 + i * 62}
              width={mine ? mix(60, 780, grow) : 780}
              height={52}
              fill={mine ? COLORS.rust : COLORS.tray}
              fillOpacity={mine ? 0.9 : 1}
              stroke={mine ? COLORS.rust : COLORS.line}
              strokeWidth={2}
            />
          </g>
        );
      })}
      <g opacity={presence(t, TURN + 0.4)}>
        <line x1={70} y1={470} x2={mix(70, 850, grow)} y2={470} stroke={COLORS.ink} strokeWidth={3} />
        <line x1={70} y1={456} x2={70} y2={484} stroke={COLORS.ink} strokeWidth={3} />
        <line x1={mix(70, 850, grow)} y1={456} x2={mix(70, 850, grow)} y2={484} stroke={COLORS.ink} strokeWidth={3} />
      </g>
    </svg>
  );
};

const DeepPlots: React.FC = () => (
  <>
    <Photo
      slide={2}
      {...CARD}
      until={TURN}
      camera={[
        {at: 0, x: 0.45, y: 0.45, zoom: 1},
        {at: 3.2, x: 0.3, y: 0.25, zoom: 2.3},
      ]}
    />
    <Panel {...CARD} at={TURN}>
      <Plot />
      <Stat slide={2} value={45} unit="meters deep" size={130} countFrom={0} at={TURN + 0.5} x={70} y={505} />
      <Label at={TURN + 0.9} x={590} y={575} color={COLORS.muted}>
        One narrow plot
      </Label>
    </Panel>
    <Words slide={2} end={7.8} />
  </>
);

const Flow: React.FC<{d: string; color: string; at: number}> = ({d, color, at}) => {
  const t = useSeconds();
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={9}
      strokeLinecap="round"
      strokeDasharray="26 30"
      strokeDashoffset={-t * 110}
      opacity={presence(t, at, undefined, 0.8)}
    />
  );
};

const Section: React.FC = () => {
  const t = useSeconds();
  const draw = ramp(t, 0.1, 1.3);
  const sun = ramp(t, 0.8, 1.8);
  const wall = {stroke: COLORS.ink, strokeWidth: 6, fill: 'none', strokeLinejoin: 'round' as const};
  return (
    <svg width={920} height={660} style={{position: 'absolute', inset: 0}}>
      <rect x={385} y={170} width={150} height={400} fill={COLORS.ochre} opacity={0.22 * sun} />
      <g strokeDasharray={1800} strokeDashoffset={(1 - draw) * 1800}>
        <path d="M60 570 H860" {...wall} />
        <path d="M100 450 V300 L240 205 L385 270 V450" {...wall} />
        <path d="M535 450 V270 L680 205 L820 300 V450" {...wall} />
        <path d="M100 430 H385 M535 430 H820" {...wall} strokeWidth={4} />
      </g>
      {[100, 385, 535, 820].map((x) =>
        [0, 1, 2, 3, 4].map((i) => (
          <line key={`${x}${i}`} x1={x - 12} x2={x + 12} y1={468 + i * 22} y2={460 + i * 22} stroke={COLORS.ink} strokeWidth={4} opacity={draw} />
        )),
      )}
      <circle cx={460} cy={92} r={mix(20, 44, sun)} fill={COLORS.ochre} opacity={sun} />
      <Flow d="M30 515 H385 Q445 515 445 450 V190" color={COLORS.blue} at={2.2} />
      <Flow d="M890 515 H535 Q475 515 475 450 V190" color={COLORS.blue} at={2.2} />
      <Flow d="M445 400 V165" color={COLORS.rust} at={1.6} />
      <Flow d="M475 400 V165" color={COLORS.rust} at={1.6} />
    </svg>
  );
};

const Chimney: React.FC = () => (
  <>
    <Panel {...CARD}>
      <Section />
      <Label at={1.8} x={570} y={110} dot={COLORS.rust}>
        Heated air rises
      </Label>
      <Label at={2.5} x={70} y={596} dot={COLORS.blue}>
        Cooler street air
      </Label>
    </Panel>
    <Words slide={3} end={8} />
  </>
);

const Rain: React.FC = () => {
  const t = useSeconds();
  const drops = Array.from({length: 46}, (_, i) => i);
  return (
    <svg width={920} height={660} style={{position: 'absolute', inset: 0}} opacity={presence(t, 0.6, 6)}>
      {drops.map((i) => {
        const x = (i * 137) % 920;
        const y = ((i * 211 + t * 900) % 800) - 100;
        return <line key={i} x1={x} y1={y} x2={x - 5} y2={y + 54} stroke={COLORS.white} strokeWidth={3} opacity={0.5} />;
      })}
    </svg>
  );
};

const Courtyard: React.FC = () => (
  <>
    <Photo
      slide={4}
      {...CARD}
      tint={0.12}
      camera={[
        {at: 0, x: 0.45, y: 0.66, zoom: 1.3},
        {at: 7.6, x: 0.45, y: 0.62, zoom: 1.75},
      ]}
    >
      <Rain />
    </Photo>
    <Words slide={4} end={7.8} />
  </>
);

const Closing: React.FC = () => (
  <>
    <Photo
      slide={5}
      {...CARD}
      camera={[
        {at: 0, x: 0.5, y: 0.9, zoom: 1.65},
        {at: 7, x: 0.48, y: 0.8, zoom: 1.95},
      ]}
    />
    <Copy slide={5} field="heading" at={0.15} until={TURN} {...TEXT} />
    <Copy slide={5} field="body" size={50} at={TURN} {...TEXT} />
    <Copy slide={5} field="cta" size={56} at={4.6} x={80} y={1380} width={920} color={COLORS.rust} />
  </>
);

export const chapters: Chapter[] = [
  {slide: 1, seconds: 6.6, Component: Cover},
  {slide: 2, seconds: 7.8, Component: DeepPlots},
  {slide: 3, seconds: 8, Component: Chimney},
  {slide: 4, seconds: 7.8, Component: Courtyard},
  {slide: 5, seconds: 7, Component: Closing},
];
