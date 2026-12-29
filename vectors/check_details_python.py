"""Run the Python details against vectors/details-v1.json (yoriai-details-v1): python3 vectors/check_details_python.py"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "python"))
import yoriai_convert as cv  # noqa: E402
import yoriai_details as yd  # noqa: E402


def run():
    doc = json.load(open(os.path.join(HERE, "details-v1.json"), encoding="utf-8"))
    conv = json.load(open(os.path.join(HERE, "convert-v1.json"), encoding="utf-8"))["cases"]
    bad = [k for k, c in enumerate(doc["cases"]) if yd.details(c["input"]) != c["expected"] or yd.missing_note(c["input"]) != c["note"]]
    for k, c in enumerate(doc["readers"]):
        x = c["input"] if "input" in c else conv[c["convert_case"]]["input"]
        try:
            got = (cv.details_from_deepeval(x) if c["format"] == "deepeval" else cv.details_from_otel(x, **c["options"]) if c["format"] == "otel"
                   else cv.details_from_promptfoo(x, c["options"].get("question_var")))
            ok = "expected" in c and got == c["expected"]
        except ValueError as e:
            ok = "error" in c and str(e) == c["error"]
        if not ok:
            bad.append("reader-%d" % k)
    bad += ["error-%d" % k for k, c in enumerate(doc["errors"]) if cv.error_reason(c["error"]) != c["reason"]]
    return len(doc["cases"]) + len(doc["readers"]) + len(doc["errors"]), bad


if __name__ == "__main__":
    total, bad = run()
    print("python details: %d of %d vectors match" % (total - len(bad), total))
    print("DETAILS_VECTORS_FAIL %s" % bad[:10] if bad else "DETAILS_VECTORS_PASS")
    sys.exit(1 if bad else 0)
