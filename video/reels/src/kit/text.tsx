import React from 'react';
import {useSlide} from './context';
import {presence, ramp, useSeconds} from './motion';
import {COLORS, FONTS, MIN_SIZE} from './theme';

type Timed = {at?: number; until?: number};
type Placed = {x?: number; y?: number; width?: number; color?: string; align?: 'left' | 'center' | 'right'};

const place = ({x, y, width, align}: Placed): React.CSSProperties => ({
  ...(x !== undefined || y !== undefined ? {position: 'absolute', left: x ?? 0, top: y ?? 0} : {}),
  ...(width !== undefined ? {width} : {}),
  textAlign: align ?? 'left',
});

type Piece = {text: string; strong: boolean};

/** Words of the copy; a word keeps its pieces together, so "**turn**." stays one word. */
const splitWords = (copy: string): Piece[][] => {
  const words: Piece[][] = [[]];
  copy.split('**').forEach((run, i) => {
    run.split(/(\s+)/).forEach((text) => {
      if (!text) return;
      if (/^\s+$/.test(text)) words.push([]);
      else words[words.length - 1].push({text, strong: i % 2 === 1});
    });
  });
  return words.filter((pieces) => pieces.length);
};

type CopyProps = Timed &
  Placed & {slide: number; field: 'heading' | 'body' | 'cta'; size?: number; highlight?: string};

/** Shows a field of the approved story text, word for word. */
export const Copy: React.FC<CopyProps> = ({slide, field, size, at = 0, until, color, highlight, ...box}) => {
  const t = useSeconds();
  const text = useSlide(slide)[field];
  if (!text) throw new Error(`Slide ${slide} has no ${field}.`);
  const min = MIN_SIZE[field];
  // Body text without a size grows to fill the standard text area (790 × 500), from 44 up to 62.
  const auto = field === 'body' ? Math.min(62, Math.floor(Math.sqrt(589000 / text.replace(/\*\*/g, '').length) * 0.9)) : field === 'heading' ? 84 : min;
  const fontSize = Math.max(size ?? auto, min);
  const opacity = presence(t, at, until);
  const isBody = field === 'body';
  const words = splitWords(text);
  return (
    <div
      data-wh="copy"
      data-wh-ref={`s${slide}.${field}`}
      style={{
        ...place(box),
        opacity,
        fontFamily: isBody ? FONTS.sans : FONTS.serif,
        fontSize,
        fontWeight: isBody ? 400 : 700,
        lineHeight: isBody ? 1.34 : 1.07,
        letterSpacing: isBody ? -0.2 : -1.4,
        color: color ?? (isBody ? COLORS.body : COLORS.ink),
      }}
    >
      {words.map((pieces, i) => {
        const p = at <= 0 ? 1 : ramp(t, at + i * 0.045, at + i * 0.045 + 0.35);
        return (
          <React.Fragment key={i}>
            <span
              style={{
                display: 'inline-block',
                opacity: p,
                transform: `translateY(${(1 - p) * 14}px)`,
              }}
            >
              {pieces.map((piece, j) => (
                <span key={j} style={{color: piece.strong ? (highlight ?? COLORS.rust) : undefined}}>{piece.text}</span>
              ))}
            </span>{i < words.length - 1 ? ' ' : null}
          </React.Fragment>
        );
      })}
    </div>
  );
};

type LabelProps = Timed & Placed & {children: string; size?: number; dot?: string};

/** A short caption for a drawing: at most four words and no digits. Listed for human review. */
export const Label: React.FC<LabelProps> = ({children, size = 32, at = 0, until, color, dot, ...box}) => {
  const t = useSeconds();
  const text = String(children).trim();
  if (!text || text.split(/\s+/).length > 4 || /\p{N}/u.test(text)) {
    throw new Error(`Label "${text}" must be one to four words without digits.`);
  }
  return (
    <div
      data-wh="label"
      data-wh-ref={text}
      style={{
        ...place(box),
        opacity: presence(t, at, until),
        fontFamily: FONTS.sans,
        fontSize: Math.max(size, MIN_SIZE.label),
        fontWeight: 600,
        letterSpacing: 0.2,
        color: color ?? COLORS.ink,
        whiteSpace: 'nowrap',
      }}
    >
      {dot ? (
        <span style={{display: 'inline-block', width: 14, height: 14, borderRadius: 7, background: dot, marginRight: 12}} />
      ) : null}
      {text}
    </div>
  );
};

type StatProps = Timed & Placed & {slide: number; value: number; unit?: string; size?: number; countFrom?: number};

/** A large number. It must appear in that slide's approved heading or body. */
export const Stat: React.FC<StatProps> = ({slide, value, unit, size = 140, countFrom, at = 0, until, color, ...box}) => {
  const t = useSeconds();
  const {heading, body} = useSlide(slide);
  const source = `${heading} ${body}`;
  const numbers = (source.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, '')));
  if (!numbers.includes(value)) throw new Error(`Stat ${value} does not appear in slide ${slide}.`);
  if (unit && !source.toLowerCase().includes(unit.toLowerCase())) {
    throw new Error(`Stat unit "${unit}" does not appear in slide ${slide}.`);
  }
  const p = countFrom === undefined ? 1 : ramp(t, at, at + 0.9);
  const shown = Math.round((countFrom ?? value) + (value - (countFrom ?? value)) * p);
  return (
    <div
      data-wh="stat"
      data-wh-ref={`s${slide}: ${value}${unit ? ` ${unit}` : ''}`}
      style={{
        ...place(box),
        opacity: presence(t, at, until),
        fontFamily: FONTS.serif,
        fontSize: Math.max(size, MIN_SIZE.stat),
        fontWeight: 700,
        lineHeight: 1,
        letterSpacing: -3,
        fontVariantNumeric: 'lining-nums tabular-nums',
        color: color ?? COLORS.ink,
        whiteSpace: 'nowrap',
      }}
    >
      {(p === 1 ? value : shown).toLocaleString('en-US')}
      {unit ? (
        <span style={{fontFamily: FONTS.sans, fontSize: Math.max(size * 0.3, MIN_SIZE.label), letterSpacing: 0, marginLeft: 14}}>
          {unit}
        </span>
      ) : null}
    </div>
  );
};
