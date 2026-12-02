#!/usr/bin/env python3
"""Makes the n8n prompt nodes read their wording from the story's channel (account) profile.

  python3 scripts/n8n/channel_prompts_patch.py <workflow.json> [--out FILE] [--expected FILE]

Works on a repo copy or a live export. Every replacement must match the expected number of times,
and the result is checked by putting the original text back: that must give the original code
exactly, so the only changes are the channel look-ups. Already-patched nodes are left alone.
--expected writes the original phrases, so the WE, HUMANITY profile can be checked against them.
"""
import json
import sys

STUDIO = 'http://127.0.0.1:5695'


def preamble(channel_expr):
    return (
        "// The account this story is for. Its wording comes from the account's profile in Studio.\n"
        f"const CHANNEL_ID = String({channel_expr} || 'wehumanity');\n"
        f"const CH = await (this || globalThis).helpers.httpRequest({{ url: '{STUDIO}/api/channels/' + encodeURIComponent(CHANNEL_ID) + '/prompt', json: true, timeout: 15000 }})\n"
        "  .catch((e) => { throw new Error('Could not load the account \"' + CHANNEL_ID + '\" from Studio. Is Studio running? ' + e.message); });\n"
        "const fill = (x) => String(x).replace(/⟦(\\w+)⟧/g, (m, k) => (Object.prototype.hasOwnProperty.call(CH.text, k) ? CH.text[k] : m));\n"
    )


RUN_CHANNEL = f"(await (this || globalThis).helpers.httpRequest({{ url: '{STUDIO}/api/pipeline/channel', json: true, timeout: 15000 }})).channel"
M = lambda key: f'⟦{key}⟧'


def between(code, start, end):
    i = code.index(start)
    j = code.index(end, i) + len(end)
    return code[i:j]


def plan(node, code):
    """(original, replacement, count) triples for one node, plus {phrase key: original text}."""
    r, phrases = [], {}

    def phrase(key, original, count=1, wrap=None):
        phrases[key] = original
        r.append((original, wrap(M(key)) if wrap else M(key), count))

    if node == 'Build Discovery Prompt':
        r.append(("const existing = $('Fetch Existing Stories').all().map(x => x.json.Title).filter(Boolean);\nlet runOpts = {};", "let runOpts = {};", 1))
        r.append(("const customSubject = String(runOpts.subject || '').trim();",
                  preamble(RUN_CHANNEL) + "const existing = $('Fetch Existing Stories').all().filter(x => (x.json.Channel || 'wehumanity') === CHANNEL_ID).map(x => x.json.Title).filter(Boolean);\nconst customSubject = String(runOpts.subject || '').trim();", 1))
        phrase('discoveryIntro', between(code, 'You are the editorial researcher for ', 'information systems.'))
        phrase('subThemeRotation', between(code, 'rotating across these ', 'breakthroughs).'))
        phrase('rotationExample', between(code, ' (e.g., if recent stories were', 'Scientific Instruments & Mapping)'))
        phrase('rotateAll', 'Rotate across all 4 sub-themes.')
        phrase('sourcing', between(code, 'Choose subjects that are well-documented', 'Openverse.'))
        phrase('pillarRule', 'Set pillar to "Form and function" for every item.')
        phrases['pillarExample'] = 'Form and function'
        r.append(('"pillar":"Form and function","brief"', f'"pillar":"{M("pillarExample")}","brief"', 1))
        phrase('briefFocus', between(code, 'the hard constraint it solved', 'decision that made it work'))
        r.append(("return [{ json: { prompt, hasOverride: Boolean(customSubject || subTheme || era) } }];",
                  "return [{ json: { prompt: fill(prompt), hasOverride: Boolean(customSubject || subTheme || era), channel: CHANNEL_ID, pillars: CH.pillars } }];", 1))
    elif node == 'Parse Subject':
        r.append(("const existingTitles = $('Fetch Existing Stories').all().map(",
                  "const DISCOVERY = $('Build Discovery Prompt').first().json;\nconst existingTitles = $('Fetch Existing Stories').all().filter(x => (x.json.Channel || 'wehumanity') === DISCOVERY.channel).map(", 1))
        r.append(("Pillar: ['Form and function'].includes(picked.pillar) ? picked.pillar : 'Form and function', Brief: picked.brief, Status: 'queued', Priority: hasOverride ? 0 : (Number(picked.priority) || 1) } }];",
                  "Pillar: DISCOVERY.pillars.includes(picked.pillar) ? picked.pillar : DISCOVERY.pillars[0], Brief: picked.brief, Status: 'queued', Priority: hasOverride ? 0 : (Number(picked.priority) || 1), ...(DISCOVERY.channel !== 'wehumanity' ? { Channel: DISCOVERY.channel } : {}) } }];", 1))
    elif node == 'Build Prompt':  # WF2
        r.append(("const s = $json;\n", "const s = $json;\n" + preamble('s.Channel'), 1))
        phrase('editorIntro', between(code, 'You are the editor of WE, HUMANITY', 'information systems.'))
        phrase('voice', between(code, 'Voice: vivid', 'decoupled structure").'))
        phrase('narrativeArc', between(code, 'NARRATIVE ARC:', 'how we build today.'))
        phrase('rememberFocus', 'the timeless design principle that still shapes how we build today')
        r.append(("prompt: system + '\\n\\n' + user", "prompt: fill(system) + '\\n\\n' + user", 1))
    elif node == 'Build Planning Prompt':  # WF3c
        r.append(("const s = $json;\n", "const s = $json;\n" + preamble('s.Channel'), 1))
        phrase('plannerIntro', between(code, 'You are planning slides for WE, HUMANITY', 'information design.'))
        r.append(("planningPrompt: prompt", "planningPrompt: fill(prompt)", 1))
    elif node == 'Build Copy Prompt':  # WF4
        r.append(("const s = p.story || {};\n", "const s = p.story || {};\n" + preamble('s.Channel'), 1))
        r.append(("carousel for WE, HUMANITY.", f"carousel for {M('name')}.", 1))
        r.append(("lead social editor for WE, HUMANITY,", f"lead social editor for {M('name')},", 1))
        phrase('copyPointOfView', between(code, 'Take a clear editorial point of view on WHY', 'never just dry Wikipedia facts.'))
        phrase('lessonNoun', 'design lesson')
        phrase('disciplineExamples', between(code, 'design discipline (e.g.', 'craftsmanship)'))
        phrase('creatorsOpinion', '(include one sharp opinion on why this matters to modern creators)')
        phrase('saveLine', 'Save this for your next build')
        r.append(("copyPrompt: factualPrompt", "copyPrompt: fill(factualPrompt)", 1))
        r.append(("copyPrompt: prompt", "copyPrompt: fill(prompt)", 1))
    elif node == 'Build Design Prompt':  # WF4
        r.append(("const payload = $('Validate & Build Carousel Payload').first().json;\n",
                  "const payload = $('Validate & Build Carousel Payload').first().json;\n" + preamble('(payload.story || {}).Channel'), 1))
        r.append(("Editorial Art Director for WE, HUMANITY.", f"Editorial Art Director for {M('name')}.", 1))
        phrase('designIdentity', 'one unmistakable "Form and Function" identity')
        r.append(("return [{ json: { ...payload, designPrompt } }];", "return [{ json: { ...payload, designPrompt: fill(designPrompt) } }];", 1))
    elif node == 'Render Carousel Slides':  # WF4
        r.append(('const payload = $("Validate & Build Carousel Payload").first().json;\n',
                  'const payload = $("Validate & Build Carousel Payload").first().json;\n' + preamble('(payload.story || {}).Channel'), 1))
        r.append(('>WE, HUMANITY</text>', '>${esc(CH.text.nameUpper)}</text>', 1))
        r.append(('>@by.wehumanity</text>', '>@${esc(CH.handle)}</text>', code.count('>@by.wehumanity</text>')))
        phrases['ctaFallback'] = 'Which design story next?'
        r.append(('"Which design story next?"', 'CH.text.ctaFallback', code.count('"Which design story next?"')))
        r.append(('\\n\\nWhich design story next?\\n\\n', '\\n\\n${CH.text.ctaFallback}\\n\\n', 1))
        phrases['fallbackHashtags'] = '#WeHumanity #HistoryOfDesign #EngineeringHistory'
        r.append(('`#WeHumanity #HistoryOfDesign #EngineeringHistory ${pillarTag}`', '`${CH.text.fallbackHashtags} ${pillarTag}`', 1))
        r.append(('      pillar: payload.pillar,\n      layout: s.layout,', '      pillar: payload.pillar,\n      channel: CHANNEL_ID,\n      layout: s.layout,', 1))
    return r, phrases


