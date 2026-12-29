// SPDX-License-Identifier: Apache-2.0
// YORIAI: an AMD SEV-SNP attestation report of a confidential container on Azure (WITNESS.md section 16), checked back to AMD's own
// root. No dependencies. Python twin: python/yoriai_snp.py; both give the same reasons in the same order.
//
// Four files describe such a container, and none of them has to be believed:
//   report           1,184 bytes that the processor signed: which virtual machine was started (measurement), which rules were given to it
//                    (host_data, the SHA-256 of the policy), and 64 bytes the program inside chose (report_data)
//   host_certs       the certificate of that processor's key and the two of AMD above it. Checked here against AMD's root
//   security_policy  the rules: which container image (every layer by its hash), which command, which settings may run. The machine
//                    refuses everything else. host_data names it
//   reference_info   Microsoft's signed statement that this measurement is its virtual machine for containers (COSE_Sign1)
// AMD's signature says what runs; Microsoft's word is needed only for what is inside the virtual machine that enforces the rules.
import { cat, ecdsaVerify, eq, hex, kids, oidText, OID, parseCert, parseSpki, sha256, sha384, sha512, tlv, unb64, verifyWithSpki } from './x509ct.js'
import { rsaPssVerify } from './enclave.js'

export const REPORT_BYTES = 1184
const SIGNED = 672, enc = new TextEncoder(), text = (b) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b)
// AMD signs its certificates with RSASSA-PSS, SHA-384, a salt of 48 bytes. The last field is the default one, and only some write it out
const PSS = '06092a864886f70d01010a', PSS_WITH = 'a00f300d06096086480165030402020500a11c301a06092a864886f70d010108300d06096086480165030402020500a203020130'
const AMD_PSS = [`3041${PSS}3034${PSS_WITH}`, `3046${PSS}3039${PSS_WITH}a303020101`]
const EXT = { spl: '1.3.6.1.4.1.3704.1.3.', chip: '1.3.6.1.4.1.3704.1.4' }
const EKU = '2.5.29.37'
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
const little = (b) => { let v = 0n; for (let i = b.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(b[i]); return v }
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)

// What the program inside asks the processor to sign: the SHA-512 of its nonces, one a line.
export const reportData = (nonces) => sha512(enc.encode(nonces.join('\n')))

export function parseReport (b) {
  if (b.length !== REPORT_BYTES) throw new Error('not 1,184 bytes')
  const f = u32(b, 72), policy = little(b.subarray(8, 16)), version = u32(b, 0)
  return {
    version, vmpl: u32(b, 48), algorithm: u32(b, 52), debug: ((policy >> 19n) & 1n) === 1n, migration: ((policy >> 18n) & 1n) === 1n, masked: ((f >> 1) & 1) === 1, key: (f >> 2) & 7,
    report_data: b.subarray(80, 144), measurement: b.subarray(144, 192), host_data: b.subarray(192, 224), report_id: b.subarray(320, 352), tcb: b.subarray(384, 392), chip_id: b.subarray(416, 480),
    signed: b.subarray(0, SIGNED), r: little(b.subarray(SIGNED, SIGNED + 72)), s: little(b.subarray(SIGNED + 72, SIGNED + 144))
  }
}

// the first certificates of a PEM text, as DER
export function pems (t) {
  const out = [], re = /-----BEGIN CERTIFICATE-----([A-Za-z0-9+/= \t\r\n]+)-----END CERTIFICATE-----/g
  for (let m; (m = re.exec(t));) out.push(unb64(m[1].replace(/[ \t\r\n]+/g, '')))
  return out
}
// a date that is no date (a 13th month) is refused here, as Python's calendar refuses it
function certificate (der) {
  const c = parseCert(der), t = c.tbsKids, dates = kids(der, t[t[0].tag === 0xa0 ? 4 : 3])
  for (const d of dates) { const s = String.fromCharCode(...der.subarray(d.s, d.e)), n = s.length === 15 ? 4 : 2, m = Number(s.slice(n, n + 2)); if (m < 1 || m > 12 || (n === 4 && Number(s.slice(0, 4)) < 1)) throw new Error('date') }
  return c
}
function algorithms (der) { const [tbs, outer] = kids(der, tlv(der, 0)), t = kids(der, tbs), inner = t[t[0].tag === 0xa0 ? 2 : 1]; return [hex(der.subarray(outer.hs, outer.e)), hex(der.subarray(inner.hs, inner.e))] }
function pssSigned (child, parent) {
  const [outer, inner] = algorithms(child.der); if (!AMD_PSS.includes(outer) || inner !== outer || !eq(child.issuer, parent.subject)) return false
  const k = parseSpki(parent.spki); return k.kind === 'rsa' && k.n.toString(2).length >= 4096 && rsaPssVerify(k.n, k.e, 'sha384', child.tbsBytes, child.signature, 48)
}
const ext = (c, oid) => c.exts.find((x) => x.oid === oid)?.value
function extInt (c, oid) { const v = ext(c, oid); if (!v || v.length < 3 || v.length > 4 || v[0] !== 0x02 || v[1] !== v.length - 2) return null; const n = v.length === 3 ? v[2] : v[2] * 256 + v[3]; return n > 255 ? null : n }

