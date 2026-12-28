// yoriai-convert-v1: the votes of a judge panel, read from the files that evaluation tools write (CONVERT.md).
//   fromPromptfoo(doc, { questionVar })   the results file of `promptfoo eval -o results.json`
//   fromInspect(doc, { scorers })          an Inspect AI eval log as JSON (--log-format json, or `inspect log dump`)
//   fromDeepeval(doc)                      a DeepEval test run as JSON (test_run_<time>.json in results_folder)
//   fromOtel(doc, { questionAttr, judgeAttr, passAt, scorers })   the gen_ai.evaluation.result events of OpenTelemetry data
// All return {votes: {voter: {question: label}}}, the input of yoriai-measure-v2, and throw Errors with the texts of
// CONVERT.md. python/yoriai_convert.py gives the same votes and the same errors on vectors/convert-v1.json.
// No dependencies beyond js/measure.js (its "%.3f"). Works in browsers, Node 18+ and Cloudflare Workers.
import { fmt, cpCmp, put } from "./measure.js";

export const CONVERT_V1 = "yoriai-convert-v1";
// promptfoo's model-graded assertions: each one is a judge. A "not-" prefix negates an assertion; its verdict is still a vote.
export const MODEL_GRADED = ["llm-rubric", "model-graded-closedqa", "model-graded-factuality", "factuality", "g-eval", "search-rubric",
  "agent-rubric", "answer-relevance", "context-faithfulness", "context-recall", "context-relevance", "conversation-relevance"];
const SAFE = 2 ** 53;
const obj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// A score as a label: a string as it is; true and false; an integral number up to 2^53 as an integer; another number with
// three decimals, as yoriai-measure-v2 writes numbers. Anything else (null, NaN, a list, an object) is no vote.
export function label(v) {
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "string") return v;
  if (typeof v === "number") {
    if (!Number.isFinite(v) || Math.abs(v) > SAFE) return null;
    return Number.isInteger(v) ? String(v) : fmt(v);
  }
  return null;
}

// JSON values compared as values: key order does not matter, and true and false are not the numbers 1 and 0.
function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (obj(a)) {
    if (!obj(b)) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => own(b, k) && same(a[k], b[k]));
  }
  return typeof a === "number" && typeof b === "number" && a === b;
}

// Names for the voters: base for each source, numbered "name #1", "name #2", ... in the order the sources were first met
// wherever two sources would get the same name.
function numberNames(sources, base) {
  const count = new Map(), seen = new Map(), names = new Map();
  for (const s of sources) count.set(base.get(s), (count.get(base.get(s)) || 0) + 1);
  for (const s of sources) {
    const b = base.get(s);
    if (count.get(b) > 1) { seen.set(b, (seen.get(b) || 0) + 1); names.set(s, `${b} #${seen.get(b)}`); } else names.set(s, b);
  }
  return names;
}

function votesOf(sources, base, cells, empty) {
  const names = numberNames(sources, base), votes = {};
  for (const s of sources) if (!own(votes, names.get(s))) put(votes, names.get(s), {});
  for (const [s, q, lb] of cells) put(votes[names.get(s)], q, lb);
  for (const v of Object.keys(votes)) if (!Object.keys(votes[v]).length) delete votes[v];
  if (!Object.keys(votes).length) throw new Error("no judges: " + empty);
  return { votes };
}

// ---- promptfoo ----
function pfResults(doc) {
  if (obj(doc) && obj(doc.results) && Array.isArray(doc.results.results)) return doc.results.results;
  if (obj(doc) && Array.isArray(doc.results)) return doc.results;
  if (Array.isArray(doc)) return doc;
  throw new Error("not a promptfoo results file: no list of results (write one with promptfoo eval -o results.json)");
}
const pfType = (a) => { const t = obj(a) && typeof a.type === "string" ? a.type : ""; return t.startsWith("not-") ? t.slice(4) : t; };
const pfIsJudge = (c) => obj(c) && obj(c.assertion) && MODEL_GRADED.includes(pfType(c.assertion));
// The judge verdicts of one result, in the order of its component results: the model-graded ones, and, at the place of an
// assert-set, those inside it that the top level does not already repeat (promptfoo lists a set's members both inside it and
// at the top level).
function pfJudges(result) {
  const g = result.gradingResult;
  const comps = obj(g) && Array.isArray(g.componentResults) ? g.componentResults : [];
  const top = comps.filter(pfIsJudge), found = [];
  const walk = (cs, depth) => {
    for (const c of cs) {
      if (!obj(c)) continue;
      if (pfIsJudge(c)) { if (depth === 0 || !top.some((t) => same(c, t))) found.push(c); }
      else if (Array.isArray(c.componentResults)) walk(c.componentResults, depth + 1);
    }
  };
  walk(comps, 0);
  return found;
}
// A name: a string that is not empty, as it is.
const text = (x) => typeof x === "string" && x !== "";
function pfName(a) {
  if (text(a.metric)) return a.metric;
  const p = a.provider;
  if (text(p)) return p;
  if (obj(p)) for (const k of ["label", "id"]) if (text(p[k])) return p[k];
  return pfType(a);
}
// A whole number (0, 1, 2.0, ...) up to 2^53; null for anything else, true and false included.
const whole = (x) => (typeof x === "number" && Number.isInteger(x) && Math.abs(x) <= SAFE ? x : null);

