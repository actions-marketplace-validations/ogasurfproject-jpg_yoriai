#!/usr/bin/env python3
"""yoriai-readers: the operator's side. Standard library only. What it makes goes to no public repository, except
readers.json, which "manifest" writes for that.

    python3 readers_tool.py init PRIVATE.json                 make the key, the admin token and the four links, once
    python3 readers_tool.py set-study PRIVATE.json --sheet A|B --study-id ID --completion-code CODE
    python3 readers_tool.py build PRIVATE.json --sheets DIR --out worker/src/private_config.js
    python3 readers_tool.py links PRIVATE.json --base https://read.yoriai-ai.com
    python3 readers_tool.py set-how PRIVATE.json --label LABEL --how page|file
                                                              how a named reader returns the sheet: on the page, or as a file
    python3 readers_tool.py manifest PRIVATE.json --out readers.json
                                                              the public list of the links of each sheet, with the rules: committed
                                                              before any sheet is given out, its SHA-256 named in the issue
    python3 readers_tool.py returned PRIVATE.json --manifest readers.json --export FILE.json --prolific SUBMISSIONS.csv --sheets DIR --out DIR
                         [--file-reader LABEL FILE --file-tie TEXT]
                                                              the returned sheets of the readers that count, and why. A panel
                                                              reader counts only if the keyed fingerprint matches a submission that
                                                              Prolific's export of the study lists as APPROVED or AWAITING REVIEW.
                                                              It stops if a reader came by a link that readers.json does not list.
                                                              The answer about ties is the one the page recorded; only a named
                                                              reader whose link readers.json gives as how "file" returns a file
                                                              (--file-reader), with the answer about ties in writing (--file-tie:
                                                              "none", or the reader's own words)

DIR for --sheets holds sheet_A.csv and sheet_B.csv as "addendum2.py sheets" of the public repository writes them; their
SHA-256 must be the ones addendum-2/sheets.json publishes."""
import csv
import hashlib
import hmac
import io
import json
import os
import secrets
import sys

SHEETS = {"A": ("sheet_A.csv", "cdd426a27df917a8a3c0583f42492a2b0649dbecc4689b591739e8f892a9847f", 108),
          "B": ("sheet_B.csv", "aa358dfef2eb4821381512c4e8e110a658fad3089fba1fa4d50df178446c6c77", 132)}
ANSWERS = ("true", "false", "undetermined")
MIN_MINUTES = 20   # a panel reader's sheet counts only if at least this long passed from the first answer to the submission
PANEL_PLACES = 2   # panel readers that count per sheet: the first to submit
PROLIFIC_DONE = ("APPROVED", "AWAITING REVIEW")   # Prolific's statuses of a submission that was completed
CAP = 40           # readers that may start on one panel link (CAP of worker/src/index.js); a named link takes one reader
MANIFEST = "yoriai-readers-manifest-v1"
HOW = ("page", "file")


class Stop(Exception):
    pass


def sha(b):
    return hashlib.sha256(b).hexdigest()


def read_sheet(d, name):
    f, want, n = SHEETS[name]
    with open(os.path.join(d, f), "rb") as fh:
        b = fh.read()
    if sha(b) != want:
        raise Stop("%s does not have the published SHA-256" % f)
    rows = list(csv.reader(io.StringIO(b.decode("utf-8"))))
    if rows[0] != ["row", "question", "passage", "answer"] or rows[1][0] != "instruction":
        raise Stop("%s does not begin as a sheet does" % f)
    body = rows[2:]
    if len(body) != n or any(len(r) != 4 or r[3] != "" for r in body) or len({r[0] for r in body}) != n:
        raise Stop("%s does not hold %d rows with an empty answer" % (f, n))
    return b, rows[1][1], body


