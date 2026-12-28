// The request an enclave program sends to the Confidential Space launcher for its token: node vectors/check_enclave_launcher.mjs,
// before an image is built. No npm packages. It is not part of vectors/check_js.mjs, which the packages carry without enclave/.
//
// A stand-in for the launcher listens on a Unix socket and keeps what it is asked. The checks:
//   - Launcher.token posts to /v1/token the audience, the nonces, and token_type "PKI". Only a PKI token carries the
//     certificate chain (x5c) in its header, which the checkers hold against the pinned root (WITNESS.md section 13);
//   - the token the launcher answers is returned as it is;
//   - an answer that is not a token, or not HTTP 200, is an error;
//   - Launcher.itaToken posts to /v1/intel/token the same audience and nonces, with token_type "OIDC", and returns the token with
//     the certificates that a key set, served here on this machine as Intel serves its own, lists for the token's kid. A key set that
//     does not come is asked for again; one without that key is an error.
import http from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Launcher } from '../enclave/core/enclave_core.mjs'

const dir = mkdtempSync(join(tmpdir(), 'launcher-'))
const socketPath = join(dir, 's')
const asked = []
let answer = { status: 200, body: 'aGVhZA.Ym9keQ.c2ln\n' }
const server = http.createServer((req, res) => {
  const parts = []
  req.on('data', (d) => parts.push(d))
  req.on('end', () => {
    asked.push({ method: req.method, path: req.url, body: Buffer.concat(parts).toString('utf8') })
    res.writeHead(answer.status, { 'content-type': 'text/plain' })
    res.end(answer.body)
  })
})
await new Promise((resolve) => server.listen(socketPath, resolve))

const bad = []
const refused = async (what) => {
  try { await new Launcher({ socketPath }).token('https://example.org/a', ['nonce-of-ten-bytes']); bad.push(what + ' was taken as a token') } catch { /* expected */ }
}
try {
  const audience = 'https://example.org/a'
  const nonces = ['yoriai_keyset:' + '0'.repeat(64), 'another-nonce']
  const token = await new Launcher({ socketPath }).token(audience, nonces)
  if (token !== 'aGVhZA.Ym9keQ.c2ln') bad.push('the token is not returned as the launcher answered it')
  if (asked.length !== 1) bad.push(`${asked.length} requests for one token`)
  else {
    const q = asked[0]
    if (q.method !== 'POST' || q.path !== '/v1/token') bad.push(`the request is ${q.method} ${q.path}, not POST /v1/token`)
    let body = null
    try { body = JSON.parse(q.body) } catch { bad.push('the request body is not JSON') }
    if (body) {
      if (body.token_type !== 'PKI') bad.push(`token_type is ${JSON.stringify(body.token_type)}, not "PKI": the token would carry no certificate chain`)
      if (body.audience !== audience) bad.push('the audience is not the one asked for')
      if (JSON.stringify(body.nonces) !== JSON.stringify(nonces)) bad.push('the nonces are not the ones asked for, in order')
      const extra = Object.keys(body).filter((k) => !['audience', 'token_type', 'nonces'].includes(k))
      if (extra.length) bad.push('the request carries more than audience, token_type and nonces: ' + extra.join(', '))
    }
  }
  answer = { status: 200, body: 'not a token' }
  await refused('an answer that is not a token')
  answer = { status: 500, body: 'aGVhZA.Ym9keQ.c2ln' }
  await refused('an HTTP 500 answer')

  const kid = 'the-key-of-the-token.RS256'
  const report = Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url') + '.Ym9keQ.c2ln'
  let keys = [{ kid: 'another.RS256', x5c: ['bm8='] }, { kid, x5c: ['bGVhZg==', 'cm9vdA=='] }]
  let failures = 1
  const certs = http.createServer((req, res) => { if (failures-- > 0) { res.writeHead(503); return res.end() } res.end(JSON.stringify({ keys })) })
  await new Promise((resolve) => certs.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${certs.address().port}/certs`
  try {
    asked.length = 0
    answer = { status: 200, body: report }
    const ita = await new Launcher({ socketPath }).itaToken(audience, nonces, url, { waitMs: 1 })
    if (JSON.stringify(ita) !== JSON.stringify({ report, x5c: ['bGVhZg==', 'cm9vdA=='] })) bad.push('the Intel token does not come back with the certificates of its key')
    const q = asked[0]
    if (asked.length !== 1 || q.method !== 'POST' || q.path !== '/v1/intel/token' || q.body !== JSON.stringify({ audience, token_type: 'OIDC', nonces })) bad.push('the request for the Intel token is not the audience, token_type "OIDC" and the nonces at /v1/intel/token')
    const stops = async (what) => { try { await new Launcher({ socketPath }).itaToken(audience, nonces, url, { tries: 2, waitMs: 1 }); bad.push(what + ' was taken') } catch { /* expected */ } }
    keys = keys.slice(0, 1)
    await stops('a key set without the key of the token')
    keys = [{ kid, x5c: [] }]
    await stops('a key without certificates')
    answer = { status: 500, body: 'no ITA verifier client present ' + 'k'.repeat(40) }
    await stops('an HTTP 500 answer for the Intel token')
    const why = await new Launcher({ socketPath }).itaToken(audience, nonces, url, { tries: 1 }).then(() => '', (e) => e.message)
    if (why !== 'launcher token: HTTP 500: no ITA verifier client present (cut)') bad.push('the error does not give the reason of the launcher without what looks like a key')
  } finally { await new Promise((resolve) => certs.close(resolve)) }
} finally {
  await new Promise((resolve) => server.close(resolve))
  rmSync(dir, { recursive: true, force: true })
}

console.log('js enclave launcher: ' + (bad.length ? bad.join('; ') : 'the token requests, for Google\'s and for Intel\'s, name the audience, the nonces and their token_type'))
process.exit(bad.length ? 1 : 0)