// The votes of the model-graded assertions (llm-rubric and the like) of a promptfoo results file. A voter is one such
// assertion, named by its metric, else its grading provider's label or id, else its type; a question is one test (and
// prompt), "t<testIdx>" or the test variable questionVar; the label is "pass" or "fail". A grader error (metadata.graderError
// true, as promptfoo marks it) is no vote.
export function fromPromptfoo(doc, { questionVar = null } = {}) {
  const rows = pfQuestions(doc, questionVar).map(([q, r]) => [q, pfJudges(r)]);
  const base = new Map(), sources = [], cells = [], key = new Map();
  for (const [q, judges] of rows) {
    const occur = new Map();
    for (const c of judges) {
      const b = pfName(c.assertion);
      occur.set(b, (occur.get(b) || 0) + 1);
      const id = JSON.stringify([b, occur.get(b)]);
      if (!key.has(id)) { key.set(id, id); base.set(id, b); sources.push(id); }
      if ((obj(c.metadata) && c.metadata.graderError === true) || typeof c.pass !== "boolean") continue;
      cells.push([id, q, c.pass ? "pass" : "fail"]);
    }
  }
  return votesOf(sources, base, cells, "the results hold no model-graded assertion (llm-rubric and the like) with a verdict");
}

// The results of the file, each with the name of its question (CONVERT.md 3.2).
function pfQuestions(doc, questionVar) {
  const results = pfResults(doc);
  const multi = results.some((r) => obj(r) && r.promptIdx !== undefined && r.promptIdx !== null && whole(r.promptIdx) !== 0);
  const rows = [], seen = new Map();
  results.forEach((r, k) => {
    if (!obj(r)) throw new Error(`result ${k} is not an object`);
    if (whole(r.testIdx) === null) throw new Error(`result ${k} has no testIdx`);
    let q;
    if (questionVar !== null && questionVar !== undefined) {
      const v = obj(r.vars) && own(r.vars, questionVar) ? r.vars[questionVar] : null;
      q = label(v);
      if (q === null || q === "") throw new Error(`result ${k} has no test variable ${questionVar}`);
    } else q = `t${whole(r.testIdx)}`;
    if (multi) {
      const p = r.promptIdx !== undefined && r.promptIdx !== null ? whole(r.promptIdx) : 0;
      if (p === null) throw new Error(`result ${k} has a promptIdx that is not a whole number`);
      q += `.p${p}`;
    }
    seen.set(q, (seen.get(q) || 0) + 1);
    if (seen.get(q) > 1) q = `${q}#${seen.get(q)}`;
    rows.push([q, r]);
  });
  return rows;
}

// ---- Inspect AI ----
function insModels(spec) {
  const m = obj(spec) && obj(spec.options) ? spec.options.model : undefined;
  const items = Array.isArray(m) ? m : m !== undefined && m !== null ? [m] : [];
  const out = [];
  for (const x of items) {
    if (text(x)) out.push(x);
    else if (obj(x) && text(x.model)) out.push(x.model);
    else return [];
  }
  return out;
}
// The scorers of the log, by the key their scores carry: score_name, else the name made unique as Inspect does it
// (name, name1, name2, ... in the order of the scorers).
function insSpecs(doc) {
  const specs = obj(doc.eval) && Array.isArray(doc.eval.scorers) ? doc.eval.scorers : [];
  const byKey = new Map(), used = [];
  for (const s of specs) {
    if (!obj(s)) continue;
    let k = typeof s.score_name === "string" && s.score_name ? s.score_name : null;
    if (k === null) {
      if (typeof s.name !== "string" || !s.name) continue;
      k = s.name;
      for (let n = 1; used.includes(k); n++) k = `${s.name}${n}`;
    }
    used.push(k);
    byKey.set(k, s);
  }
  return byKey;
}

