import React from 'react';
import {getInputProps, useCurrentFrame} from 'remotion';

const effectiveOpacity = (el: Element | null, root: Element): number => {
  let value = 1;
  for (let node = el; node && node !== root; node = node.parentElement) value *= Number(getComputedStyle(node).opacity);
  return value;
};

const WORDS = ['copy', 'label', 'stat', 'credit', 'frame'].map((kind) => `[data-wh="${kind}"]`).join(',');

/** In QA renders only: logs what is really on screen, for the checks in scripts/video/check.js. */
export const Qa: React.FC<{children: React.ReactNode}> = ({children}) => {
  const frame = useCurrentFrame();
  const root = React.useRef<HTMLDivElement>(null);
  const enabled = Boolean((getInputProps() as {qa?: boolean}).qa);
  React.useLayoutEffect(() => {
    const el = root.current;
    if (!enabled || !el) return;
    const base = el.getBoundingClientRect();
    const scale = base.width / el.offsetWidth || 1;
    const rectOf = (node: Element) => {
      const r = node.getBoundingClientRect();
      return {
        x: Math.round((r.left - base.left) / scale), y: Math.round((r.top - base.top) / scale),
        w: Math.round(r.width / scale), h: Math.round(r.height / scale),
      };
    };
    const items = Array.from(el.querySelectorAll('[data-wh]')).map((node) => {
      const rect = rectOf(node);
      let clipped = false;
      for (let p = node.parentElement; p && p !== el; p = p.parentElement) {
        if (getComputedStyle(p).overflow !== 'hidden') continue;
        const box = rectOf(p);
        if (rect.x < box.x - 2 || rect.y < box.y - 2 || rect.x + rect.w > box.x + box.w + 2 || rect.y + rect.h > box.y + box.h + 2) clipped = true;
      }
      return {
        kind: node.getAttribute('data-wh'), ref: node.getAttribute('data-wh-ref'), ...rect, clipped,
        wide: (node as HTMLElement).scrollWidth > (node as HTMLElement).clientWidth + 2,
        opacity: Math.round(effectiveOpacity(node, el) * 100) / 100,
        text: node.getAttribute('data-wh') === 'copy' ? node.textContent : undefined,
        size: Math.round(parseFloat(getComputedStyle(node).fontSize)),
      };
    });
    const stray: string[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent?.trim();
      if (text && !walker.currentNode.parentElement?.closest(WORDS)) stray.push(text.slice(0, 60));
    }
    console.log(`@@QA${JSON.stringify({frame, items, stray})}`);
  });
  return <div ref={root} style={{position: 'absolute', inset: 0}}>{children}</div>;
};
