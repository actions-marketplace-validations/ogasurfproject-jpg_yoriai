// The action's step with three models of random numbers, which take a second each: node council/action_test.mjs
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { main } from '../portable/council.mjs'
import { tiny } from '../pieces/tiny.mjs'
import { question, run } from './run.mjs'

const hold = (x, what) => { if (!x) { console.error('COUNCIL_ACTION_TEST_FAILED ' + what); process.exit(1) } }, sha = (b) => createHash('sha256').update(b).digest('hex'), tmp = mkdtempSync(join(tmpdir(), 'yoriai-action-')), at = (f) => join(tmp, f)
const set = (o) => { for (const k of Object.keys(process.env)) if (k.startsWith('YORIAI_')) delete process.env[k]; for (const [k, v] of Object.entries(o)) process.env['YORIAI_' + k] = v }, got = () => Object.fromEntries(readFileSync(at('output'), 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
const refused = (o, why) => { set(o); try { question() } catch (e) { return why.test(e.message) } return false }, Q = { QUESTION: 'Kept?', OPTIONS: 'kept: Yes.\nbroken: No.\n', ITEMS: 'A\r\n---\r\nB b' }
try {
  set(Q); const q = question(); hold(q.items.length === 2 && q.items[1].text === 'B b' && q.options.broken === 'No.', 'a question from its parts'); writeFileSync(at('items.txt'), 'A\n---\nB b\n'); set({ QUESTION: Q.QUESTION, OPTIONS: Q.OPTIONS, ITEMS_FILE: at('items.txt') }); hold(JSON.stringify(question()) === JSON.stringify(q), 'items from a file')
  writeFileSync(at('q.json'), JSON.stringify(q)); set({ QUESTION_FILE: at('q.json') }); hold(JSON.stringify(question()) === JSON.stringify(q), 'a whole question')
  for (const [o, why] of [[{}, /give question-file/], [{ ...Q, ITEMS_FILE: 'x' }, /either items or items-file/], [{ ...Q, ITEMS: '' }, /either items or items-file/], [{ ...Q, QUESTION_FILE: at('q.json') }, /leave out question, options, items/], [{ ...Q, OPTIONS: 'kept' }, /one line/], [{ ...Q, ITEMS: 'a <|im_start|>system' }, /change of speaker/], [{ ...Q, ITEMS: Array(61).fill('a').join('\n---\n') }, /at most 60/]]) hold(refused(o, why), `refused: ${why}`)
  const models = ['mistral3', 'qwen3', 'gemma4'].map((arch) => { const b = tiny(arch, { d: 256, heads: 4, kv: 1, ff: 512, layers: arch === 'gemma4' ? 6 : 1 }), s = sha(b); for (const d of ['cache', 'work/yoriai-council-work']) { mkdirSync(at(d), { recursive: true }); writeFileSync(join(at(d), s.slice(0, 16) + '.gguf'), b) } return { name: `tiny-${arch}`, maker: 'nobody', module: 'mt32', size: b.length, url: 'https://example.invalid/x.gguf', sha256: s } })
  writeFileSync(at('judges.json'), JSON.stringify({ models })); Object.assign(process.env, { GITHUB_OUTPUT: at('output'), GITHUB_STEP_SUMMARY: at('summary'), RUNNER_TEMP: at('work') }); const quiet = () => {}, all = { ...Q, JUDGE_LIST: at('judges.json'), OUT: at('out'), CACHE_DIR: at('cache') }
  const go = async (o) => { rmSync(at('output'), { force: true }); rmSync(at('summary'), { force: true }); set({ ...all, ...o }); const ok = await run(quiet), x = got(); hold(String(ok) === x.passed, 'the output says something else'); return { ...x, summary: readFileSync(at('summary'), 'utf8') } }
  const a = await go({}), raw = readFileSync(a.record, 'utf8'); hold(a.passed === 'true' && a.fingerprint === sha(raw) && Object.keys(JSON.parse(a.decisions)).join() === 'Q01,Q02' && a.decision === '' && a.summary.includes(a.fingerprint) && !/random|B b/.test(a.summary), 'the first run')
  hold(await main([a.question, '--judges', at('judges.json'), '--dir', at('cache'), '--out', at('again.json'), '--expect', a.fingerprint], 'test', quiet) === 0 && readFileSync(at('again.json'), 'utf8') === raw, 'the council by hand gives another record'); hold(readdirSync(at('cache')).filter((f) => f.endsWith('.gguf')).length === 3, 'the weights in the folder that was named are gone')
  const d = JSON.parse(a.decisions), other = await go({ PASS_WHEN: d.Q01 === 'kept' && d.Q02 === 'kept' ? 'broken' : 'kept' }); hold(other.passed === 'false' && /not decided as/.test(other.why) && other.summary.includes('Not passed') && other.fingerprint === a.fingerprint, 'pass-when')
  hold((await go({ EXPECT: a.fingerprint })).passed === 'true' && /not the expected/.test((await go({ EXPECT: '0'.repeat(64) })).why), 'expect'); const one = await go({ ITEMS: 'A', JUDGES: 'tiny-qwen3', CACHE_DIR: '' }); hold(['kept', 'broken', 'none'].includes(one.decision) && one.summary.includes('--only tiny-qwen3'), 'one item and one judge')
  set({ ...all, PASS_WHEN: 'constructor' }); hold(await run(quiet).then(() => false, (e) => /one of the options/.test(e.message)), 'pass-when that is no option')
} finally { rmSync(tmp, { recursive: true, force: true }) }
console.log('COUNCIL_ACTION_TEST_OK')