// The votes of an Inspect AI eval log (JSON). A voter is a scorer, or each grader of a scorer that reduced a panel
// (model_graded_qa or model_graded_fact with a list of models: the votes in its metadata "panel"); it is named by its
// model when the log names one model for it, else by the scorer's key ("key[i]" for the i-th grader). A question is a
// sample ("<id>", or "<id>#<epoch>" when the log has epochs after the first). scorers: the keys to read; all by default.
export function fromInspect(doc, { scorers = null } = {}) {
  const samples = obj(doc) ? doc.samples : undefined;
  if (!Array.isArray(samples) || !samples.length) {
    throw new Error("not an Inspect AI eval log with samples (write it with --log-format json, or run inspect log dump LOG.eval)");
  }
  if (scorers !== null && scorers !== undefined) {
    const keys = new Set();
    for (const s of samples) if (obj(s) && obj(s.scores)) for (const k of Object.keys(s.scores)) keys.add(k);
    const missing = scorers.filter((k) => !keys.has(k));
    if (missing.length) {
      const have = [...keys].sort(cpCmp).join(", ") || "none";
      throw new Error(`no scores named ${missing.join(", ")} in the log (it has ${have})`);
    }
  }
  const specs = insSpecs(doc);
  const multi = samples.some((s) => obj(s) && s.epoch !== undefined && s.epoch !== null && whole(s.epoch) !== 1);
  const base = new Map(), sources = [], cells = [], seen = new Set();
  samples.forEach((s, n) => {
    if (!obj(s)) throw new Error(`sample ${n} is not an object`);
    let q = typeof s.id === "string" ? s.id : whole(s.id) !== null ? String(whole(s.id)) : null;
    if (q === null || q === "") throw new Error(`sample ${n} has no id`);
    if (multi) {
      const e = s.epoch !== undefined && s.epoch !== null ? whole(s.epoch) : 1;
      if (e === null) throw new Error(`sample ${q} has an epoch that is not a whole number`);
      q += `#${e}`;
    }
    if (seen.has(q)) throw new Error(`sample ${q} appears twice`);
    seen.add(q);
    const scores = obj(s.scores) ? s.scores : {};
    for (const k of Object.keys(scores).sort(cpCmp)) { // by code point, so that the order of the file does not matter
      const sc = scores[k];
      if ((scorers !== null && scorers !== undefined && !scorers.includes(k)) || !obj(sc)) continue;
      const models = insModels(specs.get(k));
      const panel = obj(sc.metadata) ? sc.metadata.panel : undefined;
      if (obj(panel) && Array.isArray(panel.votes)) {
        const size = panel.votes.length;
        panel.votes.forEach((v, i) => {
          const id = JSON.stringify([k, i]);
          if (!base.has(id)) { base.set(id, models.length === size ? models[i] : `${k}[${i + 1}]`); sources.push(id); }
          const lb = label(v);
          if (lb !== null) cells.push([id, q, lb]);
        });
      } else {
        const id = JSON.stringify([k, -1]);
        if (!base.has(id)) { base.set(id, models.length === 1 ? models[0] : k); sources.push(id); }
        const lb = label(sc.value);
        if (lb !== null) cells.push([id, q, lb]);
      }
    }
  });
  return votesOf(sources, base, cells, "the log holds no scores with a value");
}

// ---- DeepEval ----
// The test cases of a DeepEval test run: those of testCases, then those of conversationalTestCases.
function deCases(doc) {
  const lists = obj(doc) ? [doc.testCases, doc.conversationalTestCases] : [];
  if (!lists.some(Array.isArray)) {
    throw new Error("not a DeepEval test run (save one with DisplayConfig(results_folder=...) or DEEPEVAL_RESULTS_FOLDER)");
  }
  return lists.filter(Array.isArray).flat();
}
// The judges among the entries of metricsData or classifications: objects whose name and evaluationModel are names.
const deEntries = (c, key) => (Array.isArray(c[key]) ? c[key].filter((e) => obj(e) && text(e.name) && text(e.evaluationModel)) : []);

// The classifiers of a test case: the entries of classifications with the same name and evaluation model, together.
function deGroups(c) {
  const groups = new Map();
  let last = null;
  for (const e of Array.isArray(c.classifications) ? c.classifications : []) {
    if (!(obj(e) && text(e.name))) last = null;
    else if (text(e.evaluationModel)) {
      const b = `${e.name} (${e.evaluationModel})`;
      if (!groups.has(b)) groups.set(b, []);
      groups.get(b).push(e);
      last = b;
    } else if (last !== null && groups.get(last)[0].name === e.name) {
      // A further label of the classifier just named: DeepEval writes the evaluation model on the first only.
      groups.get(last).push(e);
    } else last = null;
  }
  return [...groups.values()];
}

