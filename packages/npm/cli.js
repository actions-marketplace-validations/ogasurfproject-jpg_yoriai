#!/usr/bin/env node
// yoriai: how many independent judgements a panel of AI judges holds (yoriai-measure-v2).
const USAGE = `yoriai measure INPUT.json                     the answer, offline (INPUT is the JSON the service takes)
yoriai measure VOTES.csv [--gold GOLD.csv]    long format, one judgement per row: voter,question,label (GOLD: question,label)
yoriai measure RESULTS.json --from promptfoo [--question-var NAME]   the judges of a promptfoo run (promptfoo eval -o results.json)
yoriai measure LOG.json --from inspect [--scorers a,b]   the judges of an Inspect AI eval log as JSON (inspect log dump LOG.eval)
yoriai measure TEST_RUN.json --from deepeval   the judges of a DeepEval test run (results_folder or DEEPEVAL_RESULTS_FOLDER)
yoriai measure TELEMETRY.jsonl --from otel [--pass-at 0.5] [--scorers a,b] [--judge-attr NAME] [--question-attr NAME]
              the judges behind the gen_ai.evaluation.result events of OpenTelemetry data (OTLP JSON, as the Collector's file exporter writes it)
yoriai measure ... --details [--judges CARDS.json]   also what stands beside the number (yoriai-details-v1): who answered how much,
              the questions every judge answered, every pair, a 95% range, a card per judge, and the rules that ran beside them
yoriai convert promptfoo|inspect|deepeval|otel FILE [...]   the votes only, as JSON, with the question ids to key gold by
yoriai measure ... --receipt                  measure at https://yoriai-ai.com, record it in the public log, check the receipt here
yoriai measure ... --publish                  the same, and publish the answer (never the input) with a badge; checked here
yoriai measure ... --out ANSWER.json          also write the answer to a file
yoriai published INDEX [--base URL]           check a published answer against the live log (LOG.md, section 9)
yoriai verify-receipt ANSWER.json [--request REQUEST.json]   check a receipt of the public log
yoriai replay [MODEL [QUESTION ...]]          ask one of the signed answers again on this computer and compare to the last bit
              [--threads N] [--dir FOLDER] [--weights FILE] [--out REPORT.json] [--check]   (the model is fetched once, 2 to 3 GB)
yoriai vouchers [QUESTION ...] [--dir FOLDER]  the same signed answers under Google's word and under Intel's, checked and compared (no model)
yoriai pieces [N] [--piece ID] [--end]        do N small pieces of a signed answer again, 1 to 5 MB each, and compare to the last bit
              [--tell] [--dir FOLDER] [--numbers]   (no model to fetch; --tell leaves a mark for each on the map at pieces.yoriai-ai.com)
yoriai pieces [N] --any | --of JUDGE[/QUESTION]   the same from any of the 240 answers behind one number, drawn here, or of one of them
              [--ends K]                      and the last numbers of the first K answers drawn, against the signed fingerprint (10 to 70 MB each)
yoriai pieces [N] --marks | --mark NUMBER     do marks again that others left on that map: N drawn here, or this one
              [--since N:HEAD]                and hold the list to a head you kept: nothing before mark N was changed or taken out
yoriai chain [N] [--records] [--dir FOLDER]   one number about four judges followed to the bits: the votes, the log, Bitcoin, the signed answers,
              the word of Google, Intel and AMD, N pieces of any of the answers (3), and the marks of people outside our company
yoriai council QUESTION.json                  put a question of your own to four open judges on this computer; the record is the same file, byte for byte,
              [--expect SHA256]               wherever it is asked, so anybody can count the votes again (COUNCIL.md; about 10 GB of models, fetched once)
              [--only JUDGE,...] [--judges FILE] [--out FILE] [--votes FILE] [--threads N] [--dir FOLDER]
yoriai council --check RECORD.json [--draw N] count the votes in a record of somebody else, and ask N of its answers again (2)
yoriai council part JUDGE QUESTION.json FILE [--share K/N], then council join QUESTION.json FILE...   divide the work among computers: the same record
yoriai council --new                          a question file to start from
yoriai council QUESTION.json --judges larger  the same, put to four larger models: 26 GB, 16 GB of memory, half an hour an item
yoriai clause CLAUSE.json STATEMENTS.json     two sides agreed beforehand how a dispute is decided and by which judges; each side works out the ruling, and both get the same
              [--out FOLDER] [--expect SHA256]   file, byte for byte (CLAUSE.md); clause --new and --statements write files to start from, clause read gives the fingerprint
yoriai clause --check RULING.json CLAUSE.json STATEMENTS.json RECORD.json [--draw N]   a ruling of the other side, worked out again
yoriai selftest                               the repository's conformance checkers, on this package's files
yoriai provenance                             the commit the files come from, and every SHA-256 checked
yoriai version

Exit status: 0 when the command succeeded, 1 when a check failed or the input was refused, 2 on a usage error.`;
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as Y from "./index.js";
import { put } from "./ref/js/measure.js";

