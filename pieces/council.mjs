// SPDX-License-Identifier: Apache-2.0
// The answers behind the number of records/chain-1 in pieces: all 240 of them, sixty of each of the four judges, not one.
//
//   node pieces/council.mjs MODEL SHARD/OF WORK REPORT.json      MODEL one of the four, SHARD/OF such as 3/4 (every fourth answer from the third on)
//   node pieces/council.mjs --merge FOLDER OUT                   the reports of several machines in FOLDER: do they say the same? Then OUT/council.json
//   node pieces/council.mjs --check                              records/pieces-2 against the signed answers of this repository
//
// For each answer: the judge gives it once more, the same as the enclave signed it down to the fingerprint of all logits, and the numbers between the
// steps are written down (trace.mjs); every piece is done again (check.mjs); then the numbers are thrown away and their fingerprints kept. It takes the
// model's file from its maker, some 6 GB of disk for each answer that is worked on at a time, and hours: this is work for machines. A reader takes one piece.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmSync, statfsSync, writeFileSync } from 'node:fs'
import { availableParallelism, totalmem } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { cpuName } from '../portable/judge.mjs'
import { weights } from '../portable/weights.mjs'
import { layout, multiplications, piece } from './pieces.mjs'

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = dirname(HERE), PART = 90e6, sha = (b) => createHash('sha256').update(b).digest('hex'), json = (p) => JSON.parse(readFileSync(p, 'utf8'))
export const FORMAT = 'yoriai-pieces-council-v1', SHARD = 'yoriai-pieces-council-shard-v1'

// the answers behind the number: for each judge the question, the record that signed the answer, and the model's file
export function answers (root = ROOT) {
  const votes = json(join(root, 'records/chain-1/request.json')).votes
  return Object.keys(votes).sort().map((model) => {
    const bundle = `records/attested-judge-3/bundle_${model}.json`, b = json(join(root, bundle)), w = b.records[0].body.weights, at = new Map(b.records.filter((r) => r.kind === 'answer').map((r) => [r.body.item, r.seq]))
    return { model, bundle, weights: { url: w.url, size: w.size, sha256: w.sha256 }, items: Object.keys(votes[model]).map((item) => ({ item, seq: at.get(item) })) }
  })
}

export const run = (say, ...x) => new Promise((resolve) => {
  const t = Date.now(), p = spawn(process.execPath, x, { stdio: ['ignore', 'pipe', 'pipe'] }); let out = '', err = ''; p.stdout.on('data', (d) => { out += d }); p.stderr.on('data', (d) => { err = (err + d).slice(-2000) })
  // a program that stops says why in the line of its error, above the places it came from
  p.on('close', (code) => { const l = err.trim().split('\n'), why = l.findLast((s) => /^\w*Error: /.test(s)) ?? l.slice(-3).join(' | '); if (code) say(why); resolve({ code, why, last: out.trim().split('\n').at(-1), seconds: Math.round((Date.now() - t) / 100) / 10 }) })
})
// the numbers in parts that a host takes: a table is never cut in two
export function parts (plan, file) {
  const cut = [{ at: 0, bytes: 0 }]; for (const t of plan.tables) { const n = t.n * t.D * t.size; if (cut.at(-1).bytes && cut.at(-1).bytes + n > PART) cut.push({ at: t.byte, bytes: 0 }); cut.at(-1).bytes += n }
  const f = openSync(file, 'r'), buf = Buffer.alloc(1 << 24), whole = createHash('sha256')
  for (const c of cut) { const h = createHash('sha256'); for (let k = 0; k < c.bytes;) { const n = readSync(f, buf, 0, Math.min(buf.length, c.bytes - k), c.at + k); if (!n) throw new Error('the numbers end too early'); h.update(buf.subarray(0, n)); whole.update(buf.subarray(0, n)); k += n } c.sha256 = h.digest('hex') }
  closeSync(f); if (whole.digest('hex') !== plan.values_sha256) throw new Error('the numbers are not the ones of the plan'); return cut.map((c) => [c.bytes, c.sha256])
}