// The votes of a DeepEval test run (the test_run_<time>.json DeepEval writes to results_folder or DEEPEVAL_RESULTS_FOLDER,
// or .deepeval/.latest_run_full.json). A voter is a metric or a classifier that names its evaluation model, named
// "<name> (<evaluationModel>)"; a question is a test case, named by its name. A metric votes "pass" or "fail" from its
// success, and has no vote when it recorded an error (DeepEval writes success false there); a classifier votes its label,
// and has no vote when it gave no label, gave more than one, or recorded an error.
export function fromDeepeval(doc) {
  const base = new Map(), sources = [], cells = [], seen = new Map();
  deCases(doc).forEach((c, k) => {
    if (!obj(c)) throw new Error(`test case ${k} is not an object`);
    if (!text(c.name)) throw new Error(`test case ${k} has no name`);
    let q = c.name;
    seen.set(q, (seen.get(q) || 0) + 1);
    if (seen.get(q) > 1) q = `${q}#${seen.get(q)}`;
    const occur = new Map();
    const source = (e) => {
      const b = `${e.name} (${e.evaluationModel})`;
      occur.set(b, (occur.get(b) || 0) + 1);
      const id = JSON.stringify([b, occur.get(b)]);
      if (!base.has(id)) { base.set(id, b); sources.push(id); }
      return id;
    };
    for (const e of deEntries(c, "metricsData")) {
      const id = source(e);
      if (typeof e.success === "boolean" && !text(e.error)) cells.push([id, q, e.success ? "pass" : "fail"]);
    }
    for (const g of deGroups(c)) {
      const id = source(g[0]);
      const labelled = g.filter((e) => text(e.label));
      if (labelled.length === 1 && !g.some((e) => text(e.error))) cells.push([id, q, labelled[0].label]);
    }
  });
  return votesOf(sources, base, cells, "the test run holds no metric or classifier with an evaluation model and a verdict");
}

// ---- What stands beside the votes (DETAILS.md): the judges that ran and gave no vote, and why; a card per judge; the rules ----
// Keeps the fields that say the same in every entry of a judge; one that changes from entry to entry is left out.
function card(cards, id, fields) {
  if (!cards.has(id)) cards.set(id, new Map());
  const c = cards.get(id);
  for (const [f, x] of fields) {
    const t = label(x);
    if (!c.has(f)) c.set(f, t);
    else if (c.get(f) !== t) c.set(f, null);
  }
}
function rule(rules, ran, name, q, x) {
  ran.set(name, (ran.get(name) || 0) + 1);
  const key = ran.get(name) === 1 ? name : `${name} #${ran.get(name)}`;
  if (!rules.has(key)) rules.set(key, new Map());
  if (!rules.get(key).has(q)) rules.get(key).set(q, x);
}
const plain = (m) => { const o = Object.create(null); for (const [k, v] of m) o[k] = v instanceof Map ? plain(v) : v; return o; };
function beside(sources, base, votes, gone, cards, rules) {
  const names = numberNames(sources, base), missing = new Map();
  for (const [id, q, why] of gone) {
    const n = names.get(id);
    if (!missing.has(n)) missing.set(n, new Map());
    missing.get(n).set(q, why);
  }
  const judges = new Map(sources.map((id) => [names.get(id), new Map([...cards.get(id)].filter(([, t]) => t !== null))]));
  return { votes: votes.votes, missing: plain(missing), rules: plain(rules), judges: plain(judges) };
}

// DETAILS.md section 8.1: what an error's own words say about why the verdict is missing. The first phrase found decides, in this order.
const WHY = [
  ["rate limit", ["rate limit", "rate limits", "rate limited", "ratelimit", "ratelimited", "too many requests", "quota", "throttle", "throttled", "throttling", "overloaded", "resource exhausted", "code 429", "status 429", "error 429", "http 429"]],
  ["timeout", ["timeout", "timeouts", "timed out", "etimedout", "deadline exceeded"]],
  ["cut off", ["length limit", "length finish", "finish reason length", "stop reason max tokens", "truncated"]],
  ["refusal", ["refusal", "refused to answer", "refused to respond", "refused to evaluate", "content filter", "content filtered", "content policy", "content management policy", "safety filter", "safety filters", "safety setting", "safety settings", "blocked by safety", "finish reason safety", "prohibited content"]],
  ["broken or empty JSON", ["invalid json", "json invalid", "valid json", "malformed json", "json decode", "extract json", "parse json", "json parse", "expecting value", "unexpected token", "unexpected end of json", "unterminated string", "empty response", "empty output", "no output"]],
  ["schema", ["validation error", "validation errors", "field required", "expected schema", "schema validation", "schema mismatch"]],
];
const WHY_ALONE = new Map([["429", "rate limit"], ["length", "cut off"], ["max tokens", "cut off"]]);

