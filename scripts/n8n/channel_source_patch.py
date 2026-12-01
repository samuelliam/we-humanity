#!/usr/bin/env python3
"""Lets WF1's Build Discovery Prompt use an account's content source (e.g. Hacker News).

  python3 scripts/n8n/channel_source_patch.py <workflow.json> [--out FILE]

Run after channel_prompts_patch.py. Adds two prompt pieces from the account profile: what to propose
(discoveryTask) and the source's current items (sourceBlock). For accounts without a source both give
today's text exactly. Checked the same way: putting the old text back must give the old code.
"""
import json
import sys

STEPS = [
    ("'/prompt', json: true", "'/prompt?source=1', json: true", 1),
    ("'Propose THREE distinct, specific, real, historically documented subjects from different eras and regions, ⟦subThemeRotation⟧",
     "'⟦discoveryTask⟧⟦subThemeRotation⟧", 1),
    ("'⟦discoveryIntro⟧',", "'⟦discoveryIntro⟧⟦sourceBlock⟧',", 1),
]


def main():
    args = sys.argv[1:]
    src = args[0]
    out = args[args.index('--out') + 1] if '--out' in args else src
    data = json.load(open(src))
    wf = data[0] if isinstance(data, list) else data
    node = next(n for n in wf['nodes'] if n['name'] == 'Build Discovery Prompt')
    code = node['parameters']['jsCode']
    if '⟦discoveryTask⟧' in code:
        print('  Build Discovery Prompt: already')
    else:
        if 'const CHANNEL_ID' not in code:
            raise SystemExit('Run channel_prompts_patch.py first.')
        new = code
        for old, rep, count in STEPS:
            if new.count(old) != count:
                raise SystemExit(f'expected {count} of {old[:50]!r}, found {new.count(old)}')
            new = new.replace(old, rep)
        back = new
        for old, rep, _ in reversed(STEPS):
            back = back.replace(rep, old)
        if back != code:
            raise SystemExit('putting the old text back does not give the old code')
        node['parameters']['jsCode'] = new
        print('  Build Discovery Prompt: patched')
    json.dump(data, open(out, 'w'), indent=2, ensure_ascii=False)


if __name__ == '__main__':
    main()
