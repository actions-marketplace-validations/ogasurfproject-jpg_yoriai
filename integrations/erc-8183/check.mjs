// SPDX-License-Identifier: Apache-2.0
// Does the reason of an ERC-8183 job that YoriaiEvaluator settled fit the clause, the statements, the record and the ruling? Anyone can
// run this; it needs no key, no account and no network.
//
//   node integrations/erc-8183/check.mjs REASON CLAUSE.json STATEMENTS.json RECORD.json RULING.json
//        [--clause FINGERPRINT]       the clause fingerprint fixed in the evaluator's terms
//        [--complete-option ID]       the option whose ruling means complete (its SHA-256 is completeOption in the terms)
//        [--verdict complete|reject|undecided]   what the two sides revealed
//        [--ask N|all] [--dir FOLDER] [--threads N]   ask N answers of the record again (or all): this needs the judges, about 10 GB
//
// Without --ask it checks that the ruling follows from the clause, the statements and the record, and that REASON is its SHA-256: it does
// not ask the judges again, so the answers in the record may be made up. With --ask all every answer is asked again, as
// `node portable/clause.mjs --check` does.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clauseOf, main as clause, rulingOf, statementsOf } from '../../portable/clause.mjs';
import { fileOf, fingerprint, parsed } from '../../portable/council.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex'), need = (x, why) => { if (!x) throw new Error(why); };
const digits = (v, what) => { need(typeof v === 'string' && /^(0x)?[0-9a-fA-F]{64}$/.test(v), `${what} needs 64 hex digits, with or without 0x`); return v.replace(/^0x/, '').toLowerCase(); };
const utf8 = (f) => { const b = readFileSync(f), t = b.toString('utf8'); need(Buffer.from(t, 'utf8').equals(b), `${f} is not UTF-8`); return t; };

/// What the two sides should reveal for this ruling: complete, reject or undecided.
export const verdictOf = (decision, completeOption) => (decision === null ? 'undecided' : decision === completeOption ? 'complete' : 'reject');

export async function main(argv, say = console.log) {
  const a = [...argv], arg = (k) => { const i = a.indexOf(k); if (i < 0) return undefined; const [, x] = a.splice(i, 2); need(x !== undefined, `${k} needs a value`); return x; };
  const o = { clause: arg('--clause'), option: arg('--complete-option'), verdict: arg('--verdict'), ask: arg('--ask'), dir: arg('--dir'), threads: arg('--threads') }, odd = a.find((x) => x.startsWith('--')); need(!odd, `${odd} is not an option`);
  need(a.length === 5, 'usage: check.mjs REASON CLAUSE.json STATEMENTS.json RECORD.json RULING.json [--clause FINGERPRINT] [--complete-option ID] [--verdict complete|reject|undecided] [--ask N|all]');
  need(o.verdict === undefined || ['complete', 'reject', 'undecided'].includes(o.verdict), '--verdict is complete, reject or undecided'); need(o.ask === undefined || /^(\d{1,6}|all)$/.test(o.ask), '--ask needs a whole number, or all');
  const [reasonArg, cf, sf, rf, gf] = a, reason = digits(reasonArg, 'REASON'), c = clauseOf(parsed(utf8(cf), cf)), s = statementsOf(parsed(utf8(sf), sf), c), record = utf8(rf), ruling = utf8(gf);
  const lines = [], bad = (l) => { lines.push('NO   ' + l); }, good = (l) => lines.push('ok   ' + l);
  const print = fingerprint(c); if (o.clause !== undefined) (digits(o.clause, '--clause') === print ? good : bad)(`the clause is the one fixed in the terms: ${print}`); else lines.push(`     clause ${print} (pass --clause to compare it with the terms)`);
  (sha(ruling) === reason ? good : bad)(`REASON is the SHA-256 of the ruling file: ${sha(ruling)}`);
  try { (fileOf(rulingOf(c, s, record)) === ruling ? good : bad)('the ruling follows from the clause, the statements and the record, byte for byte'); } catch (e) { bad(e.message); }
  const decision = JSON.parse(ruling).decision ?? null; lines.push(`     decision ${decision ?? 'none'}: ${decision === null ? c.undecided : c.outcomes[decision] ?? '?'}`);
  if (o.option !== undefined) {
    need(Object.keys(c.options).includes(o.option), `--complete-option: the clause has no option ${o.option}; it has ${Object.keys(c.options).join(', ')}`);
    const v = verdictOf(decision, o.option); lines.push(`     completeOption 0x${sha(o.option)}`); lines.push(`     verdict ${v}`);
    if (o.verdict !== undefined) (o.verdict === v ? good : bad)(`the revealed verdict ${o.verdict} is the one that follows from the ruling`);
  } else if (o.verdict !== undefined) bad('--verdict needs --complete-option to be compared');
  let asked = 'none';
  if (o.ask !== undefined && o.ask !== '0') {
    const heard = [], code = await clause(['--check', gf, cf, sf, rf, '--draw', o.ask, ...(o.dir ? ['--dir', o.dir] : []), ...(o.threads ? ['--threads', o.threads] : [])], 'check.mjs', (l) => heard.push(l));
    const last = heard.join('\n'), all = /RULING_CHECKED/.test(last); asked = all ? 'all' : o.ask; (code === 0 ? good : bad)(code === 0 ? `the answers of the record asked again here: ${all ? 'all' : o.ask}` : 'asked again, the record does not hold');
  }
  for (const l of lines) say(l);
  const failed = lines.some((l) => l.startsWith('NO'));
  say(failed ? 'REASON_DIFFERS' : asked === 'all' ? 'REASON_CHECKED the reason fits, and every answer of the record was asked again here' : `REASON_FOLLOWS the reason fits the ruling, and the ruling follows from the record; ${asked === 'none' ? 'no answer of the record was asked again here' : `${asked} answers were asked again here`}, so the others may be made up`);
  return failed ? 1 : 0;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error('STOP: ' + e.message); process.exit(2); });