// The words of an error, lowercase, one space between them: letters and digits of ASCII, broken where a capital starts a word.
function errorWords(text) {
  text = text.split("Traceback (most recent call last)")[0];
  const up = (c) => c >= "A" && c <= "Z" && c.length === 1, low = (c) => c >= "a" && c <= "z" && c.length === 1, digit = (c) => c >= "0" && c <= "9" && c.length === 1;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i], p = i ? text[i - 1] : " ";
    if (!(up(c) || low(c) || digit(c))) { out += " "; continue; }
    if (up(c) && (low(p) || digit(p) || (up(p) && i + 1 < text.length && low(text[i + 1])))) out += " ";
    out += up(c) ? String.fromCharCode(c.charCodeAt(0) + 32) : c;
  }
  return out.split(" ").filter((x) => x).join(" ");
}

// "error: <kind>" when the words of the error name one of the kinds of DETAILS.md section 8.1, else "error".
export function errorReason(text) {
  const words = typeof text === "string" ? errorWords(text) : "";
  if (WHY_ALONE.has(words)) return "error: " + WHY_ALONE.get(words);
  for (const [kind, phrases] of WHY) if (phrases.some((p) => ` ${words} `.includes(` ${p} `))) return "error: " + kind;
  return "error";
}

// fromDeepeval's votes, and beside them: missing (a judge that ran on a test case and gave no vote, with the reason), judges
// (a card each: metric, model, threshold, strict_mode, as the file has them) and rules (the metrics that name no evaluation
// model: exact match, JSON checks and the like, pass or fail per test case).
export function detailsFromDeepeval(doc) {
  const votes = fromDeepeval(doc);
  const base = new Map(), sources = [], gone = [], cards = new Map(), rules = new Map(), seen = new Map();
  for (const c of deCases(doc)) {
    let q = c.name;
    seen.set(q, (seen.get(q) || 0) + 1);
    if (seen.get(q) > 1) q = `${q}#${seen.get(q)}`;
    const occur = new Map(), ran = new Map();
    const source = (e, fields) => {
      const b = `${e.name} (${e.evaluationModel})`;
      occur.set(b, (occur.get(b) || 0) + 1);
      const id = JSON.stringify([b, occur.get(b)]);
      if (!base.has(id)) { base.set(id, b); sources.push(id); }
      card(cards, id, [["metric", e.name], ["model", e.evaluationModel], ...fields.map(([f, k]) => [f, e[k]])]);
      return id;
    };
    for (const e of deEntries(c, "metricsData")) {
      const id = source(e, [["threshold", "threshold"], ["strict_mode", "strictMode"]]);
      if (text(e.error)) gone.push([id, q, errorReason(e.error)]);
      else if (typeof e.success !== "boolean") gone.push([id, q, "no verdict"]);
    }
    for (const e of Array.isArray(c.metricsData) ? c.metricsData : []) {
      if (obj(e) && text(e.name) && !text(e.evaluationModel)) rule(rules, ran, e.name, q, typeof e.success === "boolean" && !text(e.error) ? (e.success ? "pass" : "fail") : null);
    }
    for (const g of deGroups(c)) {
      const id = source(g[0], []);
      const n = g.filter((e) => text(e.label)).length;
      if (g.some((e) => text(e.error))) gone.push([id, q, errorReason(g.find((e) => text(e.error)).error)]);
      else if (n !== 1) gone.push([id, q, n ? "more than one label" : "no label"]);
    }
  }
  return beside(sources, base, votes, gone, cards, rules);
}