function opts(argv, flags = []) {
  const pos = [], o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (flags.includes(a)) o[a] = true;
    else if (a.startsWith("--")) {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      o[a] = argv[++i];
    } else pos.push(a);
  }
  return [pos, o];
}

// A small CSV reader (RFC 4180 quoting) with a header row; JSON Lines when the name ends in .jsonl or .ndjson.
function readRows(path) {
  const text = readFileSync(path, "utf8").replace(/^﻿/, "");
  if (/\.(jsonl|ndjson)$/i.test(path)) return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, k) => [h, r[k] ?? ""])));
}

function fromTool(path, o, beside = false) {
  const text = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  if (o["--from"] === "otel") {
    const at = o["--pass-at"] === undefined ? null : Number(o["--pass-at"].trim() || NaN);
    if (Number.isNaN(at)) throw new Error(`--pass-at takes a number, not ${o["--pass-at"]}`);
    const given = { questionAttr: o["--question-attr"] ?? null, judgeAttr: o["--judge-attr"] ?? null, passAt: at, scorers: o["--scorers"] ? o["--scorers"].split(",").filter(Boolean) : null };
    return beside ? Y.beside(Y.otelLines(text), "otel", given) : Y.fromOtel(Y.otelLines(text), given);
  }
  const doc = JSON.parse(text);
  if (beside && ["promptfoo", "deepeval"].includes(o["--from"])) return Y.beside(doc, o["--from"], { questionVar: o["--question-var"] ?? null });
  if (o["--from"] === "promptfoo") return Y.fromPromptfoo(doc, { questionVar: o["--question-var"] ?? null });
  if (o["--from"] === "inspect") return Y.fromInspect(doc, { scorers: o["--scorers"] ? o["--scorers"].split(",").filter(Boolean) : null });
  if (o["--from"] === "deepeval") return Y.fromDeepeval(doc);
  throw new Error(`--from takes promptfoo, inspect, deepeval or otel, not ${o["--from"]}`);
}

