// Check the lines of vectors/log-cosign-v1.json (a witness that cosigns by hand, LOG.md section 11; the program is
// python/yoriai_log_cosign.py) with the "witnessed" check of js/log.js: each passing case's line, added to its
// checkpoint, is witnessed under the pinned test witness. Test keys only.
import { readFileSync } from "node:fs";
import { checkWitnessed } from "../js/log.js";

export async function run() {
  const doc = JSON.parse(readFileSync(new URL("./log-cosign-v1.json", import.meta.url), "utf8"));
  let total = 0; const bad = [];
  for (const c of doc.cases) {
    if (!c.expect.line) continue;
    total += 1;
    const w = c.witnessed;
    const r = await checkWitnessed(w.head, { checkpoint: w.checkpoint, consistency: w.consistency }, { logVkey: doc.log_vkey, witnesses: doc.pinned });
    if (!(w.checkpoint.endsWith(c.expect.line) && r.status === "witnessed" && JSON.stringify(r.cosigners.map((x) => x.name)) === JSON.stringify([doc.witness.name]))) bad.push(c.name);
  }
  return [total, bad];
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const [t, b] = await run();
  console.log(`javascript log cosign: ${t - b.length} of ${t} vectors match${b.length ? " (" + b.join(", ") + ")" : ""}`);
  process.exit(b.length ? 1 : 0);
}
