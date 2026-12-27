// SPDX-License-Identifier: Apache-2.0
// The server's part: it hands out the recorded numbers and keeps the list of marks (marks.mjs). It calculates no piece and decides nothing.
// A mark is a line without a name. No address, no browser and no time of a visitor is stored.
import { DurableObject } from 'cloudflare:workers'
import A from './public/answer.json'
import { MARK, link, read, start, write } from './public/marks.mjs'

const JSONH = { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' }, PARTS = new Map(A.numbers.parts.map((p) => [p.name, p]))
const FIXED = { 'content-type': 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' }
const PAGE = 1000

export class Tally extends DurableObject {
  constructor (ctx, env) {
    super(ctx, env); this.recent = new Map(); this.sql = ctx.storage.sql; this.turn = Promise.resolve()
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec('CREATE TABLE IF NOT EXISTS marks (n INTEGER PRIMARY KEY, lot TEXT UNIQUE, line TEXT, head TEXT)')
      this.sql.exec('CREATE TABLE IF NOT EXISTS pieces (id INTEGER PRIMARY KEY, same INTEGER, odd INTEGER, last INTEGER)')
      this.same = new Uint32Array(A.pieces); this.odd = new Map()
      for (const r of this.sql.exec('SELECT id, same, odd FROM pieces')) { this.same[r.id] = r.same; if (r.odd) this.odd.set(r.id, r.odd) }
      const l = [...this.sql.exec('SELECT n, head FROM marks ORDER BY n DESC LIMIT 1')][0]; this.n = l?.n ?? 0; this.head = l?.head ?? await start(A.leaves_sha256)
    })
  }
  // one after the other, because each line is chained to the one before
  add (marks, who) {
    const now = Date.now(); if (now - (this.since ?? 0) > 60000) { this.since = now; this.recent.clear() }       // in memory only, for a minute
    const k = (this.recent.get(who) ?? 0) + marks.length; if (k > 600) return null; this.recent.set(who, k)
    const r = this.turn.then(() => this.put(marks)); this.turn = r.catch(() => {}); return r
  }
  async put (marks) {
    let last
    for (const m of marks) {
      const had = [...this.sql.exec('SELECT n, head FROM marks WHERE lot = ?', m.lot)][0]; if (had) { last = had; continue }     // sent twice
      const line = write(m), head = await link(this.head, line), n = this.n + 1
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('INSERT INTO marks (n, lot, line, head) VALUES (?, ?, ?, ?)', n, m.lot, line, head)
        this.sql.exec('INSERT INTO pieces (id, same, odd, last) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET same = same + excluded.same, odd = odd + excluded.odd, last = excluded.last', m.id, m.same ? 1 : 0, m.same ? 0 : 1, n)
      })
      this.n = n; this.head = head; if (m.same) this.same[m.id]++; else this.odd.set(m.id, (this.odd.get(m.id) ?? 0) + 1); last = { n, head }
    }
    return last
  }
  // a piece that somebody says does not come out stays red until ten times as many say it does
  map () { let s = ''; for (const c of this.same) s += String.fromCharCode(Math.min(255, c)); return { counts: btoa(s), odd: [...this.odd].filter(([i, k]) => this.same[i] < 10 * k).map(([i]) => i), n: this.n, head: this.head } }
  list (from) { return { n: this.n, head: this.head, from, lines: [...this.sql.exec('SELECT line FROM marks WHERE n >= ? ORDER BY n LIMIT ?', from, PAGE)].map((r) => r.line) } }
  of (id) { const r = [...this.sql.exec('SELECT m.n, m.line FROM pieces p JOIN marks m ON m.n = p.last WHERE p.id = ?', id)][0]; return r ? { n: r.n, line: r.line } : {} }
}
const tally = (env) => env.TALLY.get(env.TALLY.idFromName(`${MARK}:${A.leaves_sha256}`)), json = (x, status = 200, h = {}) => new Response(JSON.stringify(x), { status, headers: { ...JSONH, ...h } })

export default {
  async fetch (req, env, ctx) {
    const u = new URL(req.url), v = /^\/v\/(n\d+)\/(\d+)-(\d+)$/.exec(u.pathname), m = /^\/marks\/(of\/)?(\d{1,9})$/.exec(u.pathname)
    if (v && req.method === 'GET') {
      // The page as it was until 27 December 2026 went on without end once asked to, and may still be open somewhere. It gets no more numbers here, and stops
      if (!u.search && req.headers.get('sec-fetch-site') === 'same-origin') return new Response('this page is an old one, load it again', { status: 410 })
      const p = PARTS.get(v[1]), at = Number(v[2]), len = Number(v[3]); if (!p || !len || len > 1 << 22 || at + len > p.bytes) return new Response('no such numbers', { status: 404 })
      const key = new Request(u.origin + u.pathname), hit = await caches.default.match(key); if (hit) return hit
      const o = await env.NUMBERS.get(`${A.leaves_sha256.slice(0, 16)}/${p.name}`, { range: { offset: at, length: len } }); if (!o) return new Response('no such numbers', { status: 404 })
      const r = new Response(await o.arrayBuffer(), { headers: FIXED }); ctx.waitUntil(caches.default.put(key, r.clone())); return r
    }
    if (u.pathname === '/map' && req.method === 'GET') {
      const key = new Request(u.origin + '/map'), hit = await caches.default.match(key); if (hit) return hit
      const r = json(await tally(env).map(), 200, { 'cache-control': 'public, max-age=5' }); ctx.waitUntil(caches.default.put(key, r.clone())); return r
    }
    // the list from mark N on, a thousand at a time, or the newest mark of piece N
    if (m && req.method === 'GET') return json(await (m[1] ? tally(env).of(Number(m[2])) : tally(env).list(Math.max(1, Number(m[2])))), 200, { 'cache-control': 'no-store' })
    if (u.pathname === '/done' && req.method === 'POST') {
      if (req.headers.get('origin') !== u.origin || Number(req.headers.get('content-length') ?? 1e9) > 2000) return json({}, 403)
      let b; try { b = await req.json() } catch { b = {} }
      const l = Array.isArray(b?.marks) && b.marks.length > 0 && b.marks.length <= 16 ? b.marks.map((x) => (typeof x === 'string' ? read(x, A.pieces) : null)) : [null]; if (l.includes(null)) return json({}, 400)
      const r = await tally(env).add(l, req.headers.get('cf-connecting-ip') ?? ''); return r ? json(r) : json({}, 429)
    }
    return new Response('not here', { status: 404 })
  }
}
