// YoriaiEvaluator against a small ERC-8183 job contract, in an EVM inside this process. No chain, no network, no key: the sides are
// random addresses made here, and calls are made in their name directly.
//   cd integrations/erc-8183 && npm install --ignore-scripts && node test/evaluator_test.mjs
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import solc from 'solc';
import { createVM } from '@ethereumjs/vm';
import { createBlock } from '@ethereumjs/block';
import { Common, Hardfork, Mainnet } from '@ethereumjs/common';
import { Account, Address, bytesToHex, hexToBytes } from '@ethereumjs/util';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { createHash } from 'node:crypto';
import { clauseOf, example, exampleStatements, questionFor, rulingOf, statementsOf } from '../../../portable/clause.mjs';
import { fileOf, fingerprint } from '../../../portable/council.mjs';
import { main as check, verdictOf } from '../check.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), TOP = join(HERE, '..');

// ---------------------------------------------------------------- compile
const sources = { 'YoriaiEvaluator.sol': { content: readFileSync(join(TOP, 'YoriaiEvaluator.sol'), 'utf8') }, 'MiniJob.sol': { content: readFileSync(join(HERE, 'MiniJob.sol'), 'utf8') } };
const out = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources, settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun', outputSelection: { '*': { '*': ['evm.bytecode.object'] } } } })));
const errors = (out.errors ?? []).filter((e) => e.severity === 'error'); if (errors.length) { console.error(errors.map((e) => e.formattedMessage).join('\n')); process.exit(1); }
const warnings = (out.errors ?? []).filter((e) => e.severity === 'warning'); for (const w of warnings) console.log('solc warning: ' + w.message);
const code = (file, name) => out.contracts[file][name].evm.bytecode.object;

// ---------------------------------------------------------------- a little ABI
const hex = (b) => Buffer.from(b).toString('hex'), keccak = (s) => hex(keccak_256(typeof s === 'string' ? Buffer.from(s) : s));
const selector = (sig) => keccak(sig).slice(0, 8), word = (n) => BigInt.asUintN(256, BigInt(n)).toString(16).padStart(64, '0');
const enc = (types, values) => {
  const heads = [], tails = []; let size = types.length * 32;
  types.forEach((t, i) => {
    const v = values[i];
    if (t === 'bytes' || t === 'string') { const b = typeof v === 'string' && t === 'string' ? Buffer.from(v) : Buffer.from(v.replace(/^0x/, ''), 'hex'); heads.push(word(size)); const body = word(b.length) + hex(b).padEnd(Math.ceil(b.length / 32) * 64, '0'); tails.push(body); size += body.length / 2; }
    else if (t === 'address' || t === 'bytes32') heads.push(v.replace(/^0x/, '').padStart(64, '0'));
    else heads.push(word(v));
  });
  return heads.join('') + tails.join('');
};
const TERMS = ['bytes32', 'bytes32', 'uint8', 'uint64', 'uint64', 'uint256', 'address', 'address', 'uint256'], TERMS_T = `(${TERMS.join(',')})`;
const termsArgs = (t) => [t.clause, t.completeOption, t.onUndecided, t.commitBy, t.revealBy, t.bond, t.bondSink, t.hook, t.budget];

