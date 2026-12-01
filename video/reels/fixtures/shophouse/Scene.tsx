import React from 'react';
import {CARD, Copy, COLORS, HERO, HERO_TEXT, Label, mix, Panel, Photo, presence, ramp, Stat, TEXT, useNarration, useSeconds} from './kit';
import type {Chapter} from './kit';

const TURN = 3.2;

/** When the body takes over from the heading: as the narrator starts it, or after a fixed pause when silent. */
const useTurn = (slide: number): number => useNarration(slide)?.body?.start ?? TURN;

const Words: React.FC<{slide: number; size?: number; end: number}> = ({slide, size, end}) => {
  const turn = useTurn(slide);
  return (
    <>
      <Copy slide={slide} field="heading" size={size} at={slide === 1 ? 0 : 0.15} until={turn} {...(slide === 1 ? HERO_TEXT : TEXT)} />
      <Copy slide={slide} field="body" at={turn} until={end} {...(slide === 1 ? HERO_TEXT : TEXT)} />
    </>
  );
};

const Cover: React.FC = () => (
  <>
    <Photo
      slide={1}
      {...HERO}
      camera={[
        {at: 0, x: 0.5, y: 0.36, zoom: 1},
        {at: 14.2, x: 0.49, y: 0.42, zoom: 1.75},
      ]}
    />
    <Words slide={1} end={13.7} />
  </>
);

const Plot: React.FC = () => {
  const t = useSeconds();
  const TURN = useTurn(2);
  const grow = ramp(t, TURN + 0.3, TURN + 1.9);
  const neighbours = [0, 1, 2, 3, 4, 5];
  return (
    <svg width={880} height={680} viewBox="0 0 920 660" style={{position: 'absolute', inset: 0}}>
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

const DeepPlots: React.FC = () => {
  const TURN = useTurn(2);
  return (
  <>
    <Photo
      slide={2}
      {...CARD}
      until={TURN + 0.4}
      camera={[
        {at: 0, x: 0.45, y: 0.45, zoom: 1},
        {at: 3.2, x: 0.3, y: 0.25, zoom: 2.3},
      ]}
    />
    <Panel {...CARD} at={TURN}>
      <Plot />
      <Stat slide={2} value={45} unit="meters deep" size={130} countFrom={0} at={TURN + 0.5} x={70} y={505} />
      <Label at={TURN + 0.9} x={520} y={575} color={COLORS.muted}>
        One narrow plot
      </Label>
    </Panel>
    <Words slide={2} end={15.7} />
  </>
  );
};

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
    <svg width={880} height={680} viewBox="0 0 920 660" style={{position: 'absolute', inset: 0}}>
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
    <Words slide={3} end={13.1} />
  </>
);

const Rain: React.FC = () => {
  const t = useSeconds();
  const drops = Array.from({length: 46}, (_, i) => i);
  return (
    <svg width={880} height={680} viewBox="0 0 920 660" style={{position: 'absolute', inset: 0}} opacity={presence(t, 0.6, 14)}>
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
        {at: 14.4, x: 0.45, y: 0.62, zoom: 1.75},
      ]}
    >
      <Rain />
    </Photo>
    <Words slide={4} end={13.8} />
  </>
);

const Closing: React.FC = () => (
  <>
    <Photo
      slide={5}
      {...CARD}
      camera={[
        {at: 0, x: 0.5, y: 0.9, zoom: 1.65},
        {at: 13.4, x: 0.48, y: 0.8, zoom: 1.95},
      ]}
    />
    <Copy slide={5} field="heading" at={0.15} until={useTurn(5)} {...TEXT} />
    <Copy slide={5} field="body" at={useTurn(5)} {...TEXT} />
    <Copy slide={5} field="cta" size={56} at={11.6} x={100} y={1490} width={790} color={COLORS.rust} />
  </>
);

export const chapters: Chapter[] = [
  {slide: 1, seconds: 13.8, Component: Cover},
  {slide: 2, seconds: 15.8, Component: DeepPlots},
  {slide: 3, seconds: 13.2, Component: Chimney},
  {slide: 4, seconds: 13.9, Component: Courtyard},
  {slide: 5, seconds: 12.4, Component: Closing},
];
