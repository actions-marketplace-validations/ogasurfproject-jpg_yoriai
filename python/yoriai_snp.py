# SPDX-License-Identifier: Apache-2.0
"""YORIAI: an AMD SEV-SNP attestation report of a confidential container on Azure (WITNESS.md section 16), checked back to
AMD's own root. Standard library only. Twin of js/yoriai_snp.js: both give the same reasons in the same order.

Four files describe such a container, and none of them has to be believed:
  report           1,184 bytes that the processor signed: which virtual machine was started (measurement), which rules were given
                   to it (host_data, the SHA-256 of the policy), and 64 bytes the program inside chose (report_data)
  host_certs       the certificate of that processor's key and the two of AMD above it. Checked here against AMD's root
  security_policy  the rules: which container image (every layer by its hash), which command, which settings may run. The machine
                   refuses everything else. host_data names it
  reference_info   Microsoft's signed statement that this measurement is its virtual machine for containers (COSE_Sign1)
AMD's signature says what runs; Microsoft's word is needed only for what is inside the virtual machine that enforces the rules."""

import hashlib
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import x509ct as X  # noqa: E402
import yoriai_enclave as YE  # noqa: E402

REPORT_BYTES = 1184
SIGNED = 672
# AMD signs its certificates with RSASSA-PSS, SHA-384, a salt of 48 bytes. The last field is the default one, and only some write it out
PSS = '06092a864886f70d01010a'
PSS_WITH = 'a00f300d06096086480165030402020500a11c301a06092a864886f70d010108300d06096086480165030402020500a203020130'
AMD_PSS = ('3041' + PSS + '3034' + PSS_WITH, '3046' + PSS + '3039' + PSS_WITH + 'a303020101')
SPL = '1.3.6.1.4.1.3704.1.3.'
CHIP = '1.3.6.1.4.1.3704.1.4'
EKU = '2.5.29.37'
PEM = re.compile(r'-----BEGIN CERTIFICATE-----([A-Za-z0-9+/= \t\r\n]+)-----END CERTIFICATE-----')
MAX = 2 ** 53 - 1


def _sha(b):
    return hashlib.sha256(b).hexdigest()


def report_data(nonces):
    """What the program inside asks the processor to sign: the SHA-512 of its nonces, one a line."""
    return hashlib.sha512('\n'.join(nonces).encode('utf-8')).digest()


def parse_report(b):
    if len(b) != REPORT_BYTES:
        raise ValueError('not 1,184 bytes')

    def little(o, n):
        return int.from_bytes(b[o:o + n], 'little')
    policy, f = little(8, 8), little(72, 4)
    return {
        'version': little(0, 4), 'vmpl': little(48, 4), 'algorithm': little(52, 4), 'debug': bool(policy >> 19 & 1), 'migration': bool(policy >> 18 & 1),
        'masked': bool(f >> 1 & 1), 'key': f >> 2 & 7, 'report_data': b[80:144], 'measurement': b[144:192], 'host_data': b[192:224], 'report_id': b[320:352],
        'tcb': b[384:392], 'chip_id': b[416:480], 'signed': b[:SIGNED], 'r': little(SIGNED, 72), 's': little(SIGNED + 72, 72)}


def pems(t):
    return [X.unb64(re.sub(r'[ \t\r\n]+', '', m)) for m in PEM.findall(t)]


def _algorithms(der):
    tbs, outer = X.kids(der, X.tlv(der, 0))[:2]
    t = X.kids(der, tbs)
    inner = t[2 if t[0].tag == 0xa0 else 1]
    return der[outer.hs:outer.e].hex(), der[inner.hs:inner.e].hex()


def _pss_signed(child, parent):
    outer, inner = _algorithms(child.der)
    if outer not in AMD_PSS or inner != outer or child.issuer != parent.subject:
        return False
    k = X.parse_spki(parent.spki)
    return k['kind'] == 'rsa' and k['n'].bit_length() >= 4096 and YE.rsa_pss_verify(k['n'], k['e'], 'sha384', child.tbs_bytes, child.signature, 48)


