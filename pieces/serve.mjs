// SPDX-License-Identifier: Apache-2.0
// The page on this computer, with the numbers that trace.mjs wrote here: node pieces/serve.mjs FOLDER OUT/values.bin [PORT]
// FOLDER is what build.mjs made. The marks are kept in memory. Nothing leaves this computer but the requests for the weights.
import http from 'node:http'
import { createReadStream, openSync, readFileSync, readSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { pathToFileURL } from 'node:url'
import { link, read, start } from './marks.mjs'

const TYPE = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png' }
export function serve (folder, values, port = 8124) {
  // _headers: a line that starts a block names the addresses it is for, "/*" or one address
  const blocks = readFileSync(join(folder, '_headers'), 'utf8').split(/^(?=\/)/m).map((b) => b.trim().split('\n')), of = (p) => { const h = {}; for (const [at, ...l] of blocks) if (at === '/*' || at === p) for (const x of l) { const i = x.indexOf(':'), k = x.slice(0, i).trim(); h[k] = (h[k] ? h[k] + ', ' : '') + x.slice(i + 1).trim() } return h }
  const a = JSON.parse(readFileSync(join(folder, 'answer.json'))), f = openSync(values, 'r'), marks = [], L = { head: null, turn: start(a.leaves_sha256).then((h) => { L.head = h }) }
  const s = http.createServer(async (q, r) => {
    const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/\\/g, '/'), headers = of(p), v = /^\/v\/(n\d+)\/(\d+)-(\d+)$/.exec(p), json = (x) => { r.writeHead(200, { ...headers, 'content-type': 'application/json' }); r.end(JSON.stringify(x)) }
    if (v) { const t = a.numbers.parts.find((x) => x.name === v[1]), b = Buffer.alloc(Number(v[3])); readSync(f, b, 0, b.length, t.at + Number(v[2])); r.writeHead(200, { ...headers, 'content-length': b.length }); return r.end(b) }
    const m = /^\/marks\/(of\/)?(\d+)$/.exec(p)
    if (p === '/map') { const c = Buffer.alloc(a.pieces), odd = new Set(); for (const x of marks) x.same ? c[x.id]++ : odd.add(x.id); await L.turn; return json({ counts: c.toString('base64'), odd: [...odd], n: marks.length, head: L.head }) }
    if (m && m[1]) { const i = marks.findLastIndex((x) => x.id === Number(m[2])); return json(i < 0 ? {} : { n: i + 1, line: marks[i].line }) }
    if (m) { await L.turn; const f = Math.max(1, Number(m[2])); return json({ n: marks.length, head: L.head, from: f, lines: marks.slice(f - 1, f + 999).map((x) => x.line) }) }
    if (p === '/done') {
      let b = ''; for await (const c of q) b += c; const l = (JSON.parse(b).marks ?? []).map((x) => ({ ...read(x, a.pieces), line: x.trim() + '\n' })); if (!l.length || l.some((x) => !x.lot)) { r.writeHead(400, headers); return r.end('{}') }
      const t = L.turn.then(async () => { for (const x of l) { L.head = await link(L.head, x.line); marks.push(x) } return { n: marks.length, head: L.head } }); L.turn = t; return json(await t)
    }
    const file = join(folder, p === '/' ? 'index.html' : p === '/ja' ? 'ja.html' : p)
    try { const z = statSync(file); if (!z.isFile()) throw new Error(); r.writeHead(200, { ...headers, 'content-type': TYPE[extname(file)] ?? 'application/octet-stream', 'content-length': z.size }); createReadStream(file).pipe(r) } catch { r.writeHead(404, headers); r.end() }
  })
  return new Promise((resolve) => s.listen(port, '127.0.0.1', () => resolve(s)))
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { const port = Number(process.argv[4] ?? 8124); await serve(process.argv[2], process.argv[3], port); console.log(`http://127.0.0.1:${port}/`) }
