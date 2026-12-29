// SPDX-License-Identifier: Apache-2.0
// The numbers between the steps of the 240 answers, written once more and handed on, for readers who have no model:
//
//   node pieces/numbers.mjs MODEL SHARD/OF WORK HAVE.txt PUT     PUT is a program that takes the names of files and puts them where readers get them, into the release named in $RELEASE
//   node pieces/numbers.mjs --names                              the release, the name and the size of every file, as finished releases have them
//
// council.mjs has kept only the fingerprints of these numbers, some 260 GB. Here each answer is given again, all of it is compared with
// records/pieces-2/council.json, and only then its files are handed on: the list of its pieces, the fingerprint of every piece, the numbers, and the text of the words for people. HAVE.txt
// holds lines "name size" of files that are there already; an answer with all its files there is left out, so a run that stopped can be started again.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { weights } from '../portable/weights.mjs'
import { LIST } from './any.mjs'
import { parts, run } from './council.mjs'
import { layout } from './pieces.mjs'
import { files, wordsOf } from './shelf.mjs'

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = dirname(HERE), sha = (b) => createHash('sha256').update(b).digest('hex'), say = (s) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`)
const list = (file = process.env.YORIAI_COUNCIL_FOR_TESTS || LIST) => JSON.parse(readFileSync(file, 'utf8'))

export async function shard (name, part, work, have, put) {
  const c = list(), [k, of] = part.split('/').map(Number), mine = c.answers.filter((x) => x.model === name).filter((_, i) => i % of === k - 1); if (!mine.length) throw new Error('usage: node pieces/numbers.mjs MODEL SHARD/OF WORK HAVE.txt PUT')
  const there = new Map((existsSync(have) ? readFileSync(have, 'utf8') : '').split('\n').filter(Boolean).map((l) => l.split(' '))), m = c.models[name], model = join(work, 'model.gguf'), bundle = JSON.parse(readFileSync(join(ROOT, m.bundle))); let good = 0
  const whole = (x) => { const f = files(x); return f.numbers.every((n) => Number(there.get(n.name)) === n.bytes) && Number(there.get(f.leaves)) === 32 * x.pieces && there.has(f.plan) && there.has(f.words) }
  const todo = mine.filter((x) => !whole(x)); say(`${mine.length} answers, ${todo.length} to do`); if (todo.length) { mkdirSync(work, { recursive: true }); await weights({ url: m.url, size: m.size, sha256: m.sha256 }, model) }
  for (const x of todo) {
    const out = join(work, x.item), f = files(x), at = (n) => join(out, n), v = at('values.bin')
    try {
      const t = await run(say, join(HERE, 'trace.mjs'), model, join(ROOT, m.bundle), String(x.seq), out); if (t.code) throw new Error(t.why)
      const text = readFileSync(at('plan.json')), leaves = readFileSync(at('leaves.bin')), plan = layout(JSON.parse(text))
      if (sha(text) !== x.plan_sha256 || sha(leaves) !== x.leaves_sha256 || plan.values_sha256 !== x.numbers.sha256 || JSON.stringify(parts(plan, v)) !== JSON.stringify(x.numbers.parts)) throw new Error('not what council.json says')
      renameSync(at('plan.json'), at(f.plan)); renameSync(at('leaves.bin'), at(f.leaves))
      writeFileSync(at(f.words), wordsOf(JSON.parse(readFileSync(at('words.json'))), bundle.exchanges.find((y) => y.seq === x.seq)))
      if (f.numbers.length === 1) renameSync(v, at(f.numbers[0].name)); else for (const n of f.numbers) await pipeline(createReadStream(v, { start: n.at, end: n.at + n.bytes - 1 }), createWriteStream(at(n.name)))
      for (const n of f.numbers) if (statSync(at(n.name)).size !== n.bytes) throw new Error(`${n.name} has another size`)
      // the numbers first: a list of pieces that is there says that its numbers are there
      const r = spawnSync(put, [...f.numbers.map((n) => n.name), f.words, f.leaves, f.plan].map(at), { stdio: 'inherit', env: { ...process.env, RELEASE: f.release } }); if (r.status) throw new Error('the files could not be handed on')
      good++; say(`${x.item} ${x.numbers.bytes} bytes of numbers handed on, ${t.seconds} s for the answer`)
    } catch (e) { say(`${x.item} NOT HANDED ON: ${e.message}`) }
    rmSync(out, { recursive: true, force: true })
  }
  console.log(`${good} of ${todo.length} answers of ${name}\n${good === todo.length ? 'NUMBERS_SHARD_DONE' : 'NUMBERS_SHARD_NOT_DONE'}`); return good === todo.length
}

const x = process.argv.slice(2)
if (process.argv[1] && process.argv[1].endsWith('numbers.mjs')) {
  if (x[0] === '--names') { for (const y of list().answers) { const f = files(y); for (const n of f.numbers) console.log(f.release, n.name, n.bytes); console.log(f.release, f.leaves, 32 * y.pieces); console.log(f.release, f.plan); console.log(f.release, f.words) } process.exit(0) }
  if (x.length !== 5) { console.error('usage: node pieces/numbers.mjs MODEL SHARD/OF WORK HAVE.txt PUT   or   --names'); process.exit(2) }
  process.exit(await shard(...x) ? 0 : 1)
}
