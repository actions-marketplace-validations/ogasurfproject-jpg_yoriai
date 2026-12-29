// SPDX-License-Identifier: Apache-2.0
// Pieces of any of the 240 answers behind the number of records/chain-1, done on this computer without a model's file:
//
//   node pieces/any.mjs [N]                 N pieces (5 when N is not given), each of an answer drawn here from the 240
//        [--of JUDGE[/QUESTION]]            only answers of this judge, or only this one: granite, granite/F07
//        [--dir FOLDER]                     where fetched records are kept
//
// records/pieces-2/council.json names every answer, the list of its pieces and the fingerprint of all numbers between its steps; four kinds of machine
// wrote the same. The lists and the numbers, some 260 GB, are files of public releases (shelf.mjs says where, numbers.mjs puts them there). A piece takes the part it needs of
// them, compared with its fingerprints, and its weights from the maker's page. For each answer the signed record is checked first, and that it speaks of
// this answer. Whoever keeps the files cannot know beforehand which piece is looked at. Nothing is sent. In the npm package: `npx yoriai pieces --any`.
import { createHash, randomInt } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Runner, layout } from './pieces.mjs'
import { nameOf, reach, signed } from './remote.mjs'
import { AT, answerOf, files } from './shelf.mjs'

const HERE = dirname(fileURLToPath(import.meta.url)), sha = (b) => createHash('sha256').update(b).digest('hex')
export const LIST = join(HERE, '../records/pieces-2/council.json')

// An answer of council.json as remote.mjs reads one, with its list of pieces from the release or from FOLDER
export async function answer (c, x, { at = AT, keep }) {
  const f = files(x), a = answerOf(c, x); a.numbers.parts.forEach((p, i) => { p.name = `${f.release}/${f.numbers[i].name}` })
  const file = async (name, want) => {
    const here = join(keep, want.slice(0, 16) + '-' + name); if (existsSync(here)) { const b = readFileSync(here); if (sha(b) === want) return b }
    for (let k = 1; ; k++) {
      try { const r = await fetch(`${at}${f.release}/${name}`); if (!r.ok) throw new Error(`HTTP ${r.status}`); const b = Buffer.from(await r.arrayBuffer()); if (sha(b) !== want) throw new Error('not the file that council.json names'); mkdirSync(keep, { recursive: true }); writeFileSync(here, b); return b } catch (e) {
        if (k > 5) throw new Error(`${name}: ${e.message}`); await new Promise((ok) => setTimeout(ok, 1000 * k * k))
      }
    }
  }
  const text = await file(f.plan, x.plan_sha256), leaves = await file(f.leaves, x.leaves_sha256), plan = layout(JSON.parse(text))
  if (plan.leaves !== x.pieces || leaves.length !== 32 * x.pieces) throw new Error('the list of pieces has another length')
  return { a, plan, leaves }
}

export async function main (argv, cmd = 'node pieces/any.mjs') {
  const v = [...argv], arg = (k) => { const i = v.indexOf(k); if (i < 0) return undefined; const [, x] = v.splice(i, 2); if (x === undefined) throw new Error(`${k} needs a value`); return x }
  const at = arg('--at') ?? AT, keep = resolve(arg('--dir') ?? join(homedir(), '.cache', 'yoriai')), list = arg('--list'), of = arg('--of'), N = Number(v[0] ?? 5); if (v.length > 1 || !Number.isInteger(N) || N < 1) throw new Error(`usage: ${cmd} [N] [--of JUDGE[/QUESTION]] [--dir FOLDER]`)
  const c = JSON.parse(readFileSync(list ?? LIST)), [judge, item] = (of ?? '').split('/'), from = c.answers.filter((x) => x.model.startsWith(judge.toLowerCase()) && (!item || x.item === item.toUpperCase())); if (!from.length) throw new Error(`no answer ${of}; the judges are ${Object.keys(c.models).join(', ')}, the questions ${c.answers[0].item} to ${c.answers.at(-1).item}`)
  const R = new Runner(await (await import('./modules/yoriai-piece.mjs')).default()), all = from.reduce((s, x) => s + x.pieces, 0), seen = new Map(); let done = 0
  console.log(`${from.length} answer${from.length > 1 ? 's' : ''} in ${all} pieces; ${Math.min(N, all)} of them, drawn on this computer`)
  const ids = new Set(); while (ids.size < Math.min(N, all)) ids.add(randomInt(all))        // every piece of every answer is as likely as any other
  for (let id of ids) {
    const x = from.find((y) => id < y.pieces || (id -= y.pieces, false)), key = `${x.model} ${x.item}`
    if (!seen.has(key)) {
      const y = await answer(c, x, { at, keep }), s = await signed(y.a, y.plan, keep); if (!s && !list) throw new Error('the signed record of this answer is not among the pinned ones')
      seen.set(key, { ...reach(y.a, y.plan, y.leaves, R, (p, place) => [at + p.name, place], 1 << 25), s })
      console.log(`\n${key}${s ? `, signed inside a locked machine after Bitcoin block ${s.height}:\n  ${s.words.replace(/\s+/g, ' ')}` : ''}`)
    }
    const p = await seen.get(key).fetched(id), ok = p.same(); if (ok) done++
    console.log(`${key}, piece ${id} (${nameOf(p.p)}): ${ok ? 'the same bits' : 'DIFFERENT'}, ${p.took}`)
  }
  console.log(`\n${done === ids.size ? 'PIECES_SAME' : 'PIECES_DIFFER'} ${done} of ${ids.size}, from ${seen.size} answer${seen.size > 1 ? 's' : ''}`); return done === ids.size ? 0 : 1
}

if (process.argv[1] && existsSync(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error('STOP: ' + e.message); process.exit(2) })
