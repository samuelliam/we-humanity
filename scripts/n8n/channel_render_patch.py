#!/usr/bin/env python3
"""Fixes WE, HUMANITY branding left on the photo cover in WF4's Render Carousel Slides.

  python3 scripts/n8n/channel_render_patch.py <WF4 workflow.json> [--out FILE]

Run after channel_prompts_patch.py. The cover's top line ("FORM & FUNCTION #07 · WE, HUMANITY") becomes
"<story category> · <ACCOUNT NAME>" for other accounts; WE, HUMANITY's stays exactly as it was.
Checked like the other patches: putting the old text back must give the old code.
"""
import json
import sys

OLD_LABEL = 'pillar: (story.Episode || story["Episode Number"] ? `FORM & FUNCTION #${String(story.Episode || story["Episode Number"]).padStart(2, "0")}` : "FORM & FUNCTION #07"),'
NEW_LABEL = ('pillar: CHANNEL_ID !== "wehumanity" ? String(story.Pillar || CH.pillars[0] || "").toUpperCase() : '
             '(story.Episode || story["Episode Number"] ? `FORM & FUNCTION #${String(story.Episode || story["Episode Number"]).padStart(2, "0")}` : "FORM & FUNCTION #07"),')
STEPS = [
    (OLD_LABEL, NEW_LABEL, 1),
    ('${esc(slide.pillar)} · WE, HUMANITY</text>', '${esc(slide.pillar)} · ${esc(CH.text.nameUpper)}</text>', 1),
]


def main():
    args = sys.argv[1:]
    src = args[0]
    out = args[args.index('--out') + 1] if '--out' in args else src
    data = json.load(open(src))
    wf = data[0] if isinstance(data, list) else data
    node = next(n for n in wf['nodes'] if n['name'] == 'Render Carousel Slides')
    code = node['parameters']['jsCode']
    if 'CHANNEL_ID !== "wehumanity"' in code:
        print('  Render Carousel Slides: already')
    else:
        if 'const CHANNEL_ID' not in code:
            raise SystemExit('Run channel_prompts_patch.py first.')
        new = code
        for old, rep, count in STEPS:
            if new.count(old) != count:
                raise SystemExit(f'expected {count} of {old[:60]!r}, found {new.count(old)}')
            new = new.replace(old, rep)
        back = new
        for old, rep, _ in reversed(STEPS):
            back = back.replace(rep, old)
        if back != code:
            raise SystemExit('putting the old text back does not give the old code')
        node['parameters']['jsCode'] = new
        print('  Render Carousel Slides: patched')
    json.dump(data, open(out, 'w'), indent=2, ensure_ascii=False)


if __name__ == '__main__':
    main()
