// YORIAI details, yoriai-details-v1 (DETAILS.md): what stands beside the one number. Who answered how much, the same numbers
// on the questions every judge answered, the missing answers filled in both ways, every pair of judges, a range from drawing
// the questions again, a card per judge, and the rules that ran beside the judges. Nothing in yoriai-measure-v2 changes.
// Reproduces python/yoriai_details.py digit for digit. No dependencies. Works in Cloudflare Workers, Node 18+ and browsers.
import { measure, abstainSet, norm, cpCmp, fmt, sha256 } from "./measure.js";
import { label } from "./convert.js";

export const DETAILS_V1 = "yoriai-details-v1";
const DRAWS = 1000, NO_RECORD = "no record";
const enc = new TextEncoder();
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const obj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const get = (o, k) => (obj(o) && own(o, k) ? o[k] : undefined);
const none = (x) => x === undefined || x === null;
const lsum = (xs) => { let t = 0.0; for (const x of xs) t = t + x; return t; };
const plain = (pairs) => { const o = Object.create(null); for (const [k, v] of pairs) o[k] = v; return o; };
const badText = (x) => typeof x !== "string" || x === "" || /[\t\n]/.test(x);
const names = (xs) => xs.slice(0, 5).join(", ");

class Words { // section 5 of SPEC.md: 32-bit words of SHA-256(seed text, then a counter as 8 bytes)
  constructor(text) { const s = enc.encode(text); this.b = new Uint8Array(s.length + 8); this.b.set(s); this.v = new DataView(this.b.buffer); this.at = s.length; this.c = 0; this.p = 32; }
  u32() {
    if (this.p >= 32) {
      this.v.setUint32(this.at, Math.floor(this.c / 0x100000000)); this.v.setUint32(this.at + 4, this.c >>> 0);
      const h = sha256(this.b); this.h = new DataView(h.buffer, h.byteOffset, h.byteLength); this.c += 1; this.p = 0;
    }
    const w = this.h.getUint32(this.p); this.p += 4; return w;
  }
  below(n) { const k = Math.max(1, n - 1 === 0 ? 0 : 32 - Math.clz32(n - 1)); for (;;) { const r = this.u32() >>> (32 - k); if (r < n) return r; } }
}

// The checks of section 1 on missing, judges and rules, in this order.
function check(args, votes) {
  const shape = "missing must be an object of voter -> question -> reason";
  const missing = none(args.missing) ? {} : args.missing;
  if (!obj(missing) || Object.entries(missing).some(([v, m]) => badText(v) || !obj(m))) return { error: shape };
  for (const v of Object.keys(missing).sort(cpCmp)) for (const q of Object.keys(missing[v]).sort(cpCmp)) {
    if (badText(q) || badText(missing[v][q])) return { error: shape };
    if (!none(get(get(votes, v), q))) return { error: `missing names an answer that is there: ${v}, ${q}` };
  }
  let cards = null;
  if (!none(args.judges)) {
    if (!obj(args.judges) || Object.values(args.judges).some((c) => !obj(c))) return { error: "judges must be an object of voter -> card" };
    const vs = Object.keys(args.judges).sort(cpCmp), unknown = vs.filter((v) => !own(votes, v) && !own(missing, v));
    if (unknown.length) return { error: "judges names voters that have no votes: " + names(unknown) };
    cards = new Map();
    for (const v of vs) {
      const c = new Map();
      for (const f of Object.keys(args.judges[v]).sort(cpCmp)) {
        const x = args.judges[v][f];
        if (none(x)) continue;
        const t = label(x);
        if (t === null) return { error: `the card of ${v}: ${f} must be a text, a number, true or false` };
        c.set(f, t);
      }
      cards.set(v, c);
    }
  }
  const rules = none(args.rules) ? null : args.rules;
  if (rules !== null && (!obj(rules) || Object.values(rules).some((r) => !obj(r) || Object.values(r).some((x) => x !== "pass" && x !== "fail" && x !== null)))) {
    return { error: "rules must be an object of rule -> question -> pass, fail or null" };
  }
  return { missing, cards, rules };
}

// Section 3 (or 5b) of SPEC.md in closed form: cells(i, j) gives how many questions both answered, and how many alike.
function spread(cells, n, k, answered) {
  const live = [];
  for (let i = 0; i < n; i++) if (cells(i, i)[0] > 0) live.push(i);
  if (!live.length) return 0.0;
  let tot = 0.0;
  for (const i of live) for (const j of live) {
    const [both, same] = cells(i, j);
    const den = answered ? both : Math.sqrt(cells(i, i)[0] * cells(j, j)[0]);
    const s = both ? (same * k - both) / ((k - 1) * den) : 0.0;
    tot = tot + s * s;
  }
  return (live.length * live.length) / tot;
}

