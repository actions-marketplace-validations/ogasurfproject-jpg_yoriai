// yoriai-readers: a page on which a reader answers the rows of one sheet of addendum 2 to the REMORA SAP v3 replication
// (replications/remora-sap-v3/ADDENDUM-2.md in the public repository). It shows a row's question and passage and takes
// true, false or undetermined. It holds no answer key and no oracle vote: the sheets carry neither.
// Stored (D1): one line per reader (a random id, the sheet, which link, times; for a panel reader the HMAC of the
// Prolific ID, never the ID) and one line per answered row. Nothing else: no address, no cookie, no session id of the panel.
// The sheets hold REMORA's questions and passages, so src/private_config.js is made on the operator's machine at deploy
// time and is in no repository.
import { CONFIG } from "./private_config.js";

export const VERSION = "0.1.2";
export const ANSWERS = ["true", "false", "undetermined"];
export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS readers (reader_id TEXT NOT NULL PRIMARY KEY, sheet TEXT NOT NULL, link TEXT NOT NULL, kind TEXT NOT NULL, pid_hash TEXT NOT NULL DEFAULT '', secret_hash TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER, tie TEXT)",
  "CREATE UNIQUE INDEX IF NOT EXISTS readers_link_pid ON readers (link, pid_hash)",
  "CREATE TABLE IF NOT EXISTS answers (reader_id TEXT NOT NULL, row TEXT NOT NULL, answer TEXT NOT NULL, first_at INTEGER NOT NULL, at INTEGER NOT NULL, changes INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (reader_id, row))",
];
export const SQL = {
  readerNew: "INSERT OR IGNORE INTO readers (reader_id, sheet, link, kind, pid_hash, secret_hash, started_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE (SELECT COUNT(*) FROM readers WHERE link = ?3) < ?8",
  readerOf: "SELECT reader_id, sheet, link, kind, secret_hash, started_at, finished_at FROM readers WHERE link = ?1 AND pid_hash = ?2",
  readerKey: "UPDATE readers SET secret_hash = ?2 WHERE reader_id = ?1",
  reader: "SELECT reader_id, sheet, link, kind, secret_hash, started_at, finished_at FROM readers WHERE reader_id = ?1",
  answers: "SELECT row, answer FROM answers WHERE reader_id = ?1",
  save: "INSERT INTO answers (reader_id, row, answer, first_at, at, changes) SELECT ?1, ?2, ?3, ?4, ?4, 0 WHERE EXISTS (SELECT 1 FROM readers WHERE reader_id = ?1 AND finished_at IS NULL) ON CONFLICT (reader_id, row) DO UPDATE SET changes = changes + (answer <> excluded.answer), answer = excluded.answer, at = excluded.at",
  finish: "UPDATE readers SET finished_at = ?2, tie = ?4 WHERE reader_id = ?1 AND finished_at IS NULL AND (SELECT COUNT(*) FROM answers WHERE reader_id = ?1) = ?3",
  exportReaders: "SELECT reader_id, link, kind, pid_hash, started_at, finished_at, tie FROM readers WHERE sheet = ?1 ORDER BY started_at, reader_id",
  exportAnswers: "SELECT a.reader_id, a.row, a.answer, a.first_at, a.at, a.changes FROM answers a JOIN readers r ON r.reader_id = a.reader_id WHERE r.sheet = ?1",
};

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256hex = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
export async function hmacHex(keyHex, msg) {
  const raw = Uint8Array.from(keyHex.match(/../g).map((h) => parseInt(h, 16)));
  const k = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
const rand = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
export const PID_RE = /^[0-9a-f]{24}$/;
export const normPid = (s) => { const t = String(s || "").trim().toLowerCase(); return PID_RE.test(t) ? t : null; };
export const pidHash = (cfg, sheet, pid) => hmacHex(cfg.key, "yoriai-readers-pid-v1|" + sheet + "|" + pid);
export const completionUrl = (code) => "https://app.prolific.com/submissions/complete?cc=" + encodeURIComponent(code);
const TOKEN_RE = /^[0-9a-f]{32,64}$/;
const SESS_RE = /^([0-9a-f]{16})-([0-9a-f]{32})$/;
const CAP = 40; // readers that may start on one panel link. Only a guard against a flood: which panel readers count is decided
// by readers_tool.py returned against the submissions Prolific lists, so a start with a made-up ID uses a place and nothing else

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const HEAD = {
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "x-robots-tag": "noindex, nofollow", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
};
const CSS = `body{margin:0;background:#fff;color:#111;font:17px/1.6 -apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif}
main{max-width:760px;margin:0 auto;padding:40px 24px 96px}h1{font-size:24px;line-height:1.3;margin:0 0 4px}
.rule{border:0;border-top:2px solid #d40000;width:48px;margin:20px 0}hr{border:0;border-top:1px solid #ddd;margin:28px 0}
.no{font:13px/1 ui-monospace,Menlo,monospace;color:#d40000}.q{font-size:20px;font-weight:700;margin:10px 0 14px}
.passage{white-space:pre-wrap;border-left:3px solid #ddd;padding:2px 0 2px 16px;margin:0 0 22px}
.opts{display:flex;flex-wrap:wrap;gap:12px}button{font:inherit;font-weight:700;background:#111;color:#fff;border:2px solid #111;border-radius:0;padding:12px 24px;cursor:pointer}
button.cur{background:#fff;color:#111}.small{font-size:14px;color:#444}a{color:#111}p.err{color:#d40000;font-weight:600}
a.go{display:inline-block;font-weight:700;background:#111;color:#fff;text-decoration:none;padding:12px 28px}
table{border-collapse:collapse}td{padding:2px 14px 2px 0;font:14px/1.5 ui-monospace,Menlo,monospace}.miss{color:#d40000;font-weight:700}
.box{background:#f6f6f6;padding:14px 16px;margin:16px 0}
@media (max-width:520px){main{padding:28px 18px 72px}}`;
const page = (title, body, status = 200) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body><main>${body}</main></body></html>`, { status, headers: { ...HEAD, "content-type": "text/html; charset=utf-8" } });
const json = (o, status = 200) => new Response(JSON.stringify(o, null, 1) + "\n", { status, headers: { ...HEAD, "content-type": "application/json; charset=utf-8" } });
const to = (path) => new Response(null, { status: 303, headers: { ...HEAD, location: path } });
const plain = (msg, status) => page("YORIAI readers", `<h1>YORIAI readers</h1><hr class="rule"><p class="err">${esc(msg)}</p>`, status);
const MSG = {
  nolink: "This link is not one of ours. Please use the link exactly as you received it.",
  needpid: "Please open this study from Prolific: the link must carry your Prolific ID.",
  otherstudy: "This link belongs to a different study. Please open the study from Prolific.",
  notready: "This study is not open yet.",
  full: "This study has no places left. Please return it on Prolific and send the researcher a message.",
  nosess: "This page link is not valid any more. Please open the study link again; your saved answers are kept.",
  big: "Too large.",
  bad: "That answer is not one of true, false or undetermined.",
  notall: "Some rows have no answer yet.",
  notie: "Please answer the question about ties before you submit.",
  closed: "You have already submitted this sheet. Your answers are recorded and cannot be changed.",
  savefail: "We could not confirm that your answer was saved. Please choose it again.",
};
const LABEL = { true: "Yes (true)", false: "No (false)", undetermined: "Undetermined" };

async function form(req) {
  if (Number(req.headers.get("content-length") || "0") > 4096) return null;
  const t = await req.text();
  if (t.length > 4096) return null;
  return new URLSearchParams(t);
}

function intro(cfg, link, token, pctx) {
  const s = cfg.sheets[link.sheet];
  const hidden = `<input type="hidden" name="token" value="${esc(token)}">` + (pctx ? `<input type="hidden" name="pid" value="${esc(pctx.pid)}"><input type="hidden" name="study" value="${esc(pctx.study)}">` : "");
  const who = link.kind === "panel"
    ? `<p>You are taking part through Prolific. We keep a one-way fingerprint of your Prolific ID, so that you can come back to your saved answers, and never the ID itself. The payment is the one the study states, and it does not depend on which answers you give.</p>`
    : `<p>This link is yours alone. Please do not pass it on. You were asked by name, so the published record says that a named reader read this sheet, and who that is was posted before the sheets went out.</p>`;
  return page("YORIAI readers", `<h1>Reading task: ${s.rows.length} yes-or-no questions</h1><hr class="rule">
<p>Each page shows one yes-or-no question, nearly always with a short passage to read (a few come without one). You answer <b>yes (true)</b>, <b>no (false)</b> or <b>undetermined</b>, and the next one comes. There are ${s.rows.length} of them, about ${esc(String(s.words))} words in all. You can stop and come back through the same link: answers are saved one by one. At the end you can look over your answers and change any of them before you submit.</p>
<div class="box"><b>How to answer.</b> ${esc(s.instruction)}</div>
<p>Please answer from the passage and from what you know for certain. Do not look the questions up, do not use an AI assistant, and do not talk the rows over with anyone until you have submitted: we need your own reading. We cannot check this; we rely on your word.</p>
${who}
<p class="small">Who runs this: The HORIZONs Co., Ltd. (Japan), for the YORIAI project. What is stored: your answers, the time of each, and a random number for this visit. What is published: your answers by row, the minutes from your first answer to your submission, how many answers you changed, your answer to the question about ties, and on how many rows you agree with the set's reference answer${link.kind === "panel" ? ", with nothing that says who you are" : ""}. Your answers are put beside other readers' answers and the reference answer, to check a published set of questions. Nothing here changes ${link.kind === "panel" ? "your payment" : "anything for you"}.</p>
<form method="post" action="/start">${hidden}<button type="submit">Start</button></form>`);
}

async function start(cfg, env, f) {
  const token = String(f.get("token") || "");
  if (!TOKEN_RE.test(token)) return plain(MSG.nolink, 404);
  const linkId = await sha256hex("yoriai-readers-link-v1|" + token);
  const link = cfg.links[linkId];
  if (!link || !cfg.sheets[link.sheet]) return plain(MSG.nolink, 404);
  let ph = "";
  if (link.kind === "panel") {
    if (!link.completion_code) return plain(MSG.notready, 403);
    const pid = normPid(f.get("pid"));
    if (!pid) return plain(MSG.needpid, 400);
    if (link.study_id && f.get("study") !== link.study_id) return plain(MSG.otherstudy, 403);
    ph = await pidHash(cfg, link.sheet, pid);
  }
  const secret = rand(16), sh = await sha256hex("yoriai-readers-sess-v1|" + secret);
  let r = await env.DB.prepare(SQL.readerOf).bind(linkId, ph).first();
  if (!r) {
    await env.DB.prepare(SQL.readerNew).bind(rand(8), link.sheet, linkId, link.kind, ph, sh, Date.now(), link.kind === "panel" ? (link.cap || CAP) : 1).run();
    r = await env.DB.prepare(SQL.readerOf).bind(linkId, ph).first();
    if (!r) return plain(MSG.full, 403);
  }
  if (r.finished_at) return donePage(cfg, link);
  if (r.secret_hash !== sh) await env.DB.prepare(SQL.readerKey).bind(r.reader_id, sh).run();
  return to(`/s/${r.reader_id}-${secret}/next`);
}

const donePage = (cfg, link, first = false) => page("YORIAI readers", `<h1>${first ? "Submitted. Thank you." : "Already submitted."}</h1><hr class="rule"><p>${esc(first ? "Your answers are recorded." : MSG.closed)}</p>` +
  (link.kind === "panel" ? `<p><b>To finish, return to Prolific:</b></p><p><a class="go" href="${esc(completionUrl(link.completion_code))}">Finish on Prolific</a></p>` : `<p>You can close this page.</p>`));

async function session(cfg, env, sess) {
  const m = SESS_RE.exec(sess);
  if (!m) return null;
  const r = await env.DB.prepare(SQL.reader).bind(m[1]).first();
  if (!r || !same(r.secret_hash, await sha256hex("yoriai-readers-sess-v1|" + m[2]))) return null;
  const link = cfg.links[r.link], sheet = cfg.sheets[r.sheet];
  if (!link || !sheet) return null;
  const got = {};
  for (const a of (await env.DB.prepare(SQL.answers).bind(r.reader_id).all()).results) got[a.row] = a.answer;
  return { r, link, sheet, got, base: `/s/${sess}` };
}

function rowPage(S, n, err, status = 200) {
  const N = S.sheet.rows.length, [row, question, passage] = S.sheet.rows[n - 1], cur = S.got[row];
  const prev = n > 1 ? S.sheet.rows[n - 2][0] : null;
  const before = prev && S.got[prev] ? `<p class="small">Your answer to number ${n - 1}: <b>${esc(LABEL[S.got[prev]])}</b>. <a href="${S.base}/${n - 1}">Change it</a></p>` : "";
  const btn = (a) => `<button type="submit" name="answer" value="${a}"${cur === a ? ' class="cur"' : ""}>${LABEL[a]}</button>`;
  return page(`${n} of ${N}`, `${before}<p class="no">${n} of ${N} &middot; answered ${Object.keys(S.got).length}</p>${err ? `<p class="err">${esc(err)}</p>` : ""}
<p class="q">${esc(question)}</p>${passage.trim() ? `<div class="passage">${esc(passage)}</div>` : `<p class="small">(This question comes without a passage.)</p>`}
<form method="post" action="${S.base}/${n}"><div class="opts">${ANSWERS.map(btn).join("")}</div></form>
${cur ? `<p class="small">Saved for this one: <b>${esc(LABEL[cur])}</b> (shown in white). Choosing again replaces it.</p>` : ""}
<hr><p class="small">${n > 1 ? `<a href="${S.base}/${n - 1}">Back</a> &middot; ` : ""}${n < N ? `<a href="${S.base}/${n + 1}">Skip for now</a> &middot; ` : ""}<a href="${S.base}/review">Look over all answers</a></p>
<div class="box small"><b>How to answer.</b> ${esc(S.sheet.instruction)}</div>`, status);
}

function reviewPage(S, err, status = 200) {
  const rows = S.sheet.rows, missing = rows.filter((x) => !S.got[x[0]]).length;
  const cells = rows.map((x, i) => `<tr><td><a href="${S.base}/${i + 1}">${i + 1}</a></td><td${S.got[x[0]] ? "" : ' class="miss"'}>${S.got[x[0]] ? esc(LABEL[S.got[x[0]]]) : "no answer yet"}</td><td>${esc(x[1].slice(0, 60))}</td></tr>`).join("");
  return page("Your answers", `<h1>Your answers</h1><hr class="rule">${err ? `<p class="err">${esc(err)}</p>` : ""}
<p>${missing ? `<b class="miss">${missing} of ${rows.length} have no answer yet.</b> Click a number to answer it.` : `All ${rows.length} are answered. Click a number to change one. When you submit, the answers can no longer be changed.`}</p>
${missing ? "" : `<form method="post" action="${S.base}/finish"><div class="box"><b>One question before you submit.</b> Do you work with, or have any tie to, The HORIZONs Co., Ltd., the YORIAI project, or the author of the REMORA benchmark (other than ${S.link.kind === "panel" ? "this paid study" : "being asked to read"})?<br><label><input type="radio" name="tie" value="none" required> No</label> &nbsp; <label><input type="radio" name="tie" value="yes"> Yes:</label> <input type="text" name="tie_text" maxlength="300" size="40"><br><span class="small">Your answer is published with your answers, in your own words.</span></div><button type="submit">Submit my answers</button></form><hr>`}<table>${cells}</table>`, status);
}

export async function handle(req, env, cfg = CONFIG) {
  const url = new URL(req.url), path = url.pathname, GET = req.method === "GET", POST = req.method === "POST";
  if (!GET && !POST) return plain("Method not allowed.", 405);
  if (GET && path === "/") return page("YORIAI readers", `<h1>YORIAI readers</h1><hr class="rule"><p>This address is for invited readers. Please use the link you received.</p>`);
  if (GET && path === "/health") return json({ service: "yoriai-readers", version: VERSION, sheets: Object.fromEntries(Object.entries(cfg.sheets).map(([k, s]) => [k, { rows: s.rows.length, sha256: s.sha256 }])), links: Object.values(cfg.links).map((l) => ({ sheet: l.sheet, kind: l.kind, open: l.kind !== "panel" || !!l.completion_code })) });
  let m;
  if (GET && (m = /^\/(r|p)\/([0-9a-f]{32,64})$/.exec(path))) {
    const link = cfg.links[await sha256hex("yoriai-readers-link-v1|" + m[2])];
    if (!link || !cfg.sheets[link.sheet] || (m[1] === "p") !== (link.kind === "panel")) return plain(MSG.nolink, 404);
    if (link.kind !== "panel") return intro(cfg, link, m[2], null);
    if (!link.completion_code) return plain(MSG.notready, 403);
    const pid = normPid(url.searchParams.get("PROLIFIC_PID")), study = url.searchParams.get("STUDY_ID") || "";
    if (!pid) return plain(MSG.needpid, 400);
    if (link.study_id && study !== link.study_id) return plain(MSG.otherstudy, 403);
    return intro(cfg, link, m[2], { pid, study });
  }
  if (POST && path === "/start") {
    if (env.LIMIT) { const { success } = await env.LIMIT.limit({ key: req.headers.get("cf-connecting-ip") || "x" }); if (!success) return plain("Too many requests; wait a minute and try again.", 429); }
    const f = await form(req);
    return f ? start(cfg, env, f) : plain(MSG.big, 413);
  }
  if ((m = /^\/s\/([0-9a-f-]{49})\/(next|review|finish|[1-9][0-9]{0,3})$/.exec(path))) {
    const S = await session(cfg, env, m[1]);
    if (!S) return plain(MSG.nosess, 403);
    const N = S.sheet.rows.length, what = m[2];
    if (S.r.finished_at) return donePage(cfg, S.link);
    if (what === "next" && GET) { const i = S.sheet.rows.findIndex((x) => !S.got[x[0]]); return to(i < 0 ? `${S.base}/review` : `${S.base}/${i + 1}`); }
    if (what === "review" && GET) return reviewPage(S);
    if (what === "finish" && POST) {
      const f = await form(req);
      if (!f) return plain(MSG.big, 413);
      const t = String(f.get("tie") || ""), tt = String(f.get("tie_text") || "").replace(/\s+/g, " ").trim().slice(0, 300);
      if (t !== "none" && !(t === "yes" && tt)) return reviewPage(S, MSG.notie, 400);
      const res = await env.DB.prepare(SQL.finish).bind(S.r.reader_id, Date.now(), N, t === "none" ? "none" : "yes: " + tt).run();
      if (res.meta && res.meta.changes === 1) return donePage(cfg, S.link, true);
      const again = await session(cfg, env, m[1]);
      if (again && again.r.finished_at) return donePage(cfg, S.link);
      return reviewPage(again || S, MSG.notall, 400);
    }
    if (/^[0-9]+$/.test(what)) {
      const n = Number(what);
      if (n < 1 || n > N) return plain(MSG.nosess, 404);
      if (GET) return rowPage(S, n);
      const f = await form(req);
      if (!f) return plain(MSG.big, 413);
      const a = String(f.get("answer") || "");
      if (!ANSWERS.includes(a)) return rowPage(S, n, MSG.bad, 400);
      const row = S.sheet.rows[n - 1][0];
      const res = await env.DB.prepare(SQL.save).bind(S.r.reader_id, row, a, Date.now()).run();
      if (!(res.meta && res.meta.changes >= 1)) { const again = await session(cfg, env, m[1]); if (again && again.r.finished_at) return donePage(cfg, S.link); return rowPage(again || S, n, MSG.savefail, 500); }
      S.got[row] = a;
      let j = -1;
      for (let k = n; k < N; k++) if (!S.got[S.sheet.rows[k][0]]) { j = k; break; }
      if (j < 0) j = S.sheet.rows.findIndex((x) => !S.got[x[0]]);
      return to(j < 0 ? `${S.base}/review` : `${S.base}/${j + 1}`);
    }
    return plain("Method not allowed.", 405);
  }
  if (GET && (m = /^\/export\/([0-9a-f]{32,64})\/([A-Z])$/.exec(path))) {
    if (!same(await sha256hex("yoriai-readers-admin-v1|" + m[1]), cfg.admin_hash) || !cfg.sheets[m[2]]) return plain(MSG.nolink, 404);
    const readers = (await env.DB.prepare(SQL.exportReaders).bind(m[2]).all()).results.map((r) => ({ reader_id: r.reader_id, kind: r.kind, link_id: r.link, label: (cfg.links[r.link] || {}).label || null, pid_hash: r.pid_hash || null, tie: r.tie ?? null, started_at: r.started_at, finished_at: r.finished_at, answers: {}, first_answer_at: null, last_answer_at: null, changed: 0 }));
    const by = Object.fromEntries(readers.map((r) => [r.reader_id, r]));
    for (const a of (await env.DB.prepare(SQL.exportAnswers).bind(m[2]).all()).results) {
      const r = by[a.reader_id]; if (!r) continue;
      r.answers[a.row] = a.answer; r.changed += a.changes;
      r.first_answer_at = r.first_answer_at === null ? a.first_at : Math.min(r.first_answer_at, a.first_at);
      r.last_answer_at = r.last_answer_at === null ? a.at : Math.max(r.last_answer_at, a.at);
    }
    return json({ service: "yoriai-readers", version: VERSION, sheet: m[2], sheet_sha256: cfg.sheets[m[2]].sha256, rows: cfg.sheets[m[2]].rows.map((x) => x[0]), readers });
  }
  return plain("Not found.", 404);
}

export default { fetch: (req, env) => handle(req, env) };