async function shard (name, part, work, report) {
  const [k, of] = part.split('/').map(Number), a = answers().find((x) => x.model === name); if (!a || !(k >= 1 && k <= of)) throw new Error('usage: node pieces/council.mjs MODEL SHARD/OF WORK REPORT.json')
  const mine = a.items.filter((_, i) => i % of === k - 1), r = { format: SHARD, model: name, shard: part, machine: { cpu: cpuName(), platform: process.platform, arch: process.arch, node: process.version }, answers: [] }, say = (s) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`)
  const save = () => writeFileSync(report, JSON.stringify(r, null, 1) + '\n'); mkdirSync(work, { recursive: true }); save()
  const model = join(work, 'model.gguf'); await weights(a.weights, model); say('the pinned file of the model')
  const d = statfsSync(work), once = Math.max(1, Math.min(Math.floor(availableParallelism() / 2), Math.floor((totalmem() - 1.5e9) / (a.weights.size * 1.5 + 1e9)), Math.floor((d.bavail * d.bsize - 1e9) / 6e9))); say(`${mine.length} answers, ${once} at a time`)
  const one = async ({ item, seq }) => {
    const out = join(work, item), x = { item, seq }
    try {
      const t = await run(say, join(HERE, 'trace.mjs'), model, join(ROOT, a.bundle), String(seq), out); x.answer_seconds = t.seconds; if (t.code) throw new Error(t.why)
      const text = readFileSync(join(out, 'plan.json')), leaves = readFileSync(join(out, 'leaves.bin')), plan = layout(JSON.parse(text)); let times = 0; for (let i = 0; i < plan.leaves; i++) times += multiplications(piece(plan, i))
      Object.assign(x, { pieces: plan.leaves, multiplications: times, plan_sha256: sha(text), leaves_sha256: sha(leaves), numbers: { bytes: plan.bytes, sha256: plan.values_sha256, parts: parts(plan, join(out, 'values.bin')) } })
      const c = await run(say, join(HERE, 'check.mjs'), model, out, '--jobs', String(Math.max(1, Math.floor(availableParallelism() / once)))); x.check_seconds = c.seconds; x.same = c.last === 'PIECES_ALL_SAME'
    } catch (e) { x.same = false; x.error = String(e.message).slice(0, 200) }
    rmSync(out, { recursive: true, force: true }); r.answers.push(x); save(); say(`${item} ${x.same ? `${x.pieces} pieces, all the same` : 'NOT DONE: ' + (x.error ?? 'a piece did not come out')}, ${x.answer_seconds} s and ${x.check_seconds ?? 0} s`)
  }
  const queue = [...mine]; await Promise.all([...Array(once)].map(async () => { while (queue.length) await one(queue.shift()) }))
  r.answers.sort((x, y) => x.seq - y.seq); save(); const good = r.answers.filter((x) => x.same).length
  console.log(`${good} of ${mine.length} answers of ${name}, every piece the same\n${good === mine.length ? 'COUNCIL_SHARD_SAME' : 'COUNCIL_SHARD_NOT_SAME'}`); return good === mine.length
}

const KEYS = ['item', 'seq', 'pieces', 'multiplications', 'plan_sha256', 'leaves_sha256', 'numbers'], pick = (x) => Object.fromEntries(KEYS.map((k) => [k, x[k]]))
function merge (folder, out) {
  const files = readdirSync(folder, { recursive: true }).map(String).filter((f) => f.endsWith('.json')).map((f) => json(join(folder, f))).filter((x) => x.format === SHARD), kinds = new Map(), all = answers(), say = [], no = (s) => { say.push(s) }
  for (const f of files) { const m = `${f.machine.platform} ${f.machine.arch}`; if (!kinds.has(m)) kinds.set(m, new Map()); for (const x of f.answers) kinds.get(m).set(`${f.model} ${x.item}`, { ...x, cpu: f.machine.cpu }) }
  const machines = [...kinds].sort().map(([m, got]) => { const v = [...got.values()], sum = (k) => Math.round(v.reduce((s, x) => s + (x[k] ?? 0), 0)); return { machine: m, cpus: [...new Set(v.map((x) => x.cpu))].sort(), answers: v.filter((x) => x.same).length, pieces: v.reduce((s, x) => s + (x.same ? x.pieces : 0), 0), answer_seconds: sum('answer_seconds'), check_seconds: sum('check_seconds') } })
  const list = []
  for (const a of all) for (const { item, seq } of a.items) {
    const key = `${a.model} ${item}`, seen = [...kinds].filter(([, g]) => g.get(key)?.same).map(([m, g]) => [m, JSON.stringify(pick(g.get(key)))]); if (!seen.length) { no(`${key}: no machine`); continue }
    if (new Set(seen.map(([, s]) => s)).size > 1) { no(`${key}: the machines wrote different lists`); continue } for (const m of kinds.keys()) if (!seen.some(([x]) => x === m)) no(`${key}: not on ${m}`)
    const x = JSON.parse(seen[0][1]); if (x.seq !== seq) no(`${key}: record ${x.seq}`); list.push({ model: a.model, ...x })
  }
  const total = { answers: list.length, pieces: 0, multiplications: 0, bytes: 0 }; for (const x of list) { total.pieces += x.pieces; total.multiplications += x.multiplications; total.bytes += x.numbers.bytes }
  mkdirSync(out, { recursive: true }); const c = { format: FORMAT, set: json(join(ROOT, 'records/chain-1/chain.json')).set, models: Object.fromEntries(all.map((a) => [a.model, { bundle: a.bundle, ...a.weights }])), total, answers: list }
  const text = '{\n' + Object.entries(c).map(([k, v]) => ` ${JSON.stringify(k)}: ${k === 'answers' ? '[\n' + v.map((x) => '  ' + JSON.stringify(x)).join(',\n') + '\n ]' : JSON.stringify(v)}`).join(',\n') + '\n}\n'
  writeFileSync(join(out, 'council.json'), text); writeFileSync(join(out, 'machines.json'), JSON.stringify({ format: 'yoriai-pieces-council-machines-v1', machines, missing: say }, null, 1) + '\n')
  for (const m of machines) console.log(`${m.machine}: ${m.answers} answers, ${m.pieces} pieces, all the same`); for (const s of say.slice(0, 30)) console.log(s); console.log(`council.json ${sha(text)}: ${total.answers} answers, ${total.pieces} pieces, ${total.multiplications} multiplications, ${total.bytes} bytes of numbers`)
  const good = !say.length && list.length === 240; console.log(good ? 'COUNCIL_SAME_EVERYWHERE' : 'COUNCIL_NOT_COMPLETE'); return good
}

// the list of records/pieces-2 is about the answers that were signed, all of them, and the one of records/pieces-1 is among them if it is one of these sixty
export function checkRecord (dir = join(ROOT, 'records/pieces-2')) {
  const c = json(join(dir, 'council.json')), want = answers().flatMap((a) => a.items.map((i) => `${a.model} ${i.item} ${i.seq}`)), got = c.answers.map((x) => `${x.model} ${x.item} ${x.seq}`), hold = (x, s) => { if (!x) throw new Error(s) }
  hold(c.format === FORMAT && String(want) === String(got), 'council.json is not about the 240 answers'); const t = { answers: 0, pieces: 0, multiplications: 0, bytes: 0 }
  for (const x of c.answers) { hold(/^[0-9a-f]{64}$/.test(x.plan_sha256) && /^[0-9a-f]{64}$/.test(x.leaves_sha256) && x.numbers.parts.reduce((s, p) => s + p[0], 0) === x.numbers.bytes, `${x.model} ${x.item}`); t.answers++; t.pieces += x.pieces; t.multiplications += x.multiplications; t.bytes += x.numbers.bytes }
  hold(JSON.stringify(t) === JSON.stringify(c.total), 'the totals'); for (const a of answers()) hold(c.models[a.model].sha256 === a.weights.sha256, a.model)
  const one = json(join(ROOT, 'records/pieces-1/answer.json')), x = c.answers.find((y) => y.model === one.answer.model && y.seq === one.answer.seq); hold(!x || (x.plan_sha256 === one.plan_sha256 && x.leaves_sha256 === one.leaves_sha256 && x.numbers.sha256 === one.numbers.sha256), 'records/pieces-1 says something else about the same answer')
  return { ...t, one: Boolean(x) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const x = process.argv.slice(2)
  if (x[0] === '--merge' && x[2]) process.exit(merge(x[1], x[2]) ? 0 : 1)
  if (x[0] === '--check') { if (!existsSync(join(ROOT, 'records/pieces-2/council.json'))) { console.log('records/pieces-2 is not there yet'); process.exit(0) } const t = checkRecord(); console.log(`${t.answers} signed answers in ${t.pieces} pieces${t.one ? ', the one of records/pieces-1 among them' : ''}\nCOUNCIL_RECORD_OK`); process.exit(0) }
  if (!x[3]) { console.error('usage: node pieces/council.mjs MODEL SHARD/OF WORK REPORT.json   or   --merge FOLDER OUT   or   --check'); process.exit(2) }
  process.exit(await shard(...x) ? 0 : 1)
}
