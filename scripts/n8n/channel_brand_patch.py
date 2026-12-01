#!/usr/bin/env python3
"""Lets WF4's Render Carousel Slides use an account's brand guide: its colours as the theme, and its fonts.

  python3 scripts/n8n/channel_brand_patch.py <WF4 workflow.json> [--out FILE]

Run after channel_prompts_patch.py. Studio sends the theme in the account's prompt profile (CH.brand);
an account without a guide (WE, HUMANITY) renders exactly as before. Checked like the other patches:
putting the old text back must give the old code.
"""
import json
import sys

STEPS = [
    ('const BODY_FONT = "Helvetica Neue, Inter, sans-serif";', 'let BODY_FONT = "Helvetica Neue, Inter, sans-serif";', 1),
    ('const SERIF_FONT = "Georgia, \'Times New Roman\', serif";', 'let SERIF_FONT = "Georgia, \'Times New Roman\', serif";', 1),
    ("(Object.prototype.hasOwnProperty.call(CH.text, k) ? CH.text[k] : m));\n",
     "(Object.prototype.hasOwnProperty.call(CH.text, k) ? CH.text[k] : m));\n"
     "// The account's brand guide, when it has one: its own theme and fonts instead of WE, HUMANITY's.\n"
     "if (CH.brand) { THEMES[\"channel-brand\"] = CH.brand.theme; BODY_FONT = CH.brand.bodyFont; SERIF_FONT = CH.brand.headingFont; }\n", 1),
    ('const themeKey = (designPlan && THEMES[designPlan.theme_palette]) ? designPlan.theme_palette : "archival-warm";',
     'const themeKey = THEMES["channel-brand"] ? "channel-brand" : ((designPlan && THEMES[designPlan.theme_palette]) ? designPlan.theme_palette : "archival-warm");', 1),
    ('<text x="80" y="86" fill="#F5B841"', '<text x="80" y="86" fill="${THEMES["channel-brand"] ? THEMES["channel-brand"].accentOnDark : "#F5B841"}"', 1),
]


def main():
    args = sys.argv[1:]
    src = args[0]
    out = args[args.index('--out') + 1] if '--out' in args else src
    data = json.load(open(src))
    wf = data[0] if isinstance(data, list) else data
    node = next(n for n in wf['nodes'] if n['name'] == 'Render Carousel Slides')
    code = node['parameters']['jsCode']
    if 'THEMES["channel-brand"] = CH.brand.theme' in code:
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