// fromPromptfoo's votes, and beside them: missing (a grader that ran and gave no verdict, with the reason), judges (a card each:
// type, metric and model, the model being the grading provider's id) and rules (the assertions no model grades: contains,
// is-json and the like, pass or fail per test).
export function detailsFromPromptfoo(doc, { questionVar = null } = {}) {
  const votes = fromPromptfoo(doc, { questionVar });
  const base = new Map(), sources = [], gone = [], cards = new Map(), rules = new Map();
  for (const [q, r] of pfQuestions(doc, questionVar)) {
    const occur = new Map(), ran = new Map();
    for (const c of pfJudges(r)) {
      const a = c.assertion, b = pfName(a);
      occur.set(b, (occur.get(b) || 0) + 1);
      const id = JSON.stringify([b, occur.get(b)]);
      if (!base.has(id)) { base.set(id, b); sources.push(id); }
      const p = obj(a.provider) ? a.provider.id : a.provider;
      const script = text(p) && (p.includes("://") || p.startsWith("exec:") || p.startsWith("python:")); // a program or an address, not a model's name
      card(cards, id, [["type", pfType(a)], ["metric", a.metric], [script ? "provider" : "model", text(p) ? p : null]]);
      if (obj(c.metadata) && c.metadata.graderError === true) gone.push([id, q, errorReason(c.reason)]);
      else if (typeof c.pass !== "boolean") gone.push([id, q, "no verdict"]);
    }
    for (const c of pfRules(r)) rule(rules, ran, text(c.assertion.metric) ? c.assertion.metric : c.assertion.type, q, typeof c.pass === "boolean" ? (c.pass ? "pass" : "fail") : null);
  }
  return beside(sources, base, votes, gone, cards, rules);
}

// The assertions of one result that no model graded, in the order and with the care for repeats of pfJudges.
function pfRules(result) {
  const g = result.gradingResult;
  const comps = obj(g) && Array.isArray(g.componentResults) ? g.componentResults : [];
  const is = (c) => obj(c) && obj(c.assertion) && text(c.assertion.type) && !pfIsJudge(c) && !Array.isArray(c.componentResults);
  const top = comps.filter(is), found = [];
  const walk = (cs, depth) => {
    for (const c of cs) {
      if (is(c)) { if (depth === 0 || !top.some((t) => same(c, t))) found.push(c); }
      else if (obj(c) && !pfIsJudge(c) && Array.isArray(c.componentResults)) walk(c.componentResults, depth + 1);
    }
  };
  walk(comps, 0);
  return found;
}

// ---- OpenTelemetry ----
export const OTEL_EVENT = "gen_ai.evaluation.result";

// The text of an OpenTelemetry file as fromOtel reads it: one JSON value, or, when it is not one, the list of its lines (the
// file exporter of the OpenTelemetry Collector writes one JSON object per line).
export function otelLines(t) {
  try { return JSON.parse(t); } catch { return t.split("\n").filter((l) => /[^ \t\r]/.test(l)).map((l) => JSON.parse(l)); }
}

// An OTLP attribute value (an object with one of stringValue, boolValue, intValue, doubleValue) as a JSON scalar.
function otValue(x) {
  if (!obj(x)) return null;
  if (typeof x.stringValue === "string") return x.stringValue;
  if (typeof x.boolValue === "boolean") return x.boolValue;
  if (typeof x.intValue === "string" && /^-?[0-9]{1,15}$/.test(x.intValue)) return Number(x.intValue);
  if (whole(x.intValue) !== null) return x.intValue;
  return typeof x.doubleValue === "number" ? x.doubleValue : null;
}
// The attributes of a record as a Map; a key that comes twice has its last value.
const otAttrs = (x) => new Map((Array.isArray(x.attributes) ? x.attributes : []).filter((a) => obj(a) && text(a.key)).map((a) => [a.key, otValue(a.value)]));
const otList = (x, ...path) => path.reduce((here, k) => here.flatMap((o) => (Array.isArray(o[k]) ? o[k].filter(obj) : [])), [x]);
// The span a record belongs to, "<traceId>/<spanId>" in lower case, or null when it names none.
function otSpan(trace, span) {
  const ok = (x, n) => typeof x === "string" && x.length === n && /^[0-9a-fA-F]+$/.test(x) && /[^0]/.test(x);
  return ok(trace, 32) && ok(span, 16) ? `${trace}/${span}`.toLowerCase() : null;
}
// A result as it is compared with another: its span and its attributes, each value by its type and its label.
const otKey = (at, sp) => JSON.stringify([sp, [...at].map(([k, v]) => [k, typeof v === "boolean" ? "b" : typeof v === "string" ? "s" : "n", label(v) || ""]).sort((a, b) => cpCmp(a[0], b[0]))]);