def _ext(c, oid):
    e = c.ext(oid)
    return e['value'] if e else None


def _ext_int(c, oid):
    v = _ext(c, oid)
    if not v or len(v) < 3 or len(v) > 4 or v[0] != 0x02 or v[1] != len(v) - 2:
        return None
    n = int.from_bytes(v[2:], 'big')
    return None if n > 255 else n


# ---------- the little of CBOR that a COSE_Sign1 needs: definite lengths, no floats ----------
class Tag:
    def __init__(self, tag, value):
        self.tag, self.value = tag, value


def _cbor(b, o, depth=0):
    if depth > 8 or o[0] >= len(b):
        raise ValueError('cbor')
    major, n = b[o[0]] >> 5, b[o[0]] & 31
    o[0] += 1
    if n >= 24:
        k = {24: 1, 25: 2, 26: 4, 27: 8}.get(n)
        if not k or o[0] + k > len(b):
            raise ValueError('cbor')
        n = int.from_bytes(b[o[0]:o[0] + k], 'big')
        o[0] += k
        if n > MAX:
            raise ValueError('cbor')
    if major == 0:
        return n
    if major == 1:
        return -1 - n
    if major in (2, 3):
        if o[0] + n > len(b):
            raise ValueError('cbor')
        v = b[o[0]:o[0] + n]
        o[0] += n
        return v if major == 2 else v.decode('utf-8')
    if major == 4:
        return [_cbor(b, o, depth + 1) for _ in range(n)] if n <= len(b) else _bad()
    if major == 5:
        if n > len(b):
            _bad()
        m = {}
        for _ in range(n):
            k = _cbor(b, o, depth + 1)
            if not isinstance(k, (int, str)) or isinstance(k, bool) or k in m:
                raise ValueError('cbor')
            m[k] = _cbor(b, o, depth + 1)
        return m
    if major == 6:
        return Tag(n, _cbor(b, o, depth + 1))
    if n in (20, 21, 22):
        return {20: False, 21: True, 22: None}[n]
    raise ValueError('cbor')


def _bad():
    raise ValueError('cbor')


def _whole(b):
    o = [0]
    v = _cbor(b, o)
    if o[0] != len(b):
        raise ValueError('cbor')
    return v


def _head(major, n):
    if n < 24:
        return bytes([major << 5 | n])
    if n < 256:
        return bytes([major << 5 | 24, n])
    if n < 65536:
        return bytes([major << 5 | 25]) + n.to_bytes(2, 'big')
    return bytes([major << 5 | 26]) + n.to_bytes(4, 'big')


class Refused(ValueError):
    pass


