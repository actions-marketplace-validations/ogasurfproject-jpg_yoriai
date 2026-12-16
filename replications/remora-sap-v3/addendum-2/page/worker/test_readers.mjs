// Drives the readers worker with real SQLite (node:sqlite) in place of D1. No network.
// Usage: node test_readers.mjs <private_config.js made by readers_tool.py> <private.json> <outdir>
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { handle, SCHEMA, SQL, VERSION, sha256hex } from "./src/index.js";
const { CONFIG } = await import(process.argv[2]);
const PRIV = JSON.parse(readFileSync(process.argv[3], "utf8"));
const OUT = process.argv[4]; mkdirSync(OUT, { recursive: true });
let count = 0; const fails = [];
const ok = (c, what) => { count++; if (!c) { fails.push(what); console.log("FAIL", what); } };
class RealD1 {
  constructor() { this.db = new DatabaseSync(":memory:"); for (const s of SCHEMA) this.db.exec(s); }
  prepare(sql) { const d = this;
    const st = { sql, args: [], bind(...a) { st.args = a; return st; },
      async first() { const r = d.db.prepare(sql).get(...st.args); return r ? { ...r } : null; },
      async all() { return { results: d.db.prepare(sql).all(...st.args).map((r) => ({ ...r })) }; },
      async run() { const r = d.db.prepare(sql).run(...st.args); return { success: true, meta: { changes: Number(r.changes) } }; } };
    return st; }
  dump(t) { return JSON.stringify(this.db.prepare("SELECT * FROM " + t + " ORDER BY 1, 2").all()); }
  q(sql, ...a) { return this.db.prepare(sql).all(...a); }
}
const DB = new RealD1(), env = { DB };
const cfg = JSON.parse(JSON.stringify(CONFIG));
const tok = (sheet, kind) => PRIV.links.find((l) => l.sheet === sheet && l.kind === kind).token;
const lid = async (t) => sha256hex("yoriai-readers-link-v1|" + t);
// the test sets the two panel links itself, so that it runs the same whatever the private file holds
Object.assign(cfg.links[await lid(tok("A", "panel"))], { cap: 3, study_id: "0123456789abcdef01234567", completion_code: "C1A2B3C4" });
Object.assign(cfg.links[await lid(tok("B", "panel"))], { study_id: "", completion_code: "" });
const get = async (path) => { const r = await handle(new Request("https://read.test" + path), env, cfg); return { s: r.status, t: await r.text(), loc: r.headers.get("location"), h: r.headers }; };
const post = async (path, fields) => { const body = new URLSearchParams(fields).toString(); const r = await handle(new Request("https://read.test" + path, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) }, body }), env, cfg); return { s: r.status, t: await r.text(), loc: r.headers.get("location") }; };
const PID1 = "aaaaaaaaaaaaaaaaaaaaaaa1", PID2 = "aaaaaaaaaaaaaaaaaaaaaaa2", PID3 = "aaaaaaaaaaaaaaaaaaaaaaa3", PID4 = "aaaaaaaaaaaaaaaaaaaaaaa4", STUDY = "0123456789abcdef01234567";
const A = cfg.sheets.A, B = cfg.sheets.B, TA = tok("A", "panel"), TB = tok("B", "panel"), NA = tok("A", "named"), NB = tok("B", "named");