// ---------- the little of CBOR that a COSE_Sign1 needs: definite lengths, no floats ----------
function cbor (b, o = { at: 0 }, depth = 0) {
  if (depth > 8 || o.at >= b.length) throw new Error('cbor')
  const first = b[o.at++], major = first >> 5; let n = first & 31
  if (n >= 24) { const k = { 24: 1, 25: 2, 26: 4, 27: 8 }[n]; if (!k || o.at + k > b.length) throw new Error('cbor'); n = 0; for (let i = 0; i < k; i++) n = n * 256 + b[o.at++]; if (n > Number.MAX_SAFE_INTEGER) throw new Error('cbor') }
  const take = () => { if (o.at + n > b.length) throw new Error('cbor'); return b.subarray(o.at, o.at += n) }
  if (major === 0) return n
  if (major === 1) return -1 - n
  if (major === 2) return take()
  if (major === 3) return text(take())
  if (major === 4) { const a = []; for (let i = 0; i < n; i++) a.push(cbor(b, o, depth + 1)); return a }
  if (major === 5) { const m = new Map(); for (let i = 0; i < n; i++) { const k = cbor(b, o, depth + 1); if ((typeof k !== 'number' && typeof k !== 'string') || m.has(k)) throw new Error('cbor'); m.set(k, cbor(b, o, depth + 1)) } return m }
  if (major === 6) return { tag: n, value: cbor(b, o, depth + 1) }
  if (n === 20 || n === 21 || n === 22) return { 20: false, 21: true, 22: null }[n]
  throw new Error('cbor')
}
function whole (b) { const o = { at: 0 }, v = cbor(b, o); if (o.at !== b.length) throw new Error('cbor'); return v }
function head (major, n) { return Uint8Array.from(n < 24 ? [major << 5 | n] : n < 256 ? [major << 5 | 24, n] : n < 65536 ? [major << 5 | 25, n >> 8, n & 255] : [major << 5 | 26, n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]) }

// Microsoft's statement about the virtual machine: {did, feed, svn, measurement (hex)}; throws the name of what is wrong.
// The issuer is a did:x509 name: the SHA-256 of the certificate at the top of the chain and a purpose that the signer's certificate has
// to carry. As such names are meant to be used, the dates of these certificates are not looked at.
export function readEndorsement (bytes) {
  let prot, h, payload, sig, chain, did, feed, svn
  try {
    const c = whole(bytes), [p, , body, s] = c.value; if (c.tag !== 18 || c.value.length !== 4) throw new Error('cose')
    prot = p; payload = body; sig = s; h = whole(p); const claims = h.get(15); chain = h.get(33).map((x) => certificate(x))
    if (claims instanceof Map) { did = claims.get(1); feed = claims.get(2); svn = claims.get('svn'); if (h.get(259) !== 'application/octet-stream' || typeof svn !== 'number') throw new Error('cose') } else { did = h.get('iss'); feed = h.get('feed'); if (h.get(3) !== 'application/json') throw new Error('cose') }
    if (typeof did !== 'string' || typeof feed !== 'string' || !(payload instanceof Uint8Array) || !(sig instanceof Uint8Array) || chain.length < 2) throw new Error('cose')
  } catch { throw new Error('endorsement_unreadable') }
  const m = /^did:x509:0:sha256:([A-Za-z0-9_-]{43})::eku:([0-9.]+)$/.exec(did), top = chain[chain.length - 1]
  let want = null; try { want = m && hex(unb64(m[1].replace(/-/g, '+').replace(/_/g, '/') + '=')) } catch {}
  if (!want || !chain.slice(1).some((c) => hex(sha256(c.der)) === want)) throw new Error('endorsement_issuer')
  const holds = (f) => { try { return f() } catch { return false } }
  if (!holds(() => { const eku = ext(chain[0], EKU); return eku && kids(eku, tlv(eku, 0)).some((x) => oidText(eku, x) === m[2]) })) throw new Error('endorsement_purpose')
  if (!holds(() => chain.every((c, i) => { const up = chain[i + 1] ?? top; return eq(c.issuer, up.subject) && verifyWithSpki(up.spki, c.sigOid, c.tbsBytes, c.signature) && (i === 0 || c.ca) }))) throw new Error('endorsement_chain')
  const msg = cat(Uint8Array.of(0x84), head(3, 10), enc.encode('Signature1'), head(2, prot.length), prot, Uint8Array.of(0x40), head(2, payload.length), payload), alg = h.get(1)
  if (!holds(() => {
    const k = parseSpki(chain[0].spki); if (alg === -38 && k.kind === 'rsa') return rsaPssVerify(k.n, k.e, 'sha384', msg, sig, 48)
    return alg === -35 && k.kind === 'ec' && k.curve === 'p384' && sig.length === 96 && ecdsaVerify(k, sha384(msg), BigInt('0x' + hex(sig.subarray(0, 48))), BigInt('0x' + hex(sig.subarray(48))))
  })) throw new Error('endorsement_signature')
  let measurement = hex(payload)
  if (svn === undefined) try { const j = JSON.parse(text(payload)); measurement = j['x-ms-sevsnpvm-launchmeasurement']; svn = j['x-ms-sevsnpvm-guestsvn']; if (typeof svn === 'string' && /^[0-9]{1,9}$/.test(svn)) svn = Number(svn) } catch { throw new Error('endorsement_unreadable') }
  if (!Number.isSafeInteger(svn) || svn < 0 || typeof measurement !== 'string' || !/^[0-9a-f]{96}$/.test(measurement)) throw new Error('endorsement_unreadable')
  return { did, feed, svn, measurement }
}

