#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""The comparisons of enclave/JUDGE_PLAN_7.md, computed from the bundles in this folder. It was put in the repository with the
plan, before the runs.

    python3 compute.py            write results.json
    python3 compute.py --check    compute again and compare with results.json; the last line is AMD_BOOTS_VERIFIED

bundle_<model>.json is the run of that model in a confidential container of Azure. Each is checked first
(python/yoriai_attested_judge.py, with check_policy.json beside it: AMD's roots, Microsoft's statement, the rules), has to carry the report of
an AMD processor under rules that name its model, and has to be a run of that model on the plan's module and questions. It is then compared
with the boots of the same model under Google's token (records/attested-judge-3/) and under Intel's (records/attested-judge-4/ and -5/). At the end the votes
of records/chain-1/request.json are read from the answers under AMD's word alone. Standard library and this repository's own files only; no network."""

import base64
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, 'python'))
import yoriai_attested_judge as J  # noqa: E402
import yoriai_enclave_answer as A  # noqa: E402
import yoriai_measure as M  # noqa: E402

FIRST = 'ministral-3-3b-q4_k_m'
MODELS = (FIRST, 'granite-4.2-3b-q4_k_m', 'qwen3-4b-q4_k_m', 'gemma-4-e2b-qat-q4_0')
JOB, SET = 'people-180-en', 'following-60-en'
PARTS = ('request', 'text', 'tokens', 'logits')


def load(*p):
    with open(os.path.join(*p), encoding='utf-8') as f:
        return json.load(f)


def stop(why):
    raise SystemExit('STOP: ' + why)


def sha(b):
    return hashlib.sha256(b).hexdigest()


def answers(bundle):
    """{question: (SHA-256 of the request, of the text, of the tokens, of the logits, the text)}, or None for a question without an
    answer, of a bundle whose check has passed: the text is the one whose hash the record signs."""
    ex = {e['seq']: e for e in bundle['exchanges']}
    out = {}
    for r in bundle['records']:
        if r['kind'] != 'answer':
            continue
        b, got = r['body'], None
        if b['output_sha256'] is not None:
            raw = json.loads(base64.b64decode(ex[r['seq']]['response_b64']).decode('utf-8'))
            text = raw['choices'][0]['message']['content']
            if sha(text.encode('utf-8')) != b['output_sha256']:
                stop('the text of %s is not the signed one' % b['item'])
            got = (b['request_sha256'], b['output_sha256'], sha(json.dumps(raw['portable']['tokens']).encode()), raw['portable']['logits_sha256'], text)
        out[b['item']] = got
    return out


def run(folder, name, pinned, model, word):
    """The checked bundle's boot and answers, or a stop with the reason."""
    b = load(folder, name)
    r = J.check_bundle(b, load(folder, 'check_policy.json'))
    if r['verdict'] != 'VERIFIED':
        stop('%s is not VERIFIED: %s' % (name, '; '.join('%s: %s' % (n, d) for n, s, d in r['checks'] if s == 'fail')))
    m = next(x for x in pinned['models'] if x['name'] == model)
    module = 'wasm-%s-%s-%s' % (pinned['portable']['commit'][:7], m['module'], pinned['portable']['modules'][m['module']]['wasm_sha256'])
    body = b['records'][0]['body']
    job = next(x for x in pinned['jobs'] if x['name'] == JOB)
    if body['weights']['sha256'] != m['sha256'] or body['llama']['build_info'] != module or sha(base64.b64decode(b.get('job_b64') or '')) != job['sha256']:
        stop("%s is not a run of %s on the plan's module and questions" % (name, model))
    t, x = r['facts']['token'], r['facts'].get('snp')
    if t['from'] != word:
        stop('%s rests on the word of %s' % (name, t['from']))
    blocks = [y['body']['block']['height'] for y in b['records']]
    out = {'boot': b['records'][0]['boot'], 'from': t['from'], 'hardware': t['hwmodel'], 'image_digest': t['image_digest'], 'blocks': [min(blocks), max(blocks)],
           'threads': int(body['llama']['args'][body['llama']['args'].index('-t') + 1])}
    if x:
        if x['policy']['model'] != model:
            stop('the rules of %s name another model' % name)
        out.update(processor=x['product'], chip=x['chip'][:16], firmware=x['tcb'], rules=x['policy']['sha256'], rules_kind=x['policy']['kind'], virtual_machine=x['vm'])
    return out, answers(b)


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
    pinned = load(ROOT, 'enclave', 'judge', 'policy.json')
    rec = lambda n: os.path.join(ROOT, 'records', 'attested-judge-%d' % n)
    boots, same, texts = {}, {'google': {}, 'intel': {}}, {}
    for m in MODELS:
        boots[m], got = run(HERE, 'bundle_%s.json' % m, pinned, m, 'amd')
        _, google = run(rec(3), 'bundle_%s.json' % m, pinned, m, 'google')
        _, intel = run(rec(4), 'bundle_intel.json', pinned, m, 'intel') if m == FIRST else run(rec(5), 'bundle_%s.json' % m, pinned, m, 'intel')
        same['google'][m], same['intel'][m], texts[m] = compare(got, google), compare(got, intel), got
    if len({b['boot'] for b in boots.values()}) != 4 or len({b['image_digest'] for b in boots.values()}) != 1:
        stop('these are not four boots of one image')
    request, defn = load(ROOT, 'records', 'chain-1', 'request.json'), load(ROOT, 'datasets', SET, 'questions.json')
    votes = {j: {q: A.vote_of_text((texts[j][q] or (None,) * 5)[4], defn, q)[0] for q in v} for j, v in request['votes'].items()}
    read = {j: sum(1 for q in v if votes[j][q] == v[q]) for j, v in request['votes'].items()}
    e = M.measure(dict(request, votes={j: {q: x for q, x in v.items() if x is not None} for j, v in votes.items()}))['effective_voters']
    res = {'format': 'yoriai-amd-boots-results-v1', 'plan': 'enclave/JUDGE_PLAN_7.md', 'boots': boots, 'amd_and': same,
           'votes_under_amd': {'set': SET, 'same_as_the_request': read, 'effective_voters': e, 'published': load(ROOT, 'records', 'chain-1', 'answer.json')['effective_voters']}}
    text = json.dumps(res, ensure_ascii=False, indent=1, sort_keys=True) + '\n'
    p = os.path.join(HERE, 'results.json')
    if '--check' in argv:
        with open(p, encoding='utf-8') as f:
            if f.read() != text:
                stop('results.json is not what these bundles give')
        print('AMD_BOOTS_VERIFIED')
        return 0
    with open(p, 'w', encoding='utf-8') as f:
        f.write(text)
    for m in MODELS:
        for w in ('google', 'intel'):
            x = same[w][m]
            print('%s, AMD and %s: of %d questions the same text for %d, the same tokens for %d, the same bits in every logit for %d%s' % (
                m, w, x['questions'], x['same_text'], x['same_tokens'], x['same_logits'], '; not the same: ' + ', '.join(x['not_the_same']) if x['not_the_same'] else ''))
    v = res['votes_under_amd']
    print("votes under AMD's word: %d of %d as published; effective voters %s, published %s" % (sum(read.values()), sum(len(x) for x in request['votes'].values()), v['effective_voters'], v['published']))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