def read_endorsement(data):
    """Microsoft's statement about the virtual machine: {did, feed, svn, measurement (hex)}; raises Refused with the name of what is
    wrong. The issuer is a did:x509 name: the SHA-256 of the certificate at the top of the chain and a purpose that the signer's
    certificate has to carry. As such names are meant to be used, the dates of these certificates are not looked at."""
    svn = None
    try:
        c = _whole(data)
        if not isinstance(c, Tag) or c.tag != 18 or len(c.value) != 4:
            raise ValueError('cose')
        prot, _, payload, sig = c.value
        h = _whole(prot)
        claims = h.get(15)
        x5 = h[33]
        if not isinstance(x5, list):
            raise ValueError('cose')
        chain = [X.Cert(x) for x in x5]
        if isinstance(claims, dict):
            did, feed, svn = claims.get(1), claims.get(2), claims.get('svn')
            if h.get(259) != 'application/octet-stream' or not isinstance(svn, int) or isinstance(svn, bool):
                raise ValueError('cose')
        else:
            did, feed = h.get('iss'), h.get('feed')
            if h.get(3) != 'application/json':
                raise ValueError('cose')
        if not isinstance(did, str) or not isinstance(feed, str) or not isinstance(payload, bytes) or not isinstance(sig, bytes) or len(chain) < 2:
            raise ValueError('cose')
    except Exception:  # noqa: BLE001
        raise Refused('endorsement_unreadable')
    m = re.fullmatch(r'did:x509:0:sha256:([A-Za-z0-9_-]{43})::eku:([0-9.]+)', did)
    try:
        want = X.unb64(m.group(1).replace('-', '+').replace('_', '/') + '=').hex() if m else None
    except ValueError:
        want = None
    if want is None or not any(_sha(x.der) == want for x in chain[1:]):
        raise Refused('endorsement_issuer')
    try:
        eku = _ext(chain[0], EKU)
        named = eku is not None and any(X.oid_text(eku, x) == m.group(2) for x in X.kids(eku, X.tlv(eku, 0)))
    except Exception:  # noqa: BLE001
        named = False
    if not named:
        raise Refused('endorsement_purpose')
    try:
        for i, x in enumerate(chain):
            up = chain[i + 1] if i + 1 < len(chain) else chain[-1]
            if x.issuer != up.subject or not X.verify_with_spki(up.spki, x.sig_oid, x.tbs_bytes, x.signature) or (i > 0 and not x.ca):
                raise ValueError('chain')
    except Exception:  # noqa: BLE001
        raise Refused('endorsement_chain')
    msg = b'\x84' + _head(3, 10) + b'Signature1' + _head(2, len(prot)) + prot + b'\x40' + _head(2, len(payload)) + payload
    good = False
    try:
        k = X.parse_spki(chain[0].spki)
        if h.get(1) == -38 and k['kind'] == 'rsa':
            good = YE.rsa_pss_verify(k['n'], k['e'], 'sha384', msg, sig, 48)
        if h.get(1) == -35 and k['kind'] == 'ec' and k['curve'] == 'p384' and len(sig) == 96:
            good = X.ecdsa_verify(k, hashlib.sha384(msg).digest(), int.from_bytes(sig[:48], 'big'), int.from_bytes(sig[48:], 'big'))
    except Exception:  # noqa: BLE001
        good = False
    if not good:
        raise Refused('endorsement_signature')
    measurement = payload.hex()
    if svn is None:
        try:
            j = YE.js_json(payload.decode('utf-8'))
            measurement, svn = j.get('x-ms-sevsnpvm-launchmeasurement'), j.get('x-ms-sevsnpvm-guestsvn')
            if isinstance(svn, str) and re.fullmatch(r'[0-9]{1,9}', svn):
                svn = int(svn)
            if isinstance(svn, float) and svn == int(svn):  # a JSON number
                svn = int(svn)
        except Exception:  # noqa: BLE001
            raise Refused('endorsement_unreadable')
    if not isinstance(svn, int) or isinstance(svn, bool) or svn < 0 or svn > MAX or not isinstance(measurement, str) or not re.fullmatch(r'[0-9a-f]{96}', measurement):
        raise Refused('endorsement_unreadable')
    return {'did': did, 'feed': feed, 'svn': svn, 'measurement': measurement}


