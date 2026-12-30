// SPDX-License-Identifier: Apache-2.0
// The step behind council/action.yml: puts a question to the council of ../COUNCIL.md on the machine of the job, writes the question and
// the record, the outputs and the job summary, and says whether the job passes. The inputs come as YORIAI_* variables, never as a command line.
// It ends with 0 once the outputs are written; the next step of the action fails the job, so that the outputs stay readable.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { fingerprint, judgesOf, main as council, parsed, questionOf } from '../portable/council.mjs'
import { fromParts, tableOf } from '../portable/council_issue.mjs'

const env = (k) => (process.env[`YORIAI_${k}`] ?? '').replaceAll('\r\n', '\n'), need = (x, why) => { if (!x) throw new Error(why) }, line = (s) => String(s).replace(/[\r\n]+/g, ' ')
const output = (o) => { const t = Object.entries(o).map(([k, v]) => `${k}=${line(v)}\n`).join(''); process.env.GITHUB_OUTPUT ? appendFileSync(process.env.GITHUB_OUTPUT, t) : process.stdout.write(t) }
// a line that begins with :: is a command to GitHub; the question and what the judges print are only text
export const plain = (say) => (t) => say(String(t).replace(/^([ \t]*):(?=:)/gm, '$1: '))
const summary = (t) => (process.env.GITHUB_STEP_SUMMARY ? appendFileSync(process.env.GITHUB_STEP_SUMMARY, t + '\n') : console.log(t))

export function question () {
  const file = env('QUESTION_FILE').trim(), typed = ['QUESTION', 'HOW_TO_JUDGE', 'OPTIONS', 'ITEMS', 'ITEMS_FILE'].filter((k) => env(k).trim())
  if (file) { need(!typed.length, `question-file is a whole question; leave out ${typed.map((k) => k.toLowerCase().replaceAll('_', '-')).join(', ')}`); return questionOf(parsed(readFileSync(file, 'utf8'), file)) }
  need(env('QUESTION').trim() && env('OPTIONS').trim(), 'give question-file, or question, options and items'); need(!!env('ITEMS').trim() !== !!env('ITEMS_FILE').trim(), 'give either items or items-file')
  return fromParts({ question: env('QUESTION').trim(), purpose: env('HOW_TO_JUDGE').trim(), options: env('OPTIONS'), items: env('ITEMS').trim() ? env('ITEMS') : readFileSync(env('ITEMS_FILE').trim(), 'utf8').replaceAll('\r\n', '\n') }, 60)
}

export async function run (say = console.log) {
  say = plain(say); const q = question(), only = env('JUDGES').split(',').map((s) => s.trim()).filter(Boolean), list = env('JUDGE_LIST').trim() || undefined
  const judges = judgesOf({ only: only.length ? only : undefined, file: list }), pass = env('PASS_WHEN').trim(), expect = env('EXPECT').trim(), out = resolve(env('OUT').trim() || 'yoriai-council'), cache = env('CACHE_DIR').trim(), dir = resolve(cache || join(process.env.RUNNER_TEMP || tmpdir(), 'yoriai-council-work'))
  need(!pass || pass in q.options && Object.hasOwn(q.options, pass), `pass-when has to be one of the options: ${Object.keys(q.options).join(', ')}`); need(!expect || /^[0-9a-f]{64}$/.test(expect), 'expect needs the 64 digits of a fingerprint')
  mkdirSync(out, { recursive: true }); mkdirSync(dir, { recursive: true }); const at = (f) => join(out, f), more = ['--dir', dir, ...(list ? ['--judges', list] : [])]
  writeFileSync(at('question.json'), JSON.stringify(q, null, 1) + '\n'); say(`question ${fingerprint(q)}`)
  // one judge after the other, and its weights are gone before the next ones come: a hosted machine has little room
  const parts = []; for (const j of judges) { const part = join(dir, `part-${j.name}.json`), was = existsSync(join(dir, j.sha256.slice(0, 16) + '.gguf')); need(await council(['part', j.name, at('question.json'), part, ...more], 'council', say) === 0, `${j.name} did not come to an end`); parts.push(part); if (!cache && !was) rmSync(join(dir, j.sha256.slice(0, 16) + '.gguf'), { force: true }) }
  need(await council(['join', at('question.json'), ...parts, '--only', judges.map((j) => j.name).join(','), '--out', at('record.json'), ...more], 'council', say) === 0, 'the parts did not make a record')
  const raw = readFileSync(at('record.json'), 'utf8'), r = JSON.parse(raw), print = createHash('sha256').update(raw).digest('hex'), decided = Object.fromEntries(r.decisions.map((d) => [d.item, d.decision]))
  const other = pass ? r.decisions.filter((d) => d.decision !== pass) : [], why = expect && print !== expect ? `the record is ${print}, not the expected ${expect}` : other.length ? `${other.length} of ${r.decisions.length} not decided as ${pass}: ${other.slice(0, 10).map((d) => `${d.item} ${d.decision ?? 'no decision'}`).join(', ')}` : ''
  const again = `npx yoriai council question.json${only.length ? ` --only ${judges.map((j) => j.name).join(',')}` : ''}${list ? ` --judges ${list === 'larger' ? list : 'LIST.json'}` : ''} --expect ${print}`
  summary(['### YORIAI council', '', ...tableOf(r), '', `${r.judges.length} open judge${r.judges.length > 1 ? 's' : ''}, each asked twice, the second time with the options turned. An option is decided when more than half of all judges voted for it. They are small models and err; the record has every answer and its reason.`, '',
    'Whoever puts the same question to the same judges, on any computer, gets the same record. To count again, with `question.json` of this job:', '', '```', again, '```', ...(why ? ['', `**Not passed:** ${why}`] : [])].join('\n'))
  output({ passed: !why, why, decision: r.decisions.length === 1 ? r.decisions[0].decision ?? 'none' : '', decisions: JSON.stringify(decided), fingerprint: print, 'question-sha256': r.question_sha256, record: at('record.json'), question: at('question.json') }); return !why
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run().then((ok) => console.log(ok ? 'COUNCIL_ACTION_PASSED' : 'COUNCIL_ACTION_NOT_PASSED'), (e) => { output({ passed: false, why: e.message }); console.error('STOP: ' + e.message) })
