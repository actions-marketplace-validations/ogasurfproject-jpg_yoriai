// SPDX-License-Identifier: Apache-2.0
// vouchers.mjs on the published records, and on copies of them that must not pass: node portable/vouchers_test.mjs
import { readFileSync } from 'node:fs';
import { compare, differences, pins } from './vouchers.mjs';

const read = (p) => JSON.parse(readFileSync(new URL('../' + p.path, import.meta.url), 'utf8')), copy = (x) => structuredClone(x);
const P = pins(), policy = read(P.policy), google = read(P.bundles.google), intel = read(P.bundles.intel), bad = [];
const stops = async (what, why, b, p = policy) => { try { await compare(b, p); bad.push(`${what}: passed`); } catch (e) { if (!e.message.includes(why)) bad.push(`${what}: ${e.message}`); } };

const r = await compare({ google, intel }, policy);
if (r.questions !== 180 || r.different.length || Object.values(r.same).some((n) => n !== 180)) bad.push(`the published records: ${JSON.stringify({ ...r, answers: undefined })}`);
await stops('the two swapped', "is Intel's", { google: intel, intel: google });
await stops("Google's record twice", "is Google's", { google, intel: google });
await stops("a policy that does not name Intel's root", 'does not name', { google, intel }, { ...policy, ita: undefined });
await stops("Google's root in the place of Intel's", 'untrusted_root', { google, intel }, { ...policy, ita: { ...policy.ita, root_pem: policy.enclave.root_pem } });
await stops('another image', 'image_not_allowed', { google, intel }, { ...policy, enclave: { ...policy.enclave, image_digests: ['sha256:' + '0'.repeat(64)] } });
const b = copy(intel), e = b.exchanges[5], x = Buffer.from(e.response_b64, 'base64');
x[x.length - 9] ^= 1; e.response_b64 = x.toString('base64');
await stops('one bit of an answer turned over', 'does not check', { google, intel: b });
const { google: g, intel: i } = r.answers;
for (const part of ['request', 'text', 'tokens', 'numbers']) {
  const m = new Map(i); m.set('F20', { ...m.get('F20'), [part]: 'another' });
  const d = differences(g, m); if (d.different.join() !== 'F20' || d.same[part] !== 179) bad.push(`another ${part} was not seen`);
}
const none = new Map(i); none.set('G01', null);
if (differences(g, none).different.join() !== 'G01') bad.push('a missing answer was not seen');
const less = new Map(i); less.delete('S60');
try { differences(g, less); bad.push('a question left out was not seen'); } catch { /* expected */ }
console.log(bad.length ? bad.join('\n') : 'VOUCHERS_TEST_OK 180 answers under two vouchers, 12 changed copies refused or seen');
process.exit(bad.length ? 1 : 0);
