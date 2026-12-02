#!/usr/bin/env python3
"""Makes WF1 and WF2 keep each story's account (channel) in Airtable's `Channel` field.

  python3 scripts/n8n/channel_airtable_patch.py <WF1 or WF2 workflow.json> [--out FILE]

Needs a single-line-text field `Channel` in both the Backlog and Stories tables (empty = WE, HUMANITY).
WF1: Create Backlog Item writes the idea's Channel; Fetch Existing Stories also reads Channel, so
duplicates are checked per account. WF2: a first step asks Studio which account the run is for, and
Search Backlog only takes that account's queued ideas; Create Story copies the idea's Channel.
Nodes already changed are left alone.
"""
import json
import sys
import uuid

RESOLVE = 'Resolve Run Channel'
RESOLVE_CODE = (
    "// Which account this run is for: the one picked in Studio, or the daily rotation (Studio decides).\n"
    "const r = await (this || globalThis).helpers.httpRequest({ url: 'http://127.0.0.1:5695/api/pipeline/channel', json: true, timeout: 15000 })\n"
    "  .catch((e) => { throw new Error('Could not ask Studio which account this run is for. Is Studio running? ' + e.message); });\n"
    "return [{ json: { channel: String(r.channel || 'wehumanity') } }];"
)
# Channel IDs are lowercase letters, digits and dashes, so they are safe inside the formula's quotes.
SEARCH_FORMULA = ("={{ \"AND({Status}='queued', \" + ($json.channel === 'wehumanity' ? \"OR({Channel}='', {Channel}='wehumanity')\" "
                  ": \"{Channel}='\" + $json.channel + \"'\") + \")\" }}")


def node(wf, name):
    return next(n for n in wf['nodes'] if n['name'] == name)


def patch_wf1(wf):
    done = []
    fetch = node(wf, 'Fetch Existing Stories')['parameters'].setdefault('options', {})
    if 'Channel' not in fetch.get('fields', []):
        fetch['fields'] = list(fetch.get('fields', ['Title'])) + ['Channel']
        done.append('Fetch Existing Stories reads Channel')
    cols = node(wf, 'Create Backlog Item')['parameters']['columns']
    if 'Channel' not in cols['value']:
        cols['value']['Channel'] = "={{ $json.Channel || '' }}"
        if 'schema' in cols:
            cols['schema'].append(schema_entry())
        done.append('Create Backlog Item writes Channel')
    return done


def schema_entry():
    return {'id': 'Channel', 'displayName': 'Channel', 'required': False, 'defaultMatch': False, 'display': True, 'type': 'string', 'canBeUsedToMatch': True}


def patch_wf2(wf):
    done = []
    if not any(n['name'] == RESOLVE for n in wf['nodes']):
        search = node(wf, 'Search Backlog')
        x, y = search['position']
        wf['nodes'].append({'parameters': {'jsCode': RESOLVE_CODE}, 'id': str(uuid.uuid4()), 'name': RESOLVE,
                            'type': 'n8n-nodes-base.code', 'typeVersion': 2, 'position': [x - 112, y + 160]})
        for trigger in ('Manual Trigger', 'Daily Schedule Trigger'):
            wf['connections'][trigger] = {'main': [[{'node': RESOLVE, 'type': 'main', 'index': 0}]]}
        wf['connections'][RESOLVE] = {'main': [[{'node': 'Search Backlog', 'type': 'main', 'index': 0}]]}
        done.append('Resolve Run Channel added before Search Backlog')
    search = node(wf, 'Search Backlog')['parameters']
    if search.get('filterByFormula') == "{Status}='queued'":
        search['filterByFormula'] = SEARCH_FORMULA
        done.append("Search Backlog takes only the run's account")
    elif search.get('filterByFormula') != SEARCH_FORMULA:
        raise SystemExit(f"Search Backlog formula not as expected: {search.get('filterByFormula')!r}")
    cols = node(wf, 'Create Story')['parameters']['columns']
    if 'Channel' not in cols['value']:
        cols['value']['Channel'] = "={{ $('Prepare Story Input').first().json.Channel || '' }}"
        cols.setdefault('schema', []).append(schema_entry())
        done.append('Create Story copies Channel')
    return done


def main():
    args = sys.argv[1:]
    src = args[0]
    out = args[args.index('--out') + 1] if '--out' in args else src
    data = json.load(open(src))
    wf = data[0] if isinstance(data, list) else data
    names = {n['name'] for n in wf['nodes']}
    if 'Create Backlog Item' in names:
        done = patch_wf1(wf)
    elif 'Create Story' in names:
        done = patch_wf2(wf)
    else:
        raise SystemExit('Not WF1 or WF2')
    print('  ' + ('; '.join(done) if done else 'already'))
    json.dump(data, open(out, 'w'), indent=2, ensure_ascii=False)


if __name__ == '__main__':
    main()
