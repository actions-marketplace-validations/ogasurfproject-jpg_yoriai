#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Addendum 2 to the REMORA SAP v3 replication (ADDENDUM-2.md): the answer key behind the items the oracles got "wrong".

    python3 addendum2.py download DIR                       fetch REMORA's two files at the data commit, checked by SHA-256
    python3 addendum2.py boolq DIR                          fetch BoolQ's two parquet files at the revision, checked by SHA-256
    python3 addendum2.py step0 --data DIR --boolq DIR --out FILE
                                                           step 0: ground_truth against BoolQ's own labels (no judgement)
    python3 addendum2.py sheets --data DIR --out DIR         step 1: sheet_A.csv and sheet_B.csv, as the readers get them
    python3 addendum2.py status --data DIR --sheet A|B --readers addendum-2/readers.json --returned returned_A.json --out FILE
                                                           step 2: confirmed, overturned or open, from the returned sheets
                                                           of the readers that count, as returned_A.json (written by the
                                                           page's readers_tool.py) lists them; the sheets are read from the
                                                           folder of returned_A.json and checked by SHA-256. Each reader
                                                           must have come by a link that readers.json, committed before any
                                                           sheet was given out, lists for this sheet with the same kind;
                                                           more than one named reader, or more panel readers than
                                                           readers.json allows, stops it. The readers tied to neither side
                                                           are the panel readers whose answer about ties is "none", as
                                                           recorded; a named reader is not counted as one. With
                                                           fewer than two readers that count, or none of them tied to
                                                           neither side, the sheet is not judged: the answers are listed
                                                           and no item gets a status
    python3 addendum2.py recount --data DIR --status FILE [FILE] --out FILE
                                                           step 3: the two recounts of the complete scope and the
                                                           sensitivity check; the statuses of the two sheets must name
                                                           the same readers.json
    python3 addendum2.py answers --data DIR --sheet A|B --returned FILE --out FILE
                                                           a returned sheet without its question and passage columns,
                                                           with the SHA-256 of the file as returned (what is published)

DIR for --data holds results/sap_v3_collection.json and remora/benchmarks/sap_v3_n1200.py as "download" writes them.
REMORA's module is read as text and its list of items taken as a literal; none of REMORA's code runs here.
The sheets hold REMORA's questions and passages: they go to the readers and are not put into this repository. What "status",
"recount" and "step0" write names items by item_id and row id and carries no question or passage.
DIR for --boolq holds the two parquet files of google/boolq on Hugging Face as "boolq" writes them: the place REMORA's build
script reads BoolQ from first.
Standard library only, with compute.py of this folder (and through it the measure at the commit PLAN.md pins); "step0" alone
also needs pyarrow, to read parquet."""
import ast
import csv
import hashlib
import io
import json
import os
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import compute as C  # noqa: E402

ITEMS = "remora/benchmarks/sap_v3_n1200.py"
ITEMS_SHA256 = "1301fed14e3c845af3522db8740fc698697c0102f9483c007a2fa238b624345c"
BOOLQ = "https://huggingface.co/datasets/google/boolq/resolve/35b264d03638db9f4ce671b711558bf7ff0f80d5/data/"
BOOLQ_FILES = {"train": ("train-00000-of-00001.parquet", "4f028e992c0bd4df30b9f056f4946b64f5c23028034ff0ed5ea467d8538cc623"),
               "validation": ("validation-00000-of-00001.parquet", "52355d11524b4b874a9b9dcc278feb10f672d52c4f4eff9872e695ede59820f8")}
TAG = "yoriai-remora-sap-v3|addendum-2|"
CONTROLS, CONTROLS_A = 80, 54
ANSWERS = ("true", "false", "undetermined")
INSTRUCTION = ("Answer the question as it is written. Use the passage. Where the passage does not settle the question, use what "
               "is certain without it. If neither settles it, or if the question cannot be answered with yes or no, answer "
               "undetermined.")
HEADER = ["row", "question", "passage", "answer"]


def h(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def read_data(d):
    """(oracles, rows of the collection, {item_id: item of REMORA's module}), both files checked by SHA-256."""
    with open(os.path.join(d, C.MAIN), "rb") as f:
        main_b = f.read()
    if C.sha256(main_b) != C.MAIN_SHA256 and C.sha256(main_b.replace(b"\r\n", b"\n")) != C.MAIN_SHA256:
        raise C.Stop("%s does not have the SHA-256 PLAN.md pins" % C.MAIN)
    with open(os.path.join(d, ITEMS), "rb") as f:
        items_b = f.read()
    if C.sha256(items_b) != ITEMS_SHA256:
        raise C.Stop("%s does not have the SHA-256 ADDENDUM-2.md names" % ITEMS)
    oracles, rows, _ = C.read_collection(json.loads(main_b.decode("utf-8")), None)
    lit = None
    for node in ast.parse(items_b.decode("utf-8")).body:
        names = [t.id for t in getattr(node, "targets", []) if isinstance(t, ast.Name)]
        if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            names = [node.target.id]
        if "_ITEMS" in names:
            lit = ast.literal_eval(node.value)
    if not isinstance(lit, list):
        raise C.Stop("no literal list _ITEMS in %s" % ITEMS)
    module = {str(x["item_id"]): x for x in lit}
    for r in rows:
        m = module.get(r["id"])
        if m is None or m["ground_truth"] is not r["item"]["ground_truth"] or not isinstance(m.get("question"), str):
            raise C.Stop("item %s of the collection is not in the module with the same ground_truth and a question" % r["id"])
    return oracles, rows, module


def against(r):
    """How many oracles differ from the key on a complete item."""
    return sum(1 for lab in r["labels"] if lab != r["gold"])


def plan(rows):
    """The sheets of step 1: {"A": [item_id in row order], "B": [...]}, and {item_id: role}."""
    complete = [r for r in rows if None not in r["labels"] and r["gold"] is not None]
    by = {k: [r["id"] for r in complete if against(r) == k] for k in range(4)}
    controls = sorted(by[0], key=lambda i: h(TAG + "control|" + i))[:CONTROLS]
    role = {i: "against_key_3" for i in by[3]}
    role.update({i: "against_key_2" for i in by[2]})
    role.update({i: "against_key_1" for i in by[1]})
    role.update({i: "control" for i in controls})
    a = by[3] + controls[:CONTROLS_A]
    b = by[1] + by[2] + controls[CONTROLS_A:]
    order = lambda ids: sorted(ids, key=lambda i: h(TAG + "row|" + i))  # noqa: E731
    sheets = {"A": order(a), "B": order(b)}
    rowid = {i: h(TAG + "row|" + i)[:12] for i in a + b}
    if len(set(rowid.values())) != len(rowid):
        raise C.Stop("two items share a row id")
    return sheets, role, rowid, {k: len(v) for k, v in by.items()}


def sheet_text(ids, rowid, module):
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(HEADER)
    w.writerow(["instruction", INSTRUCTION, "Write true, false or undetermined in the answer column of every row below.", ""])
    for i in ids:
        m = module[i]
        w.writerow([rowid[i], m["question"], m.get("context") or "", ""])
    return out.getvalue()


def cmd_sheets(a):
    oracles, rows, module = read_data(a["--data"])
    sheets, role, rowid, counts = plan(rows)
    os.makedirs(a["--out"], exist_ok=True)
    info = {"addendum": 2, "complete_items_by_votes_against_the_key": counts, "sheets": {}}
    for name, ids in sheets.items():
        t = sheet_text(ids, rowid, module).encode("utf-8")
        with open(os.path.join(a["--out"], "sheet_%s.csv" % name), "wb") as f:
            f.write(t)
        info["sheets"][name] = {"file": "sheet_%s.csv" % name, "rows": len(ids), "sha256": C.sha256(t),
                                "words": sum(len(module[i]["question"].split()) + len((module[i].get("context") or "").split()) for i in ids)}
    with open(os.path.join(a["--out"], "sheets.json"), "w", encoding="utf-8") as f:
        json.dump(info, f, indent=1, sort_keys=True)
        f.write("\n")
    print(json.dumps(info, indent=1, sort_keys=True))
    print("SHEETS_WRITTEN")


def read_answers(path, ids, rowid):
    with open(path, "rb") as f:
        b = f.read()
    got = {}
    for n, row in enumerate(csv.reader(io.StringIO(b.decode("utf-8-sig")))):
        if n == 0 or not row or row[0].strip() in ("instruction", ""):
            continue
        if len(row) < 4:
            raise C.Stop("%s: row %s has fewer than four columns" % (path, row[0][:20]))
        ans = row[3].strip().lower()
        if ans not in ANSWERS:
            raise C.Stop("%s: row %s has the answer %r, not true, false or undetermined" % (path, row[0][:20], row[3][:30]))
        if row[0].strip() in got:
            raise C.Stop("%s: row %s appears twice" % (path, row[0][:20]))
        got[row[0].strip()] = ans
    want = {rowid[i] for i in ids}
    if set(got) != want:
        raise C.Stop("%s does not hold exactly the rows of the sheet (%d missing, %d not of the sheet)" % (path, len(want - set(got)), len(set(got) - want)))
    return {i: got[rowid[i]] for i in ids}, C.sha256(b)


def cmd_answers(a):
    oracles, rows, module = read_data(a["--data"])
    sheets, role, rowid, _ = plan(rows)
    if a["--sheet"] not in sheets:
        raise C.Stop("--sheet is A or B")
    ans, digest = read_answers(a["--returned"], sheets[a["--sheet"]], rowid)
    out = {"addendum": 2, "sheet": a["--sheet"], "returned_sheet_sha256": digest, "answers": [{"row": rowid[i], "answer": ans[i]} for i in sheets[a["--sheet"]]]}
    with open(a["--out"], "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    print("returned sheet sha256 %s, %d rows" % (digest, len(out["answers"])))
    print("ANSWERS_WRITTEN")


def status_of(gold, answers):
    other = "false" if gold == "true" else "true"
    if all(x == gold for x in answers):
        return "confirmed"
    if all(x == other for x in answers):
        return "overturned"
    return "open"


def read_readers(path):
    """(SHA-256 of the bytes, the list) of addendum-2/readers.json, as the page's readers_tool.py manifest writes it."""
    with open(path, "rb") as f:
        b = f.read()
    m = json.loads(b.decode("utf-8"))
    if m.get("manifest") != "yoriai-readers-manifest-v1" or (json.dumps(m, indent=1, sort_keys=True) + "\n").encode("utf-8") != b:
        raise C.Stop("%s is not a readers.json as the page's readers_tool.py manifest writes it" % path)
    return C.sha256(b), m


def cmd_status(a):
    oracles, rows, module = read_data(a["--data"])
    sheets, role, rowid, _ = plan(rows)
    name = a["--sheet"]
    if name not in sheets:
        raise C.Stop("--sheet is A or B")
    readers_sha, man = read_readers(a["--readers"])
    sheet_sha = C.sha256(sheet_text(sheets[name], rowid, module).encode("utf-8"))
    ms = man["sheets"].get(name)
    if not ms or ms.get("sheet_sha256") != sheet_sha:
        raise C.Stop("%s does not list the links of sheet %s as made from these files" % (a["--readers"], name))
    links = {e["link_id"]: e for e in ms["links"]}
    with open(a["--returned"], "rb") as f:
        ret_b = f.read()
    ret = json.loads(ret_b.decode("utf-8"))
    if ret.get("sheet") != name or ret.get("sheet_sha256") != sheet_sha:
        raise C.Stop("%s is not the returned list of sheet %s" % (a["--returned"], name))
    if ret.get("manifest_sha256") != readers_sha:
        raise C.Stop("%s was made with another readers.json (its manifest_sha256 is not the SHA-256 of %s)" % (a["--returned"], a["--readers"]))
    here = os.path.dirname(os.path.abspath(a["--returned"]))
    counted = [e for e in ret["readers"] if e.get("counts") is True]
    seen, read, who = set(), [], []
    for e in counted:
        link = links.get(e.get("link_id"))
        if link is None or link["kind"] != e.get("kind"):
            raise C.Stop("a reader that counts came by a link that %s does not list for sheet %s as a %s link" % (a["--readers"], name, e.get("kind")))
        src = e.get("tie_source")
        if src not in ("page", "written") or (src == "written") != (link.get("how") == "file") or not isinstance(e.get("tie"), str) or not e["tie"]:
            raise C.Stop("reader %s: the answer about ties is not as its link allows (on the page, or in writing for a named reader who returns a file)" % e.get("reader_id"))
        fn = e.get("file")
        if not isinstance(fn, str) or os.path.basename(fn) != fn or fn in seen:
            raise C.Stop("reader %s: no returned sheet, or one given twice" % e.get("reader_id"))
        seen.add(fn)
        ans, digest = read_answers(os.path.join(here, fn), sheets[name], rowid)
        if digest != e.get("sha256"):
            raise C.Stop("%s does not have the SHA-256 that %s gives for it" % (fn, a["--returned"]))
        read.append((ans, digest))
        who.append({"kind": e["kind"], "link_id": e["link_id"], "tie": e["tie"], "tie_source": src, "returned_sheet_sha256": digest})
    named = sum(1 for w in who if w["kind"] == "named")
    panel = sum(1 for w in who if w["kind"] == "panel")
    if named > 1:
        raise C.Stop("%d named readers count for sheet %s; a sheet has at most one. This breaks the procedure: nothing is written" % (named, name))
    if panel > man["rules"]["PANEL_PLACES"]:
        raise C.Stop("%d panel readers count for sheet %s; %s allows %d. This breaks the procedure: nothing is written" % (panel, name, a["--readers"], man["rules"]["PANEL_PLACES"]))
    # tied to neither side: a panel reader whose recorded answer about ties is "none". A named reader was asked by YORIAI's
    # operator and is not counted as one, whatever the answer (ADDENDUM-2.md)
    neither = sum(1 for w in who if w["kind"] == "panel" and w["tie"] == "none")
    why = []
    if len(read) < 2:
        why.append("fewer than two readers count")
    if neither < 1:
        why.append("no reader that counts is tied to neither side")
    judged = not why
    byid = {r["id"]: r for r in rows}
    items = []
    for i in sheets[name]:
        r = byid[i]
        ans = [x[0][i] for x in read]
        items.append({"item_id": i, "row": rowid[i], "role": role[i], "ground_truth": r["gold"],
                      "votes": r["labels"], "answers": ans, "status": status_of(r["gold"], ans) if judged else "not_judged"})
    tally = {}
    for it in items:
        t = tally.setdefault(it["role"], {"confirmed": 0, "overturned": 0, "open": 0} if judged else {"not_judged": 0})
        t[it["status"]] += 1
    out = {"addendum": 2, "sheet": name, "readers": len(read), "tied_to_neither": neither, "judged": judged, "not_judged_because": why,
           "manifest_sha256": readers_sha, "returned_json_sha256": C.sha256(ret_b), "readers_that_count": who,
           "returned_sheets_sha256": [x[1] for x in read], "oracles": oracles,
           "by_role": tally, "items": items}
    with open(a["--out"], "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(json.dumps({"sheet": name, "readers": len(read), "named": named, "panel": panel, "tied_to_neither": neither, "judged": judged,
                      "manifest_sha256": readers_sha, "by_role": tally}, indent=1, sort_keys=True))
    print("STATUS_WRITTEN" if judged else "STATUS_WRITTEN (not judged: %s)" % "; ".join(why))


def cmd_recount(a):
    oracles, rows, module = read_data(a["--data"])
    sheets, role, rowid, _ = plan(rows)
    st, seen_sheets, not_judged, manifests = {}, [], [], set()
    for p in a["--status"]:
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        if d.get("addendum") != 2 or d.get("sheet") not in sheets or d["sheet"] in seen_sheets:
            raise C.Stop("%s is not the status of one sheet, or its sheet is given twice" % p)
        if not isinstance(d.get("manifest_sha256"), str):
            raise C.Stop("%s names no readers.json (manifest_sha256)" % p)
        manifests.add(d["manifest_sha256"])
        if len(manifests) > 1:
            raise C.Stop("the statuses were made with different readers.json (manifest_sha256 differs)")
        seen_sheets.append(d["sheet"])
        if [x["item_id"] for x in d["items"]] != sheets[d["sheet"]]:
            raise C.Stop("%s does not list the rows of sheet %s" % (p, d["sheet"]))
        if d.get("judged") is not True or not 2 <= d.get("readers", 0) <= 3 or not 1 <= d.get("tied_to_neither", 0) <= d["readers"]:
            # a sheet that was not judged changes no key: its items stay as planned in every recount
            if d.get("judged") is not False or any(x["status"] != "not_judged" for x in d["items"]):
                raise C.Stop("%s says neither that its sheet was judged by two or three readers, one of them tied to neither side, nor that it was not judged" % p)
            not_judged.append(d["sheet"])
            continue
        for x in d["items"]:
            if x["status"] not in ("confirmed", "overturned", "open"):
                raise C.Stop("%s: item %s has the status %r" % (p, x["item_id"], x["status"]))
            st[x["item_id"]] = x["status"]
    complete = [r for r in rows if None not in r["labels"]]
    files = C.measure_files()
    py = C.load_python_measure(files)
    flip = lambda r: dict(r, gold="false" if r["gold"] == "true" else "true")  # noqa: E731

    def row_of(rs):
        res, _ = C.measure_scope("complete", oracles, rs, py, files, True)
        return res

    as_planned = row_of(complete)
    r1 = [flip(r) if st.get(r["id"]) == "overturned" else r for r in complete]
    r2 = [r for r in r1 if st.get(r["id"]) != "open"]
    r3 = [flip(r) if st.get(r["id"]) in ("overturned", "open") else r for r in complete]
    tally = {}
    for i, s in st.items():
        t = tally.setdefault(role[i], {"confirmed": 0, "overturned": 0, "open": 0})
        t[s] += 1
    out = {"addendum": 2, "sheets_in": sorted(seen_sheets), "sheets_not_judged": sorted(not_judged), "partial": sorted(seen_sheets) != ["A", "B"],
           "judged_items": len(st), "not_judged_complete_items": len(complete) - len(st), "by_role": tally,
           "complete_as_planned": as_planned,
           "recount_1_overturned_flipped": row_of(r1),
           "recount_2_overturned_flipped_open_left_out": row_of(r2),
           "sensitivity_overturned_and_open_flipped": row_of(r3)}
    with open(a["--out"], "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1, sort_keys=True)
        f.write("\n")
    for k in ("complete_as_planned", "recount_1_overturned_flipped", "recount_2_overturned_flipped_open_left_out", "sensitivity_overturned_and_open_flipped"):
        g, j = out[k]["gold"], out[k]["joint_errors"]
        print("%-44s items %4d  accuracy %s  majority %s  mean error phi %s  all wrong %s  if independent %s" % (
            k, out[k]["questions"], " ".join(str(g["accuracy"][o]) for o in oracles),
            g["majority_accuracy"], g.get("mean_error_phi"), j["all_wrong"], out[k]["all_wrong_if_independent"]["expected"]))
    print("RECOUNT_WRITTEN%s" % (" (partial: sheet %s only)" % seen_sheets[0] if out["partial"] else ""))


def as_remora_writes(question, passage):
    """A row of BoolQ as REMORA's set holds it. scripts/build_benchmark.py at the data commit writes a row's question as
    question.rstrip("?") + "?" and its context as passage[:800]; these are the same two operations, written here."""
    return question.rstrip("?") + "?", passage[:800]


def read_boolq(d):
    """({split: [row]}, {file: bytes, sha256, rows}) from the two parquet files of google/boolq, checked by SHA-256."""
    try:
        import pyarrow
        import pyarrow.parquet as pq
    except ImportError:
        raise C.Stop("step0 reads BoolQ's parquet files and needs pyarrow (pip install pyarrow)")
    splits, files = {}, {}
    for split, (name, want) in sorted(BOOLQ_FILES.items()):
        path = os.path.join(d, name)
        with open(path, "rb") as f:
            b = f.read()
        if C.sha256(b) != want:
            raise C.Stop("%s does not have the SHA-256 ADDENDUM-2.md names" % name)
        t = pq.read_table(io.BytesIO(b), columns=["question", "answer", "passage"]).to_pylist()
        for x in t:
            if not isinstance(x["question"], str) or not isinstance(x["passage"], str) or not isinstance(x["answer"], bool):
                raise C.Stop("%s holds a row that is not a question, a passage and a true or false answer" % name)
        splits[split] = t
        files[name] = {"bytes": len(b), "sha256": want, "rows": len(t), "split": split}
    return splits, files, pyarrow.__version__


STEP0_COUNTS = ("items", "matched", "matched_by_question", "matched_by_question_and_context", "several_rows", "context_differs",
                "no_such_question", "no_such_question_but_in_train", "key_equals_boolq", "key_differs_from_boolq")


def cmd_step0(a):
    oracles, rows, module = read_data(a["--data"])
    splits, files, pyarrow_version = read_boolq(a["--boolq"])
    index = {}
    for split in ("validation", "train"):
        index[split] = {}
        for x in splits[split]:
            q, c = as_remora_writes(x["question"], x["passage"])
            index[split].setdefault(q, []).append({"context": c, "answer": x["answer"]})
    scopes = {}
    differs, not_matched = [], []

    def count(scope, keys):
        s = scopes.setdefault(scope, {k: 0 for k in STEP0_COUNTS})
        s["items"] += 1
        for k in keys:
            s[k] += 1

    for r in rows:
        if r["benchmark"].lower() != "boolq":
            continue
        m = module[r["id"]]
        context = m.get("context") or ""
        by_question = index["validation"].get(m["question"], [])
        by_both = [x for x in by_question if x["context"] == context]
        one = None
        if not by_question:
            keys = ["no_such_question"] + (["no_such_question_but_in_train"] if m["question"] in index["train"] else [])
        elif len(by_both) == 1:
            one = by_both[0]
            same = one["answer"] is r["item"]["ground_truth"]
            keys = ["matched", "matched_by_question" if len(by_question) == 1 else "matched_by_question_and_context",
                    "key_equals_boolq" if same else "key_differs_from_boolq"]
        elif by_both:
            keys = ["several_rows"]
        else:
            keys = ["context_differs"]
        count("boolq_all", keys)
        if None not in r["labels"]:
            count("boolq_complete", keys)
            count("boolq_complete_against_key_%d" % against(r), keys)
        if one is None:
            not_matched.append({"item_id": r["id"], "why": keys[-1], "votes": r["labels"]})
        elif keys[-1] == "key_differs_from_boolq":
            differs.append({"item_id": r["id"], "ground_truth": r["item"]["ground_truth"], "boolq_answer": one["answer"],
                            "votes": r["labels"], "matched_by": keys[1][len("matched_by_"):]})
    out = {"addendum": 2, "step": 0,
           "boolq": {"from": BOOLQ, "files": files, "read_with": "pyarrow " + pyarrow_version},
           "rule": "An item is matched when exactly one row of the validation split, written as REMORA's build script writes it "
                   "(question.rstrip('?') + '?', passage[:800]), has the item's question and the item's context. several_rows: more "
                   "than one such row. context_differs: rows with the question, none with the context. no_such_question: no row of "
                   "the validation split with the question (but_in_train: the train split has it). Only matched items are compared "
                   "with the key.",
           "scopes": scopes, "key_differs_from_boolq": differs, "not_matched": not_matched,
           "not_covered": "the TruthfulQA items: TruthfulQA does not state its questions as true or false"}
    with open(a["--out"], "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1, ensure_ascii=False, sort_keys=True)
        f.write("\n")
    print(json.dumps({"boolq": out["boolq"], "scopes": scopes, "key_differs_from_boolq": len(differs), "not_matched": len(not_matched)}, indent=1, sort_keys=True))
    print("STEP0_WRITTEN")


def fetch(url):
    for attempt in (1, 2, 3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"user-agent": "yoriai-remora-sap-v3-addendum-2"}), timeout=120) as r:
                return r.read()
        except OSError as e:
            if attempt == 3:
                raise C.Stop("could not fetch %s: %s" % (url, e))
            time.sleep(5 * attempt)


def cmd_boolq(d):
    os.makedirs(d, exist_ok=True)
    for split, (name, want) in sorted(BOOLQ_FILES.items()):
        b = fetch(BOOLQ + name)
        if C.sha256(b) != want:
            raise C.Stop("%s at the revision does not have the expected SHA-256" % name)
        with open(os.path.join(d, name), "wb") as f:
            f.write(b)
        print("%s  %d bytes  sha256 %s" % (name, len(b), want))
    print("BOOLQ_DOWNLOADED")


def cmd_download(d):
    for p, want in ((C.MAIN, C.MAIN_SHA256), (ITEMS, ITEMS_SHA256)):
        b = fetch(C.RAW + p)
        if C.sha256(b) != want and C.sha256(b.replace(b"\r\n", b"\n")) != want:
            raise C.Stop("%s at the data commit does not have the expected SHA-256" % p)
        dest = os.path.join(d, p)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, "wb") as f:
            f.write(b)
        print("%s  %d bytes  sha256 %s" % (p, len(b), C.sha256(b)))
    print("DOWNLOADED")


def main(argv):
    try:
        if len(argv) == 3 and argv[1] in ("download", "boolq"):
            return (cmd_download if argv[1] == "download" else cmd_boolq)(argv[2])
        cmds = {"sheets": (cmd_sheets, ("--data", "--out"), ()), "step0": (cmd_step0, ("--data", "--boolq", "--out"), ()),
                "status": (cmd_status, ("--data", "--sheet", "--readers", "--returned", "--out"), ()), "answers": (cmd_answers, ("--data", "--sheet", "--returned", "--out"), ()), "recount": (cmd_recount, ("--data", "--out"), ("--status",))}
        if len(argv) < 2 or argv[1] not in cmds:
            print(__doc__)
            return 2
        fn, single, multi = cmds[argv[1]]
        a, i = {}, 2
        while i < len(argv):
            k = argv[i]
            if k in single and i + 1 < len(argv):
                a[k] = argv[i + 1]
                i += 2
            elif k in multi:
                j = i + 1
                while j < len(argv) and not argv[j].startswith("--"):
                    j += 1
                a[k] = argv[i + 1:j]
                i = j
            else:
                raise C.Stop("unknown or incomplete argument %s" % k)
        for k in single + multi:
            if k not in a:
                raise C.Stop("%s is needed" % k)
        return fn(a)
    except C.Stop as e:
        print("STOP: %s" % e)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv) or 0)