function phiOf(errs, G, a, b) {
  const n = [0, 0, 0, 0]; // both wrong, only a, only b, both right
  for (const q of G) {
    const x = errs.get(q)[a], y = errs.get(q)[b];
    if (x !== null && y !== null) n[x ? (y ? 0 : 1) : y ? 2 : 3] += 1;
  }
  const [n11, n10, n01, n00] = n, den = (n11 + n10) * (n01 + n00) * (n11 + n01) * (n10 + n00);
  return [n, den ? (n11 * n00 - n10 * n01) / Math.sqrt(den) : null];
}

// The numbers of one set of questions: rows and errs hold, per voter, the choice (null when there is none) and the error.
function numbers(rows, errs, qs, k) {
  const n = rows.length, table = new Map(), key = (i, j) => i * n + j;
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
    let both = 0, same = 0;
    for (const q of qs) { const x = rows[i].get(q), y = rows[j].get(q); if (x !== null && y !== null) { both += 1; if (x === y) same += 1; } }
    table.set(key(i, j), [both, same]); table.set(key(j, i), [both, same]);
  }
  const cells = (i, j) => table.get(key(i, j)), rates = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (cells(a, b)[0]) rates.push(cells(a, b)[1] / cells(a, b)[0]);
  const out = { questions: qs.length, effective_voters: fmt(spread(cells, n, k, false)), effective_voters_answered: fmt(spread(cells, n, k, true)),
    mean_pairwise_agreement: fmt(rates.length ? lsum(rates) / rates.length : 0.0) };
  if (errs !== null) {
    const G = qs.filter((q) => errs.has(q)), phis = [];
    let wrong = 0, two = 0;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) { const p = phiOf(errs, G, a, b)[1]; if (p !== null) phis.push(p); }
    for (const q of G) { const es = errs.get(q).filter((e) => e !== null); if (es.length >= 2) { two += 1; if (es.every((e) => e)) wrong += 1; } }
    const mphi = phis.length ? lsum(phis) / phis.length : null;
    const kish = mphi !== null && 1 + (n - 1) * mphi > 0 ? n / (1 + (n - 1) * mphi) : null;
    Object.assign(out, { gold_questions: G.length, mean_error_phi: mphi !== null ? fmt(mphi) : null, kish_effective_voters: kish !== null ? fmt(kish) : null,
      all_wrong: wrong, all_wrong_share: two ? fmt(wrong / two) : null });
  }
  return out;
}

// The rows with every missing answer (not the abstentions) filled in: with the choice most of the others gave on that
// question, or, against them, with the one fewest gave. Ties go to the first label in sorted order.
function filledRows(rows, state, qs, labels, against) {
  const out = rows.map((r) => new Map(r));
  for (const q of qs) {
    const n = labels.map((c) => rows.filter((r) => r.get(q) === c).length);
    if (!n.some((x) => x)) continue;
    const c = labels[n.indexOf(against ? Math.min(...n) : Math.max(...n))];
    out.forEach((r, i) => { if (state[i].get(q) === "missing") r.set(q, c); });
  }
  return out;
}

function range(xs) {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b), n = s.length;
  const [lo, hi] = n >= 40 ? [s[Math.floor((25 * n) / 1000)], s[Math.floor((975 * n) / 1000) - 1]] : [s[0], s[n - 1]];
  return { mean: fmt(lsum(xs) / n), p2_5: fmt(lo), p97_5: fmt(hi) };
}

function bootstrap(rows, errs, qids, k, seed) {
  const n = rows.length, nq = qids.length, both = [], same = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    both.push(qids.map((q) => (rows[i].get(q) !== null && rows[j].get(q) !== null ? 1 : 0)));
    same.push(qids.map((q) => (rows[i].get(q) !== null && rows[i].get(q) === rows[j].get(q) ? 1 : 0)));
  }
  const two = new Array(nq).fill(0), wrong = new Array(nq).fill(0);
  if (errs !== null) qids.forEach((q, m) => {
    const es = (errs.get(q) || []).filter((e) => e !== null);
    two[m] = es.length >= 2 ? 1 : 0;
    wrong[m] = es.length >= 2 && es.every((e) => e) ? 1 : 0;
  });
  const rng = new Words(seed + "|questions"), ev = [], ea = [], aw = [];
  const dot = (w, c) => { let t = 0; for (let m = 0; m < nq; m++) t += w[m] * c[m]; return t; };
  for (let d = 0; d < DRAWS; d++) {
    const w = new Array(nq).fill(0);
    for (let m = 0; m < nq; m++) w[rng.below(nq)] += 1;
    const t = new Array(n * n);
    for (let i = 0; i < n; i++) for (let j = i; j < n; j++) t[i * n + j] = t[j * n + i] = [dot(w, both[i * n + j]), dot(w, same[i * n + j])];
    const cells = (i, j) => t[i * n + j];
    ev.push(spread(cells, n, k, false));
    ea.push(spread(cells, n, k, true));
    if (errs !== null) { const s = dot(w, two); if (s) aw.push(dot(w, wrong) / s); }
  }
  return { draws: DRAWS, effective_voters: range(ev), effective_voters_answered: range(ea), ...(errs !== null ? { all_wrong_share: range(aw) } : {}) };
}