// The evaluation results of the file, in its order, and the attributes of the spans in it by their name.
function otResults(doc) {
  const docs = Array.isArray(doc) ? doc : [doc];
  if (!docs.some((d) => obj(d) && (Array.isArray(d.resourceLogs) || Array.isArray(d.resourceSpans)))) {
    throw new Error("not OpenTelemetry data: no resourceLogs and no resourceSpans (write it with the file exporter of the OpenTelemetry Collector)");
  }
  const results = [], spans = new Map(), logged = new Set(), time = (x) => (text(x) && x !== "0" ? x : null);
  for (const d of docs) {
    if (!obj(d)) continue;
    for (const r of otList(d, "resourceLogs", "scopeLogs", "logRecords")) {
      const at = otAttrs(r);
      if (r.eventName === OTEL_EVENT || (!text(r.eventName) && at.get("event.name") === OTEL_EVENT)) {
        const sp = otSpan(r.traceId, r.spanId);
        results.push({ at, sp, when: time(r.timeUnixNano) || time(r.observedTimeUnixNano), event: false });
        logged.add(otKey(at, sp));
      }
    }
    for (const s of otList(d, "resourceSpans", "scopeSpans", "spans")) {
      const sp = otSpan(s.traceId, s.spanId);
      if (sp !== null) spans.set(sp, otAttrs(s));
      for (const e of otList(s, "events")) if (e.name === OTEL_EVENT) results.push({ at: otAttrs(e), sp, when: time(e.timeUnixNano), event: true });
    }
  }
  // openlit writes a result on the span and as a log record: a span event that a log record of that span repeats is left out.
  return [results.filter((r) => !(r.event && logged.has(otKey(r.at, r.sp)))), spans];
}

// A JSON object kept in a string attribute, or an empty one.
function otJson(x) {
  if (typeof x !== "string") return {};
  try { const v = JSON.parse(x); return obj(v) ? v : {}; } catch { return {}; }
}
// Who gave a result, from the result itself: [evaluator, version, model], each a name or null (CONVERT.md 7.4).
function otJudge(at) {
  const pick = (...xs) => xs.find(text) ?? null, get = (o, k) => (obj(o) && own(o, k) ? o[k] : null);
  const bag = otJson(at.get("internal_properties")); // azure-ai-evaluation
  const spec = get(otJson(at.get("gen_ai.evaluation.evaluator.source")), "arguments"); // pydantic-evals
  return [pick(at.get("gen_ai.evaluation.evaluator.id"), get(bag, "gen_ai.evaluation.testing_criteria.name"), get(bag, "gen_ai.evaluator.id"), get(bag, "gen_ai.evaluator.name")),
    pick(at.get("gen_ai.evaluation.evaluator.version"), get(bag, "gen_ai.evaluator.version")), pick(get(spec, "model"))];
}

