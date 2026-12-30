// Run portable/clause.mjs against vectors/clause-v1.json (yoriai-clause-v1, CLAUSE.md): node vectors/check_clause_js.mjs
// Each case goes through the commands as a user types them (read, question, ruling, --check) and through the functions behind them;
// vectors/check_clause_python.py does the same with python/yoriai_clause.py, and both have to give what the file says.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { clauseOf, main, questionFor, statementsOf } from "../portable/clause.mjs";
import { fingerprint, parsed, recordOf, requestOf, fileOf } from "../portable/council.mjs";

const sha = (b) => createHash("sha256").update(b).digest("hex"), MARK = /^(CLAUSE |RULING |RULING_[A-Z]+ |heard first: |Decided: |Not decided\. )/;
const bytes = (c, k) => (c[k + "_base64"] !== undefined ? Buffer.from(c[k + "_base64"], "base64") : c[k] === undefined ? undefined : Buffer.from(c[k], "utf8"));
export const why = (doc, message) => Object.entries(doc.reasons).find(([, re]) => new RegExp(re).test(message))?.[0] ?? "unknown: " + message;

// The record of a case: its own bytes, or made from the answers in it, judge by judge, item by item, as listed and turned.
export function recordFor(doc, c, q, judges) {
  if (c.record !== undefined) return Buffer.from(c.record, "utf8");
  const answers = new Map();
  judges.forEach((j, n) => c.answers[n].forEach(([content, finish_reason], k) => {
    const item = q.items[k >> 1], turn = k % 2;
    answers.set(`${j.name} ${item.id} ${turn}`, { ...doc.answer, content, finish_reason, ...(finish_reason === "length" ? { tokens: Array(512).fill(1) } : {}), request_sha256: sha(requestOf(q, item, turn)) });
  }));
  return Buffer.from(fileOf(recordOf(q, judges, answers)), "utf8");
}

async function cli(argv) {
  const said = []; let code, message = "";
  try { code = await main(argv, "check", (l) => said.push(String(l))); } catch (e) { code = 2; message = e.message; }
  const lines = said.join("\n").split("\n");
  if (code === 1) message = (lines.find((l) => l.startsWith("COUNCIL_DIFFERS ")) ?? lines.find((l) => l.startsWith("RULING_DIFFERS ")) ?? "").replace(/^\w+ /, "");
  return { code, message, lines, marks: lines.filter((l) => MARK.test(l)) };
}

export async function runCase(doc, c, tmp) {
  const at = (f) => join(tmp, f), got = {};
  writeFileSync(at("clause.json"), bytes(c, "clause"));
  const read = await cli(["read", at("clause.json")]);
  got.read_exit = read.code;
  if (read.code !== 0) return { ...got, stage: "clause", why: why(doc, read.message) };
  got.read_sha256 = sha(read.lines.join("\n"));
  const cl = clauseOf(parsed(readFileSync(at("clause.json"), "utf8"), "the clause"));
  got.clause_sha256 = fingerprint(cl);
  writeFileSync(at("statements.json"), bytes(c, "statements"));
  const question = await cli(["question", at("clause.json"), at("statements.json")]);
  got.question_exit = question.code;
  if (question.code !== 0) return { ...got, stage: "statements", why: why(doc, question.message) };
  const s = statementsOf(parsed(readFileSync(at("statements.json"), "utf8"), "the statements"), cl), q = questionFor(cl, s);
  got.statements_sha256 = fingerprint(s); got.question_sha256 = fingerprint(q); got.question_file_sha256 = sha(question.lines.join("\n"));
  const raw = recordFor(doc, c, q, cl.judges);
  got.record_sha256 = sha(raw);
  writeFileSync(at("record.json"), raw); rmSync(at("ruling.json"), { force: true });
  const ruling = await cli(["ruling", at("clause.json"), at("statements.json"), at("record.json"), "--out", at("ruling.json")]);
  got.ruling_exit = ruling.code;
  if (ruling.code !== 0) return { ...got, stage: "record", why: why(doc, ruling.message) };
  const file = readFileSync(at("ruling.json"));
  got.ruling_sha256 = sha(file); got.decision = JSON.parse(file.toString("utf8")).decision; got.marks = ruling.marks;
  if (c.check === undefined) return { ...got, stage: "done" };
  writeFileSync(at("other.json"), c.check === "same" ? file : Buffer.from(c.check, "utf8"));
  const check = await cli(["--check", at("other.json"), at("clause.json"), at("statements.json"), at("record.json"), "--draw", "0"]);
  return { ...got, stage: "check", check_exit: check.code, check_word: check.lines.filter((l) => /^RULING_[A-Z]+ /.test(l)).at(-1)?.split(" ")[0] ?? null };
}

export async function run() {
  const doc = JSON.parse(readFileSync(new URL("./clause-v1.json", import.meta.url), "utf8")), bad = [], tmp = mkdtempSync(join(tmpdir(), "yoriai-clause-vectors-"));
  try {
    for (const c of doc.cases) {
      let got; try { got = await runCase(doc, c, tmp); } catch (e) { got = { error: String(e.message || e) }; }
      if (JSON.stringify(got) !== JSON.stringify(c.expected)) bad.push(c.name);
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  return [doc.cases.length, bad];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [total, bad] = await run();
  console.log(`javascript clause: ${total - bad.length} of ${total} vectors match`);
  console.log(bad.length ? "CLAUSE_VECTORS_FAIL " + bad.slice(0, 10).join("; ") : "CLAUSE_VECTORS_PASS");
  process.exit(bad.length ? 1 : 0);
}
