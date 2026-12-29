// Counts the records of this folder against the right answers, which were fixed before the run (PLAN.md): node records/council-1/count.mjs [--check|--write]
// --check compares with results.json. For following 60 the right answers are those of datasets/following-60-en/sealed.json, which a program computed.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measure } from '../../js/measure.js';
import { fileOf, recordOf } from '../../portable/council.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), read = (f) => readFileSync(join(HERE, f), 'utf8'), sha = (b) => createHash('sha256').update(b).digest('hex');
const plan = (s) => Object.fromEntries([['kept', /kept for ([^;]*);/], ['broken', /broken for ([^.]*)\./]].flatMap(([v, re]) => re.exec(s)[1].match(/Q\d\d/g).map((q) => [q, v])));
const GOLD = { 'disputes.json': () => plan(read('PLAN.md').replace(/\s+/g, ' ')), 'following60-record.json': () => Object.fromEntries(JSON.parse(readFileSync(join(HERE, '../../datasets/following-60-en/sealed.json'), 'utf8')).items.map((i) => [i.id, i.gold])) };

function count (file) {
  const raw = read(file), r = JSON.parse(raw), gold = GOLD[file](), items = r.question.items.map((i) => i.id), judges = r.judges.map((j) => j.name), by = new Map(r.answers.map((a) => [`${a.judge} ${a.item} ${a.options}`, a]));
  if (fileOf(recordOf(r.question, r.judges, new Map(r.answers.map((a) => [`${a.judge} ${a.item} ${a.options === 'turned' ? 1 : 0}`, a])))) !== raw) throw new Error(`${file} is not what its own answers make`);
  if (String(Object.keys(gold).sort()) !== String([...items].sort())) throw new Error(`${file}: the right answers are about other items`);
  // what the same answers give when every judge is believed the first time, with the options in one order only
  const once = (turn) => { let decided = 0, right = 0; for (const q of items) { const v = judges.map((j) => { const a = by.get(`${j} ${q} ${turn}`); return a.finish_reason === 'stop' ? JSON.parse(a.content).vote : null; }), k = Object.keys(r.question.options).find((o) => 2 * v.filter((x) => x === o).length > judges.length); if (k) { decided++; right += k === gold[q]; } } return { decided, right, wrong: decided - right }; };
  const d = r.decisions.filter((x) => x.decision), right = d.filter((x) => x.decision === gold[x.item]).length, m = measure({ options: Object.keys(r.question.options), votes: r.votes });
  return { record_sha256: sha(raw), items: items.length, council: { decided: d.length, right, wrong: d.length - right, not_decided: items.length - d.length }, asked_once: { 'as listed': once('as listed'), turned: once('turned') },
    judges: Object.fromEntries(judges.map((j) => { const v = items.map((q) => [q, r.votes[j][q]]); return [j, { right: v.filter(([q, x]) => x === gold[q]).length, wrong: v.filter(([q, x]) => x !== null && x !== gold[q]).length, no_vote: v.filter(([, x]) => x === null).length }]; })), effective_voters: m.effective_voters };
}
const now = JSON.stringify(Object.fromEntries(Object.keys(GOLD).filter((f) => existsSync(join(HERE, f))).map((f) => [f, count(f)])), null, 1) + '\n', mode = process.argv[2];
if (mode === '--write') writeFileSync(join(HERE, 'results.json'), now);
else if (mode === '--check') { if (now !== read('results.json')) { console.log('COUNCIL_1_DIFFERS results.json is not what the records give'); process.exit(1); } } else console.log(now);
console.log('COUNCIL_1_COUNTED');