// One line for people when a judge has no vote on a question that others answered, else null.
export function missingNote(args) {
  const votes = get(args, "votes");
  if (!obj(votes) || !Object.values(votes).every(obj)) return null;
  const missing = obj(args.missing) ? args.missing : {};
  const qs = new Set([...Object.values(votes), ...Object.values(missing).filter(obj)].flatMap((v) => Object.keys(v)));
  const gone = [...new Set([...Object.keys(votes), ...Object.keys(missing)])].sort(cpCmp)
    .map((v) => [v, [...qs].filter((q) => none(get(get(votes, v), q))).length]).filter(([, n]) => n).map(([v, n]) => `${v} on ${n} of ${qs.size}`);
  if (!gone.length) return null;
  return `no answer from: ${gone.join("; ")}. A judge that goes missing can make a panel look more independent than it is. ` +
    "--details shows the numbers on the questions every judge answered.";
}

// The input with every object of names rebuilt without a prototype, so that a question called constructor is only a question.
const bare = (x) => (obj(x) ? plain(Object.entries(x)) : x);
const bareInput = (args) => (obj(args) ? { ...args, votes: obj(args.votes) ? plain(Object.entries(args.votes).map(([v, r]) => [v, bare(r)])) : args.votes, gold: bare(args.gold) } : args);

