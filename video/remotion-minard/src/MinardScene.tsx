import React from 'react';
import {
  AbsoluteFill,
  CanvasImage,
  Easing,
  Interactive,
  interpolate,
  staticFile,
  useCurrentFrame,
} from 'remotion';

type MinardSceneProps = {
  sceneType: string;
  step: number;
  eyebrow: string;
  headline: string;
  body: string;
  detail: string;
};

const COLORS = {
  paper: '#F4F0E8',
  paperBright: '#FBF9F3',
  ink: '#1B1A17',
  muted: '#69645D',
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

const Header: React.FC<{step: number; dark: boolean}> = ({step, dark}) => {
  const primary = dark ? COLORS.white : COLORS.ink;
  const secondary = dark ? 'rgba(255,253,248,0.56)' : COLORS.muted;

  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: 72,
          right: 150,
          top: 76,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          color: primary,
          fontFamily: 'Arial, Helvetica, sans-serif',
          fontSize: 20,
          fontWeight: 700,
          letterSpacing: 2.3,
        }}
      >
        <span>WE, HUMANITY · FORM &amp; FUNCTION</span>
        <span style={{color: secondary, fontVariantNumeric: 'tabular-nums'}}>
          {String(step).padStart(2, '0')} / 05
        </span>
      </div>
      <div
        style={{
          position: 'absolute',
          left: 72,
          right: 150,
          top: 126,
          height: 2,
          backgroundColor: dark ? 'rgba(255,253,248,0.18)' : COLORS.line,
        }}
      />
    </>
  );
};

const Footer: React.FC<{dark: boolean}> = ({dark}) => (
  <div
    style={{
      position: 'absolute',
      left: 72,
      right: 150,
      bottom: 315,
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      color: dark ? 'rgba(255,253,248,0.56)' : COLORS.muted,
      fontFamily: 'Arial, Helvetica, sans-serif',
      fontSize: 15,
      fontWeight: 600,
      letterSpacing: 0.4,
    }}
  >
    <span>CHARLES MINARD · PUBLIC DOMAIN · WIKIMEDIA COMMONS</span>
    <span>@by.wehumanity</span>
  </div>
);

const MapPanel: React.FC<{
  source: string;
  top: number;
  height: number;
  reveal: number;
  zoom?: number;
  dark?: boolean;
}> = ({source, top, height, reveal, zoom = 1, dark = false}) => {
  const panelWidth = 880;
  const revealedWidth = panelWidth * reveal;
  return (
    <div
      style={{
        position: 'absolute',
        left: 72,
        top,
        width: panelWidth,
        height,
        overflow: 'hidden',
        border: `1px solid ${dark ? 'rgba(255,253,248,0.2)' : COLORS.line}`,
        borderRadius: 20,
        backgroundColor: dark ? '#24231F' : COLORS.paperBright,
        boxShadow: dark ? '0 20px 70px rgba(0,0,0,0.22)' : '0 18px 50px rgba(40,32,18,0.08)',
      }}
    >
      <div style={{position: 'absolute', inset: 0, width: revealedWidth, overflow: 'hidden'}}>
        <CanvasImage
          src={staticFile(source)}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: panelWidth * zoom,
            height: height * zoom,
            objectFit: 'fill',
          }}
        />
      </div>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 19,
          pointerEvents: 'none',
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.24)',
        }}
      />
    </div>
  );
};

