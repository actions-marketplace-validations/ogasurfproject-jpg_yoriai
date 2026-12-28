#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""The comparisons of enclave/JUDGE_PLAN_6.md, computed from the bundles in this folder. It was put in the repository with the
plan, before the runs.

    python3 compute.py            write results.json
    python3 compute.py --check    compute again and compare with results.json; the last line is INTEL_BOOTS_VERIFIED

bundle_<model>.json is the boot of that model whose token is Intel Trust Authority's. Each is checked first
(python/yoriai_attested_judge.py, with check_policy.json beside it), has to carry Intel's token and the image of the plan, and
has to be a run of its model on the plan's module and questions. It is then compared with the boot of the same model under
Google's token in records/attested-judge-3/. At the end the votes of records/chain-1/request.json are read from the answers signed
under Intel's token alone, those of Ministral from records/attested-judge-4/. Standard library and this repository's own files
only; no network."""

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

MODELS = ('granite-4.2-3b-q4_k_m', 'qwen3-4b-q4_k_m', 'gemma-4-e2b-qat-q4_0')
FIRST, JOB, SET = 'ministral-3-3b-q4_k_m', 'people-180-en', 'following-60-en'
IMAGE = 'sha256:be1c8a9677861514508c1ed2536de7e6a645c545fed19f4306394a3a49b4ca32'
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


def run(folder, name, policy, pinned, model, token_from):
    """The checked bundle's boot and answers, or a stop with the reason."""
    b = load(folder, name)
    r = J.check_bundle(b, policy)
    if r['verdict'] != 'VERIFIED':
        stop('%s is not VERIFIED: %s' % (name, '; '.join('%s: %s' % (n, d) for n, s, d in r['checks'] if s == 'fail')))
    m = next(x for x in pinned['models'] if x['name'] == model)
    module = 'wasm-%s-%s-%s' % (pinned['portable']['commit'][:7], m['module'], pinned['portable']['modules'][m['module']]['wasm_sha256'])
    body = b['records'][0]['body']
    job = next(x for x in pinned['jobs'] if x['name'] == JOB)
    if body['weights']['sha256'] != m['sha256'] or body['llama']['build_info'] != module or sha(base64.b64decode(b.get('job_b64') or '')) != job['sha256']:
        stop("%s is not a run of %s on the plan's module and questions" % (name, model))
    t = r['facts']['token']
    if t['from'] != token_from:
        stop("the token of %s is %s's" % (name, t['from']))
    blocks = [x['body']['block']['height'] for x in b['records']]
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
    before, two = os.path.join(ROOT, 'records', 'attested-judge-3'), os.path.join(ROOT, 'records', 'attested-judge-4')
    boots, same, texts = {}, {}, {}
    for m in MODELS:
        now, got = run(HERE, 'bundle_%s.json' % m, policy, pinned, m, 'intel')
        if now['image_digest'] != IMAGE:
            stop('the image of %s is not the plan\'s' % m)
        then, had = run(before, 'bundle_%s.json' % m, load(before, 'check_policy.json'), pinned, m, 'google')
        boots[m], same[m], texts[m] = {'intel': now, 'google': then}, compare(got, had), got
    boots[FIRST], texts[FIRST] = run(two, 'bundle_intel.json', load(two, 'check_policy.json'), pinned, FIRST, 'intel')
    boots[FIRST] = {'intel': boots[FIRST]}
    if len({b['intel']['boot'] for b in boots.values()}) != 4:
        stop('these are not four boots')
    request, defn = load(ROOT, 'records', 'chain-1', 'request.json'), load(ROOT, 'datasets', SET, 'questions.json')
    votes = {j: {q: A.vote_of_text((texts[j][q] or (None,) * 5)[4], defn, q)[0] for q in v} for j, v in request['votes'].items()}
    read = {j: sum(1 for q in v if votes[j][q] == v[q]) for j, v in request['votes'].items()}
    e = M.measure(dict(request, votes={j: {q: x for q, x in v.items() if x is not None} for j, v in votes.items()}))['effective_voters']
    res = {'format': 'yoriai-intel-boots-results-v1', 'plan': 'enclave/JUDGE_PLAN_6.md', 'boots': boots, 'intel_and_google': same,
           'votes_under_intel': {'set': SET, 'same_as_the_request': read, 'effective_voters': e, 'published': load(ROOT, 'records', 'chain-1', 'answer.json')['effective_voters']}}
    text = json.dumps(res, ensure_ascii=False, indent=1, sort_keys=True) + '\n'
    p = os.path.join(HERE, 'results.json')
    if '--check' in argv:
        with open(p, encoding='utf-8') as f:
            if f.read() != text:
                stop('results.json is not what these bundles give')
        print('INTEL_BOOTS_VERIFIED')
        return 0
    with open(p, 'w', encoding='utf-8') as f:
        f.write(text)
    for m in MODELS:
        x = same[m]
        print('%s: of %d questions the same text for %d, the same tokens for %d, the same bits in every logit for %d%s' % (
            m, x['questions'], x['same_text'], x['same_tokens'], x['same_logits'], '; not the same: ' + ', '.join(x['not_the_same']) if x['not_the_same'] else ''))
    v = res['votes_under_intel']
    print('votes under Intel\'s word: %d of %d as published; effective voters %s, published %s' % (sum(read.values()), sum(len(x) for x in request['votes'].values()), v['effective_voters'], v['published']))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
