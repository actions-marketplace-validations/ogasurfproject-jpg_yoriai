// check.mjs on a made-up record (no judge is run): node integrations/erc-8183/test/check_test.mjs
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clauseOf, example, exampleStatements, questionFor, rulingOf, statementsOf } from '../../../portable/clause.mjs';
import { fileOf, fingerprint } from '../../../portable/council.mjs';
import { main } from '../check.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const tmp = mkdtempSync(join(tmpdir(), 'yoriai-erc8183-check-')), put = (f, v) => { const p = join(tmp, f); writeFileSync(p, typeof v === 'string' ? v : JSON.stringify(v, null, 1)); return p; };
const c = clauseOf(example()), s = statementsOf(exampleStatements(), c), q = questionFor(c, s), print = fingerprint(c);
// a record in the shape the ruling is made from; its answers are left out, so only the check without --ask can pass on it
const recordOf = (a, b) => JSON.stringify({ format: 'yoriai-council-v1', question_sha256: fingerprint(q), question: q, judges: c.judges, decisions: [a, b].map((d, n) => ({ item: `Q0${n + 1}`, decision: d, count: { kept: d === 'kept' ? 4 : 0, broken: d === 'broken' ? 4 : 0 }, no_vote: d ? 0 : 4 })), answers: [] }, null, 1) + '\n';
const files = (a, b) => { const raw = recordOf(a, b), ruling = fileOf(rulingOf(c, s, raw)); return { reason: '0x' + sha(ruling), cl: put('clause.json', c), st: put('statements.json', s), rec: put(`record-${a}-${b}.json`, raw), ru: put(`ruling-${a}-${b}.json`, ruling), ruling }; };

let passed = 0, failed = 0;
async function test(name, argv, code, want = []) {
  const said = []; let got; try { got = await main(argv, (l) => said.push(l)); } catch (e) { got = 2; said.push('STOP: ' + e.message); }
  const text = said.join('\n'), fine = got === code && want.every((w) => w.test(text));
  if (fine) { passed += 1; console.log('ok   ' + name); } else { failed += 1; console.log(`FAIL ${name}\n     code ${got}, wanted ${code}\n     ${text.replace(/\n/g, '\n     ')}`); }
}
const k = files('kept', 'kept'), b = files('broken', 'broken'), u = files('kept', 'broken');
await test('a ruling that fits: REASON_FOLLOWS, verdict complete', [k.reason, k.cl, k.st, k.rec, k.ru, '--clause', print, '--complete-option', 'kept', '--verdict', 'complete'], 0, [/REASON_FOLLOWS/, /verdict complete/, new RegExp(`completeOption 0x${sha('kept')}`)]);
await test('the reason without 0x is the same', [k.reason.slice(2), k.cl, k.st, k.rec, k.ru], 0, [/REASON_FOLLOWS/]);
await test('another decided option means reject', [b.reason, b.cl, b.st, b.rec, b.ru, '--complete-option', 'kept', '--verdict', 'reject'], 0, [/verdict reject/]);
await test('no decision means undecided, and the clause\'s undecided text', [u.reason, u.cl, u.st, u.rec, u.ru, '--complete-option', 'kept', '--verdict', 'undecided'], 0, [/verdict undecided/, /decision none: The two sides ask an inspector/]);
await test('a revealed verdict that does not follow from the ruling', [b.reason, b.cl, b.st, b.rec, b.ru, '--complete-option', 'kept', '--verdict', 'complete'], 1, [/REASON_DIFFERS/]);
await test('a reason that is not the hash of the ruling', [b.reason, k.cl, k.st, k.rec, k.ru], 1, [/NO   REASON is the SHA-256/, /REASON_DIFFERS/]);
await test('a ruling with another outcome written in', [sha(k.ruling.replace(/"outcome": "[^"]*"/, '"outcome": "The owner pays twice."')), k.cl, k.st, k.rec, put('lie.json', k.ruling.replace(/"outcome": "[^"]*"/, '"outcome": "The owner pays twice."'))], 1, [/NO   the ruling follows/]);
await test('a ruling of another record', [k.reason, k.cl, k.st, b.rec, k.ru], 1, [/NO   the ruling follows/]);
await test('another clause fingerprint in the terms', [k.reason, k.cl, k.st, k.rec, k.ru, '--clause', '0x' + '1'.repeat(64)], 1, [/NO   the clause is the one fixed/]);
const other = clauseOf({ ...example(), agreed: 'Something else.' });
await test('statements of another clause are refused', [k.reason, put('other.json', other), k.st, k.rec, k.ru], 2, [/another clause/]);
await test('statements that differ from those the record heard', [k.reason, k.cl, put('s2.json', { ...s, both: 'Nothing is on the wall.' }), k.rec, k.ru], 1, [/another question/]);
await test('a complete option that the clause does not have', [k.reason, k.cl, k.st, k.rec, k.ru, '--complete-option', 'done'], 2, [/no option done/]);
await test('--ask 0 asks nothing again and says so', [k.reason, k.cl, k.st, k.rec, k.ru, '--ask', '0'], 0, [/no answer of the record was asked again/]);
console.log(`\n${passed} passed, ${failed} failed`); if (failed) process.exit(1); console.log('CHECK_TEST_OK');