const MinardSceneLayer: React.FC<MinardSceneProps> = ({
  sceneType,
  step,
  eyebrow,
  headline,
  body,
  detail,
}) => {
  const frame = useCurrentFrame();
  const dark = sceneType === 'summary';
  const background = dark ? COLORS.black : COLORS.paper;
  const primary = dark ? COLORS.white : COLORS.ink;
  const secondary = dark ? 'rgba(255,253,248,0.72)' : '#403D37';
  const reveal = interpolate(frame, [0, 42], [0.78, 1], clamp);
  const lift = interpolate(frame, [0, 18], [26, 0], {
    ...clamp,
    easing: Easing.out(Easing.cubic),
  });
  const textMotion: React.CSSProperties = {
    opacity: interpolate(frame, [0, 8], [0.86, 1], clamp),
    translate: `0px ${lift}px`,
  };
  const headerDark = dark;

  return (
    <AbsoluteFill style={{backgroundColor: background, color: primary, overflow: 'hidden'}}>
      <Header step={step} dark={headerDark} />

      {sceneType === 'cover' && (
        <>
          <div style={{position: 'absolute', left: 72, top: 186, ...textMotion}}>
            <p style={eyebrowStyle}>{eyebrow}</p>
            <h1 style={{...headlineStyle, fontSize: 67, maxWidth: 930, marginTop: 26}}>
              {headline}
            </h1>
            <p style={{...bodyStyle, color: secondary, marginTop: 26}}>{body}</p>
          </div>
          <MapPanel source="minard.png" top={690} height={420} reveal={reveal} zoom={1.02} />
          <div style={{position: 'absolute', left: 72, right: 150, top: 1192, ...textMotion}}>
            <div style={statRule} />
            <p style={{...labelStyle, color: COLORS.rust, marginTop: 30}}>CHART STARTING FIGURE</p>
            <p style={{...statStyle, color: COLORS.ink, marginTop: 10}}>422,000 men</p>
            <p style={{...bodyStyle, color: secondary, marginTop: 14}}>
              The value marked at the campaign’s starting point.
            </p>
          </div>
        </>
      )}

      {sceneType === 'overview' && (
        <>
          <div style={{position: 'absolute', left: 72, right: 150, top: 190, ...textMotion}}>
            <p style={eyebrowStyle}>{eyebrow}</p>
            <h2 style={{...headlineStyle, fontSize: 57, marginTop: 22}}>{headline}</h2>
            <p style={{...bodyStyle, color: secondary, marginTop: 20}}>{body}</p>
          </div>
          <MapPanel source="minard.png" top={475} height={420} reveal={reveal} zoom={1} />
          <div style={{position: 'absolute', left: 72, right: 150, top: 1000, ...textMotion}}>
            <div style={tagRow}>
              {['TROOP STRENGTH', 'ROUTE', 'DIRECTION', 'DATES', 'TEMPERATURE'].map((label) => (
                <span key={label} style={tagStyle}>
                  {label}
                </span>
              ))}
            </div>
            <p style={{...bodyStyle, color: secondary, marginTop: 42}}>{detail}</p>
          </div>
        </>
      )}

      {sceneType === 'bands' && (
        <>
          <div style={{position: 'absolute', left: 72, right: 150, top: 190, ...textMotion}}>
            <p style={eyebrowStyle}>{eyebrow}</p>
            <h2 style={{...headlineStyle, fontSize: 55, marginTop: 22}}>{headline}</h2>
            <p style={{...bodyStyle, color: secondary, marginTop: 20}}>{body}</p>
          </div>
          <MapPanel
            source="minard-ribbons.png"
            top={492}
            height={246}
            reveal={reveal}
            zoom={1}
          />
          <div style={{position: 'absolute', left: 72, right: 150, top: 825, ...textMotion}}>
            <div style={legendRow}>
              <div style={legendChip}>
                <span style={{...legendSwatch, backgroundColor: COLORS.ribbonTan}} />
                <span>TAN · ADVANCE</span>
              </div>
              <div style={{...legendChip, backgroundColor: COLORS.black, color: COLORS.white}}>
                <span style={{...legendSwatch, backgroundColor: COLORS.white}} />
                <span>BLACK · RETREAT</span>
              </div>
            </div>
            <div style={{...statRule, marginTop: 46}} />
            <p style={{...bodyStyle, color: secondary, marginTop: 32}}>{detail}</p>
          </div>
        </>
      )}

      {sceneType === 'temperature' && (
        <>
          <div style={{position: 'absolute', left: 72, right: 150, top: 190, ...textMotion}}>
            <p style={eyebrowStyle}>{eyebrow}</p>
            <h2 style={{...headlineStyle, fontSize: 54, marginTop: 22}}>{headline}</h2>
            <p style={{...bodyStyle, color: secondary, marginTop: 20}}>{body}</p>
          </div>
          <div
            style={{
              position: 'absolute',
              left: 72,
              top: 560,
              width: 880,
              height: 230,
              overflow: 'hidden',
              border: `1px solid ${COLORS.line}`,
              borderRadius: 18,
              backgroundColor: COLORS.paperBright,
            }}
          >
            <CanvasImage
              src={staticFile('minard-temperature.png')}
              style={{
                position: 'absolute',
                left: -190,
                top: 0,
                width: 1320,
                height: 244,
                objectFit: 'fill',
              }}
            />
            <div
              style={{
                position: 'absolute',
                inset: 8,
                border: `3px solid ${COLORS.rust}`,
                borderRadius: 12,
                pointerEvents: 'none',
                opacity: interpolate(frame, [20, 38], [0, 1], clamp),
              }}
            />
          </div>
          <div style={{position: 'absolute', left: 72, right: 150, top: 850, ...textMotion}}>
            <p style={labelStyle}>LOWER GRAPH · RÉAUMUR · BELOW ZERO</p>
            <h3 style={{...sectionTitleStyle, marginTop: 28}}>Route and temperature align</h3>
            <p style={{...bodyStyle, color: secondary, marginTop: 20}}>{detail}</p>
          </div>
        </>
      )}

      {sceneType === 'summary' && (
        <>
          <div style={{position: 'absolute', left: 72, right: 150, top: 180, ...textMotion}}>
            <p style={{...eyebrowStyle, color: COLORS.ochre}}>{eyebrow}</p>
            <h2 style={{...headlineStyle, color: COLORS.white, fontSize: 56, marginTop: 22}}>
              {headline}
            </h2>
          </div>
          <MapPanel source="minard.png" top={510} height={420} reveal={reveal} zoom={1} dark />
          <div style={{position: 'absolute', left: 72, right: 150, top: 1010, ...textMotion}}>
            <p style={{...bodyStyle, color: 'rgba(255,253,248,0.78)'}}>{body}</p>
            <div style={{...statRule, backgroundColor: 'rgba(255,253,248,0.22)', marginTop: 34}} />
            <p style={{...labelStyle, color: COLORS.ochre, marginTop: 40}}>FOLLOW FOR</p>
            <p style={{...sectionTitleStyle, color: COLORS.white, marginTop: 14}}>{detail}</p>
          </div>
        </>
      )}

      <Footer dark={dark} />
      <div
        style={{
          position: 'absolute',
          left: 72,
          right: 150,
          bottom: 360,
          height: 4,
          borderRadius: 2,
          backgroundColor: dark ? 'rgba(255,253,248,0.18)' : COLORS.line,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${((step - 1 + interpolate(frame, [0, 110], [0, 1], clamp)) / 5) * 100}%`,
            height: '100%',
            backgroundColor: dark ? COLORS.ochre : COLORS.rust,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};

export const MinardScene = Interactive.create({
  Component: MinardSceneLayer,
  componentName: 'MinardScene',
  layout: 'absolute-fill',
  schema: {
    sceneType: {type: 'string', default: 'cover', description: 'Scene layout'},
    step: {type: 'number', default: 1, min: 1, max: 5, step: 1, hiddenFromList: false, description: 'Scene number'},
    eyebrow: {type: 'string', default: 'CHARLES MINARD · 1869', description: 'Small section label'},
    headline: {type: 'string', default: "How to read Minard's campaign map", description: 'Scene headline'},
    body: {type: 'string', default: 'Napoleon’s Russian campaign · 1812–1813', description: 'Supporting fact'},
    detail: {type: 'string', default: 'Troop strength, route and temperature.', description: 'Additional factual detail'},
  },
});

const eyebrowStyle: React.CSSProperties = {
  margin: 0,
  color: COLORS.rust,
  fontFamily: 'Arial, Helvetica, sans-serif',
  fontSize: 20,
  fontWeight: 700,
  letterSpacing: 2.1,
};

const headlineStyle: React.CSSProperties = {
  margin: 0,
  color: COLORS.ink,
  fontFamily: 'Georgia, Times New Roman, serif',
  fontWeight: 700,
  lineHeight: 1.02,
  letterSpacing: -1.2,
  whiteSpace: 'pre-line',
};

const sectionTitleStyle: React.CSSProperties = {
  margin: 0,
  color: COLORS.ink,
  fontFamily: 'Georgia, Times New Roman, serif',
  fontSize: 42,
  fontWeight: 700,
  lineHeight: 1.12,
};

const bodyStyle: React.CSSProperties = {
  margin: 0,
  color: COLORS.ink,
  fontFamily: 'Arial, Helvetica, sans-serif',
  fontSize: 31,
  fontWeight: 400,
  lineHeight: 1.35,
};

const statStyle: React.CSSProperties = {
  margin: 0,
  color: COLORS.ink,
  fontFamily: 'Georgia, Times New Roman, serif',
  fontSize: 45,
  fontWeight: 700,
  lineHeight: 1,
};

const labelStyle: React.CSSProperties = {
  margin: 0,
  color: COLORS.rust,
  fontFamily: 'Arial, Helvetica, sans-serif',
  fontSize: 18,
  fontWeight: 700,
  letterSpacing: 1.8,
};

const statRule: React.CSSProperties = {
  width: 112,
  height: 4,
  borderRadius: 2,
  backgroundColor: COLORS.ochre,
};

const tagRow: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 12,
};

const tagStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 52,
  padding: '0 18px',
  border: `1px solid ${COLORS.line}`,
  borderRadius: 26,
  backgroundColor: COLORS.paperBright,
  color: COLORS.ink,
  fontFamily: 'Arial, Helvetica, sans-serif',
  fontSize: 17,
  fontWeight: 700,
  letterSpacing: 0.8,
};

const legendRow: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 18,
};

const legendChip: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 16,
  minHeight: 72,
  padding: '0 22px',
  border: `1px solid ${COLORS.line}`,
  borderRadius: 16,
  backgroundColor: '#EAE0CD',
  color: COLORS.ink,
  fontFamily: 'Arial, Helvetica, sans-serif',
  fontSize: 20,
  fontWeight: 700,
  letterSpacing: 0.8,
};

const legendSwatch: React.CSSProperties = {
  display: 'inline-block',
  width: 44,
  height: 8,
  borderRadius: 4,
};
