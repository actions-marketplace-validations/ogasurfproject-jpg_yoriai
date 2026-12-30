// SPDX-License-Identifier: Apache-2.0
// Puts together the folder that is served as the page: node pieces/build.mjs OUT [RECORD [COUNCIL.json]]. It only copies files of this repository.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { judgeOf } from './shelf.mjs'

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = dirname(HERE), out = process.argv[2], record = join(ROOT, process.argv[3] ?? 'records/pieces-1')
if (!out) { console.error('usage: node pieces/build.mjs OUT [RECORD]'); process.exit(2) }
for (const d of ['', 'js', 'modules']) mkdirSync(join(out, d), { recursive: true })
const page = () => { const p = readFileSync(join(HERE, 'page.html'), 'utf8'); if (p.split('const ALL = false').length !== 2) throw new Error('page.html has changed'); return existsSync(list) ? p.replace('const ALL = false', 'const ALL = true') : p }
const list = process.argv[4] ?? join(ROOT, 'records/pieces-2/council.json')
writeFileSync(join(out, 'index.html'), page())
// /ja is the same page with a Japanese head: a messenger that is sent the address reads the head and runs nothing
const JA = [['<html lang="en"', '<html lang="ja"'], ["<title>Check one piece of an AI's answer. YORIAI</title>", '<title>AI の答えを、ひとかけら確かめる。 YORIAI</title>'],
  ['name="description" content="A signed answer of an open AI model, cut into pieces small enough for a phone. Take one, do it again, and compare every bit."', 'name="description" content="署名つきの AI の答えを、スマートフォンで足りる大きさのかけらに分けました。1 つやり直して、全部の bit を比べられます。"'],
  ['og:url" content="https://pieces.yoriai-ai.com/"', 'og:url" content="https://pieces.yoriai-ai.com/ja"'], ["og:title\" content=\"Check one piece of an AI's answer.\"", 'og:title" content="AI の答えを、ひとかけら確かめる。"'],
  ["og:description\" content=\"Do one small piece of an AI's calculation again on your phone, and see if it comes out the same to the last bit. Nothing to install, no account.\"", 'og:description" content="AI の計算のかけらを 1 つ、自分のスマートフォンでやり直して、最後の 1 bit まで同じかを見るページです。入れる物も、登録も要りません。"'],
  ['pieces.yoriai-ai.com/card.png', 'pieces.yoriai-ai.com/card-ja.png']]
let ja = page()
for (const [x, y] of JA) { if (ja.split(x).length !== 2) throw new Error('page.html has changed, and /ja does not follow: ' + x); ja = ja.replace(x, () => y) }
writeFileSync(join(out, 'ja.html'), ja)
for (const f of ['work.mjs', 'pieces.mjs', 'marks.mjs', 'shelf.mjs', '_headers', 'card.png', 'card-ja.png']) copyFileSync(join(HERE, f), join(out, f))
for (const f of ['yoriai-piece.mjs', 'yoriai-piece.wasm']) copyFileSync(join(HERE, 'modules', f), join(out, 'modules', f))
for (const f of ['plan.json', 'leaves.bin', 'answer.json', 'words.json']) if (existsSync(join(record, f))) copyFileSync(join(record, f), join(out, f))
const a = JSON.parse(readFileSync(join(record, 'answer.json'))), b = join(ROOT, a.answer.bundle)
copyFileSync(b, join(out, 'bundle.json')); copyFileSync(join(dirname(b), 'check_policy.json'), join(out, 'check_policy.json'))
const policy = createHash('sha256').update(readFileSync(join(out, 'check_policy.json'))).digest('hex'); if (/const POLICY = '([0-9a-f]{64})'/.exec(readFileSync(join(HERE, 'work.mjs'), 'utf8'))?.[1] !== policy) throw new Error(`work.mjs names another policy than ${policy}`)
// The 240 answers of records/pieces-2: the page at /all, and what the server needs for the page of each (host.mjs). Without that record there is one answer only.
const J = (p) => JSON.parse(readFileSync(join(ROOT, p)))
if (existsSync(list)) {
  const c = JSON.parse(readFileSync(list)), models = Object.keys(c.models), items = c.answers.filter((x) => x.model === models[0]).map((x) => x.item), of = (m) => items.map((i) => c.answers.find((x) => x.model === m && x.item === i))
  copyFileSync(join(HERE, 'all.html'), join(out, 'all.html')); writeFileSync(join(out, 'council.json'), JSON.stringify(c)); mkdirSync(join(out, 'judges'), { recursive: true })
  const names = J('portable/signed_answers.json').runs.flatMap((r) => r.models), { votes } = J('records/chain-1/request.json'), q = J('datasets/following-60-en/questions.json').items
  for (const m of models) copyFileSync(join(ROOT, c.models[m].bundle), join(out, 'judges', m + '.json'))
  writeFileSync(join(out, 'all.json'), JSON.stringify({ judges: models.map((m) => { const y = names.find((x) => x.name === m); return { name: judgeOf({ model: m }), title: y?.title ?? m, maker: y?.maker ?? '' } }), items, pieces: models.map((m) => of(m).map((x) => x.pieces)), votes: models.map((m) => items.map((i) => votes[m]?.[i] ?? '')), questions: items.map((i) => q.find((x) => x.id === i)?.text ?? '') }))
} else writeFileSync(join(out, 'council.json'), '{}\n')
const todo = ['attested_judge.js'], done = new Set()          // the checker of the signed record, and what it imports
while (todo.length) {
  const f = todo.pop(); if (done.has(f)) continue; done.add(f); copyFileSync(join(ROOT, 'js', f), join(out, 'js', f))
  for (const m of readFileSync(join(ROOT, 'js', f), 'utf8').matchAll(/^(?:import|export)[^'"\n]*from\s*['"]\.\/([\w.-]+)['"]/gm)) todo.push(m[1])
}
console.log(`PIECES_PAGE_BUILT ${a.pieces} pieces, ${done.size} files of js/`)