// what the page never holds
ok(!/ground_truth|gold|votes|oracle/i.test(JSON.stringify(Object.keys(A)) + JSON.stringify(A.rows[0].length)) && A.rows.every((r) => r.length === 3), "a sheet row is row id, question, passage and nothing else");
let r = await get("/health"); const H = JSON.parse(r.t);
ok(r.s === 200 && H.version === VERSION && H.sheets.A.rows === 108 && H.sheets.B.rows === 132 && H.sheets.A.sha256.startsWith("cdd426a2") && H.sheets.B.sha256.startsWith("aa358dfe"), "health gives the two sheets' rows and SHA-256");
ok(!r.t.includes(TA) && !r.t.includes(PRIV.admin_token) && !r.t.includes(PRIV.key), "health gives no token and no key");
ok(H.links.filter((l) => l.kind === "panel" && l.open).length === 1, "one panel link is open (A), B is not");
// links
ok((await get("/p/" + "0".repeat(32))).s === 404 && (await get("/r/" + "0".repeat(32))).s === 404, "an unknown token is 404");
ok((await get("/r/" + TA)).s === 404 && (await get("/p/" + NA + "?PROLIFIC_PID=" + PID1)).s === 404, "a panel token does not open as a named link, nor the other way");
ok((await get("/p/" + TB + "?PROLIFIC_PID=" + PID1 + "&STUDY_ID=" + STUDY)).s === 403, "a panel link without a completion code is not open");
ok((await get("/p/" + TA)).s === 400 && (await get("/p/" + TA + "?PROLIFIC_PID=xyz")).s === 400, "a panel link needs a Prolific ID of the right shape");
ok((await get("/p/" + TA + "?PROLIFIC_PID=" + PID1 + "&STUDY_ID=ffffffffffffffffffffffff")).s === 403, "another study id is refused");
r = await get("/p/" + TA + "?PROLIFIC_PID=" + PID1 + "&STUDY_ID=" + STUDY + "&SESSION_ID=zzz");
ok(r.s === 200 && r.t.includes('name="pid" value="' + PID1 + '"') && r.t.includes("108 yes-or-no questions") && r.t.includes(A.instruction.slice(0, 40)) && !r.t.includes("zzz"), "the intro carries the ID, shows the sheet's instruction, and drops the session id");
ok(r.h.get("cache-control") === "no-store" && /default-src 'none'/.test(r.h.get("content-security-policy")) && !/<script/i.test(r.t), "no-store, a closed CSP, no script");
// start
ok((await post("/start", { token: TA, pid: "", study: STUDY })).s === 400 && (await post("/start", { token: TA, pid: PID1, study: "x" })).s === 403 && (await post("/start", { token: "zz" })).s === 404, "start checks the ID, the study and the token again");
ok((await post("/start", { token: TB, pid: PID1, study: STUDY })).s === 403, "start on a panel link that is not open is refused");
r = await post("/start", { token: TA, pid: PID1, study: STUDY });
ok(r.s === 303 && /^\/s\/[0-9a-f]{16}-[0-9a-f]{32}\/next$/.test(r.loc), "start goes to the reader's own pages");
const S1 = r.loc.replace(/\/next$/, "");
ok(!DB.dump("readers").includes(PID1), "the Prolific ID is not stored");
r = await get(S1 + "/next"); ok(r.s === 303 && r.loc === S1 + "/1", "next goes to the first row without an answer");
const bare = A.rows.findIndex((x) => !x[2].trim()), full = A.rows.findIndex((x) => x[2].trim());
ok(bare >= 0 && (await get(S1 + "/" + (bare + 1))).t.includes("comes without a passage") && !(await get(S1 + "/" + (bare + 1))).t.includes('class="passage"') && (await get(S1 + "/" + (full + 1))).t.includes('<div class="passage">'), "a row without a passage says so; a row with one shows it");
r = await get(S1 + "/1");
ok(r.s === 200 && r.t.includes("1 of 108") && r.t.includes(A.rows[0][1].replace(/&/g, "&amp;").slice(0, 20)) && !r.t.includes(A.rows[0][0]), "row 1 shows its question, and not the row id");
ok((await get(S1 + "/0")).s === 404 && (await get(S1 + "/109")).s === 404 && (await get(S1.slice(0, -1) + (S1.endsWith("0") ? "1" : "0") + "/1")).s === 403 && (await get("/s/" + "0".repeat(16) + "-" + "0".repeat(32) + "/1")).s === 403, "rows outside the sheet and other sessions are refused");
ok((await post(S1 + "/1", { answer: "yes" })).s === 400 && (await post(S1 + "/1", {})).s === 400 && DB.q("SELECT COUNT(*) c FROM answers")[0].c === 0, "an answer outside the three is refused and nothing is saved");
r = await post(S1 + "/1", { answer: "true" }); ok(r.s === 303 && r.loc === S1 + "/2", "a saved answer goes to the next row");
r = await post(S1 + "/1", { answer: "false" }); let a1 = DB.q("SELECT * FROM answers")[0];
ok(a1.answer === "false" && a1.changes === 1 && a1.row === A.rows[0][0] && a1.first_at <= a1.at, "answering again replaces and counts the change");
await post(S1 + "/1", { answer: "false" }); ok(DB.q("SELECT changes c FROM answers")[0].c === 1, "the same answer again is not a change");
r = await get(S1 + "/2"); ok(r.t.includes("Your answer to number 1: <b>No (false)</b>"), "the next page says what was just saved");
ok((await post(S1 + "/2", { answer: "x".repeat(5000) })).s === 413, "a large body is refused");
r = await post(S1 + "/3", { answer: "undetermined" }); ok(r.loc === S1 + "/4", "after row 3 comes row 4");
r = await get(S1 + "/next"); ok(r.loc === S1 + "/2", "next finds the skipped row");
r = await get(S1 + "/review"); ok(r.s === 200 && r.t.includes("106 of 108 have no answer yet") && !r.t.includes("Submit my answers"), "review counts the missing rows and offers no submit");
r = await post(S1 + "/finish", { tie: "none" }); ok(r.s === 400 && DB.q("SELECT finished_at f FROM readers")[0].f === null, "finish with missing rows is refused");
// resume: the same ID starts again
r = await post("/start", { token: TA, pid: PID1, study: STUDY }); const S1b = r.loc.replace(/\/next$/, "");
ok(S1b !== S1 && S1b.slice(0, 20) === S1.slice(0, 20) && (await get(S1 + "/1")).s === 403 && (await get(S1b + "/next")).loc === S1b + "/2", "the same ID comes back to the same reader with the answers kept; the old page link stops working");
ok(DB.q("SELECT COUNT(*) c FROM readers")[0].c === 1, "still one reader");
// answer everything
const pattern = (i) => ["true", "false", "undetermined"][i % 3];
for (let i = 0; i < 108; i++) await post(S1b + "/" + (i + 1), { answer: pattern(i) });
r = await post(S1b + "/108", { answer: pattern(107) }); ok(r.loc === S1b + "/review", "after the last row comes the review");
r = await get(S1b + "/review"); ok(r.t.includes("All 108 are answered") && r.t.includes("Submit my answers"), "review offers submit when all are answered");
// two more panel readers, then the cap
r = await post("/start", { token: TA, pid: PID2, study: STUDY }); const S2 = r.loc.replace(/\/next$/, "");
r = await post("/start", { token: TA, pid: PID3, study: STUDY }); const S3 = r.loc.replace(/\/next$/, "");
ok((await post("/start", { token: TA, pid: PID4, study: STUDY })).s === 403 && DB.q("SELECT COUNT(*) c FROM readers")[0].c === 3, "a fourth ID over the cap of this test (3) is refused");
ok((await post(S2 + "/1", { answer: "true" })).s === 303 && DB.q("SELECT COUNT(*) c FROM answers WHERE reader_id = ?", S2.slice(3, 19))[0].c === 1 && DB.q("SELECT COUNT(*) c FROM answers WHERE reader_id = ?", S1.slice(3, 19))[0].c === 108, "one reader's answers do not touch another's");
ok((await get("/s/" + S2.slice(3, 19) + "-" + S1b.slice(20) + "/1")).s === 403, "one reader's secret does not open another reader");
// finish: the question about ties must be answered
ok((await post(S1b + "/finish", {})).s === 400 && (await post(S1b + "/finish", { tie: "yes", tie_text: "  " })).s === 400 && DB.q("SELECT finished_at f FROM readers WHERE reader_id = ?", S1.slice(3, 19))[0].f === null, "submit without an answer about ties is refused");
r = await post(S1b + "/finish", { tie: "none" });
ok(r.s === 200 && r.t.includes("Submitted. Thank you.") && r.t.includes("https://app.prolific.com/submissions/complete?cc=C1A2B3C4"), "submit gives the way back to Prolific");
const before = DB.dump("answers");
r = await post(S1b + "/5", { answer: "true" }); ok(r.s === 200 && r.t.includes("Already submitted") && DB.dump("answers") === before, "after submitting nothing can be changed");
ok((await DB.prepare(SQL.save).bind(S1.slice(3, 19), A.rows[4][0], "true", Date.now()).run()).meta.changes === 0 && DB.dump("answers") === before, "the save statement itself refuses a submitted reader (a save racing the submit)");
ok((await DB.prepare(SQL.finish).bind(S1.slice(3, 19), Date.now(), 108).run()).meta.changes === 0, "the submit statement does not run twice");
ok((await post(S1b + "/finish", { tie: "none" })).t.includes("Already submitted") && (await get(S1b + "/review")).t.includes("Already submitted"), "the pages of a submitted sheet say so");
r = await post("/start", { token: TA, pid: PID1, study: STUDY }); ok(r.s === 200 && r.t.includes("Already submitted") && r.t.includes("cc=C1A2B3C4"), "the same ID opening the study again gets the way back to Prolific");
// named readers
r = await get("/r/" + NA); ok(r.s === 200 && r.t.includes("This link is yours alone") && !r.t.includes("Prolific"), "a named link opens without Prolific words");
r = await post("/start", { token: NA }); const N1 = r.loc.replace(/\/next$/, "");
r = await post("/start", { token: NA }); const N1b = r.loc.replace(/\/next$/, "");
ok(N1.slice(0, 20) === N1b.slice(0, 20) && DB.q("SELECT COUNT(*) c FROM readers WHERE kind = 'named'")[0].c === 1, "a named link is one reader");
for (let i = 0; i < 108; i++) await post(N1b + "/" + (i + 1), { answer: "true" });
r = await post(N1b + "/finish", { tie: "none" }); ok(r.t.includes("Submitted") && !r.t.includes("prolific.com"), "a named reader's submit has no Prolific link");
r = await post("/start", { token: NB }); const NB1 = r.loc.replace(/\/next$/, "");
r = await get(NB1 + "/132"); ok(r.s === 200 && r.t.includes("132 of 132") && (await get(NB1 + "/133")).s === 404, "sheet B has 132 rows");
// escaping
const cfg2 = JSON.parse(JSON.stringify(cfg)); cfg2.sheets.A.rows[0][1] = '<script>alert(1)</script> & "q"'; cfg2.sheets.A.rows[0][2] = "a<b>\nline two";
const DB2 = new RealD1(); let rr = await handle(new Request("https://read.test/start", { method: "POST", body: new URLSearchParams({ token: NA }).toString(), headers: { "content-type": "application/x-www-form-urlencoded" } }), { DB: DB2 }, cfg2);
rr = await handle(new Request("https://read.test" + rr.headers.get("location").replace("/next", "/1")), { DB: DB2 }, cfg2); const tt = await rr.text();
ok(!tt.includes("<script>") && tt.includes("&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;q&quot;") && tt.includes("a&lt;b&gt;\nline two"), "a question and a passage are shown as text, never as HTML");
// export
ok((await get("/export/" + "0".repeat(32) + "/A")).s === 404 && (await get("/export/" + PRIV.admin_token + "/C")).s === 404, "export needs the admin token and a sheet");
r = await get("/export/" + PRIV.admin_token + "/A"); const EX = JSON.parse(r.t);
ok(r.s === 200 && EX.readers.length === 4 && EX.rows.length === 108 && EX.sheet_sha256 === A.sha256, "export lists the readers of the sheet");
ok(!/secret|aaaaaaaa/i.test(r.t) && !r.t.includes(TA), "export has no ID, no secret and no token");
const e1 = EX.readers.find((x) => x.reader_id === S1.slice(3, 19));
const { pidHash } = await import("./src/index.js");
ok(e1.pid_hash === await pidHash(cfg, "A", PID1) && e1.tie === "none" && EX.readers.find((x) => x.kind === "named").pid_hash === null, "export gives the keyed fingerprint of a panel reader (for the match with Prolific) and the answer about ties");
ok(e1.finished_at && Object.keys(e1.answers).length === 108 && A.rows.every((x, i) => e1.answers[x[0]] === pattern(i)) && e1.changed >= 1 && e1.label === "panel-A", "export gives each answer by row id");
const named = EX.readers.find((x) => x.kind === "named");
ok(e1.link_id === await lid(TA) && named.link_id === await lid(NA) && named.label === "named-A1" && cfg.links[e1.link_id].label === e1.label && !r.t.includes(NA), "export names each reader's link by link_id (the SHA-256 the private file's manifest gives), beside its label, and still holds no token");
ok(!DB.dump("readers").includes(PID1) && !DB.dump("readers").includes(PID2) && !DB.dump("answers").includes("aaaaaaaa"), "no Prolific ID anywhere in the database");
// shape the times for the returned-sheets rule: reader 1 took 45 minutes; reader 2 finishes in 5 minutes; reader 3 takes 30
const t0 = 1800000000000;
DB.db.prepare("UPDATE answers SET first_at = ?, at = ? WHERE reader_id = ?").run(t0, t0, S1.slice(3, 19)); DB.db.prepare("UPDATE readers SET finished_at = ? WHERE reader_id = ?").run(t0 + 45 * 60000, S1.slice(3, 19));
for (const [S, start, mins] of [[S2, t0 + 60000, 5], [S3, t0 + 120000, 30]]) { for (let i = 0; i < 108; i++) await post(S + "/" + (i + 1), { answer: "false" }); await post(S + "/finish", { tie: "none" });
  DB.db.prepare("UPDATE answers SET first_at = ?, at = ? WHERE reader_id = ?").run(start, start, S.slice(3, 19)); DB.db.prepare("UPDATE readers SET finished_at = ? WHERE reader_id = ?").run(start + mins * 60000, S.slice(3, 19)); }
writeFileSync(OUT + "/export_A.json", (await get("/export/" + PRIV.admin_token + "/A")).t);
writeFileSync(OUT + "/export_B.json", (await get("/export/" + PRIV.admin_token + "/B")).t);
console.log(fails.length ? "FAILED " + fails.length + " of " + count : "READERS_TEST_OK " + count + " checks");
process.exit(fails.length ? 1 : 0);
