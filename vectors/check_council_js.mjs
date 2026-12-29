// Run portable/council.mjs against vectors/council-v1.json (yoriai-council-v1, COUNCIL.md): node vectors/check_council_js.mjs
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fileOf, fingerprint, main, parsed, questionOf, recordOf, requestOf } from "../portable/council.mjs";

const sha = (b) => createHash("sha256").update(b).digest("hex");

export async function run() {
  const doc = JSON.parse(readFileSync(new URL("./council-v1.json", import.meta.url), "utf8")), bad = [], tmp = mkdtempSync(join(tmpdir(), "yoriai-council-vectors-"));
  const lines = (q) => q.items.flatMap((i) => [0, 1].map((t) => sha(requestOf(q, i, t)) + "\n")).join("");
  for (const c of doc.questions) {
    let q = null;
    try { q = questionOf(c.input); } catch { /* refused */ }
    if (!(c.refused ? q === null : q && fingerprint(q) === c.fingerprint && sha(lines(q)) === c.requests_sha256 && (c.first_request === undefined || requestOf(q, q.items[0], 1) === c.first_request))) bad.push(c.name);
  }
  for (const c of doc.question_files) {
    let f = null;
    try { const b = c.base64 === undefined ? Buffer.from(c.text) : Buffer.from(c.base64, "base64"), s = b.toString("utf8"); if (Buffer.from(s).equals(b)) f = fingerprint(questionOf(parsed(s, "the file"))); } catch { /* refused */ }
    if (f !== (c.refused ? null : c.fingerprint)) bad.push("question file: " + c.name);
  }
  for (const c of doc.records) {
    let file = null;
    try {
      const q = questionOf(c.question), judges = doc.judges.slice(0, c.judges);
      file = fileOf(recordOf(q, judges, new Map(c.answers.flatMap((l, j) => l.map(([content, finish_reason], n) => [`${judges[j].name} ${q.items[n >> 1].id} ${n % 2}`, { ...doc.answer, content, finish_reason, ...(finish_reason === "length" ? { tokens: Array(c.tokens ?? 512).fill(1) } : {}), request_sha256: sha(requestOf(q, q.items[n >> 1], n % 2)) }])))));
    } catch { /* refused */ }
    if (!(c.refused ? file === null : file !== null && sha(file) === c.record_sha256 && JSON.stringify(JSON.parse(file).decisions.map((d) => [d.item, d.decision, ...Object.values(d.count), d.no_vote])) === JSON.stringify(c.decisions))) bad.push(c.name);
  }
  try {
    for (const c of doc.files) {
      const at = join(tmp, "record.json"), said = []; let code = 1;
      writeFileSync(at, c.base64 === undefined ? c.text : Buffer.from(c.base64, "base64"));
      try { code = await main(["--check", at, "--draw", "0"], "check", (l) => said.push(l)); } catch { /* refused */ }
      if ((code === 0) !== c.counted || (c.counted && !said.at(-1).endsWith(c.sha256))) bad.push("file: " + c.name);
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  return [doc.questions.length + doc.question_files.length + doc.records.length + doc.files.length, bad];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [total, bad] = await run();
  console.log(`javascript council: ${total - bad.length} of ${total} vectors match`);
  console.log(bad.length ? "COUNCIL_VECTORS_FAIL " + bad.slice(0, 10).join("; ") : "COUNCIL_VECTORS_PASS");
  process.exit(bad.length ? 1 : 0);
}