function input(path, o) {
  const cols = { voter: o["--voter"] ?? "voter", question: o["--question"] ?? "question", label: o["--label"] ?? "label" };
  const args = o["--from"] ? fromTool(path, o, true) : /\.json$/i.test(path) ? JSON.parse(readFileSync(path, "utf8")) : { votes: Y.votesFromRows(readRows(path), cols) };
  if (o["--gold"]) {
    args.gold = {};
    for (const r of readRows(o["--gold"])) if (String(r[cols.label] ?? "") !== "") put(args.gold, String(r[cols.question]), String(r[cols.label]));
  }
  if (o["--judges"]) {
    const isObj = (x) => x && typeof x === "object" && !Array.isArray(x), given = JSON.parse(readFileSync(o["--judges"], "utf8")), have = isObj(args.judges) ? args.judges : {};
    args.judges = isObj(given) ? { ...have, ...Object.fromEntries(Object.entries(given).map(([v, c]) => [v, isObj(c) ? { ...have[v], ...c } : c])) } : given;
  }
  return args;
}

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === "measure") {
    const [pos, o] = opts(rest, ["--receipt", "--publish", "--details"]);
    if (pos.length !== 1) { console.log(USAGE); return 2; }
    const { missing, judges, rules, ...args } = input(pos[0], o);
    const beside = Object.fromEntries(Object.entries({ missing, judges, rules }).filter(([, x]) => x !== undefined));
    const answer = o["--receipt"] || o["--publish"] ? await Y.measureWithReceipt(args, { base: o["--base"] ?? Y.BASE, publish: !!o["--publish"] }) : Y.measure(args);
    if (!answer.error && o["--details"]) {
      answer.details = Y.details({ ...args, ...beside });
      if (answer.details.error) throw new Error(answer.details.error);
    } else if (!answer.error) {
      const note = Y.missingNote({ ...args, ...beside });
      if (note) console.error("yoriai: " + note);
    }
    const text = JSON.stringify(answer, null, 2);
    if (o["--out"]) writeFileSync(o["--out"], text + "\n");
    console.log(text);
    return answer.error ? 1 : 0;
  }
  if (cmd === "convert") {
    const [pos, o] = opts(rest);
    if (pos.length !== 2) { console.log(USAGE); return 2; }
    console.log(JSON.stringify(fromTool(pos[1], { ...o, "--from": pos[0] }), null, 2));
    return 0;
  }
  if (cmd === "published" && rest.length) {
    const [pos, o] = opts(rest);
    const got = await Y.published(pos[0], { base: o["--base"] ?? Y.BASE });
    for (const c of got.checks) console.log(`${c.check}: ${c.why}`);
    const ok = got.checks.every((c) => c.ok);
    console.log(ok ? "PUBLICATION_VERIFIED" : "PUBLICATION_FAILED " + got.checks.filter((c) => !c.ok).map((c) => c.check).join(", "));
    return ok ? 0 : 1;
  }
  if (cmd === "verify-receipt" && rest.length) {
    const [pos, o] = opts(rest);
    const doc = JSON.parse(readFileSync(pos[0], "utf8"));
    const [receipt, answer] = doc.receipt && typeof doc.receipt === "object" ? [doc.receipt, doc] : [doc, null];
    const request = o["--request"] ? JSON.parse(readFileSync(o["--request"], "utf8")) : null;
    const rows = await Y.verifyReceipt(receipt, { request, answer, key: o["--key"] ?? null });
    for (const r of rows) console.log(`${r.check.padEnd(22)} ${r.ok ? "ok " : "BAD"}  ${r.why}`);
    const ok = rows.every((r) => r.ok);
    console.log(ok ? "RECEIPT_VERIFIED" : "RECEIPT_FAILED " + rows.filter((r) => !r.ok).map((r) => r.check).join(", "));
    return ok ? 0 : 1;
  }
  if (cmd === "replay") return (await import("./ref/portable/repeat.mjs")).main(rest, "npx yoriai replay");
  if (cmd === "vouchers") return (await import("./ref/portable/vouchers.mjs")).main(rest, "npx yoriai vouchers");
  if (cmd === "council") return (await import("./ref/portable/council.mjs")).main(rest, "npx yoriai council");
  if (cmd === "clause") return (await import("./ref/portable/clause.mjs")).main(rest, "npx yoriai clause");
  if (cmd === "chain") return (await import("./ref/portable/chain.mjs")).main(rest, "npx yoriai chain");
  if (cmd === "pieces") return (await import("./ref/pieces/remote.mjs")).main(rest, "npx yoriai pieces");
  if (cmd === "selftest") {
    const p = spawnSync(process.execPath, [fileURLToPath(new URL("./ref/vectors/check_js.mjs", import.meta.url))], { encoding: "utf8" });
    process.stdout.write(p.stdout + p.stderr);
    return p.status === 0 && p.stdout.trim().split("\n").pop() === "VECTORS_PASS" ? 0 : 1;
  }
  if (cmd === "provenance") {
    const p = Y.provenance();
    console.log(JSON.stringify(p, null, 2));
    const ok = !p.mismatched.length && !p.missing.length;
    console.log(ok ? `PROVENANCE_OK ${p.files} files, ${p.repository} at ${p.commit}` : "PROVENANCE_FAILED");
    return ok ? 0 : 1;
  }
  if (cmd === "version") {
    const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
    console.log(`yoriai ${pkg.version} (${Y.SPEC}; measure.js ${Y.VERSION})`);
    return 0;
  }
  console.log(USAGE);
  return 2;
}

main(process.argv.slice(2)).then((code) => process.exit(code), (e) => { console.error("yoriai: " + e.message); process.exit(1); });