export function details(input) {
  const args = bareInput(input), m = measure(args);
  if (m.error) return { error: m.error };
  const votes = args.votes, voters = Object.keys(votes).sort(cpCmp), abst = abstainSet(args);
  const qids = [...new Set(Object.values(votes).flatMap((v) => Object.keys(v)))].sort(cpCmp);
  const { error, missing, cards, rules } = check(args, votes);
  if (error) return { error };
  const rows = [], state = [];
  for (const v of voters) {
    const r = new Map(), s = new Map();
    for (const q of qids) {
      const c = get(votes[v], q), gone = none(c);
      r.set(q, gone || abst.has(norm(c)) ? null : c);
      s.set(q, gone ? "missing" : r.get(q) === null ? "abstained" : "answered");
    }
    rows.push(r); state.push(s);
  }
  const labels = [...new Set([...rows.flatMap((r) => [...r.values()]).filter((c) => c !== null), ...(args.options || []).filter((o) => !abst.has(norm(o)))])].sort(cpCmp);
  const k = Math.max(2, labels.length);
  const gold = none(args.gold) ? null : args.gold;
  const G = gold === null ? [] : qids.filter((q) => typeof get(gold, q) === "string" && !abst.has(norm(gold[q])));
  const errors = (rs) => (gold === null ? null : new Map(G.map((q) => [q, rs.map((r) => (r.get(q) === null ? null : r.get(q) === gold[q] ? 0 : 1))])));
  const errs = errors(rows);
  const asked = [...new Set([...qids, ...Object.values(missing).flatMap((x) => Object.keys(x))])].sort(cpCmp);
  const silent = Object.keys(missing).filter((v) => !own(votes, v)).sort(cpCmp);
  const cov = [], per = {}, incomplete = [], notes = [];
  for (const v of [...new Set([...voters, ...Object.keys(missing)])].sort(cpCmp)) {
    const s = own(votes, v) ? state[voters.indexOf(v)] : new Map();
    const ans = asked.filter((q) => s.get(q) === "answered").length, ab = asked.filter((q) => s.get(q) === "abstained").length;
    const why = new Map();
    for (const q of asked) if ((s.get(q) ?? "missing") === "missing") { const r = get(get(missing, v), q) ?? NO_RECORD; why.set(r, (why.get(r) || 0) + 1); }
    const reasons = [...why].sort((a, b) => cpCmp(a[0], b[0])), gone = asked.length - ans - ab;
    cov.push([v, { answered: ans, abstained: ab, missing: gone, share: fmt(ans / asked.length), reasons: plain(reasons) }]);
    if (gone) notes.push(`${v} has no answer on ${gone} of ${asked.length} questions (${reasons.map(([r, n]) => `${r}: ${n}`).join(", ")}).`);
  }
  for (const q of asked) {
    const no = voters.filter((v, i) => state[i].get(q) !== "answered"), n = String(voters.length - no.length);
    per[n] = (per[n] || 0) + 1;
    if (no.length) incomplete.push([q, no]);
  }
  const holes = new Set(incomplete.map(([q]) => q)), full = qids.filter((q) => !holes.has(q));
  const everything = { questions: qids.length, effective_voters: m.effective_voters, effective_voters_answered: m.effective_voters_answered,
    mean_pairwise_agreement: m.mean_pairwise_agreement,
    ...(errs !== null ? { gold_questions: m.gold.questions, mean_error_phi: m.gold.mean_error_phi, kish_effective_voters: m.gold.kish_effective_voters,
      all_wrong: m.joint_errors.all_wrong, all_wrong_share: m.joint_errors.all_wrong_share } : {}) };
  const complete = full.length >= 2 ? numbers(rows, errs, full, k) : null;
  let filled = null;
  if (state.some((s) => [...s.values()].includes("missing"))) {
    const real = labels.length > 1 ? labels : ["(other)", ...labels];
    const fill = (against) => { const f = filledRows(rows, state, qids, real, against); return numbers(f, errors(f), qids, k); };
    filled = { as_the_others: fill(false), against_the_others: fill(true) };
    notes.push(`On all ${qids.length} questions the panel reads ${m.effective_voters}. A missing answer counts as no agreement, so a judge that goes missing can make ` +
      "a panel look more independent than it is.");
    notes.push(complete !== null ? `On the ${full.length} questions every judge answered it reads ${complete.effective_voters}. If the missing answers are the hard questions, that number has ` +
      "lost them too." : "Fewer than two questions were answered by every judge, so there is no number for those alone.");
    notes.push(`Had the missing answers been those most of the others gave, it would read ${filled.as_the_others.effective_voters}; had they gone against the others, ` +
      `${filled.against_the_others.effective_voters}. The gap is what the missing answers can hide.`);
  }
  if (silent.length) notes.push(`Never answered, and not counted as judges: ${silent.join(", ")}.`);
  const pairs = [];
  for (let a = 0; a < voters.length; a++) for (let b = a + 1; b < voters.length; b++) {
    const both = qids.filter((q) => rows[a].get(q) !== null && rows[b].get(q) !== null), same = both.filter((q) => rows[a].get(q) === rows[b].get(q)).length;
    const p = { voters: [voters[a], voters[b]], questions: both.length, same, agreement: both.length ? fmt(same / both.length) : null };
    if (errs !== null) {
      const [n, phi] = phiOf(errs, G, a, b);
      Object.assign(p, { gold_questions: n[0] + n[1] + n[2] + n[3], both_wrong: n[0], only_first_wrong: n[1], only_second_wrong: n[2], both_right: n[3], error_phi: phi !== null ? fmt(phi) : null });
    }
    pairs.push(p);
  }
  const out = { voters: voters.length,
    coverage: { questions: asked.length, complete_questions: full.length, voters: plain(cov), answers_per_question: per, incomplete: plain(incomplete), never_answered: silent },
    all_questions: everything, complete_questions: complete, missing_filled: filled, pairs, question_bootstrap: bootstrap(rows, errs, qids, k, m.seed) };
  if (cards !== null) {
    const groups = new Map();
    for (const [v, c] of cards) if (c.has("model")) {
      const id = JSON.stringify(["provider", "model", "revision"].map((f) => c.get(f) ?? null));
      groups.set(id, [...(groups.get(id) || []), v]);
    }
    const same = [...groups.values()].filter((g) => g.length > 1).sort((a, b) => cpCmp(a[0], b[0]));
    const unpinned = [...cards].filter(([, c]) => c.has("model") && !c.has("revision")).map(([v]) => v);
    out.judges = { cards: plain([...cards].map(([v, c]) => [v, plain(c)])), same_model: same, without_card: voters.filter((v) => !cards.has(v)), without_revision: unpinned };
    for (const g of same) notes.push(`The same model by its card: ${g.join(", ")}.`);
    if (unpinned.length) notes.push(`No revision on the card of: ${unpinned.join(", ")}. The same name can be another model next month.`);
  }
  if (rules !== null) {
    out.rules = plain(Object.keys(rules).sort(cpCmp).map((r) => {
      const xs = Object.values(rules[r]), ok = xs.filter((x) => x === "pass").length, no = xs.filter((x) => x === "fail").length;
      return [r, { questions: ok + no, passed: ok, pass_rate: ok + no ? fmt(ok / (ok + no)) : null }];
    }));
  }
  return { ...out, notes, seed: m.seed, details_method: DETAILS_V1 };
}
