// SPDX-License-Identifier: Apache-2.0
// The same signed answers, once under Google's word for which program ran and once under Intel's: checked and compared here.
//
//   node portable/vouchers.mjs [QUESTION ...]            check both records and compare every answer; show these ones
//        [--dir FOLDER]
//   node portable/vouchers.mjs pins --check | --write    two_vouchers.json against the files of this repository
//
// Two boots of one image answered the same 180 questions. Google's service signed the token that names the image in one, Intel
// Trust Authority signed it in the other. The records are read with js/attested_judge.js, each token against the root certificate
// of the company that signed it, and then the requests, texts, tokens and the SHA-256 of all logits are compared. A file is used only
// when its size and SHA-256 are the ones pinned in two_vouchers.json. No model is needed. In the npm package this is `npx yoriai vouchers`.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBundle } from '../js/attested_judge.js';
import { pinned } from './repeat.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = dirname(HERE), PINS = join(HERE, 'two_vouchers.json');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const COMPANY = { google: 'Google', intel: 'Intel' }, PARTS = ['request', 'text', 'tokens', 'numbers'];
export const pins = () => JSON.parse(readFileSync(PINS, 'utf8'));

// {question: {request, text, tokens, numbers, shown}} of a bundle whose check has passed. The check has held the bytes against the signed hashes.
export function answersOf(bundle) {
  const ex = new Map(bundle.exchanges.map((e) => [e.seq, e])), out = new Map();
  for (const r of bundle.records) {
    if (r.kind !== 'answer') continue;
    if (r.body.output_sha256 === null) { out.set(r.body.item, null); continue; }
    const j = JSON.parse(Buffer.from(ex.get(r.seq).response_b64, 'base64'));
    out.set(r.body.item, { request: r.body.request_sha256, text: r.body.output_sha256, tokens: j.portable.tokens.join(), numbers: j.portable.logits_sha256, shown: j.choices[0].message.content });
  }
  return out;
}

// Two sets of answers: for how many questions each part is the same, and the questions where something is not, or an answer is missing.
export function differences(a, b) {
  const items = [...a.keys()];
  if (items.join() !== [...b.keys()].join()) throw new Error('the two boots did not get the same questions in the same order');
  const held = items.filter((q) => a.get(q) && b.get(q)), same = Object.fromEntries(PARTS.map((p) => [p, held.filter((q) => a.get(q)[p] === b.get(q)[p]).length]));
  return { questions: items.length, same, different: items.filter((q) => !a.get(q) || !b.get(q) || PARTS.some((p) => a.get(q)[p] !== b.get(q)[p])) };
}

const rootOf = (pem) => sha(Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64'));

// The two bundles under the policy, as parsed JSON: what each says, and how many answers are the same.
export async function compare(bundles, policy) {
  const boots = {}, got = {};
  for (const who of Object.keys(COMPANY)) {
    const v = await checkBundle(bundles[who], policy);
    if (v.verdict !== 'VERIFIED') throw new Error(`the record under ${COMPANY[who]}'s word does not check: ${v.checks.filter(([, s]) => s === 'fail').map(([n, , d]) => `${n}: ${d}`).join('; ')}`);
    if (v.facts.token.from !== who) throw new Error(`the token of the record under ${COMPANY[who]}'s word is ${COMPANY[v.facts.token.from]}'s`);
    boots[who] = { boot: v.facts.boot, image: v.facts.token.image_digest, signed_at: v.facts.token.iat, weights: v.facts.weights, root: rootOf((who === 'intel' ? policy.ita : policy.enclave).root_pem) };
    got[who] = answersOf(bundles[who]);
  }
  const { google, intel } = boots, a = got.google, b = got.intel;
  if (google.image !== intel.image || google.boot === intel.boot || google.weights.sha256 !== intel.weights.sha256) throw new Error('these are not two boots of one image with one model');
  return { boots, ...differences(a, b), answers: got };
}

const made = (P) => {
  const pin = ({ path }) => { const b = readFileSync(join(ROOT, path)); return { path, size: b.length, sha256: sha(b) }; };
  return JSON.stringify({ ...P, policy: pin(P.policy), bundles: { google: pin(P.bundles.google), intel: pin(P.bundles.intel) } }, null, 1) + '\n';
};

export async function main(argv, cmd = 'node portable/vouchers.mjs', say = console.log) {
  const a = [...argv], i = a.indexOf('--dir'), dir = resolve(i < 0 ? join(homedir(), '.cache', 'yoriai') : a.splice(i, 2)[1] ?? (() => { throw new Error('--dir needs a value'); })());
  const P = pins();
  if (a[0] === 'pins') {
    if (a[1] === '--write') writeFileSync(PINS, made(P));
    else if (made(P) !== readFileSync(PINS, 'utf8')) { say('TWO_VOUCHERS_PINS_DIFFER two_vouchers.json is not what the files of this repository make'); return 1; }
    say('TWO_VOUCHERS_PINNED');
    return 0;
  }
  const bad = a.find((x) => x.startsWith('--'));
  if (bad) throw new Error(`${bad} is not an option`);
  const read = async (p) => JSON.parse((await pinned(p, P.base, dir, say))[1]);
  const r = await compare({ google: await read(P.bundles.google), intel: await read(P.bundles.intel) }, await read(P.policy));
  const show = a.map((q) => q.toUpperCase()), none = show.find((q) => !r.answers.google.has(q));
  if (none) throw new Error(`no question ${none}; there are ${[...r.answers.google.keys()][0]} to ${[...r.answers.google.keys()].at(-1)}`);
  say(`One program ran in two locked machines, with the same model (${P.title}) and the same ${r.questions} questions.\n`);
  for (const who of Object.keys(COMPANY)) say(`  ${COMPANY[who].padEnd(6)} signed, on ${new Date(r.boots[who].signed_at * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC, that this program ran: ${r.boots[who].image.slice(0, 23)}…\n         the signature leads to ${COMPANY[who]}'s root certificate (SHA-256 ${r.boots[who].root.slice(0, 16)}…), and all records of this boot check`);
  for (const q of show) for (const who of Object.keys(COMPANY)) { const x = r.answers[who].get(q); say(`\n  ${q}, under ${COMPANY[who]}'s word: ${x ? `${x.shown}\n      all numbers its words were chosen from: ${x.numbers}` : 'no answer'}`); }
  say(`\n  the same in both: ${r.same.request} requests, ${r.same.text} texts, ${r.same.tokens} lists of tokens, and for ${r.same.numbers} answers every bit of the numbers the words were chosen from`);
  if (r.different.length) say(`  NOT the same: ${r.different.join(', ')}`);
  if (!show.length) say(`\n  to see one answer under both: ${cmd} F20`);
  const n = r.questions - r.different.length;
  say(`\n${r.different.length ? 'TWO_VOUCHERS_DIFFER' : 'TWO_VOUCHERS_SAME'} ${n} of ${r.questions}`);
  return r.different.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error('STOP: ' + e.message); process.exit(2); });
}
