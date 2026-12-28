// Run the JavaScript details against vectors/details-v1.json (yoriai-details-v1): node vectors/check_details_js.mjs
import { readFileSync } from "node:fs";
import { details, missingNote } from "../js/details.js";
import { detailsFromDeepeval, detailsFromPromptfoo, detailsFromOtel, errorReason } from "../js/convert.js";

const canon = (v) => Array.isArray(v) ? "[" + v.map(canon).join(",") + "]"
  : v && typeof v === "object" ? "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}" : JSON.stringify(v);
const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));

export async function run() {
  const doc = read("./details-v1.json"), conv = read("./convert-v1.json").cases, bad = [];
  doc.cases.forEach((c, k) => { if (canon(details(c.input)) !== canon(c.expected) || missingNote(c.input) !== c.note) bad.push(k); });
  doc.readers.forEach((c, k) => {
    const o = c.options, x = "input" in c ? c.input : conv[c.convert_case].input;
    let ok;
    try {
      const got = c.format === "deepeval" ? detailsFromDeepeval(x)
        : c.format === "otel" ? detailsFromOtel(x, { questionAttr: o.question_attr ?? null, judgeAttr: o.judge_attr ?? null, passAt: o.pass_at ?? null, scorers: o.scorers ?? null })
        : detailsFromPromptfoo(x, { questionVar: o.question_var ?? null });
      ok = "expected" in c && canon(got) === canon(c.expected);
    } catch (e) { ok = "error" in c && e.message === c.error; }
    if (!ok) bad.push("reader-" + k);
  });
  doc.errors.forEach((c, k) => { if (errorReason(c.error) !== c.reason) bad.push("error-" + k); });
  return [doc.cases.length + doc.readers.length + doc.errors.length, bad];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [total, bad] = await run();
  console.log(`javascript details: ${total - bad.length} of ${total} vectors match`);
  console.log(bad.length ? "DETAILS_VECTORS_FAIL " + bad.slice(0, 10).join(", ") : "DETAILS_VECTORS_PASS");
  process.exit(bad.length ? 1 : 0);
}
