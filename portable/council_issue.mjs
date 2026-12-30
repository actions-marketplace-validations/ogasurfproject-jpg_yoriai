// SPDX-License-Identifier: Apache-2.0
// A question to the council from a GitHub issue, for people who have no computer that holds four models (council-issue.yml).
//
//   node portable/council_issue.mjs question BODY.txt QUESTION.json     the question file from the text of an issue made with the form
//   node portable/council_issue.mjs answer RECORD.json RUN_URL          the comment that answers it, as Markdown
//
// Anybody may write an issue, so its text is only ever read as data. The answer is made from the record alone, and carries nothing
// that a stranger or a model wrote: ids, counts and hashes. The judges' reasons are in the record.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { questionOf } from './council.mjs';

const FIELDS = { 'Question': 'question', 'How to judge': 'purpose', 'Options': 'options', 'Items': 'items' };

// A question from its parts as people type them: an option on each line, an id, a colon and what it means; the items with a line of --- between them.
export function fromParts(got, most) {
  const options = got.options.split('\n').filter((l) => l.trim()).map((l) => { const m = /^([a-z][a-z0-9_]{0,31})[ \t]*:(.*)$/.exec(l.trim()); if (!m || !m[2].trim()) throw new Error('an option is one line: a short id in small letters, a colon, and what it means'); return [m[1], m[2].trim()]; });
  if (new Set(options.map(([k]) => k)).size !== options.length) throw new Error('an option id is there twice');
  const items = got.items.split(/\n[ \t]*-{3,}[ \t]*\n/).map((s) => s.trim()).filter(Boolean); if (items.length > most) throw new Error(`at most ${most} items at a time`);
  return questionOf({ format: 'yoriai-council-question-v1', question: got.question, purpose: got.purpose, options: Object.fromEntries(options), items: items.map((t, n) => ({ id: `Q${String(n + 1).padStart(2, '0')}`, text: t })) });
}

// GitHub writes an issue form as "### Label", an empty line and what was typed; an empty field as "_No response_".
export function fromIssue(body) {
  const got = {}, text = body.replaceAll('\r\n', '\n').replaceAll('\r', '\n'), at = Object.keys(FIELDS).map((k) => { const m = [...text.matchAll(new RegExp(`(?:^|\\n)### ${k}\\n\\n`, 'g'))]; if (!m.length) throw new Error(`the issue has no part "${k}"; please use the form`); return { k, from: m[0].index, to: m[0].index + m[0][0].length }; });
  if (at.some((x, i) => i && x.from < at[i - 1].to)) throw new Error('the parts of the form are not in their order');
  const end = text.lastIndexOf('\n### Before you send it\n');        // the box that was ticked comes last
  at.forEach((x, i) => { const v = text.slice(x.to, at[i + 1]?.from ?? (end > x.to ? end : undefined)).trim(); got[FIELDS[x.k]] = v === '_No response_' ? '' : v; });
  return fromParts(got, 20);
}

const id = (x) => { if (!/^[A-Za-z0-9_.-]{1,64}$/.test(x)) throw new Error('not an id'); return '`' + x + '`'; }, n = (x) => { if (!Number.isInteger(x)) throw new Error('not a number'); return String(x); };
// The decisions of a record as a Markdown table: ids and counts, nothing that somebody wrote.
export function tableOf(r) {
  const o = Object.keys(r.question.options);
  return [`| Item | Decision | ${o.map(id).join(' | ')} | no vote |`, `|---|---|${o.map(() => '---|').join('')}---|`,
    ...r.decisions.map((d) => `| ${id(d.item)} | ${d.decision === null ? 'no decision' : `**${id(d.decision)}**`} | ${o.map((k) => n(d.count[k])).join(' | ')} | ${n(d.no_vote)} |`)];
}
export function answerOf(raw, url) {
  const r = JSON.parse(raw), print = createHash('sha256').update(raw).digest('hex');
  const sha64 = (x) => { if (!/^[0-9a-f]{64}$/.test(x)) throw new Error('not a fingerprint'); return x; };
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/.test(url)) throw new Error('not the address of a run');
  return [`${n(r.judges.length)} open judges answered, each without seeing the others, and each asked twice with the options turned the second time.`, '',
    ...tableOf(r), '',
    `An option is decided when more than half of all judges voted for it. The judges are small models and err: ${r.judges.map((j) => id(j.name)).join(', ')}.`, '',
    'The fingerprint of the record:', '', '```', print, '```', '', 'The fingerprint of the question that was asked:', '', '```', sha64(r.question_sha256), '```', '',
    `The record, with every answer and its reason, is the file \`record\` of [this run](${url}). Do not believe us: save its \`question.json\` and count again. What was asked is in that file, also if the text of this issue is changed later. Whoever puts the same question to the same judges gets the same fingerprint ([how](https://github.com/ogasurfproject-jpg/yoriai/blob/main/COUNCIL.md)).`, ''].join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, a, b] = process.argv.slice(2);
  try {
    if (cmd === 'question' && b) { writeFileSync(b, JSON.stringify(fromIssue(readFileSync(a, 'utf8')), null, 1) + '\n'); console.log('QUESTION_READ'); }
    else if (cmd === 'answer' && b) process.stdout.write(answerOf(readFileSync(a, 'utf8'), b));
    else throw new Error('usage: council_issue.mjs question BODY.txt QUESTION.json | answer RECORD.json RUN_URL');
  } catch (e) { console.error('STOP: ' + e.message); process.exit(1); }
}