// snp:  {report, host_certs, reference_info, security_policy}, each base64, as the container found them
// spec: {roots: {<product>: <SHA-256 of AMD's root certificate>}, vm: [{did, feed, min_svn}], policies: [{sha256, ...}]}
// at:   a time in seconds at which AMD's certificates have to be valid
export function verifySnp (snp, nonces, spec, at) {
  const why = [], facts = {}, no = (x) => { if (!why.includes(x)) why.push(x) }, done = () => ({ ok: why.length === 0, reasons: why, facts })
  if (!isObj(snp) || !isObj(spec)) return { ok: false, reasons: ['report_unreadable'], facts }
  let r
  try { r = parseReport(unb64(snp.report)); if (r.version < 2 || r.version > 5) throw new Error('version') } catch { no('report_unreadable'); return done() }
  Object.assign(facts, { hwmodel: 'AMD_SEV_SNP', version: r.version, vmpl: r.vmpl, chip: hex(r.chip_id), tcb: hex(Uint8Array.from(r.tcb).reverse()), measurement: hex(r.measurement), host_data: hex(r.host_data), report_id: hex(r.report_id) })
  if (r.debug) no('debugging_on')
  if (r.migration) no('migration_allowed')
  if (r.vmpl > 3) no('made_by_the_host')
  if (r.masked || r.key !== 0) no('not_the_key_of_the_chip')
  // the processor's key, up to AMD's root
  let chain = null, key = null
  try {
    const j = JSON.parse(text(unb64(snp.host_certs))); chain = [j.vcekCert, j.certificateChain].flatMap((x) => (typeof x === 'string' ? pems(x) : [])).map((x) => certificate(x)); key = parseSpki(chain[0].spki)
    if (chain.length !== 3 || chain.slice(1).some((c) => parseSpki(c.spki).kind !== 'rsa')) throw new Error('three')
  } catch { chain = null; no('certificates_unreadable') }
  if (chain) {
    const [vcek, ask, ark] = chain, print = hex(sha256(ark.der)), product = Object.keys(spec.roots ?? {}).find((k) => spec.roots[k] === print)
    if (product === undefined) no('root_not_pinned'); else facts.product = product
    if (!pssSigned(ark, ark) || !pssSigned(ask, ark) || !pssSigned(vcek, ask) || !ark.ca || !ask.ca || vcek.ca) no('certificate_chain')
    if (chain.some((c) => !(c.notBefore <= at && at <= c.notAfter))) no('certificate_out_of_time')
    if (r.algorithm !== 1 || key.kind !== 'ec' || key.curve !== 'p384' || !ecdsaVerify(key, sha384(r.signed), r.r, r.s)) no('report_signature')
    // the certificate says for which chip, and for which versions of its firmware, this key is
    const turin = product === 'turin', id = ext(vcek, EXT.chip), n = turin ? 8 : 64
    if (!id || id.length !== n || !eq(id, r.chip_id.subarray(0, n))) no('chip_not_the_certificates')
    const places = turin ? { 9: 0, 1: 1, 2: 2, 3: 3, 8: 7 } : { 1: 0, 2: 1, 3: 6, 8: 7 }
    if (Object.entries(places).some(([k, i]) => extInt(vcek, EXT.spl + k) !== r.tcb[i])) no('firmware_not_the_certificates')
  }
  if (!Array.isArray(nonces) || !nonces.every((x) => typeof x === 'string') || !eq(reportData(nonces), r.report_data)) no('nonces_not_in_the_report')
  // the rules the machine was given
  let policy = null; try { policy = unb64(snp.security_policy) } catch { no('policy_unreadable') }
  if (policy) {
    const h = hex(sha256(policy)), pin = (spec.policies ?? []).find((p) => p.sha256 === h)
    if (h !== facts.host_data) no('policy_not_in_the_report')
    if (!pin) no('policy_not_pinned'); else facts.policy = pin
  }
  // the machine that keeps them
  try {
    const e = readEndorsement(unb64(snp.reference_info)); facts.vm = { feed: e.feed, svn: e.svn }
    if (!(spec.vm ?? []).some((v) => v.did === e.did && v.feed === e.feed)) no('vm_not_pinned'); else if (!(spec.vm ?? []).some((v) => v.did === e.did && v.feed === e.feed && e.svn >= v.min_svn)) no('vm_too_old')
    if (e.measurement !== facts.measurement) no('vm_not_the_endorsed_one')
  } catch (e) { no(/^endorsement_/.test(e.message) ? e.message : 'endorsement_unreadable') }
  return done()
}
