// The judge's program as it runs in a confidential container of Azure (WITNESS.md section 16), from its first step to the bundle it hands out:
// node vectors/check_enclave_amd.mjs, before an image is built. No npm packages. It is not part of vectors/check_js.mjs, which the
// packages carry without enclave/.
//
// Everything runs on this machine: a small model with random weights (pieces/tiny.mjs) that the portable judge really answers with, an explorer that
// knows one real block, and, in place of the processor, a script that puts the 64 bytes it is given into a report of vectors/snp-v1.json.
// It has no key, so the one thing that has to be wrong with the bundle is the signature of that report.
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tiny } from '../pieces/tiny.mjs'
import { checkBundle } from '../js/attested_judge.js'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url))), read = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8')), sha = (b) => createHash('sha256').update(b).digest('hex')
const tmp = mkdtempSync(join(tmpdir(), 'amd-')), bad = [], hold = (x, why) => { if (!x) bad.push(why) }
const V = read('vectors/snp-v1.json'), ok = V.cases.find((c) => c.name === 'ok'), of = (k) => V.blobs[ok.snp[k].slice(1)] ?? ok.snp[k], P = read('enclave/judge/policy.json')
const block = JSON.parse(Buffer.from(JSON.stringify(read('records/attested-judge-5/bundle_qwen3-4b-q4_k_m.json').records[0].body.block)))
const model = tiny('mistral3'), asked = []
const net = await new Promise((resolve) => { const s = http.createServer((q, r) => {
  asked.push(q.url); const x = { '/model': model, '/api/blocks/tip/height': String(block.height), [`/api/block-height/${block.height}`]: block.hash, [`/api/block/${block.hash}/header`]: block.header }[q.url]
  r.writeHead(x ? 200 : 404); r.end(x)
}).listen(0, '127.0.0.1', () => resolve(s)) }), at = `http://127.0.0.1:${net.address().port}`
try {
  const ctx = join(tmp, 'security-context-test'); mkdirSync(ctx)
  for (const [k, f] of Object.entries({ host_certs: 'host-amd-cert-base64', reference_info: 'reference-info-base64', security_policy: 'security-policy-base64' })) writeFileSync(join(ctx, f), of(k) + '\n')
  const tool = join(tmp, 'processor'); writeFileSync(tool, `#!${process.execPath}\nconst r = Buffer.from('${of('report')}', 'base64'); Buffer.from(process.argv[2], 'hex').copy(r, 80); console.log(r.toString('hex'))\n`, { mode: 0o755 })
  const job = Buffer.from(JSON.stringify({ format: 'yoriai-judge-job-v1', items: ['A01', 'A02'].map((id) => ({ id, max_tokens: 24, messages: [{ role: 'system', content: 'Judge.' }, { role: 'user', content: 'Item ' + id }] })) })); writeFileSync(join(tmp, 'job.json'), job)
  const m = { name: 'tiny', url: at + '/model', size: model.length, sha256: sha(model), engine: 'portable', module: 'mt32' }
  const policy = { ...P, explorers: [at + '/api', at + '/api'], weights_path: join(tmp, 'weights/model.gguf'), models: [m], jobs: [{ name: 'two', path: join(tmp, 'job.json'), items: 2, sha256: sha(job) }], amd: { ...P.amd, port: 0 },
    portable: { ...P.portable, script: join(ROOT, 'portable/serve.mjs'), dir: join(ROOT, 'portable/modules') }, test_endpoints: { snp: { tool, dir: ctx } } }
  writeFileSync(join(tmp, 'policy.json'), JSON.stringify(policy)); process.env.YORIAI_POLICY_PATH_FOR_TESTS = join(tmp, 'policy.json')
  const { main } = await import('../enclave/judge/main.mjs'), said = console.log; console.log = () => {}
  const run = await main({ TOKEN_FROM: 'amd', WEIGHTS_NAME: 'tiny', JOB_NAME: 'two' }); console.log = said
  const shelf = `http://127.0.0.1:${run.port}`, state = await (await fetch(shelf + '/')).json(), bytes = Buffer.from(await (await fetch(shelf + '/bundle')).arrayBuffer()), bundle = JSON.parse(bytes)
  hold(state.state === 'done' && state.answers === 2 && state.bundle_sha256 === sha(bytes), 'the shelf says ' + JSON.stringify(state))
  hold((await fetch(shelf + '/', { method: 'POST', body: '{}' })).status === 405 && (await fetch(shelf + '/else')).status === 404, 'the shelf answers more than it should')
  const r = await checkBundle(bundle, { snp: { ...V.specs[ok.spec], policies: [{ sha256: sha(Buffer.from(of('security_policy'), 'base64')), image_digest: 'sha256:' + '0'.repeat(64) }] }, models: [m], generation: P.generation, jobs: policy.jobs })
  for (const [name, s, why] of r.checks) hold(name === 'attestation' ? why === 'report_signature' : name === 'evidence' ? s === 'skip' : s === 'pass', `${name}: ${s}, ${why}`)
  hold(r.checks.length === 11, 'not every check was made'); hold(bundle.attestation.nonces.length === 3 && bundle.attestation.nonces[2] === 'yoriai_block:' + block.hash, 'the nonces'); hold(!('evidence' in bundle.attestation), 'evidence of another machine')
  // a program with the wrong words stops, and says so on the shelf
  const n = asked.filter((x) => x === '/model').length; console.log = () => {}
  const no = await main({ TOKEN_FROM: 'amd', WEIGHTS_NAME: 'tiny', JOB_NAME: 'three' }); console.log = said; process.exitCode = 0
  const s2 = await (await fetch(`http://127.0.0.1:${no.port}/`)).json(); hold(s2.state === 'stopped' && /no job named three/.test(s2.error) && (await fetch(`http://127.0.0.1:${no.port}/bundle`)).status === 404, 'a wrong job: ' + JSON.stringify(s2))
  hold(asked.filter((x) => x === '/model').length === n, 'the weights were fetched for a job that is not there')
} finally { net.close(); rmSync(tmp, { recursive: true, force: true }) }
console.log('js enclave on amd: ' + (bad.length ? bad.join('; ') : 'one run from the weights to the bundle, and nothing wrong with it but the signature of a processor that is not there'))
process.exit(bad.length ? 1 : 0)
