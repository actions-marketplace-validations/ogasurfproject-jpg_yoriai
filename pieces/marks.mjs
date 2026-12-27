// SPDX-License-Identifier: Apache-2.0
// Marks on the map. Whoever did a piece again leaves one, and it carries something that nobody has without doing a piece's work.
//
// The recorded result of a piece is public, so sending it shows nothing. A mark carries the result of the same piece for other numbers:
// the device draws a lot of 16 bytes, and the lot says which of the numbers the piece starts from change their sign, about half of them.
// Nobody has that result beforehand, and there is no shorter way to it than the piece itself, with the maker's weights. The lot stands
// in the mark, so anybody can do the same again and see whether the work was done.
//
// The marks are lines of text in the order they came. Each line is chained to the one before, so none can be changed or taken out
// without changing the head of everything after it.
import { needs } from './pieces.mjs'

export const MARK = 'yoriai-pieces-mark-v1'
const text = new TextEncoder(), hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join(''), bytes = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16))
async function sha (...parts) {
  const b = parts.map((x) => (typeof x === 'string' ? text.encode(x) : x)), all = new Uint8Array(b.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of b) { all.set(x, o); o += x.length }
  return new Uint8Array(await crypto.subtle.digest('SHA-256', all))
}
export const draw = () => hex(crypto.getRandomValues(new Uint8Array(16)))

// the numbers of one block with the signs the lot turns over: bit j of the stream belongs to number j, row after row
async function turned (seed, t, k, b) {
  const n = b.length / t.size, out = b.slice(), key = await crypto.subtle.importKey('raw', (await sha(seed, `${t.leaf}:${k}`)).slice(0, 16), 'AES-CTR', false, ['encrypt'])
  const s = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CTR', counter: new Uint8Array(16), length: 64 }, key, new Uint8Array(Math.ceil(n / 8))))
  for (let j = 0, at = t.size - 1; j < n; j++, at += t.size) out[at] ^= ((s[j >> 3] >> (j & 7)) & 1) << 7
  return out
}
// what the mark of a piece carries. R does pieces, list is the SHA-256 of leaves.bin, block and weight hand out the recorded numbers and
// the weights as in Runner.run. A piece that starts from words only (the first table) has no numbers to turn over: there the mark shows
// that its sender had the result in hand, not more.
export async function carries (R, p, list, lot, block, weight) {
  const seed = await sha(`${MARK}\n${list}\n${p.id}\n${lot}\n`), B = new Map()
  for (const { t, block: k } of needs(p).blocks) B.set(`${t.leaf}:${k}`, await turned(seed, t, k, block(t, k)))
  return hex(await sha(seed, R.run(p, (t, k) => B.get(`${t.leaf}:${k}`), weight)))
}

// ---- the list of marks: "PIECE same|different LOT RESULT"
export const write = (m) => `${m.id} ${m.same ? 'same' : 'different'} ${m.lot} ${m.result}\n`
export function read (line, pieces) {
  const m = /^(0|[1-9]\d{0,6}) (same|different) ([0-9a-f]{32}) ([0-9a-f]{64})\n?$/.exec(line)
  return m && Number(m[1]) < pieces ? { id: Number(m[1]), same: m[2] === 'same', lot: m[3], result: m[4] } : null
}
export const start = async (list) => hex(await sha(`${MARK}\n${list}\n`))
export const link = async (head, line) => hex(await sha(bytes(head), line))