def verify_snp(snp, nonces, spec, at):
    """snp: {report, host_certs, reference_info, security_policy}, each base64, as the container found them;
    spec: {roots: {<product>: <SHA-256 of AMD's root certificate>}, vm: [{did, feed, min_svn}], policies: [{sha256, ...}]};
    at: a time in seconds at which AMD's certificates have to be valid."""
    why, facts = [], {}

    def no(x):
        if x not in why:
            why.append(x)

    def done():
        return {'ok': not why, 'reasons': why, 'facts': facts}
    if not isinstance(snp, dict) or not isinstance(spec, dict):
        return {'ok': False, 'reasons': ['report_unreadable'], 'facts': facts}
    try:
        r = parse_report(X.unb64(snp.get('report')))
        if r['version'] < 2 or r['version'] > 5:
            raise ValueError('version')
    except ValueError:
        no('report_unreadable')
        return done()
    facts.update(hwmodel='AMD_SEV_SNP', version=r['version'], vmpl=r['vmpl'], chip=r['chip_id'].hex(), tcb=r['tcb'][::-1].hex(), measurement=r['measurement'].hex(),
                 host_data=r['host_data'].hex(), report_id=r['report_id'].hex())
    if r['debug']:
        no('debugging_on')
    if r['migration']:
        no('migration_allowed')
    if r['vmpl'] > 3:
        no('made_by_the_host')
    if r['masked'] or r['key'] != 0:
        no('not_the_key_of_the_chip')
    # the processor's key, up to AMD's root
    chain = key = None
    try:
        j = YE.js_json(X.unb64(snp.get('host_certs')).decode('utf-8'))
        chain = [X.Cert(d) for t in (j.get('vcekCert'), j.get('certificateChain')) if isinstance(t, str) for d in pems(t)]
        key = X.parse_spki(chain[0].spki)
        if len(chain) != 3 or any(X.parse_spki(c.spki)['kind'] != 'rsa' for c in chain[1:]):
            raise ValueError('three')
    except Exception:  # noqa: BLE001
        chain = None
        no('certificates_unreadable')
    if chain:
        vcek, ask, ark = chain
        roots = spec.get('roots') or {}
        product = next((k for k in roots if roots[k] == _sha(ark.der)), None)
        if product is None:
            no('root_not_pinned')
        else:
            facts['product'] = product
        if not _pss_signed(ark, ark) or not _pss_signed(ask, ark) or not _pss_signed(vcek, ask) or not ark.ca or not ask.ca or vcek.ca:
            no('certificate_chain')
        if any(not c.not_before <= at <= c.not_after for c in chain):
            no('certificate_out_of_time')
        if r['algorithm'] != 1 or key['kind'] != 'ec' or key['curve'] != 'p384' or not X.ecdsa_verify(key, hashlib.sha384(r['signed']).digest(), r['r'], r['s']):
            no('report_signature')
        # the certificate says for which chip, and for which versions of its firmware, this key is
        turin = product == 'turin'
        n = 8 if turin else 64
        if _ext(vcek, CHIP) != r['chip_id'][:n]:
            no('chip_not_the_certificates')
        places = {9: 0, 1: 1, 2: 2, 3: 3, 8: 7} if turin else {1: 0, 2: 1, 3: 6, 8: 7}
        if any(_ext_int(vcek, SPL + str(k)) != r['tcb'][i] for k, i in places.items()):
            no('firmware_not_the_certificates')
    if not isinstance(nonces, list) or not all(isinstance(x, str) for x in nonces) or report_data(nonces) != r['report_data']:
        no('nonces_not_in_the_report')
    # the rules the machine was given
    try:
        h = _sha(X.unb64(snp.get('security_policy')))
        pin = next((p for p in spec.get('policies') or [] if p.get('sha256') == h), None)
        if h != facts['host_data']:
            no('policy_not_in_the_report')
        if not pin:
            no('policy_not_pinned')
        else:
            facts['policy'] = pin
    except ValueError:
        no('policy_unreadable')
    # the machine that keeps them
    try:
        e = read_endorsement(X.unb64(snp.get('reference_info')))
        facts['vm'] = {'feed': e['feed'], 'svn': e['svn']}
        mine = [v for v in spec.get('vm') or [] if v.get('did') == e['did'] and v.get('feed') == e['feed']]
        if not mine:
            no('vm_not_pinned')
        elif not any(e['svn'] >= v['min_svn'] for v in mine):
            no('vm_too_old')
        if e['measurement'] != facts['measurement']:
            no('vm_not_the_endorsed_one')
    except Refused as x:
        no(str(x))
    except ValueError:
        no('endorsement_unreadable')
    return done()
