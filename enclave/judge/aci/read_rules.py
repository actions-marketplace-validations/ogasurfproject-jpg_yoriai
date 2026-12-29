#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""What the rules of a judge's confidential container allow, read from the rules themselves (WITNESS.md section 16):

    python3 enclave/judge/aci/read_rules.py RULES.rego | BUNDLE.json | TEMPLATE.json

prints what may run, and ends with RULES_AS_EXPECTED when that is one judge and nothing else, or RULES_ALLOW_MORE with what else. The rules
name an image by its layers. That these are the layers of the image with the digest that is named beside them is what
.github/workflows/aci-rules.yml shows: anybody can run it, or Microsoft's tool, again."""

import base64
import hashlib
import json
import re
import sys

LET = ('allow_dump_stacks', 'allow_runtime_logging', 'allow_unencrypted_scratch')
# what Azure itself may set: names of its own fabric, no name that this program or Node.js reads
AZURE = ('TERM=xterm', '(?i)(FABRIC)_.+=.+', 'HOSTNAME=.+', 'T(E)?MP=.+', 'FabricPackageFileName=.+', 'HostedServiceName=.+', 'IDENTITY_API_VERSION=.+', 'IDENTITY_HEADER=.+',
         'IDENTITY_SERVER_THUMBPRINT=.+', 'azurecontainerinstance_restarted_by=.+')
IMAGE_ENV = ('PATH=', 'NODE_VERSION=', 'YARN_VERSION=', 'NODE_ENV=production')


def after(text, name):
    m = re.search(r'^' + name + r' := ', text, re.M)
    if not m:
        raise SystemExit('the rules have no ' + name)
    return json.JSONDecoder().raw_decode(text[m.end():])[0]


def read(text):
    more, c = [], after(text, 'containers')
    judge = [x for x in c if x['command'] == ['node', '/app/enclave/judge/main.mjs']]
    pause = [x for x in c if x['command'] == ['/pause']]
    if len(judge) != 1 or len(pause) != 1 or len(c) != 2:
        more.append('%d containers, where one judge and the empty one of the platform are expected' % len(c))
    fragments = after(text, 'fragments')
    if fragments:
        more.append('containers that Microsoft signs separately: ' + ', '.join(f['feed'] for f in fragments))
    more += [k for k in LET if after(text, k)]
    for x in c:
        if x['allow_elevated']:
            more.append(x['name'] + ' may run elevated')
        if x['exec_processes']:
            more.append('programs that may be started inside ' + x['name'])
        if any(m['destination'] != '/etc/resolv.conf' for m in x['mounts']):
            more.append('files from outside in ' + x['name'])
    ours = {}
    for r in judge[0]['env_rules'] if judge else []:
        p = r['pattern']
        k, _, v = p.partition('=')
        if k in ('WEIGHTS_NAME', 'JOB_NAME', 'TOKEN_FROM') and r['strategy'] == 'string':
            ours[k] = v
        elif p not in AZURE and not (r['strategy'] == 'string' and p.startswith(IMAGE_ENV)):
            more.append('the setting ' + p)
    if set(ours) != {'WEIGHTS_NAME', 'JOB_NAME', 'TOKEN_FROM'} or ours.get('TOKEN_FROM') != 'amd':
        more.append('settings that do not name one model, one job and amd')
    return {'image': judge[0].get('id') if judge else None, 'layers': judge[0]['layers'] if judge else [], 'settings': ours, 'more': more}


def load(path):
    raw = open(path, 'rb').read()
    if raw[:1] == b'{':
        j = json.loads(raw)
        b = j['attestation']['snp']['security_policy'] if 'attestation' in j else j['resources'][0]['properties']['confidentialComputeProperties']['ccePolicy']
        raw = base64.b64decode(b, validate=True)
    return raw


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    rules = load(sys.argv[1])
    r = read(rules.decode('utf-8'))
    print('rules     sha256 ' + hashlib.sha256(rules).hexdigest())
    print('image     %s\n          %d layers, the first %s' % (r['image'], len(r['layers']), (r['layers'] or ['none'])[0]))
    print('settings  ' + ', '.join('%s=%s' % x for x in sorted(r['settings'].items())))
    for x in r['more']:
        print('also      ' + x)
    print('RULES_ALLOW_MORE' if r['more'] else 'RULES_AS_EXPECTED')
    sys.exit(1 if r['more'] else 0)