PUBLISH_FROM = "JSON.stringify({ title: $('Render Carousel Slides').first().json.title,"
PUBLISH_TO = "JSON.stringify({ channel: $('Render Carousel Slides').first().json.channel, title: $('Render Carousel Slides').first().json.title,"


def patch_code(node, code):
    # "use strict" code (the carousel renderer) has no `this`; n8n's helpers are on the sandbox's global object.
    if 'const CHANNEL_ID' in code or 'const DISCOVERY = ' in code:
        return code, {}, 'already'
    steps, phrases = plan(node, code)
    out = code
    for original, replacement, count in steps:
        found = out.count(original)
        if found != count:
            raise SystemExit(f'{node}: expected {count} of {original[:60]!r}, found {found}')
        out = out.replace(original, replacement)
    back = out
    for original, replacement, _ in reversed(steps):
        back = back.replace(replacement, original)
    if back != code:
        raise SystemExit(f'{node}: putting the original text back does not give the original code')
    return out, phrases, 'patched'


def main():
    args = sys.argv[1:]
    src = args[0]
    out_path = args[args.index('--out') + 1] if '--out' in args else src
    expected_path = args[args.index('--expected') + 1] if '--expected' in args else None
    data = json.load(open(src))
    wf = data[0] if isinstance(data, list) else data
    all_phrases = {}
    for n in wf['nodes']:
        if n['type'].endswith('.code') and n['name'] in ('Build Discovery Prompt', 'Parse Subject', 'Build Prompt', 'Build Planning Prompt', 'Build Copy Prompt', 'Build Design Prompt', 'Render Carousel Slides'):
            code, phrases, state = patch_code(n['name'], n['parameters']['jsCode'])
            n['parameters']['jsCode'] = code
            all_phrases.update(phrases)
            print(f"  {n['name']}: {state}")
        if n['name'] == 'Publish Instagram Carousel':
            body = n['parameters'].get('jsonBody', '')
            if PUBLISH_TO in body:
                print('  Publish Instagram Carousel: already')
            elif body.count(PUBLISH_FROM) == 1:
                n['parameters']['jsonBody'] = body.replace(PUBLISH_FROM, PUBLISH_TO)
                print('  Publish Instagram Carousel: patched')
            else:
                raise SystemExit('Publish Instagram Carousel: body not as expected')
    json.dump(data, open(out_path, 'w'), indent=2, ensure_ascii=False)
    if expected_path:
        prev = json.load(open(expected_path)) if __import__('os').path.exists(expected_path) else {}
        prev.update(all_phrases)
        json.dump(prev, open(expected_path, 'w'), indent=2, ensure_ascii=False)


if __name__ == '__main__':
    main()
