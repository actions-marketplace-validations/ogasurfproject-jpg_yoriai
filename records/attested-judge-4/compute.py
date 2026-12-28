#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""The comparisons of enclave/JUDGE_PLAN_5.md, computed from the bundles in this folder. It was put in the repository with the
plan, before the runs.

    python3 compute.py            write results.json
    python3 compute.py --check    compute again and compare with results.json; the last line is TWO_VOUCHERS_VERIFIED

bundle_google.json is the boot whose token is Google's, bundle_intel.json the one whose token is Intel Trust Authority's.
Each is checked first (python/yoriai_attested_judge.py, with check_policy.json beside it), has to carry the token its name
says, and has to be a run of the plan's model, module and questions. The two are then compared with each other, and each
with the boot of records/attested-judge-3/. Standard library and this repository's own files only; no network."""

import base64
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, 'python'))
import yoriai_attested_judge as J  # noqa: E402

MODEL, JOB = 'ministral-3-3b-q4_k_m', 'people-180-en'
VOUCHERS = ('google', 'intel')
PARTS = ('request', 'text', 'tokens', 'logits')


def load(*p):
    with open(os.path.join(*p), encoding='utf-8') as f:
        return json.load(f)


def stop(why):
    raise SystemExit('STOP: ' + why)


def sha(b):
    return hashlib.sha256(b).hexdigest()


def answers(bundle):
    """{question: (SHA-256 of the request, of the text, of the tokens, of the logits)}, or None for a question without an answer,
    of a bundle whose check has passed: the first two are in the signed record, the last two in the bytes whose hash it signs."""
    ex = {e['seq']: e for e in bundle['exchanges']}
    out = {}
    for r in bundle['records']:
        if r['kind'] != 'answer':
            continue
        b, got = r['body'], None
        if b['output_sha256'] is not None:
            p = json.loads(base64.b64decode(ex[r['seq']]['response_b64']).decode('utf-8'))['portable']
            got = (b['request_sha256'], b['output_sha256'], sha(json.dumps(p['tokens']).encode()), p['logits_sha256'])
        out[b['item']] = got
    return out


def run(folder, name, policy, pinned):
    """The checked bundle's boot and answers, or a stop with the reason."""
    b = load(folder, name)
    r = J.check_bundle(b, policy)
    if r['verdict'] != 'VERIFIED':
        stop('%s is not VERIFIED: %s' % (name, '; '.join('%s: %s' % (n, d) for n, s, d in r['checks'] if s == 'fail')))
    m = next(x for x in pinned['models'] if x['name'] == MODEL)
    module = 'wasm-%s-%s-%s' % (pinned['portable']['commit'][:7], m['module'], pinned['portable']['modules'][m['module']]['wasm_sha256'])
    body = b['records'][0]['body']
    job = next(x for x in pinned['jobs'] if x['name'] == JOB)
    if body['weights']['sha256'] != m['sha256'] or body['llama']['build_info'] != module or sha(base64.b64decode(b.get('job_b64') or '')) != job['sha256']:
        stop("%s is not the plan's model on the plan's module and questions" % name)
    blocks = [x['body']['block']['height'] for x in b['records']]
    t = r['facts']['token']
    return {'boot': b['records'][0]['boot'], 'token_from': t['from'], 'token_time': t['iat'], 'hardware': t['hwmodel'], 'image_digest': t['image_digest'],
            'blocks': [min(blocks), max(blocks)]}, answers(b)


def compare(a, b):
    """How many questions have the same request, text, tokens and logits in both, and which have not."""
    if list(a) != list(b):
        stop('the two boots did not get the same questions in the same order')
    out = {'questions': len(a), 'answered_in_both': sum(1 for q in a if a[q] and b[q])}
    for i, part in enumerate(PARTS):
        out['same_' + part] = sum(1 for q in a if a[q] and b[q] and a[q][i] == b[q][i])
    out['not_the_same'] = [q for q in a if not a[q] or a[q] != b[q]]
    return out


def main(argv):
    policy, pinned = load(HERE, 'check_policy.json'), load(ROOT, 'enclave', 'judge', 'policy.json')
    boots, got = {}, {}
    for v in VOUCHERS:
        boots[v], got[v] = run(HERE, 'bundle_%s.json' % v, policy, pinned)
        if boots[v]['token_from'] != v:
            stop("the token of bundle_%s.json is %s's" % (v, boots[v]['token_from']))
    if len({boots[v]['image_digest'] for v in VOUCHERS}) != 1 or len({boots[v]['boot'] for v in VOUCHERS}) != 2:
        stop('these are not two boots of one image')
    before = os.path.join(ROOT, 'records', 'attested-judge-3')
    boots['earlier'], got['earlier'] = run(before, 'bundle_%s.json' % MODEL, load(before, 'check_policy.json'), pinned)
    res = {'format': 'yoriai-two-vouchers-results-v1', 'plan': 'enclave/JUDGE_PLAN_5.md', 'model': MODEL, 'boots': boots,
           'google_and_intel': compare(got['google'], got['intel']), 'google_and_earlier': compare(got['google'], got['earlier']),
           'intel_and_earlier': compare(got['intel'], got['earlier'])}
    text = json.dumps(res, ensure_ascii=False, indent=1, sort_keys=True) + '\n'
    p = os.path.join(HERE, 'results.json')
    if '--check' in argv:
        with open(p, encoding='utf-8') as f:
            if f.read() != text:
                stop('results.json is not what these bundles give')
        print('TWO_VOUCHERS_VERIFIED')
        return 0
    with open(p, 'w', encoding='utf-8') as f:
        f.write(text)
    for k in ('google_and_intel', 'google_and_earlier', 'intel_and_earlier'):
        x = res[k]
        print('%s: of %d questions the same text for %d, the same tokens for %d, the same bits in every logit for %d%s' % (
            k.replace('_', ' '), x['questions'], x['same_text'], x['same_tokens'], x['same_logits'], '; not the same: ' + ', '.join(x['not_the_same']) if x['not_the_same'] else ''))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
