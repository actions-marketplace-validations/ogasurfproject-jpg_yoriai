#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""The confidential container of Azure in which one judge runs (WITNESS.md section 16), as a deployment template without its rules:

    python3 enclave/judge/aci/make_template.py IMAGE@sha256:... MODEL > template.json

The rules (ccePolicy) are then written into the template by Microsoft's own tool, `az confcom acipolicygen`, from the image and from what is
written here; .github/workflows/aci-rules.yml does both. The processor's report carries the SHA-256 of these rules, so what
is written here is what a reader can hold the report against: one image by its digest, one command, three settings, no volume, no
second program that anybody may start, and no way in. Region, name, processors and memory are for whoever runs it, and are no part of the rules."""

import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
JOB = 'people-180-en'


def template(image, model):
    with open(os.path.join(HERE, '..', 'policy.json'), encoding='utf-8') as f:
        p = json.load(f)
    if not re.fullmatch(r'[a-z0-9./-]+@sha256:[0-9a-f]{64}', image):
        raise SystemExit('the image has to be named by its digest')
    if model not in [m['name'] for m in p['models'] if m.get('engine') == 'portable']:
        raise SystemExit('no portable judge of that name in policy.json')
    port = p['amd']['port']
    env = {'WEIGHTS_NAME': model, 'JOB_NAME': JOB, 'TOKEN_FROM': 'amd'}
    return {
        '$schema': 'https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#',
        'contentVersion': '1.0.0.0',
        'parameters': {
            'name': {'type': 'string', 'defaultValue': 'yoriai-judge'},
            'location': {'type': 'string', 'defaultValue': '[resourceGroup().location]'},
            'cpu': {'type': 'int', 'defaultValue': 4},
            'memory': {'type': 'int', 'defaultValue': 16},
        },
        'resources': [{
            'type': 'Microsoft.ContainerInstance/containerGroups',
            'apiVersion': '2023-05-01',
            'name': "[parameters('name')]",
            'location': "[parameters('location')]",
            'properties': {
                'sku': 'Confidential',
                'confidentialComputeProperties': {'ccePolicy': ''},
                'osType': 'Linux',
                'restartPolicy': 'Never',
                'ipAddress': {'type': 'Public', 'ports': [{'protocol': 'TCP', 'port': port}]},
                'containers': [{
                    'name': 'judge',
                    'properties': {
                        'image': image,
                        'command': ['node', '/app/enclave/judge/main.mjs'],
                        'environmentVariables': [{'name': k, 'value': v} for k, v in env.items()],
                        'ports': [{'protocol': 'TCP', 'port': port}],
                        'resources': {'requests': {'cpu': "[parameters('cpu')]", 'memoryInGB': "[parameters('memory')]"}},
                    },
                }],
            },
        }],
        'outputs': {'address': {'type': 'string', 'value': "[reference(resourceId('Microsoft.ContainerInstance/containerGroups', parameters('name'))).ipAddress.ip]"}},
    }


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    json.dump(template(*sys.argv[1:]), sys.stdout, indent=1)
    print()
