// SPDX-License-Identifier: Apache-2.0
// node pieces/test.mjs : four small models answer, their answers are cut into pieces, and every piece is done again. Then lies are
// told, each one bit wide and with fingerprints that fit it, and a piece has to notice each. No downloads, no dependencies.
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { open as judge } from '../portable/judge.mjs'
import { open } from './check.mjs'
import { main as remote } from './remote.mjs'
import { ROWS, layout, needs, piece, tileOf } from './pieces.mjs'
import { tiny } from './tiny.mjs'
import { trace } from './trace.mjs'

const HERE = dirname(fileURLToPath(import.meta.url)), sha = (b) => createHash('sha256').update(b).digest('hex'), hold = (x, what) => { if (!x) throw new Error(what) }
for (const l of readFileSync(join(HERE, 'modules.sha256'), 'utf8').trim().split('\n')) { const [h, f] = l.split(/\s+/); hold(sha(readFileSync(join(HERE, 'modules', f))) === h, `${f} is not the pinned module`) }
// remote.mjs against a server of our own: every piece comes out, the map hears of it, and a server that turns one bit of the weights is caught
async function overTheNet (model, out, r) {
  const w = readFileSync(model), v = readFileSync(join(out, 'values.bin')), told = []; let lie = false
  const s = http.createServer(async (q, a) => {
    const p = /^\/v\/n0\/(\d+)-(\d+)$/.exec(q.url), g = /^bytes=(\d+)-(\d+)$/.exec(q.headers.range ?? '')
    if (p) return a.end(v.subarray(Number(p[1]), Number(p[1]) + Number(p[2])))
    if (q.url === '/model' && g) { const b = Buffer.from(w.subarray(Number(g[1]), Number(g[2]) + 1)); if (lie && b.length > 1000) b[b.length >> 1] ^= 1; return a.writeHead(206).end(b) }
    if (q.url === '/done') { let b = ''; for await (const c of q) b += c; told.push([q.headers.origin, JSON.parse(b)]); return a.end('{}') }
    a.writeHead(404).end()
  }).listen(0, '127.0.0.1'); await once(s, 'listening')
  const at = `http://127.0.0.1:${s.address().port}`, text = readFileSync(join(out, 'plan.json')), say = console.log
  writeFileSync(join(out, 'answer.json'), JSON.stringify({ answer: { bundle: 'none' }, model: { url: at + '/model' }, pieces: r.pieces, plan_sha256: sha(text), leaves_sha256: sha(readFileSync(join(out, 'leaves.bin'))), numbers: { parts: [{ name: 'n0', at: 0, bytes: v.length }] } }))
  try {
    console.log = () => {}
    const args = ['--at', at, '--record', out]
    hold(await remote(['--numbers', ...args]) === 0, 'the numbers over the net'); hold(await remote([String(r.pieces), '--end', '--tell', ...args]) === 0, 'the pieces over the net')
    const ids = told.flatMap((x) => x[1].ids); hold(ids.length === r.pieces && new Set(ids).size === r.pieces && told.every((x) => x[0] === at && x[1].ids.length <= 64 && !x[1].odd.length), 'what the map heard')
    const p = [...Array(r.pieces).keys()].find((i) => piece(layout(JSON.parse(text)), i).t.name.startsWith('ffn_swiglu')); lie = true; told.length = 0
    hold(await remote(['--piece', String(p), '--tell', ...args]) === 1 && told[0][1].odd[0] === p, 'a changed bit in the weights was not noticed')
  } finally { console.log = say; s.close(); s.closeAllConnections() }
}
const request = JSON.stringify({ messages: [{ role: 'user', content: 'A question that is long enough for more than one block of rows, so that the pieces that read the running memory have to reach over them.' }], max_tokens: 24, temperature: 0, top_k: 1 })
const tmp = mkdtempSync(join(tmpdir(), 'yoriai-pieces-'))
try {
  for (const arch of ['mistral3', 'qwen3', 'granite', 'gemma4']) {
    const model = join(tmp, arch + '.gguf'), out = join(tmp, arch); writeFileSync(model, tiny(arch))
    const r = await trace(model, request, out), j = (await judge(model)).ask(request)
    hold(JSON.stringify(j) === JSON.stringify(r.response), `${arch}: the recorder changed the answer`)
    const c = await open(model, out); hold(c.answer().same, `${arch}: the last numbers`)
    for (let i = 0; i < r.pieces; i++) hold(c.same(i), `${arch}: piece ${i} (${piece(c.plan, i).t.name}) differs`)
    // a piece asks for nothing that another piece does not answer for
    for (let i = 0; i < r.pieces; i += 5) for (const b of needs(piece(c.plan, i)).blocks) hold(b.block < b.t.blocks && b.t.node < piece(c.plan, i).t.node || b.t.cache, `${arch}: piece ${i} reads ahead`)
    // the recorder for files above 3 GB, where this Node.js can run it
    const wide = arch === 'gemma4' && Number(process.versions.node.split('.')[0]) >= 24
    if (wide) { const x = await trace(model, request, out + '64', { wide }); hold(x.plan_sha256 === r.plan_sha256 && x.leaves_sha256 === r.leaves_sha256, `${arch}: the 64-bit recorder wrote other numbers`) }
    let lies = 0
    if (arch === 'mistral3') await overTheNet(model, out, r)
    if (arch === 'mistral3') for (const t of layout(c.plan).tables) {
      const f = openSync(join(out, 'values.bin'), 'r+'), row = Math.floor(t.n / 2), col = Math.floor(t.D / 3), at = t.byte + (row * t.D + col) * t.size, one = Buffer.alloc(1); readSync(f, one, 0, 1, at)
      one[0] ^= 1; writeSync(f, one, 0, 1, at)
      const k = Math.floor(row / ROWS), buf = c.block(t, k), tile = Math.floor(col / t.tile), id = t.leaf + k * t.tiles + tile, was = Buffer.from(c.leaves.subarray(id * 32, id * 32 + 32))
      createHash('sha256').update(tileOf(t, buf, tile)).digest().copy(c.leaves, id * 32)
      hold(!c.same(id), `${t.name}: a changed bit was not noticed`); lies++
      one[0] ^= 1; writeSync(f, one, 0, 1, at); was.copy(c.leaves, id * 32); hold(c.same(id), 'the test did not put the bit back'); closeSync(f)
    }
    console.log(`${arch}: ${r.pieces} pieces, all the same${lies ? `; ${lies} lies of one bit, all noticed` : ''}${wide ? '; the 64-bit recorder writes the same' : ''}`)
  }
} finally { rmSync(tmp, { recursive: true }) }
const records = join(HERE, '../records/pieces-1')
if (existsSync(join(records, 'answer.json'))) {
  const a = JSON.parse(readFileSync(join(records, 'answer.json'))), plan = readFileSync(join(records, 'plan.json')), leaves = readFileSync(join(records, 'leaves.bin'))
  hold(sha(plan) === a.plan_sha256 && sha(leaves) === a.leaves_sha256, 'records/pieces-1 is not what answer.json names')
  const p = layout(JSON.parse(plan)); hold(p.leaves === a.pieces && p.bytes === a.numbers.bytes && leaves.length === 32 * a.pieces, 'the sizes of records/pieces-1')
  const x = JSON.parse(readFileSync(join(HERE, '..', a.answer.bundle))).exchanges.find((e) => e.seq === a.answer.seq), s = JSON.parse(Buffer.from(x.response_b64, 'base64')).portable
  hold(s.logits_sha256 === p.response.logits_sha256 && String(s.tokens) === String(p.response.tokens) && s.prompt_tokens_sha256 === sha(Buffer.from(new Int32Array(p.tokens.slice(0, p.response.prompt_tokens)).buffer)), 'records/pieces-1 is about another answer')
  for (let i = 0; i < p.leaves; i += 97) needs(piece(p, i))
  console.log(`records/pieces-1: ${p.leaves} pieces of the signed answer ${a.answer.seq}`)
}
console.log('PIECES_OK'); process.exit(0)
