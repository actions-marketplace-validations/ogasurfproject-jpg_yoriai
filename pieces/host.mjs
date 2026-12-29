// SPDX-License-Identifier: Apache-2.0
// The server's part: it hands out the recorded numbers and keeps the lists of marks (marks.mjs). It calculates no piece and decides nothing.
// A mark is a line without a name. No address, no browser and no time of a visitor is stored.
//
// The page at / is about the answer of records/pieces-1, whose numbers lie in a store of ours. The same page at /granite/F07/ is about that one of the 240
// answers of records/pieces-2: its lists and numbers are passed on from the public releases that shelf.mjs names, and every answer has a list of marks of its own.
import { DurableObject } from 'cloudflare:workers'
import A from './public/answer.json'
import C from './public/council.json'
import { MARK, link, read, start, write } from './public/marks.mjs'
import { AT, answerOf, files, judgeOf } from './public/shelf.mjs'

const JSONH = { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' }, FIXED = { 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' }, BYTES = { 'content-type': 'application/octet-stream', ...FIXED }
const PAGE = 1000, MOST = 1 << 22, MANY = new Map((C.answers ?? []).map((x) => [`${judgeOf(x)}/${x.item}`, x]))

export class Tally extends DurableObject {
  constructor (ctx, env) {
    super(ctx, env); this.recent = new Map(); this.sql = ctx.storage.sql; this.turn = Promise.resolve()
    this.sql.exec('CREATE TABLE IF NOT EXISTS marks (n INTEGER PRIMARY KEY, lot TEXT UNIQUE, line TEXT, head TEXT)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS pieces (id INTEGER PRIMARY KEY, same INTEGER, odd INTEGER, last INTEGER)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS answers (name TEXT PRIMARY KEY, n INTEGER)')          // used by the one list of lists only
  }
  // the list belongs to one answer: its number of pieces and the fingerprint of its pieces, from which the chain of marks starts
  open (pieces, leaves) {
    return this.opened ??= (async () => {
      this.pieces = pieces; this.same = new Uint32Array(pieces); this.odd = new Map()
      for (const r of this.sql.exec('SELECT id, same, odd FROM pieces')) { this.same[r.id] = r.same; if (r.odd) this.odd.set(r.id, r.odd) }
      const l = [...this.sql.exec('SELECT n, head FROM marks ORDER BY n DESC LIMIT 1')][0]; this.n = l?.n ?? 0; this.head = l?.head ?? await start(leaves)
    })()
  }
  // one after the other, because each line is chained to the one before
  async add (of, marks, who) {
    await this.open(...of); const now = Date.now(); if (now - (this.since ?? 0) > 60000) { this.since = now; this.recent.clear() }       // in memory only, for a minute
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
  async map (of) { await this.open(...of); let s = ''; for (const c of this.same) s += String.fromCharCode(Math.min(255, c)); return { counts: btoa(s), odd: [...this.odd].filter(([i, k]) => this.same[i] < 10 * k).map(([i]) => i), n: this.n, head: this.head } }
  async list (of, from) { await this.open(...of); return { n: this.n, head: this.head, from, lines: [...this.sql.exec('SELECT line FROM marks WHERE n >= ? ORDER BY n LIMIT ?', from, PAGE)].map((r) => r.line) } }
  async of (of, id) { await this.open(...of); const r = [...this.sql.exec('SELECT m.n, m.line FROM pieces p JOIN marks m ON m.n = p.last WHERE p.id = ?', id)][0]; return r ? { n: r.n, line: r.line } : {} }
  // the list of lists: how many marks each of the 240 answers has
  async saw (name, n) { this.sql.exec('INSERT INTO answers (name, n) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET n = MAX(n, excluded.n)', name, n) }
  async sums () { return Object.fromEntries([...this.sql.exec('SELECT name, n FROM answers')].map((r) => [r.name, r.n])) }
}
const stub = (env, name) => env.TALLY.get(env.TALLY.idFromName(`${MARK}:${name}`)), json = (x, status = 200, h = {}) => new Response(JSON.stringify(x), { status, headers: { ...JSONH, ...h } }), none = (s = 'not here') => new Response(s, { status: 404 })
async function kept (ctx, key, make) { const hit = await caches.default.match(key); if (hit) return hit; const r = await make(); if (r.status === 200) ctx.waitUntil(caches.default.put(key, r.clone())); return r }

// a file of the release, or a part of it, as it is there: the reader compares it with its fingerprint, not this server
async function passed (f, name, headers, at, len) {
  const r = await fetch(`${AT}${f.release}/${name}`, at === undefined ? {} : { headers: { range: `bytes=${at}-${at + len - 1}` } }); if (r.status !== (at === undefined ? 200 : 206)) return new Response('the release does not answer', { status: 502 })
  const b = await r.arrayBuffer(); return len !== undefined && b.byteLength !== len ? new Response('the release does not answer', { status: 502 }) : new Response(b, { headers })
}

// what belongs to one answer: x is null for the page at /
async function of (x, path, req, env, ctx, u) {
  const a = x ? answerOf(C, x) : A, list = [a.pieces, a.leaves_sha256], T = () => stub(env, a.leaves_sha256), v = /^v\/(n\d+)\/(\d+)-(\d+)$/.exec(path), m = /^marks\/(of\/)?(\d{1,9})$/.exec(path), here = u.origin + u.pathname
  if (v && req.method === 'GET') {
    // The page as it was until 27 December 2026 went on without end once asked to, and may still be open somewhere. It gets no more numbers here, and stops
    if (!x && !u.search && req.headers.get('sec-fetch-site') === 'same-origin') return new Response('this page is an old one, load it again', { status: 410 })
    const i = a.numbers.parts.findIndex((p) => p.name === v[1]), p = a.numbers.parts[i], at = Number(v[2]), len = Number(v[3]); if (!p || !len || len > MOST || at + len > p.bytes) return none('no such numbers')
    return kept(ctx, new Request(here), async () => {
      if (x) return passed(files(x), files(x).numbers[i].name, BYTES, at, len)
      const o = await env.NUMBERS.get(`${a.leaves_sha256.slice(0, 16)}/${p.name}`, { range: { offset: at, length: len } }); return o ? new Response(await o.arrayBuffer(), { headers: BYTES }) : none('no such numbers')
    })
  }
  if (path === 'map' && req.method === 'GET') return kept(ctx, new Request(here), async () => json(await T().map(list), 200, { 'cache-control': 'public, max-age=5' }))
  // the list from mark N on, a thousand at a time, or the newest mark of piece N
  if (m && req.method === 'GET') return json(await (m[1] ? T().of(list, Number(m[2])) : T().list(list, Math.max(1, Number(m[2])))), 200, { 'cache-control': 'no-store' })
  if (path === 'done' && req.method === 'POST') {
    if (req.headers.get('origin') !== u.origin || Number(req.headers.get('content-length') ?? 1e9) > 2000) return json({}, 403)
    let b; try { b = await req.json() } catch { b = {} }
    const l = Array.isArray(b?.marks) && b.marks.length > 0 && b.marks.length <= 16 ? b.marks.map((y) => (typeof y === 'string' ? read(y, a.pieces) : null)) : [null]; if (l.includes(null)) return json({}, 400)
    const r = await T().add(list, l, req.headers.get('cf-connecting-ip') ?? ''); if (!r) return json({}, 429)
    ctx.waitUntil(stub(env, 'all').saw(x ? `${judgeOf(x)}/${x.item}` : `${judgeOf(a.answer)}/${a.answer.item}`, r.n)); return json(r)
  }
  if (!x || (req.method !== 'GET' && req.method !== 'HEAD')) return none()
  if (path === 'answer.json') return json(a, 200, { 'cache-control': 'no-cache' })
  const f = files(x), one = { 'plan.json': f.plan, 'leaves.bin': f.leaves, 'words.json': f.words }[path]
  if (one) return kept(ctx, new Request(here), () => passed(f, one, path.endsWith('.json') ? { ...JSONH, ...FIXED } : BYTES))
  // the page itself, its programs and the signed record are the same files as at /
  const file = path === 'bundle.json' ? `judges/${x.model}.json` : path; if (!/^(|ja|(work|pieces|marks|shelf)\.mjs|js\/[\w.-]+\.js|modules\/yoriai-piece\.(mjs|wasm)|judges\/[\w.-]+\.json|check_policy\.json)$/.test(file)) return none()
  return env.ASSETS.fetch(new Request(`${u.origin}/${file}`, { method: req.method, headers: req.headers }))
}

export default {
  async fetch (req, env, ctx) {
    const u = new URL(req.url), p = u.pathname.slice(1), one = /^([a-z0-9]+)\/([A-Z]\d\d)(\/(.*))?$/.exec(p)
    if (p === 'all/map' && req.method === 'GET') return kept(ctx, new Request(u.origin + u.pathname), async () => json(await stub(env, 'all').sums(), 200, { 'cache-control': 'public, max-age=5' }))
    if (one) {
      const x = MANY.get(`${one[1]}/${one[2]}`); if (!x) return none()
      if (x.leaves_sha256 === A.leaves_sha256 || !one[3]) return Response.redirect(x.leaves_sha256 === A.leaves_sha256 ? `${u.origin}/${one[4] === 'ja' ? 'ja' : ''}${u.search}` : `${u.origin}/${p}/${u.search}`, 302)
      return of(x, one[4], req, env, ctx, u)
    }
    return of(null, p, req, env, ctx, u)
  }
}