// ---------------------------------------------------------------- the EVM
const common = new Common({ chain: Mainnet, hardfork: Hardfork.Cancun }), vm = await createVM({ common });
let now = 1_900_000_000n, height = 1n;
const block = () => createBlock({ header: { timestamp: now, number: height, gasLimit: 30_000_000n, baseFeePerGas: 1n } }, { common });
const fresh = () => '0x' + randomBytes(20).toString('hex');
const fund = async (a, wei) => vm.stateManager.putAccount(new Address(hexToBytes(a)), new Account(0n, wei));
const balance = async (a) => (await vm.stateManager.getAccount(new Address(hexToBytes(a))))?.balance ?? 0n;
const ERRORS = Object.fromEntries(['NotAParty()', 'WrongStage()', 'BadTerms(string)', 'TooLate()', 'TooEarly()', 'AlreadyDone()', 'WrongReveal()', 'NothingOwed()', 'Busy()'].map((s) => [selector(s), s.replace(/\(.*/, '')]));
const why = (ret) => { const h = hex(ret), s = h.slice(0, 8); if (s === '08c379a0') return Buffer.from(h.slice(136, 136 + 2 * parseInt(h.slice(72, 136), 16)), 'hex').toString(); if (ERRORS[s] === 'BadTerms') return 'BadTerms:' + Buffer.from(h.slice(136, 136 + 2 * parseInt(h.slice(72, 136), 16)), 'hex').toString(); return ERRORS[s] ?? (h ? '0x' + h : 'reverted'); };
async function run(from, to, data, value = 0n) {
  height += 1n; const r = await vm.evm.runCall({ caller: new Address(hexToBytes(from)), to: to && new Address(hexToBytes(to)), data: hexToBytes('0x' + data), value, gasLimit: 15_000_000n, block: block() });
  return { ok: !r.execResult.exceptionError, ret: r.execResult.returnValue, why: r.execResult.exceptionError ? why(r.execResult.returnValue) : null, created: r.createdAddress && r.createdAddress.toString(), logs: r.execResult.logs ?? [] };
}
const call = (from, to, sig, types = [], args = [], value = 0n) => run(from, to, selector(sig) + enc(types, args), value);
async function deploy(from, file, name, types = [], args = []) { const r = await run(from, undefined, code(file, name) + enc(types, args)); if (!r.ok) throw new Error(`deploy ${name}: ${r.why}`); return r.created; }
const uint = async (to, sig, types = [], args = []) => { const r = await call(fresh(), to, sig, types, args); if (!r.ok) throw new Error(sig + ': ' + r.why); return BigInt('0x' + hex(r.ret).slice(0, 64)); };

// ---------------------------------------------------------------- the test frame
let passed = 0, failed = 0; const failures = [];
const hold = (x, what) => { if (!x) throw new Error(what); };
const refused = (r, want, what) => hold(!r.ok && (want instanceof RegExp ? want.test(r.why) : r.why === want), `${what}: expected refusal ${want}, got ${r.ok ? 'success' : r.why}`);
const ok = (r, what) => hold(r.ok, `${what}: ${r.why}`);
async function test(name, f) { try { await f(); passed += 1; console.log('ok   ' + name); } catch (e) { failed += 1; failures.push(name); console.log('FAIL ' + name + '\n     ' + e.message); } }

const deployer = fresh(); await fund(deployer, 10n ** 20n);
const token = await deploy(deployer, 'MiniJob.sol', 'MiniToken'), jobs = await deploy(deployer, 'MiniJob.sol', 'MiniJob', ['address'], [token]);
const evaluator = await deploy(deployer, 'YoriaiEvaluator.sol', 'YoriaiEvaluator', ['address'], [jobs]), hook = await deploy(deployer, 'MiniJob.sol', 'RefusingHook');
const BUDGET = 100n, BOND = 10n ** 16n, [COMPLETE, REJECT, UNDECIDED, NOTHING] = [1, 2, 3, 0];
const STAGE = ['None', 'Proposed', 'Active', 'Agreed', 'Done', 'Closed'], STATUS = ['Open', 'Funded', 'Submitted', 'Completed', 'Rejected', 'Expired'];
const everyone = new Set(), allJobs = [];
const tokens = (a) => uint(token, 'balanceOf(address)', ['address'], [a]);
const stage = async (id) => STAGE[Number(await uint(evaluator, 'stageOf(uint256)', ['uint256'], [id]))];
const owed = (a) => uint(evaluator, 'owed(address)', ['address'], [a]);
async function job(id) { const r = await call(fresh(), jobs, 'getJob(uint256)', ['uint256'], [id]), h = hex(r.ret).slice(64), w = (i) => h.slice(64 * i, 64 * i + 64); return { client: '0x' + w(1).slice(24), provider: '0x' + w(2).slice(24), budget: BigInt('0x' + w(5)), expiredAt: BigInt('0x' + w(6)), status: STATUS[Number(BigInt('0x' + w(7)))] }; }
const status = async (id) => (await job(id)).status;
const sha32 = () => '0x' + randomBytes(32).toString('hex');

// a funded job with this evaluator, and the terms both sides agreed to; o changes the defaults
async function setup(o = {}) {
  const client = fresh(), provider = fresh(); for (const a of [client, provider]) { await fund(a, 10n ** 18n); everyone.add(a); }
  const expiredAt = now + 1000n, hookAt = o.hook ?? '0x' + '0'.repeat(40);
  let r = await call(client, jobs, 'createJob(address,address,uint256,string,address)', ['address', 'address', 'uint256', 'string', 'address'], [provider, o.evaluator ?? evaluator, expiredAt, 'paint the wall', hookAt]); ok(r, 'createJob');
  const id = BigInt('0x' + hex(r.ret)); allJobs.push(id);
  ok(await call(provider, jobs, 'setBudget(uint256,uint256,bytes)', ['uint256', 'uint256', 'bytes'], [id, BUDGET, '0x']), 'setBudget');
  ok(await call(client, token, 'mint(address,uint256)', ['address', 'uint256'], [client, BUDGET]), 'mint');
  ok(await call(client, token, 'approve(address,uint256)', ['address', 'uint256'], [jobs, BUDGET]), 'approve');
  if (!o.unfunded) ok(await call(client, jobs, 'fund(uint256,uint256,bytes)', ['uint256', 'uint256', 'bytes'], [id, BUDGET, '0x']), 'fund');
  const t = { clause: sha32(), completeOption: sha32(), onUndecided: o.onUndecided ?? NOTHING, commitBy: now + 100n, revealBy: now + 200n, bond: o.bond ?? BOND, bondSink: o.bondSink ?? '0x' + '0'.repeat(40), hook: hookAt, budget: BUDGET, ...(o.terms ?? {}) };
  const j = { id, client, provider, t, expiredAt };
  if (o.propose !== false) { ok(await propose(j, client), 'propose'); if (o.accept !== false) ok(await accept(j, provider), 'accept'); }
  return j;
}
const propose = (j, from, t = j.t, value = t.bond) => call(from, evaluator, `propose(uint256,${TERMS_T})`, ['uint256', ...TERMS], [j.id, ...termsArgs(t)], value);
const accept = (j, from, t = j.t, value = t.bond) => call(from, evaluator, `accept(uint256,${TERMS_T})`, ['uint256', ...TERMS], [j.id, ...termsArgs(t)], value);
const salts = new Map();
async function commitmentOf(j, side, ruling, verdict, salt) { const r = await call(fresh(), evaluator, 'commitmentOf(uint256,address,bytes32,uint8,bytes32)', ['uint256', 'address', 'bytes32', 'uint8', 'bytes32'], [j.id, side, ruling, verdict, salt]); return '0x' + hex(r.ret); }
async function commit(j, side, ruling, verdict) { const salt = sha32(); salts.set(`${j.id}:${side}`, salt); return { r: await call(side, evaluator, 'commit(uint256,bytes32)', ['uint256', 'bytes32'], [j.id, await commitmentOf(j, side, ruling, verdict, salt)]), salt }; }
const reveal = (j, side, ruling, verdict, salt = salts.get(`${j.id}:${side}`)) => call(side, evaluator, 'reveal(uint256,bytes32,uint8,bytes32)', ['uint256', 'bytes32', 'uint8', 'bytes32'], [j.id, ruling, verdict, salt]);
const execute = (j, from = fresh()) => call(from, evaluator, 'execute(uint256)', ['uint256'], [j.id]);
const finalize = (j, from = fresh()) => call(from, evaluator, 'finalize(uint256)', ['uint256'], [j.id]);
const claimRefund = (j, from = fresh()) => call(from, jobs, 'claimRefund(uint256)', ['uint256'], [j.id]);
const submit = (j) => call(j.provider, jobs, 'submit(uint256,bytes32,bytes)', ['uint256', 'bytes32', 'bytes'], [j.id, sha32(), '0x']);
async function both(j, a, b) { ok((await commit(j, j.client, ...a)).r, 'client commits'); ok((await commit(j, j.provider, ...b)).r, 'provider commits'); ok(await reveal(j, j.client, ...a), 'client reveals'); return reveal(j, j.provider, ...b); }
const later = (s) => { now += BigInt(s); };

// ---------------------------------------------------------------- the paths
await test('both reveal the same ruling and complete: the job completes at once, the provider is paid, reason is the ruling', async () => {
  const j = await setup(); ok(await submit(j), 'submit'); const ruling = sha32();
  ok(await both(j, [ruling, COMPLETE], [ruling, COMPLETE]), 'second reveal');
  hold(await status(j.id) === 'Completed', 'job ' + await status(j.id)); hold(await stage(j.id) === 'Done', 'stage'); hold(await tokens(j.provider) === BUDGET && await tokens(j.client) === 0n, 'payment');
  const r = await call(fresh(), evaluator, 'caseOf(uint256)', ['uint256'], [j.id]); hold('0x' + hex(r.ret).slice(64 * 6, 64 * 7) === ruling, 'the ruling kept as reason');
  hold(await owed(j.client) === BOND && await owed(j.provider) === BOND, 'bonds back');
});
await test('both reveal reject on a submitted job: rejected, the client is refunded', async () => {
  const j = await setup(); ok(await submit(j), 'submit'); const ruling = sha32();
  ok(await both(j, [ruling, REJECT], [ruling, REJECT]), 'reveal'); hold(await status(j.id) === 'Rejected' && await tokens(j.client) === BUDGET, 'refund'); hold(await stage(j.id) === 'Done', 'stage');
});
await test('both reveal reject on a funded job that was never submitted: rejected, refunded', async () => {
  const j = await setup(); const ruling = sha32(); ok(await both(j, [ruling, REJECT], [ruling, REJECT]), 'reveal'); hold(await status(j.id) === 'Rejected' && await tokens(j.client) === BUDGET, 'refund');
});
await test('both reveal complete before the provider submitted: agreed and waiting; after submit, anyone executes it', async () => {
  const j = await setup(); const ruling = sha32(); ok(await both(j, [ruling, COMPLETE], [ruling, COMPLETE]), 'reveal');
  hold(await stage(j.id) === 'Agreed' && await status(j.id) === 'Funded', 'waiting'); hold(await owed(j.client) === 0n, 'bonds held until it is done');
  ok(await execute(j), 'execute while funded does not revert'); hold(await stage(j.id) === 'Agreed', 'still waiting');
  ok(await submit(j), 'submit'); ok(await execute(j), 'execute'); hold(await status(j.id) === 'Completed' && await tokens(j.provider) === BUDGET && await stage(j.id) === 'Done', 'completed');
  refused(await execute(j), 'WrongStage', 'execute twice');
});
await test('the ruling has no decision and the terms say reject: rejected', async () => {
  const j = await setup({ onUndecided: REJECT }); ok(await submit(j), 'submit'); const ruling = sha32();
  ok(await both(j, [ruling, UNDECIDED], [ruling, UNDECIDED]), 'reveal'); hold(await status(j.id) === 'Rejected', 'rejected');
});
await test('the ruling has no decision and the terms say complete: completed', async () => {
  const j = await setup({ onUndecided: COMPLETE }); ok(await submit(j), 'submit'); const ruling = sha32();
  ok(await both(j, [ruling, UNDECIDED], [ruling, UNDECIDED]), 'reveal'); hold(await status(j.id) === 'Completed', 'completed');
});
await test('the ruling has no decision and the terms say nothing: closed, the job expires and the client is refunded', async () => {
  const j = await setup({ onUndecided: NOTHING }); ok(await submit(j), 'submit'); const ruling = sha32();
  ok(await both(j, [ruling, UNDECIDED], [ruling, UNDECIDED]), 'reveal'); hold(await stage(j.id) === 'Closed' && await status(j.id) === 'Submitted', 'closed');
  hold(await owed(j.client) === BOND && await owed(j.provider) === BOND, 'bonds back'); refused(await claimRefund(j), 'NotExpired', 'refund before expiry');
  later(1000); ok(await claimRefund(j), 'claimRefund'); hold(await status(j.id) === 'Expired' && await tokens(j.client) === BUDGET, 'refunded');
});
await test('only the client commits: after commitBy anyone finalizes, the client takes both bonds, the job expires', async () => {
  const j = await setup(); ok(await submit(j), 'submit'); const ruling = sha32(); ok((await commit(j, j.client, ruling, REJECT)).r, 'commit');
  refused(await reveal(j, j.client, ruling, REJECT), 'TooEarly', 'reveal alone'); refused(await finalize(j), 'TooEarly', 'finalize too early');
  later(101); refused((await commit(j, j.provider, ruling, REJECT)).r, 'TooLate', 'late commit'); ok(await finalize(j), 'finalize');
  hold(await owed(j.client) === 2n * BOND && await owed(j.provider) === 0n, 'bonds'); hold(await status(j.id) === 'Submitted', 'no call to the job');
  refused(await reveal(j, j.client, ruling, REJECT), 'WrongStage', 'reveal after close'); later(1000); ok(await claimRefund(j), 'refund'); hold(await tokens(j.client) === BUDGET, 'refunded');
});
await test('only the provider commits: the provider takes both bonds', async () => {
  const j = await setup(); ok((await commit(j, j.provider, sha32(), COMPLETE)).r, 'commit'); later(101); ok(await finalize(j), 'finalize');
  hold(await owed(j.provider) === 2n * BOND && await owed(j.client) === 0n, 'bonds'); later(1000); ok(await claimRefund(j), 'refund');
});
await test('neither commits: each takes its own bond back', async () => {
  const j = await setup(); later(101); ok(await finalize(j), 'finalize'); hold(await owed(j.provider) === BOND && await owed(j.client) === BOND, 'bonds'); later(1000); ok(await claimRefund(j), 'refund');
});
await test('both commit, only the provider reveals: after revealBy the provider takes both bonds', async () => {
  const j = await setup(); ok(await submit(j), 'submit'); const ruling = sha32();
  ok((await commit(j, j.client, ruling, REJECT)).r, 'c'); ok((await commit(j, j.provider, ruling, COMPLETE)).r, 'p'); ok(await reveal(j, j.provider, ruling, COMPLETE), 'reveal');
  later(101); refused(await finalize(j), 'TooEarly', 'before revealBy'); later(100); refused(await reveal(j, j.client, ruling, REJECT), 'TooLate', 'late reveal'); ok(await finalize(j), 'finalize');
  hold(await owed(j.provider) === 2n * BOND && await owed(j.client) === 0n, 'bonds'); hold(await status(j.id) === 'Submitted', 'no call'); later(1000); ok(await claimRefund(j), 'refund'); hold(await tokens(j.client) === BUDGET, 'client refunded');
});
await test('both commit, neither reveals: each takes its own bond back', async () => {
  const j = await setup(); ok((await commit(j, j.client, sha32(), REJECT)).r, 'c'); ok((await commit(j, j.provider, sha32(), REJECT)).r, 'p'); later(201); ok(await finalize(j), 'finalize');
  hold(await owed(j.provider) === BOND && await owed(j.client) === BOND, 'bonds'); later(1000); ok(await claimRefund(j), 'refund');
});
await test('they reveal different rulings, with the bonds burned: nothing is called, both bonds are burned, the job expires', async () => {
  const sink = '0x' + '0'.repeat(36) + 'dead'; const j = await setup({ bondSink: sink }); ok(await submit(j), 'submit'); const was = await uint(evaluator, 'burned()');
  ok(await both(j, [sha32(), COMPLETE], [sha32(), COMPLETE]), 'reveal'); hold(await stage(j.id) === 'Closed' && await status(j.id) === 'Submitted', 'nothing called');
  hold(await uint(evaluator, 'burned()') === was + 2n * BOND && await owed(sink) === 0n && await owed(j.client) === 0n && await owed(j.provider) === 0n, 'burned'); later(1000); ok(await claimRefund(j), 'refund'); hold(await tokens(j.client) === BUDGET, 'refunded');
});
await test('they reveal the same ruling and different verdicts, no sink: nothing is called, each takes its own bond back', async () => {
  const j = await setup(); ok(await submit(j), 'submit'); const ruling = sha32(); ok(await both(j, [ruling, COMPLETE], [ruling, REJECT]), 'reveal');
  hold(await stage(j.id) === 'Closed' && await owed(j.client) === BOND && await owed(j.provider) === BOND, 'closed, bonds back'); later(1000); ok(await claimRefund(j), 'refund');
});
await test('a copy of the other side\'s commitment cannot be revealed, and no reveal happens before both committed', async () => {
  const j = await setup(); ok(await submit(j), 'submit'); const ruling = sha32(); const { r, salt } = await commit(j, j.client, ruling, COMPLETE); ok(r, 'client commits');
  const theirs = await commitmentOf(j, j.client, ruling, COMPLETE, salt); refused(await reveal(j, j.client, ruling, COMPLETE), 'TooEarly', 'reveal before the other commits');
  ok(await call(j.provider, evaluator, 'commit(uint256,bytes32)', ['uint256', 'bytes32'], [j.id, theirs]), 'provider commits a copy');
  ok(await reveal(j, j.client, ruling, COMPLETE), 'client reveals'); refused(await reveal(j, j.provider, ruling, COMPLETE, salt), 'WrongReveal', 'the copy revealed with the seen salt');
  later(201); ok(await finalize(j), 'finalize'); hold(await owed(j.client) === 2n * BOND, 'the copier loses its bond'); later(1000); ok(await claimRefund(j), 'refund');
});
await test('a commitment of one job does not open in another job', async () => {
  const a = await setup(), b = await setup(); const ruling = sha32(), salt = sha32(); const ca = await commitmentOf(a, a.client, ruling, REJECT, salt);
  ok(await call(b.client, evaluator, 'commit(uint256,bytes32)', ['uint256', 'bytes32'], [b.id, ca]), 'commit in b'); ok((await commit(b, b.provider, ruling, REJECT)).r, 'p');
  refused(await reveal(b, b.client, ruling, REJECT, salt), 'WrongReveal', 'other job'); later(1200); for (const j of [a, b]) { ok(await finalize(j), 'finalize'); ok(await claimRefund(j), 'refund'); }
});
await test('wrong salt, verdict 0 or 4, double commit and double reveal are refused', async () => {
  const j = await setup(); ok(await submit(j), 'submit'); const ruling = sha32(); const { r: c1, salt: keep } = await commit(j, j.client, ruling, COMPLETE); ok(c1, 'c');
  refused(await call(j.client, evaluator, 'commit(uint256,bytes32)', ['uint256', 'bytes32'], [j.id, sha32()]), 'AlreadyDone', 'double commit'); ok((await commit(j, j.provider, ruling, COMPLETE)).r, 'p');
  refused(await reveal(j, j.client, ruling, COMPLETE, sha32()), 'WrongReveal', 'wrong salt'); refused(await reveal(j, j.client, ruling, 0, keep), 'WrongReveal', 'verdict 0'); refused(await reveal(j, j.client, ruling, 4, keep), 'WrongReveal', 'verdict 4');
  refused(await call(j.client, evaluator, 'commit(uint256,bytes32)', ['uint256', 'bytes32'], [j.id, '0x' + '0'.repeat(64)]), 'AlreadyDone', 'zero commitment after commit');
  ok(await reveal(j, j.client, ruling, COMPLETE, keep), 'reveal'); refused(await reveal(j, j.client, ruling, COMPLETE, keep), 'AlreadyDone', 'double reveal');
  ok(await reveal(j, j.provider, ruling, COMPLETE), 'p reveals'); hold(await status(j.id) === 'Completed', 'completed');
});
await test('nobody but the two sides can propose, accept, commit or reveal; the proposer cannot accept its own terms', async () => {
  const j = await setup({ propose: false }), x = fresh(); await fund(x, 10n ** 18n);
  refused(await propose(j, x), 'NotAParty', 'outsider proposes'); ok(await propose(j, j.provider), 'provider proposes'); refused(await accept(j, x), 'NotAParty', 'outsider accepts');
  refused(await accept(j, j.provider), 'NotAParty', 'proposer accepts'); ok(await accept(j, j.client), 'client accepts');
  refused(await call(x, evaluator, 'commit(uint256,bytes32)', ['uint256', 'bytes32'], [j.id, sha32()]), 'NotAParty', 'outsider commits');
  refused(await call(j.client, jobs, 'complete(uint256,bytes32,bytes)', ['uint256', 'bytes32', 'bytes'], [j.id, sha32(), '0x']), 'Unauthorized', 'a side calls complete on the job itself');
  later(1200); ok(await finalize(j), 'finalize'); ok(await claimRefund(j), 'refund');
});
await test('terms are refused when they do not fit the job or differ from what was proposed', async () => {
  const j = await setup({ propose: false }), bad = (o) => ({ ...j.t, ...o });
  refused(await propose(j, j.client, bad({ revealBy: j.expiredAt + 1n })), 'BadTerms:deadlines', 'revealBy after expiredAt');
  refused(await propose(j, j.client, bad({ commitBy: now })), 'BadTerms:deadlines', 'commitBy now'); refused(await propose(j, j.client, bad({ revealBy: j.t.commitBy })), 'BadTerms:deadlines', 'revealBy = commitBy');
  refused(await propose(j, j.client, bad({ hook: hook })), 'BadTerms:hook', 'another hook'); refused(await propose(j, j.client, j.t, BOND - 1n), 'BadTerms:bond', 'short bond');
  refused(await propose(j, j.client, bad({ onUndecided: 3 })), 'BadTerms:onUndecided', 'onUndecided 3'); refused(await propose(j, j.client, bad({ clause: '0x' + '0'.repeat(64) })), 'BadTerms:no clause', 'no clause');
  ok(await propose(j, j.client), 'propose'); refused(await propose(j, j.provider), 'WrongStage', 'propose twice');
  refused(await accept(j, j.provider, bad({ bond: 0n }), 0n), 'BadTerms:other terms than proposed', 'accept smaller bond'); refused(await accept(j, j.provider, bad({ clause: sha32() })), 'BadTerms:other terms than proposed', 'accept other clause');
  refused(await accept(j, j.provider, bad({ budget: 1n })), 'BadTerms:other terms than proposed', 'accept other budget'); refused(await accept(j, j.provider, j.t, 0n), 'BadTerms:bond', 'accept without bond');
  ok(await accept(j, j.provider), 'accept'); later(1200); ok(await finalize(j), 'finalize'); ok(await claimRefund(j), 'refund');
  const other = await setup({ evaluator: fresh(), propose: false }); refused(await propose(other, other.client), 'BadTerms:the job names another evaluator', 'job of another evaluator'); later(1200); ok(await claimRefund(other), 'refund');
});
await test('an unfunded job cannot be accepted; a proposal not accepted lapses and the bond comes back', async () => {
  const j = await setup({ unfunded: true, accept: false }); refused(await accept(j, j.provider), 'BadTerms:the job is not funded', 'unfunded');
  refused(await finalize(j), 'TooEarly', 'finalize early'); later(101); refused(await accept(j, j.provider), 'TooLate', 'late accept'); ok(await finalize(j), 'finalize');
  hold(await owed(j.client) === BOND && await stage(j.id) === 'None', 'bond back, and the job open to new terms'); ok(await call(j.client, jobs, 'reject(uint256,bytes32,bytes)', ['uint256', 'bytes32', 'bytes'], [j.id, '0x' + '0'.repeat(64), '0x']), 'client rejects the open job');
});
await test('a proposal the other side does not want can be dropped by either side, and new terms proposed', async () => {
  const j = await setup({ accept: false }); refused(await call(fresh(), evaluator, 'cancel(uint256)', ['uint256'], [j.id]), 'NotAParty', 'outsider cancels');
  ok(await call(j.provider, evaluator, 'cancel(uint256)', ['uint256'], [j.id]), 'provider drops it'); hold(await stage(j.id) === 'None' && await owed(j.client) === BOND, 'bond back');
  ok(await propose(j, j.provider, { ...j.t, bond: 2n * BOND }, 2n * BOND), 'provider proposes other terms'); ok(await call(j.provider, evaluator, 'cancel(uint256)', ['uint256'], [j.id]), 'proposer drops its own');
  hold(await owed(j.provider) === 2n * BOND, 'its bond back'); ok(await propose(j, j.client), 'propose again'); ok(await accept(j, j.provider), 'accept');
  refused(await call(j.client, evaluator, 'cancel(uint256)', ['uint256'], [j.id]), 'WrongStage', 'cancel after accept'); later(1200); ok(await finalize(j), 'finalize'); ok(await claimRefund(j), 'refund');
});
await test('a hook that refuses complete: agreed but not taken; when it stops refusing, anyone executes', async () => {
  ok(await call(deployer, hook, 'set(bool)', ['bool'], [true]), 'hook on'); const j = await setup({ hook }); ok(await submit(j), 'submit'); const ruling = sha32();
  ok(await both(j, [ruling, COMPLETE], [ruling, COMPLETE]), 'reveal does not revert'); hold(await stage(j.id) === 'Agreed' && await status(j.id) === 'Submitted', 'waiting');
  ok(await execute(j), 'execute while refused'); hold(await stage(j.id) === 'Agreed', 'still waiting');
  ok(await call(deployer, hook, 'set(bool)', ['bool'], [false]), 'hook off'); ok(await execute(j), 'execute'); hold(await status(j.id) === 'Completed' && await stage(j.id) === 'Done', 'completed');
});
await test('a hook that refuses complete until expiry: the client is refunded by claimRefund, then the bonds come back', async () => {
  ok(await call(deployer, hook, 'set(bool)', ['bool'], [true]), 'hook on'); const j = await setup({ hook }); ok(await submit(j), 'submit'); const ruling = sha32();
  ok(await both(j, [ruling, COMPLETE], [ruling, COMPLETE]), 'reveal'); refused(await finalize(j), 'TooEarly', 'finalize before expiry');
  later(1000); ok(await claimRefund(j), 'claimRefund is not hooked'); hold(await tokens(j.client) === BUDGET, 'refunded'); ok(await finalize(j), 'finalize');
  hold(await stage(j.id) === 'Closed' && await owed(j.client) === BOND && await owed(j.provider) === BOND, 'bonds back'); ok(await call(deployer, hook, 'set(bool)', ['bool'], [false]), 'hook off');
});
await test('without bonds the same paths work', async () => {
  const j = await setup({ bond: 0n }); ok(await submit(j), 'submit'); const ruling = sha32(); ok(await both(j, [ruling, COMPLETE], [ruling, COMPLETE]), 'reveal');
  hold(await status(j.id) === 'Completed', 'completed'); const k = await setup({ bond: 0n }); ok((await commit(k, k.client, sha32(), REJECT)).r, 'c'); later(101); ok(await finalize(k), 'finalize'); later(1000); ok(await claimRefund(k), 'refund');
});
await test('end to end: a ruling file, its SHA-256 revealed by both, the job completed with it as reason, and check.mjs agrees', async () => {
  const c = clauseOf(example()), s = statementsOf(exampleStatements(), c), q = questionFor(c, s), sha = (b) => createHash('sha256').update(b).digest('hex');
  const record = JSON.stringify({ format: 'yoriai-council-v1', question_sha256: fingerprint(q), question: q, judges: c.judges, decisions: ['Q01', 'Q02'].map((item) => ({ item, decision: 'kept', count: { kept: 4, broken: 0 }, no_vote: 0 })), answers: [] }, null, 1) + '\n';
  const ruling = fileOf(rulingOf(c, s, record)), reason = '0x' + sha(ruling), verdict = { complete: COMPLETE, reject: REJECT, undecided: UNDECIDED }[verdictOf(JSON.parse(ruling).decision, 'kept')];
  const j = await setup({ terms: { clause: '0x' + fingerprint(c), completeOption: '0x' + sha('kept') } }); ok(await submit(j), 'submit');
  ok((await commit(j, j.client, reason, verdict)).r, 'c'); ok((await commit(j, j.provider, reason, verdict)).r, 'p'); ok(await reveal(j, j.client, reason, verdict), 'client reveals');
  const last = await reveal(j, j.provider, reason, verdict); ok(last, 'provider reveals'); hold(verdict === COMPLETE && await status(j.id) === 'Completed', 'completed');
  const topic = keccak('JobCompleted(uint256,address,bytes32)'), log = last.logs.find((l) => hex(l[0]) === jobs.slice(2) && hex(l[1][0]) === topic);
  hold(log && '0x' + hex(log[2]) === reason && hex(log[1][2]).endsWith(evaluator.slice(2)), 'JobCompleted carries the ruling hash as reason');
  const dir = mkdtempSync(join(tmpdir(), 'yoriai-erc8183-')), put = (f, v) => { const p = join(dir, f); writeFileSync(p, typeof v === 'string' ? v : JSON.stringify(v)); return p; }, said = [];
  hold(await check(['0x' + hex(log[2]), put('c.json', c), put('s.json', s), put('r.json', record), put('g.json', ruling), '--clause', j.t.clause, '--complete-option', 'kept', '--verdict', 'complete'], (l) => said.push(l)) === 0 && /REASON_FOLLOWS/.test(said.join('\n')), 'check.mjs: ' + said.join(' | '));
});
await test('nothing stays behind: every bond can be withdrawn, the evaluator holds only burned bonds, and no job holds tokens', async () => {
  let total = await uint(evaluator, 'burned()'); for (const a of everyone) total += await owed(a); hold(await balance(evaluator) === total, `evaluator holds ${await balance(evaluator)}, owes and burned ${total}`);
  for (const a of everyone) { const due = await owed(a); if (due === 0n) { refused(await call(a, evaluator, 'withdraw()'), 'NothingOwed', 'nothing owed'); continue; } const before = await balance(a); ok(await call(a, evaluator, 'withdraw()'), 'withdraw'); hold(await balance(a) === before + due, 'paid out'); }
  hold(await balance(evaluator) === await uint(evaluator, 'burned()'), 'evaluator holds only what was burned'); hold(await tokens(jobs) === 0n, `job contract still holds ${await tokens(jobs)}`);
  for (const id of allJobs) { const s = await status(id); hold(['Completed', 'Rejected', 'Expired'].includes(s), `job ${id} is ${s}`); }
});

console.log(`\n${passed} passed, ${failed} failed`); if (failed) { console.log('failed: ' + failures.join('; ')); process.exit(1); } console.log('EVALUATOR_TEST_OK');
