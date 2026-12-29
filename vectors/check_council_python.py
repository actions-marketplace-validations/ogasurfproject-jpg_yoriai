"""Run python/yoriai_council.py against vectors/council-v1.json (yoriai-council-v1, COUNCIL.md): python3 vectors/check_council_python.py"""
import base64
import json
import os
import sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "python"))
import yoriai_council as yc  # noqa: E402


def run():
    doc, bad = json.load(open(os.path.join(HERE, "council-v1.json"), encoding="utf-8")), []
    for c in doc["questions"]:
        try:
            q = yc.question_of(c["input"])
        except yc.Refused:
            q = None
        if c.get("refused"):
            ok = q is None
        else:
            ok = q is not None and yc.fingerprint(q) == c["fingerprint"] and c.get("first_request") in (None, yc.request_of(q, q["items"][0], 1))
            ok = ok and yc.sha("".join(yc.sha(yc.request_of(q, i, t)) + "\n" for i in q["items"] for t in (0, 1))) == c["requests_sha256"]
        if not ok:
            bad.append(c["name"])
    for c in doc["question_files"]:
        try:
            got = yc.fingerprint(yc.question_of(yc.parsed(c["text"].encode("utf-8") if "text" in c else base64.b64decode(c["base64"]))))
        except yc.Refused:
            got = None
        if got != c.get("fingerprint"):
            bad.append("question file: " + c["name"])
    for c in doc["records"]:
        q, judges = yc.question_of(c["question"]), doc["judges"][:c["judges"]]
        answers = {}
        for j, given in zip(judges, c["answers"]):
            for n, (content, end) in enumerate(given):
                i = q["items"][n // 2]
                answers[j["name"], i["id"], n % 2] = dict(doc["answer"], content=content, finish_reason=end, request_sha256=yc.sha(yc.request_of(q, i, n % 2)))
                if end == "length":
                    answers[j["name"], i["id"], n % 2]["tokens"] = [1] * c.get("tokens", 512)
        try:
            r = yc.record_of(q, judges, answers)
            ok = not c.get("refused") and yc.sha(yc.file_of(r)) == c["record_sha256"]
            ok = ok and [[d["item"], d["decision"]] + list(d["count"].values()) + [d["no_vote"]] for d in r["decisions"]] == c["decisions"]
        except yc.Refused:
            ok = c.get("refused", False)
        if not ok:
            bad.append(c["name"])
    for c in doc["files"]:
        raw = c["text"].encode("utf-8") if "text" in c else base64.b64decode(c["base64"])
        try:
            yc.recount(raw)
            ok = c["counted"] and yc.sha(raw) == c["sha256"]
        except yc.Refused:
            ok = not c["counted"]
        if not ok:
            bad.append("file: " + c["name"])
    return len(doc["questions"]) + len(doc["question_files"]) + len(doc["records"]) + len(doc["files"]), bad


if __name__ == "__main__":
    total, bad = run()
    print("python council: %d of %d vectors match" % (total - len(bad), total))
    print("COUNCIL_VECTORS_FAIL %s" % "; ".join(bad[:10]) if bad else "COUNCIL_VECTORS_PASS")
    sys.exit(1 if bad else 0)