function otRead(doc, { questionAttr = null, judgeAttr = null, passAt = null, scorers = null } = {}) {
  if (passAt !== null && !(typeof passAt === "number" && Number.isFinite(passAt))) throw new Error("pass_at must be a number");
  const [results, spans] = otResults(doc);
  if (scorers !== null) {
    const have = new Set(results.map((r) => r.at.get("gen_ai.evaluation.name")).filter(text));
    const missing = scorers.filter((k) => !have.has(k));
    if (missing.length) throw new Error(`no evaluations named ${missing.join(", ")} in the data (it has ${[...have].sort(cpCmp).join(", ") || "none"})`);
  }
  // The output a span produced: the response id on the span itself, else the one id that results on that span give.
  const ids = new Map(), ofSpan = new Map();
  for (const { at, sp } of results) {
    const id = at.get("gen_ai.response.id");
    if (sp !== null && text(id)) { if (!ids.has(sp)) ids.set(sp, new Set()); ids.get(sp).add(id); }
  }
  for (const [sp, x] of ids) if (x.size === 1) ofSpan.set(sp, [...x][0]);
  for (const [sp, at] of spans) if (text(at.get("gen_ai.response.id"))) ofSpan.set(sp, at.get("gen_ai.response.id"));
  const base = new Map(), sources = [], cells = [], gone = [], cards = new Map(), rules = new Map(), ran = new Map(), once = new Set(), rows = [];
  results.forEach(({ at, sp, when }, k) => {
    const name = at.get("gen_ai.evaluation.name");
    if (!text(name)) throw new Error(`result ${k} has no gen_ai.evaluation.name`);
    if (scorers !== null && !scorers.includes(name)) return;
    let q;
    if (questionAttr !== null) {
      q = label(at.get(questionAttr)) || (sp !== null && spans.has(sp) ? label(spans.get(sp).get(questionAttr)) : null);
      if (!q) throw new Error(`result ${k} has no attribute ${questionAttr}`);
    } else if (text(at.get("gen_ai.response.id"))) q = at.get("gen_ai.response.id");
    else if (sp !== null) q = ofSpan.has(sp) ? ofSpan.get(sp) : sp;
    else throw new Error(`result ${k} names no output: it has no gen_ai.response.id and belongs to no span`);
    const [evaluator, version, model] = otJudge(at);
    let who;
    if (judgeAttr !== null) {
      who = label(at.get(judgeAttr));
      if (!who) throw new Error(`result ${k} has no attribute ${judgeAttr}`);
    } else who = [evaluator || model, version].filter(Boolean).join("@") || null;
    const voter = who ? `${name} (${who})` : name;
    let lb = at.get("gen_ai.evaluation.score.label"), score = at.get("gen_ai.evaluation.score.value");
    if (typeof score !== "number" || label(score) === null) score = null;
    const kind = at.get("gen_ai.evaluation.evaluator.type");
    let why = text(at.get("error.type")) ? errorReason(at.get("error.type")) : null;
    if (why === null && !text(lb)) {
      if (score === null) why = "no verdict";
      else if (passAt !== null) lb = score >= passAt ? "pass" : "fail";
      else if (whole(score) !== null) lb = label(score);
      else if (kind === "deterministic") why = "no verdict";
      else throw new Error(`result ${k} (${voter}) has a score and no label: say which score passes with pass_at`);
    }
    if (why !== null) lb = null;
    const id = JSON.stringify([name, who]);
    if (when !== null) {
      const same = JSON.stringify([q, id, when, why, lb]);
      if (once.has(same)) return; // one result, delivered twice
      once.add(same);
    }
    if (kind === "deterministic") {
      if (!ran.has(q)) ran.set(q, new Map());
      rule(rules, ran.get(q), voter, q, lb);
      return;
    }
    rows.push([q, id, who, voter, lb, why]);
    if (!base.has(id)) { base.set(id, voter); sources.push(id); }
    card(cards, id, [["metric", name], ["evaluator", evaluator], ["version", version], ["model", model], ["type", kind]]);
  });
  const cell = (q, id) => JSON.stringify([q, id]), given = new Map(), n = new Map();
  for (const [q, id, , , lb] of rows) { const c = cell(q, id); if (!given.has(c)) given.set(c, []); given.get(c).push(lb); }
  for (const [q, id, who, voter, lb, why] of rows) {
    const c = cell(q, id), mine = given.get(c), voted = mine.filter((x) => x !== null), many = (who === null ? mine : voted).length;
    if (judgeAttr === null && many > 1) {
      throw new Error(`output ${q} has ${many} results of ${voter}, and they do not tell whether one judge answered again or several judges did: give every judge ` +
        "its own gen_ai.evaluation.evaluator.id or gen_ai.evaluation.evaluator.version, or name the attribute that tells the judges apart with judge_attr");
    }
    if (lb === null) { if (!voted.length) gone.push([id, q, why]); continue; } // a judge that failed and was asked again has its vote
    n.set(c, (n.get(c) || 0) + 1);
    cells.push([id, n.get(c) === 1 ? q : `${q}#${n.get(c)}`, lb]);
  }
  const votes = votesOf(sources, base, cells, `the data hold no ${OTEL_EVENT} with a label or a score`);
  const voters = Object.keys(votes.votes), seen = new Set();
  let shared = voters.length < 2;
  for (const v of voters) for (const q of Object.keys(votes.votes[v])) { if (seen.has(q)) shared = true; seen.add(q); }
  if (!shared) {
    throw new Error("no output was judged by two judges: every result names another output (put the results on the span of the output they judge, " +
      "or set gen_ai.response.id, or name the attribute that holds the question with question_attr)");
  }
  return [sources, base, votes, gone, cards, rules];
}

// The votes of the gen_ai.evaluation.result events in OpenTelemetry data (OTLP as JSON, as the file exporter of the Collector
// writes it; otelLines() reads the file). A voter is an evaluation by one judge, "<gen_ai.evaluation.name> (<judge>)"; a
// question is the output that was judged: its gen_ai.response.id, else the span the result belongs to, else the attribute
// questionAttr. The label is the result's score label, or "pass" and "fail" by passAt. A result with an error is no vote.
// judgeAttr: the attribute that names the judge, where the results do not name it the usual way.
export const fromOtel = (doc, options = {}) => otRead(doc, options)[2];

// fromOtel's votes, and beside them: missing (a result with an error or with no verdict), judges (a card each: metric,
// evaluator, version, model and type, as the results have them) and rules (the results of a deterministic evaluator).
export const detailsFromOtel = (doc, options = {}) => beside(...otRead(doc, options));
