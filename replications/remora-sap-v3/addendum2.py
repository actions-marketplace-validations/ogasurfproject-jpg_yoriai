#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Addendum 2 to the REMORA SAP v3 replication (ADDENDUM-2.md): the answer key behind the items the oracles got "wrong".

    python3 addendum2.py download DIR                       fetch REMORA's two files at the data commit, checked by SHA-256
    python3 addendum2.py step0 --data DIR --boolq DIR --out FILE
                                                           step 0: ground_truth against BoolQ's own labels (no judgement)
    python3 addendum2.py sheets --data DIR --out DIR         step 1: sheet_A.csv and sheet_B.csv, as the readers get them
    python3 addendum2.py status --data DIR --sheet A|B --answers FILE FILE [FILE] --out FILE
                                                           step 2: confirmed, overturned or open, from the returned sheets
    python3 addendum2.py recount --data DIR --status FILE [FILE] --out FILE
                                                           step 3: the two recounts of the complete scope and the
                                                           sensitivity check
    python3 addendum2.py answers --data DIR --sheet A|B --returned FILE --out FILE
                                                           a returned sheet without its question and passage columns,
                                                           with the SHA-256 of the file as returned (what is published)

DIR for --data holds results/sap_v3_collection.json and remora/benchmarks/sap_v3_n1200.py as "download" writes them.
REMORA's module is read as text and its list of items taken as a literal; none of REMORA's code runs here.
The sheets hold REMORA's questions and passages: they go to the readers and are not put into this repository. What "status",
"recount" and "step0" write names items by item_id and row id and carries no question or passage.
DIR for --boolq holds train.jsonl and dev.jsonl of google-research-datasets/boolean-questions.
Standard library only, with compute.py of this folder (and through it the measure at the commit PLAN.md pins)."""
import ast
import csv
import hashlib
import io
import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import compute as C  # noqa: E402

ITEMS = "remora/benchmarks/sap_v3_n1200.py"
ITEMS_SHA256 = "1301fed14e3c845af3522db8740fc698697c0102f9483c007a2fa238b624345c"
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


def cmd_status(a):
    oracles, rows, module = read_data(a["--data"])
    sheets, role, rowid, _ = plan(rows)
    name = a["--sheet"]
    if name not in sheets:
        raise C.Stop("--sheet is A or B")
    files = a["--answers"]
    if not 2 <= len(files) <= 3:
        raise C.Stop("two or three returned sheets")
    read = [read_answers(p, sheets[name], rowid) for p in files]
    byid = {r["id"]: r for r in rows}
    items = []
    for i in sheets[name]:
        r = byid[i]
        ans = [x[0][i] for x in read]
        items.append({"item_id": i, "row": rowid[i], "role": role[i], "ground_truth": r["gold"],
                      "votes": r["labels"], "answers": ans, "status": status_of(r["gold"], ans)})
    tally = {}
    for it in items:
        t = tally.setdefault(it["role"], {"confirmed": 0, "overturned": 0, "open": 0})
        t[it["status"]] += 1
    out = {"addendum": 2, "sheet": name, "readers": len(files), "returned_sheets_sha256": [x[1] for x in read], "oracles": oracles,
           "by_role": tally, "items": items}
    with open(a["--out"], "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(json.dumps({"sheet": name, "readers": len(files), "by_role": tally}, indent=1, sort_keys=True))
    print("STATUS_WRITTEN")


def cmd_recount(a):
    oracles, rows, module = read_data(a["--data"])
    sheets, role, rowid, _ = plan(rows)
    st, seen_sheets = {}, []
    for p in a["--status"]:
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        if d.get("addendum") != 2 or d.get("sheet") not in sheets or d["sheet"] in seen_sheets:
            raise C.Stop("%s is not the status of one sheet, or its sheet is given twice" % p)
        seen_sheets.append(d["sheet"])
        if [x["item_id"] for x in d["items"]] != sheets[d["sheet"]]:
            raise C.Stop("%s does not list the rows of sheet %s" % (p, d["sheet"]))
        for x in d["items"]:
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
    out = {"addendum": 2, "sheets_in": sorted(seen_sheets), "partial": sorted(seen_sheets) != ["A", "B"],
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


def qkey(q):
    """A question as step 0 looks it up: lowercased, the white space at its ends removed, and one question mark at its end removed
    (REMORA's set writes BoolQ's questions with a question mark; BoolQ's files write them without)."""
    q = q.lower().strip()
    return q[:-1].rstrip() if q.endswith("?") else q


def passage_relation(passage, context):
    """How BoolQ's passage stands to the item's context: equal, the context is its first 800 characters (REMORA's set holds at most
    800), or different. White space at the ends is not counted."""
    if passage.strip() == context.strip():
        return "equal"
    if passage[:800].strip() == context.strip():
        return "first_800"
    return "different"


def cmd_step0(a):
    oracles, rows, module = read_data(a["--data"])
    boolq, sources = {}, {}
    for name in ("train.jsonl", "dev.jsonl"):
        with open(os.path.join(a["--boolq"], name), "rb") as f:
            b = f.read()
        sources[name] = {"bytes": len(b), "sha256": C.sha256(b)}
        for line in b.decode("utf-8").splitlines():
            if line.strip():
                x = json.loads(line)
                boolq.setdefault(qkey(x["question"]), []).append({"file": name, "answer": x["answer"], "passage": x["passage"]})
    scopes = {}
    listed = []

    def count(scope, how, same, passage):
        s = scopes.setdefault(scope, {"items": 0, "matched": 0, "matched_by_question_alone": 0, "matched_by_question_and_passage": 0, "not_matched": 0,
                                      "key_equals_boolq": 0, "key_differs_from_boolq": 0, "passage_equal": 0, "passage_first_800": 0, "passage_different": 0})
        s["items"] += 1
        if how is None:
            s["not_matched"] += 1
        else:
            s["matched"] += 1
            s["matched_by_" + how] += 1
            s["key_equals_boolq" if same else "key_differs_from_boolq"] += 1
            s["passage_" + passage] += 1

    for r in rows:
        if r["benchmark"].lower() != "boolq":
            continue
        m = module[r["id"]]
        context = m.get("context") or ""
        cands = boolq.get(qkey(m["question"]), [])
        how = "question_alone" if len(cands) == 1 else None
        if len(cands) > 1:
            cands = [c for c in cands if passage_relation(c["passage"], context) != "different"]
            how = "question_and_passage" if len(cands) == 1 else None
        one = cands[0] if how else None
        same = one is not None and (one["answer"] is r["item"]["ground_truth"])
        rel = passage_relation(one["passage"], context) if one else None
        count("boolq_all", how, same, rel)
        if None not in r["labels"]:
            count("boolq_complete", how, same, rel)
            count("boolq_complete_against_key_%d" % against(r), how, same, rel)
        if one is not None and not same:
            listed.append({"item_id": r["id"], "ground_truth": r["item"]["ground_truth"], "boolq_answer": one["answer"],
                           "boolq_file": one["file"], "votes": r["labels"], "matched_by": how, "passage": rel})
    out = {"addendum": 2, "step": 0, "boolq_files": sources, "scopes": scopes, "key_differs_from_boolq": listed,
           "not_covered": "the TruthfulQA items: TruthfulQA does not state its questions as true or false"}
    with open(a["--out"], "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1, ensure_ascii=False, sort_keys=True)
        f.write("\n")
    print(json.dumps({"boolq_files": sources, "scopes": scopes, "listed": len(listed)}, indent=1, sort_keys=True))
    print("STEP0_WRITTEN")


def cmd_download(d):
    for p, want in ((C.MAIN, C.MAIN_SHA256), (ITEMS, ITEMS_SHA256)):
        with urllib.request.urlopen(urllib.request.Request(C.RAW + p, headers={"user-agent": "yoriai-remora-sap-v3-addendum-2"}), timeout=120) as r:
            b = r.read()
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
        if len(argv) == 3 and argv[1] == "download":
            return cmd_download(argv[2])
        cmds = {"sheets": (cmd_sheets, ("--data", "--out"), ()), "step0": (cmd_step0, ("--data", "--boolq", "--out"), ()),
                "status": (cmd_status, ("--data", "--sheet", "--out"), ("--answers",)), "answers": (cmd_answers, ("--data", "--sheet", "--returned", "--out"), ()), "recount": (cmd_recount, ("--data", "--out"), ("--status",))}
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