def load(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def save(p, d):
    tmp = p + ".tmp"
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        json.dump(d, f, indent=1)
        f.write("\n")
    os.replace(tmp, p)


def link_id(token):
    return sha(("yoriai-readers-link-v1|" + token).encode())


def cmd_init(p):
    if os.path.exists(p):
        print("INIT_KEPT (the file is there; nothing was made again)")
        return 0
    os.makedirs(os.path.dirname(os.path.abspath(p)), mode=0o700, exist_ok=True)
    links = []
    for sheet in ("A", "B"):
        links.append({"token": secrets.token_hex(16), "sheet": sheet, "kind": "panel", "label": "panel-" + sheet, "study_id": "", "completion_code": ""})
        links.append({"token": secrets.token_hex(16), "sheet": sheet, "kind": "named", "label": "named-" + sheet + "1", "how": "page"})
    save(p, {"key": secrets.token_hex(32), "admin_token": secrets.token_hex(16), "links": links})
    print("INIT_MADE 4 links")
    return 0


def cmd_set_study(p, a):
    d = load(p)
    hit = [l for l in d["links"] if l["kind"] == "panel" and l["sheet"] == a["--sheet"]]
    if len(hit) != 1:
        raise Stop("no single panel link for sheet %s" % a["--sheet"])
    sid, code = a["--study-id"].strip(), a["--completion-code"].strip()
    if not (len(sid) == 24 and all(c in "0123456789abcdef" for c in sid)):
        raise Stop("a Prolific study id is 24 hexadecimal characters")
    if not (4 <= len(code) <= 32 and code.isalnum()):
        raise Stop("the completion code is 4 to 32 letters and digits")
    hit[0]["study_id"], hit[0]["completion_code"] = sid, code
    save(p, d)
    print("STUDY_SET sheet %s" % a["--sheet"])
    return 0


def cmd_build(p, a):
    d = load(p)
    sheets = {}
    for name in sorted(SHEETS):
        b, instruction, body = read_sheet(a["--sheets"], name)
        sheets[name] = {"sha256": sha(b), "instruction": instruction, "words": sum(len((r[1] + " " + r[2]).split()) for r in body),
                        "rows": [[r[0], r[1], r[2]] for r in body]}
    links = {}
    for l in d["links"]:
        if l["sheet"] not in sheets or l["kind"] not in ("panel", "named") or len(l["token"]) != 32:
            raise Stop("a link of the private file is not as init makes it")
        e = {"sheet": l["sheet"], "kind": l["kind"], "label": l["label"]}
        if l["kind"] == "panel":
            e["study_id"], e["completion_code"] = l.get("study_id", ""), l.get("completion_code", "")
        links[link_id(l["token"])] = e
    if len(links) != len(d["links"]):
        raise Stop("two links have the same token")
    cfg = {"key": d["key"], "admin_hash": sha(("yoriai-readers-admin-v1|" + d["admin_token"]).encode()), "sheets": sheets, "links": links}
    text = "// Made by readers_tool.py build. Holds REMORA's questions and passages: in no repository.\nexport const CONFIG = " + json.dumps(cfg, ensure_ascii=False, sort_keys=True) + ";\n"
    with open(os.open(a["--out"], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        f.write(text)
    print("CONFIG_BUILT sheets %s, links %d (panel links open: %s)" % (", ".join("%s %d rows" % (k, len(v["rows"])) for k, v in sheets.items()), len(links),
          ", ".join(l["sheet"] for l in d["links"] if l["kind"] == "panel" and l.get("completion_code")) or "none"))
    return 0


def cmd_links(p, a):
    d = load(p)
    base = a["--base"].rstrip("/")
    for l in d["links"]:
        if l["kind"] == "panel":
            print("sheet %s, panel (paste as the study URL on Prolific): %s/p/%s?PROLIFIC_PID={{%%PROLIFIC_PID%%}}&STUDY_ID={{%%STUDY_ID%%}}&SESSION_ID={{%%SESSION_ID%%}}" % (l["sheet"], base, l["token"]))
        else:
            print("sheet %s, %s (for one named reader): %s/r/%s" % (l["sheet"], l["label"], base, l["token"]))
    print("export: %s/export/%s/A and .../B" % (base, d["admin_token"]))
    return 0


def cmd_set_how(p, a):
    d = load(p)
    hit = [l for l in d["links"] if l["label"] == a["--label"]]
    if len(hit) != 1 or hit[0]["kind"] != "named":
        raise Stop("no single named link with the label %s" % a["--label"])
    if a["--how"] not in HOW:
        raise Stop("--how is page or file")
    hit[0]["how"] = a["--how"]
    save(p, d)
    print("HOW_SET %s %s" % (a["--label"], a["--how"]))
    return 0


def manifest_of(d):
    """The public list of the links of each sheet, from the private file; stops unless each sheet has at most one named
    link and exactly one panel link with its study id. It carries no token: a link is named by link_id(token)."""
    sheets = {name: {"sheet_sha256": SHEETS[name][1], "links": []} for name in sorted(SHEETS)}
    seen_id, seen_label = set(), set()
    for l in d["links"]:
        if l.get("sheet") not in sheets or l.get("kind") not in ("panel", "named") or len(l.get("token", "")) != 32:
            raise Stop("a link of the private file is not as init makes it")
        lid = link_id(l["token"])
        if lid in seen_id or l["label"] in seen_label:
            raise Stop("two links have the same token or the same label (%s)" % l["label"])
        seen_id.add(lid)
        seen_label.add(l["label"])
        e = {"link_id": lid, "kind": l["kind"], "label": l["label"]}
        if l["kind"] == "named":
            if l.get("how") not in HOW:
                raise Stop("the named link %s says neither page nor file for how it returns (set-how)" % l["label"])
            e["how"] = l["how"]
        else:
            sid = l.get("study_id", "")
            if not (len(sid) == 24 and all(c in "0123456789abcdef" for c in sid)):
                raise Stop("the panel link of sheet %s has no study id (set-study)" % l["sheet"])
            e["study_id"] = sid
        sheets[l["sheet"]]["links"].append(e)
    for name, s in sheets.items():
        kinds = [e["kind"] for e in s["links"]]
        if kinds.count("named") > 1:
            raise Stop("sheet %s has %d named links; a sheet has at most one named reader" % (name, kinds.count("named")))
        if kinds.count("panel") != 1:
            raise Stop("sheet %s has %d panel links, not one" % (name, kinds.count("panel")))
        s["links"].sort(key=lambda e: (e["kind"], e["label"]))
    return {"manifest": MANIFEST, "rules": {"MIN_MINUTES": MIN_MINUTES, "PANEL_PLACES": PANEL_PLACES, "PROLIFIC_DONE": list(PROLIFIC_DONE), "CAP": CAP},
            "sheets": sheets}


def manifest_bytes(m):
    return (json.dumps(m, indent=1, sort_keys=True) + "\n").encode("utf-8")


def cmd_manifest(p, a):
    b = manifest_bytes(manifest_of(load(p)))
    with open(a["--out"], "wb") as f:
        f.write(b)
    print(b.decode("utf-8"), end="")
    print("MANIFEST_WRITTEN sha256 %s" % sha(b))
    return 0


def read_manifest(path, d, name):
    """(bytes' SHA-256, {link_id: entry} of the sheet) of readers.json; it must be what manifest makes of the private file now."""
    with open(path, "rb") as fh:
        b = fh.read()
    m = json.loads(b.decode("utf-8"))
    if m.get("manifest") != MANIFEST or manifest_bytes(m) != b:
        raise Stop("%s is not a readers.json as manifest writes it" % path)
    if b != manifest_bytes(manifest_of(d)):
        raise Stop("%s is not what the private file gives now: a link was added, taken out or changed after it was made" % path)
    return sha(b), {e["link_id"]: e for e in m["sheets"][name]["links"]}


def prolific_done(path, key, sheet):
    """Keyed fingerprints of the participants that Prolific's export lists with a completed submission."""
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    if not rows:
        raise Stop("the Prolific export is empty")
    cols = {k.strip().lower().replace("_", " "): k for k in rows[0]}
    status = "status" if "status" in cols else "submission status"
    if "participant id" not in cols or status not in cols:
        raise Stop("the Prolific export has no 'Participant id' and 'Status' columns")
    done = set()
    for r in rows:
        pid = (r[cols["participant id"]] or "").strip().lower()
        if (r[cols[status]] or "").strip().upper().replace("_", " ") in PROLIFIC_DONE and len(pid) == 24 and all(c in "0123456789abcdef" for c in pid):
            done.add(hmac.new(bytes.fromhex(key), ("yoriai-readers-pid-v1|" + sheet + "|" + pid).encode(), hashlib.sha256).hexdigest())
    return done


def read_file_sheet(path, body):
    """The answers of a sheet a named reader returned as a file: (bytes, {row id: answer}). The file is kept as it came."""
    with open(path, "rb") as fh:
        b = fh.read()
    got = {}
    for n, row in enumerate(csv.reader(io.StringIO(b.decode("utf-8-sig")))):
        if n == 0 or not row or row[0].strip() in ("instruction", ""):
            continue
        ans = row[3].strip().lower() if len(row) >= 4 else ""
        if ans not in ANSWERS or row[0].strip() in got:
            raise Stop("%s: row %s has no answer true, false or undetermined, or appears twice" % (path, row[0][:20]))
        got[row[0].strip()] = ans
    if set(got) != {x[0] for x in body}:
        raise Stop("%s does not hold exactly the rows of the sheet" % path)
    return b, got


def cmd_returned(p, a):
    priv = load(p)
    ex = load(a["--export"])
    name = ex["sheet"]
    b, instruction, body = read_sheet(a["--sheets"], name)
    if ex["sheet_sha256"] != sha(b) or ex["rows"] != [r[0] for r in body]:
        raise Stop("the export is not of this sheet")
    manifest_sha, mlinks = read_manifest(a["--manifest"], priv, name)
    by_label = {e["label"]: e for e in mlinks.values()}
    fr = a.get("--file-reader")
    if fr is not None:
        e = by_label.get(fr[0])
        if e is None or e["kind"] != "named" or e["how"] != "file":
            raise Stop("--file-reader is only for a named link of sheet %s that readers.json gives as how file; %s is not one" % (name, fr[0]))
        if "--file-tie" not in a:
            raise Stop("--file-tie is needed with --file-reader: the reader's answer about ties, in writing")
    elif "--file-tie" in a:
        raise Stop("--file-tie goes with --file-reader")
    done = prolific_done(a["--prolific"], priv["key"], name)
    with open(a["--export"], "rb") as fh:
        export_sha = sha(fh.read())
    with open(a["--prolific"], "rb") as fh:
        prolific_sha = sha(fh.read())
    header = list(csv.reader(io.StringIO(b.decode("utf-8"))))[:2]
    readers = []
    for r in ex["readers"]:
        # the page's export names the link by link_id (from version 0.1.2) and by its label (what the page's configuration gives
        # for it). With a link_id, the link is found by it and its label must agree; an export of an earlier version has the label
        # alone. A link that readers.json does not list, or a reader on a link whose named reader returns a file, stops everything
        if "link_id" in r:
            e = mlinks.get(r["link_id"])
            if e is None:
                raise Stop("a reader of the export came by a link_id that readers.json does not list for sheet %s (%s)" % (name, str(r["link_id"])[:12]))
            if e["label"] != r.get("label") or e["kind"] != r["kind"]:
                raise Stop("the export gives link_id %s with the label %s and kind %s; readers.json gives %s and %s" % (str(r["link_id"])[:12], r.get("label"), r["kind"], e["label"], e["kind"]))
        else:
            e = by_label.get(r.get("label"))
            if e is None or e["kind"] != r["kind"]:
                raise Stop("a reader of the export came by a link that readers.json does not list for sheet %s (label %s)" % (name, r.get("label")))
        if e["kind"] == "named" and e["how"] == "file":
            raise Stop("a reader of the export came by the named link %s, which readers.json gives as how file" % e["label"])
        readers.append((r, e))
    os.makedirs(a["--out"], exist_ok=True)
    report, panel_counted = [], 0
    for r, e in sorted(readers, key=lambda x: (x[0]["finished_at"] is None, x[0]["finished_at"] or 0, x[0]["reader_id"])):
        why = None
        complete = r["finished_at"] is not None and set(r["answers"]) == {x[0] for x in body} and all(v in ANSWERS for v in r["answers"].values())
        minutes = None if r["finished_at"] is None or r["first_answer_at"] is None else (r["finished_at"] - r["first_answer_at"]) / 60000.0
        if not complete:
            why = "not submitted"
        elif r["kind"] == "panel" and r.get("pid_hash") not in done:
            why = "not a submission that Prolific lists as completed (a preview, a made-up ID, returned or timed out)"
        elif r["kind"] == "panel" and minutes < MIN_MINUTES:
            why = "submitted in under %d minutes" % MIN_MINUTES
        elif r["kind"] == "panel" and panel_counted >= PANEL_PLACES:
            why = "submitted after the %d panel readers that count" % PANEL_PLACES
        entry = {"reader_id": r["reader_id"], "kind": r["kind"], "label": r["label"], "link_id": e["link_id"], "answered": len(r["answers"]),
                 "minutes_first_answer_to_submission": None if minutes is None else round(minutes, 1), "answers_changed": r["changed"],
                 "tie": r.get("tie"), "tie_source": "page", "counts": why is None, "why_not": why}
        if why is None:
            if r["kind"] == "panel":
                panel_counted += 1
            out = io.StringIO()
            w = csv.writer(out, lineterminator="\n")
            for h in header:
                w.writerow(h)
            for x in body:
                w.writerow([x[0], x[1], x[2], r["answers"][x[0]]])
            data = out.getvalue().encode("utf-8")
            fn = "returned_%s_%s_%s.csv" % (name, r["kind"], r["reader_id"])
            with open(os.path.join(a["--out"], fn), "wb") as f:
                f.write(data)
            entry["file"], entry["sha256"] = fn, sha(data)
        report.append(entry)
    if fr is not None:
        e = by_label[fr[0]]
        data, got = read_file_sheet(fr[1], body)
        tie = " ".join(a["--file-tie"].split())[:300]
        if not tie:
            raise Stop("--file-tie is empty")
        tie = "none" if tie.lower() == "none" else tie
        rid = "file-" + e["link_id"][:12]
        fn = "returned_%s_named_%s.csv" % (name, rid)
        with open(os.path.join(a["--out"], fn), "wb") as f:
            f.write(data)
        report.append({"reader_id": rid, "kind": "named", "label": e["label"], "link_id": e["link_id"], "answered": len(got),
                       "minutes_first_answer_to_submission": None, "answers_changed": None, "tie": tie, "tie_source": "written",
                       "counts": True, "why_not": None, "file": fn, "sha256": sha(data)})
    rep = {"sheet": name, "sheet_sha256": sha(b), "manifest_sha256": manifest_sha, "export_sha256": export_sha, "prolific_export_sha256": prolific_sha,
           "rule": "A named reader's submitted sheet counts. Of the panel readers whose submission Prolific lists as completed, the first %d to submit count, leaving out any who "
           "took under %d minutes from the first answer to the submission. No reader is left out for the answers given." % (PANEL_PLACES, MIN_MINUTES), "readers": report}
    with open(os.path.join(a["--out"], "returned_%s.json" % name), "w", encoding="utf-8") as f:
        json.dump(rep, f, indent=1)
        f.write("\n")
    print(json.dumps(rep, indent=1))
    print("RETURNED_WRITTEN %d of %d readers count" % (sum(1 for e in report if e["counts"]), len(report)))
    return 0


def main(argv):
    try:
        if len(argv) == 3 and argv[1] == "init":
            return cmd_init(argv[2])
        # each argument takes one value; --file-reader takes two (LABEL FILE)
        spec = {"set-study": (("--sheet", "--study-id", "--completion-code"), ()), "build": (("--sheets", "--out"), ()), "links": (("--base",), ()),
                "set-how": (("--label", "--how"), ()), "manifest": (("--out",), ()),
                "returned": (("--manifest", "--export", "--prolific", "--sheets", "--out"), ("--file-reader", "--file-tie"))}
        if len(argv) < 2 or argv[1] not in spec:
            print(__doc__)
            return 2
        need, optional = spec[argv[1]]
        if len(argv) < 3:
            raise Stop("the private file is needed")
        rest = argv[3:]
        a, i = {}, 0
        while i < len(rest):
            k = rest[i]
            n = 2 if k == "--file-reader" else 1
            if k not in need + optional or k in a or len(rest) - i - 1 < n:
                raise Stop("unknown, repeated or incomplete argument %s" % k)
            a[k] = rest[i + 1] if n == 1 else rest[i + 1:i + 3]
            i += 1 + n
        for k in need:
            if k not in a:
                raise Stop("%s is needed" % k)
        return {"set-study": cmd_set_study, "build": cmd_build, "links": cmd_links, "set-how": cmd_set_how, "manifest": cmd_manifest,
                "returned": cmd_returned}[argv[1]](argv[2], a)
    except Stop as e:
        print("STOP: %s" % e)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
