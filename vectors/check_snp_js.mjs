// Run the JavaScript checker of AMD SEV-SNP reports (js/yoriai_snp.js, WITNESS.md section 16) against vectors/snp-v1.json.
import { readFileSync } from "node:fs";
import { verifySnp } from "../js/yoriai_snp.js";
import { canonical } from "../js/log.js";

const same = (a, b) => Buffer.from(canonical(a)).equals(Buffer.from(canonical(b)));
export function run() {
  const v = JSON.parse(readFileSync(new URL("snp-v1.json", import.meta.url), "utf8")), bad = [];
  for (const c of v.cases) {
    const snp = Object.fromEntries(Object.entries(c.snp).map(([k, x]) => [k, x[0] === "@" ? v.blobs[x.slice(1)] : x]));
    const { ok, reasons, facts } = verifySnp(snp, c.nonces, v.specs[c.spec], c.at);
    if (!same({ ok, reasons, facts }, c.want)) bad.push(c.name);
  }
  return [v.cases.length, bad];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [n, b] = run();
  b.forEach((x) => console.log("DIFFERENT " + x));
  console.log(`javascript snp: ${n - b.length} of ${n} vectors match`);
  process.exit(b.length ? 1 : 0);
}
