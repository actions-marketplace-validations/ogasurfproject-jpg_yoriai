// SPDX-License-Identifier: Apache-2.0
// Puts together the folder that offline.yoriai-ai.com serves: node offline/site.mjs OUT. It only copies files of this folder.
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url)); const out = process.argv[2]
if (!out) { console.error('usage: node offline/site.mjs OUT'); process.exit(2) }
mkdirSync(out, { recursive: true })
for (const [from, to] of [['enclave-h981144.html', 'index.html'], ['_headers', '_headers'], ['card.png', 'card.png']]) copyFileSync(join(HERE, from), join(out, to))
console.log('OFFLINE_SITE_BUILT')
